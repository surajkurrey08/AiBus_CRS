import { Router } from "express";
import { z } from "zod";
import * as M from "../../../models/index.js";
import { asyncRoute, fail, ok } from "../../../utils/core.js";
import { platformPermit } from "../../../services/platform-read.service.js";
import { dateOnly, id } from "../../../validators/common.schemas.js";
import { ownerPassword } from "../../../validators/account-input.schemas.js";
import { resolveOwnerContext } from "../middleware/owner-context.middleware.js";
import { ownerTeamRoles } from "../services/owner-team-permissions.js";
import { ownerTeam, saveOwnerTeamMember } from "../services/owner-team.service.js";
import { ownerAssignmentOverview, ownerFleetSafety, ownerServices, ownerStatements, workspaceExport } from "../services/owner-workspace.service.js";
import { listOperatorOwnerRequests, reviewOwnerOperation, submitOwnerOperation } from "../services/owner-operation-requests.service.js";
import { istToday } from "../services/owner-shared.service.js";

const teamInput = z.object({ firstName: z.string().trim().min(1).max(60), lastName: z.string().trim().min(1).max(60), loginId: z.string().trim().toLowerCase().regex(/^[a-z0-9._-]{3,64}$/, "Use 3–64 letters, numbers, dots, hyphens or underscores"), email: z.string().trim().email().max(254).toLowerCase(), mobile: z.string().regex(/^\d{10}$/, "Enter 10 digits"), password: ownerPassword, role: z.enum(ownerTeamRoles) }).strict();
const period = z.object({ from: dateOnly.default(istToday), to: dateOnly.default(istToday) });
const category = z.enum(["invoice", "campaign", "commission", "gst-eco", "gst-tds"]);
const money = z.number().int().min(0).max(10_000_000_000);
const outputFormat = z.enum(["pdf", "xlsx", "csv"]);
const tutorialInput = z.object({ title: z.string().trim().min(3).max(140), category: z.enum(["Campaigns", "Reports", "Notifications", "Fleet", "Team"]), description: z.string().trim().max(4000).default(""), videoUrl: z.string().url().max(1000).refine(v => new URL(v).protocol === "https:", "Use an HTTPS video URL").optional(), published: z.boolean().default(false) }).strict();
const statementInput = z.object({ ownerProfileId: id, operatorId: id.optional(), category, reference: z.string().trim().min(2).max(120), periodFrom: dateOnly, periodTo: dateOnly, invoiceDate: dateOnly, paymentDate: dateOnly.optional(), transactionReference: z.string().trim().max(160).optional(), bookedSeats: z.number().int().min(0).max(1000000).default(0), cancelledSeats: z.number().int().min(0).max(1000000).default(0), amountPaise: money, featuredDeductionPaise: money.default(0), sponsorshipDeductionPaise: money.default(0), otherDeductionPaise: money.default(0), source: z.string().trim().min(3).max(240), notes: z.string().trim().max(2000).default(""), published: z.boolean().default(false) }).strict().refine(v => v.periodFrom <= v.periodTo, "Period end must follow its start");
const requestInput = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("CACHE_REFRESH"), operatorId: id, idempotencyKey: z.string().min(16).max(128), payload: z.object({ routeId: id, from: dateOnly.refine(v => v >= istToday(), "Choose today or a future date"), days: z.number().int().min(1).max(10) }).strict() }).strict(),
  z.object({ kind: z.literal("ASSIGNMENT"), operatorId: id, idempotencyKey: z.string().min(16).max(128), payload: z.object({ tripId: id, vehicleId: id, driverId: id, tripVersion: z.number().int().min(0) }).strict() }).strict(),
]);
function range(from: string, to: string) { if (from > to || Date.parse(to) - Date.parse(from) > 366 * 86400000) fail(400, "INVALID_PERIOD", "Choose an ordered date range of at most 366 days"); }
function sendExport(res: any, result: { buffer: Buffer; mime: string }, filename: string, format: string) { res.type(result.mime).setHeader("Content-Disposition", `attachment; filename="${filename}.${format}"`); res.send(result.buffer); }

export function ownerWorkspaceRouter() {
  const router = Router();
  router.get("/team", asyncRoute(async (req, res) => ok(res, await ownerTeam(await resolveOwnerContext(req)))));
  router.post("/team", asyncRoute(async (req, res) => ok(res, await saveOwnerTeamMember(await resolveOwnerContext(req), teamInput.parse(req.body), undefined, req.requestId), undefined, 201)));
  router.patch("/team/:id", asyncRoute(async (req, res) => {
    const input = teamInput.partial().extend({ active: z.boolean().optional() }).strict().refine(v => Object.keys(v).length > 0 && Boolean(v.firstName) === Boolean(v.lastName), "Provide changes and both first/last names together").parse(req.body);
    ok(res, await saveOwnerTeamMember(await resolveOwnerContext(req), input, id.parse(req.params.id), req.requestId));
  }));
  router.get("/tutorials", asyncRoute(async (_req, res) => { ok(res, await M.OwnerTutorial.find({ published: true }).select("title category description videoUrl updatedAt").sort({ category: 1, title: 1 }).lean()); }));
  router.get("/safety", asyncRoute(async (req, res) => {
    const input = z.object({ search: z.string().trim().max(100).default(""), filter: z.enum(["All", "Expiring", "Expired", "Missing", "All Clear", "Photos"]).default("All"), format: outputFormat.optional() }).strict().parse(req.query);
    const ctx = await resolveOwnerContext(req); const data = await ownerFleetSafety(ctx, input.search, input.filter);
    if (!input.format) return ok(res, data);
    if (!ctx.permissions.has("reports:export")) fail(403, "FORBIDDEN", "Export permission required");
    sendExport(res, await workspaceExport("Fleet Safety Report", data.vehicles.map(v => ({ Registration: v.registration, Vehicle: v.name, Status: v.status, "Expired documents": v.expired, "Expiring documents": v.expiring, "Missing documents": v.missing.join(", "), Photos: v.photos.length, "All clear": v.allClear })), input.format), "fleet-safety", input.format);
  }));
  router.get("/statements", asyncRoute(async (req, res) => {
    const input = period.extend({ category: category.default("invoice"), format: outputFormat.optional(), entryId: z.string().max(80).optional() }).strict().parse(req.query); range(input.from, input.to);
    const ctx = await resolveOwnerContext(req); const data = await ownerStatements(ctx, input.category, input.from, input.to);
    if (!input.format) return ok(res, data);
    if (!ctx.permissions.has("reports:export")) fail(403, "FORBIDDEN", "Export permission required");
    const entries = input.entryId ? data.entries.filter(e => e.id === input.entryId) : data.entries;
    if (input.entryId && !entries.length) fail(404, "NOT_FOUND", "Statement not found in your selected period");
    sendExport(res, await workspaceExport("Owner Recorded Statements", entries.map(e => ({ Reference: e.reference, Category: e.category, "Journey from": e.periodFrom, "Journey to": e.periodTo, "Invoice date": e.invoiceDate, "Booked seats": e.bookedSeats, "Cancelled seats": e.cancelledSeats, "Amount INR": (e.amountPaise / 100).toFixed(2), "Featured deduction INR": (e.featuredDeductionPaise / 100).toFixed(2), "Sponsorship deduction INR": (e.sponsorshipDeductionPaise / 100).toFixed(2), "Other deduction INR": (e.otherDeductionPaise / 100).toFixed(2), "Payment date": e.paymentDate, Transaction: e.transactionReference, Source: e.source })), input.format), "owner-statements", input.format);
  }));
  router.get("/services", asyncRoute(async (req, res) => {
    const input = z.object({ source: z.string().trim().max(100).optional(), destination: z.string().trim().max(100).optional(), via: z.enum(["true", "false"]).default("true").transform(v => v === "true"), from: dateOnly.default(istToday), days: z.coerce.number().int().min(1).max(31).default(30) }).strict().parse(req.query);
    ok(res, await ownerServices(await resolveOwnerContext(req), input));
  }));
  router.post("/requests", asyncRoute(async (req, res) => ok(res, await submitOwnerOperation(await resolveOwnerContext(req), requestInput.parse(req.body), req.requestId), undefined, 201)));
  router.get("/assignments", asyncRoute(async (req, res) => {
    const input = z.object({ date: dateOnly.default(istToday), format: outputFormat.optional() }).strict().parse(req.query); const ctx = await resolveOwnerContext(req); const data = await ownerAssignmentOverview(ctx, input.date);
    if (!input.format) return ok(res, data);
    if (!ctx.permissions.has("reports:export")) fail(403, "FORBIDDEN", "Export permission required");
    sendExport(res, await workspaceExport("Vehicle & Driver Assignment", data.trips.map(t => ({ Service: t.number, Route: t.route, Vehicle: t.registration, Driver: t.driver?.name, Mobile: t.driver?.mobile, GPS: t.location?.live ? "Live" : t.location ? "Offline" : "Not connected", "GPS timestamp": t.location?.at?.toISOString(), Status: t.status })), input.format), "vehicle-driver-assignment", input.format);
  }));
  router.get("/feedback", asyncRoute(async (req, res) => { const ctx = await resolveOwnerContext(req); ok(res, await M.OwnerFeedback.find({ ownerProfileId: ctx.ownerProfileId }).sort({ createdAt: -1 }).limit(100).lean()); }));
  router.post("/feedback/:id/response", asyncRoute(async (req, res) => {
    const ctx = await resolveOwnerContext(req); if (!ctx.permissions.has("feedback:manage")) fail(403, "FORBIDDEN", "Feedback response permission required");
    const { response } = z.object({ response: z.string().trim().min(1).max(2000) }).strict().parse(req.body);
    const row = await M.OwnerFeedback.findOneAndUpdate({ _id: id.parse(req.params.id), ownerProfileId: ctx.ownerProfileId }, { $set: { response, respondedBy: ctx.userId, respondedAt: new Date() } }, { new: true });
    if (!row) fail(404, "NOT_FOUND", "Feedback not found");
    await M.Audit.create({ actorId: ctx.userId, action: "owner.feedback.respond", resourceId: String(row!._id), requestId: req.requestId }); ok(res, row);
  }));
  return router;
}

export function operatorOwnerWorkspaceRouter() {
  const router = Router();
  router.get("/requests", asyncRoute(async (req, res) => ok(res, await listOperatorOwnerRequests(req.auth))));
  router.post("/requests/:id/review", asyncRoute(async (req, res) => { const input = z.object({ decision: z.enum(["Applied", "Rejected"]), reason: z.string().trim().min(3).max(500) }).strict().parse(req.body); ok(res, await reviewOwnerOperation(req.auth, id.parse(req.params.id), input.decision, input.reason, req.requestId)); }));
  return router;
}

export function adminOwnerWorkspaceRouter() {
  const router = Router();
  router.use((req, _res, next) => { try { platformPermit(req.auth, req.method === "GET" ? "platform:operators:read" : "platform:operators:write"); next(); } catch (error) { next(error); } });
  router.get("/tutorials", asyncRoute(async (_req, res) => ok(res, await M.OwnerTutorial.find({}).sort({ updatedAt: -1 }).lean())));
  router.post("/tutorials", asyncRoute(async (req, res) => {
    const input = tutorialInput.parse(req.body); const row = await M.OwnerTutorial.create({ ...input, createdBy: req.auth.userId });
    await M.Audit.create({ actorId: req.auth.userId, action: "admin.owner.tutorial.create", resourceId: String(row._id), requestId: req.requestId }); ok(res, { id: String(row._id) }, undefined, 201);
  }));
  router.patch("/tutorials/:id", asyncRoute(async (req, res) => {
    const input = tutorialInput.partial().strict().parse(req.body); const row = await M.OwnerTutorial.findByIdAndUpdate(id.parse(req.params.id), { $set: input }, { new: true, runValidators: true });
    if (!row) fail(404, "NOT_FOUND", "Tutorial not found"); await M.Audit.create({ actorId: req.auth.userId, action: "admin.owner.tutorial.update", resourceId: String(row!._id), requestId: req.requestId }); ok(res, { id: String(row!._id) });
  }));
  router.get("/statements", asyncRoute(async (req, res) => { const ownerProfileId = id.parse(req.query.ownerProfileId); ok(res, await M.OwnerStatementEntry.find({ ownerProfileId }).sort({ invoiceDate: -1 }).limit(100).lean()); }));
  router.post("/statements", asyncRoute(async (req, res) => {
    const input = statementInput.parse(req.body); if (!await M.OwnerProfile.exists({ _id: input.ownerProfileId })) fail(404, "NOT_FOUND", "Owner profile not found");
    if (input.operatorId && !await M.FleetOwner.exists({ ownerProfileId: input.ownerProfileId, operatorId: input.operatorId })) fail(400, "INVALID_OPERATOR", "Operator must be linked to this owner");
    const row = await M.OwnerStatementEntry.create({ ...input, createdBy: req.auth.userId }); await M.Audit.create({ actorId: req.auth.userId, action: "admin.owner.statement.record", resourceId: String(row._id), requestId: req.requestId, metadata: { source: input.source, category: input.category, published: input.published } }); ok(res, { id: String(row._id) }, undefined, 201);
  }));
  router.patch("/statements/:id/publication", asyncRoute(async (req, res) => {
    const { published } = z.object({ published: z.boolean() }).strict().parse(req.body); const row = await M.OwnerStatementEntry.findByIdAndUpdate(id.parse(req.params.id), { $set: { published } }, { new: true }); if (!row) fail(404, "NOT_FOUND", "Statement not found");
    await M.Audit.create({ actorId: req.auth.userId, action: "admin.owner.statement.publication", resourceId: String(row!._id), requestId: req.requestId, metadata: { published } }); ok(res, { id: String(row!._id) });
  }));
  router.post("/feedback", asyncRoute(async (req, res) => {
    const input = z.object({ ownerProfileId: id, rating: z.number().int().min(1).max(5), passengerName: z.string().trim().max(100).optional(), message: z.string().trim().min(1).max(2000), source: z.string().trim().min(3).max(240) }).strict().parse(req.body);
    if (!await M.OwnerProfile.exists({ _id: input.ownerProfileId })) fail(404, "NOT_FOUND", "Owner not found");
    const row = await M.OwnerFeedback.create({ ...input, createdBy: req.auth.userId }); await M.Audit.create({ actorId: req.auth.userId, action: "admin.owner.feedback.record", resourceId: String(row._id), requestId: req.requestId }); ok(res, { id: String(row._id) }, undefined, 201);
  }));
  return router;
}
