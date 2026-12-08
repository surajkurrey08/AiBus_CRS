import { Router } from "express";
import { adminConnectionStatus } from "../services/owner-connections.service.js";
import { ownerReliabilityRouter } from "./owner-reliability.routes.js";
import { z } from "zod";
import type { Config } from "../../../config/env.js";
import { asyncRoute, ok } from "../../../utils/core.js";
import * as M from "../../../models/index.js";
import * as R from "../../../services/platform-read.service.js";
import { dateOnly, id } from "../../../validators/common.schemas.js";
import { reminderConfigSchema } from "../validators/owner-panel-phase2.schemas.js";
import { readOwnerPrivateAttachment } from "../services/owner-attachment.service.js";
import {
  getAdminOwnerExpensesData,
  getAdminOwnerFleetSummary,
  updateAdminOwnerReminders,
  verifyAdminOwnerDocument,
  verifyAdminOwnerDriver,
} from "../services/owner-admin-phase2.service.js";
import {
  adminCreateVerifiedProvider,
  adminUpdateOwnerEscalation,
  getAdminPlatformEmergencyOverview,
} from "../services/owner-phase3-admin-operator.service.js";
import {
  escalationConfigSchema,
  createServiceProviderSchema,
} from "../validators/owner-panel-phase3.schemas.js";
import {
  adminAgreementSchema,
  adminAssignVehicleSchema,
  adminCreateOwnerSchema,
  adminCreateSettlementSchema,
  adminUpdateOwnerSchema,
  adminUpdateSettlementSchema,
} from "../validators/owner-panel.schemas.js";
import {
  assignVehicleToOwner,
  createAdminOwner,
  createAdminSettlement,
  createOwnerAgreement,
  endVehicleAssignment,
  getAdminOwnerBookingsAndRevenue,
  getAdminOwnerDetail,
  listAdminOwners,
  listAdminVehicleSubmissions,
  reviewAdminVehicleSubmission,
  updateAdminOwner,
  updateAdminSettlement,
} from "../services/owner-admin.service.js";

export function ownerAdminRouter(config?: Config) {
  const router = Router();
  router.use("/emergency", ownerReliabilityRouter("admin"));

  router.get(
    "/",
    asyncRoute(async (req, res) => {
      R.platformPermit(req.auth, "platform:operators:read");
      const q = z
        .object({
          search: z.string().trim().max(100).optional(),
          status: z.enum(["Active", "Inactive", "Suspended"]).optional(),
          verificationStatus: z
            .enum(["Pending", "Verified", "Rejected"])
            .optional(),
          page: z.coerce.number().int().min(1).default(1),
          limit: z.coerce.number().int().min(1).max(100).default(25),
        })
        .parse(req.query);
      ok(res, await listAdminOwners(q));
    }),
  );

  router.post(
    "/",
    asyncRoute(async (req, res) => {
      R.platformPermit(req.auth, "platform:operators:write");
      const input = adminCreateOwnerSchema.parse(req.body);
      ok(
        res,
        await createAdminOwner(req.auth, input, req.requestId),
        undefined,
        201,
      );
    }),
  );

  router.get(
    "/vehicle-submissions",
    asyncRoute(async (req, res) => {
      R.platformPermit(req.auth, "platform:operators:read");
      const status = z
        .enum(["Pending", "Approved", "Rejected", "All"])
        .default("Pending")
        .parse(req.query.status ?? "Pending");
      ok(res, await listAdminVehicleSubmissions(status));
    }),
  );

  router.post(
    "/vehicle-submissions/:submissionId/review",
    asyncRoute(async (req, res) => {
      R.platformPermit(req.auth, "platform:verification:write");
      const submissionId = id.parse(req.params.submissionId);
      const input = z
        .object({
          decision: z.enum(["Approved", "Rejected"]),
          operatorId: id.optional(),
          reviewReason: z.string().trim().min(3).max(240),
        })
        .strict()
        .parse(req.body);
      ok(
        res,
        await reviewAdminVehicleSubmission(
          req.auth,
          submissionId,
          input,
          req.requestId,
        ),
      );
    }),
  );

  router.get("/:id/connections", asyncRoute(async (req, res) => {
    R.platformPermit(req.auth, "platform:operators:read");
    const rows = await M.OwnerOperatorConnection.find({ ownerProfileId: id.parse(req.params.id) }).sort({ updatedAt: -1 }).lean();
    const operators = await M.Operator.find({ _id: { $in: rows.map(r => r.operatorId) } }).select("company").lean();
    const names = new Map(operators.map(o => [String(o._id), o.company]));
    ok(res, rows.map(r => ({ id: String(r._id), operatorName: names.get(String(r.operatorId)) || "Operator", status: r.status, vehicles: Array.isArray(r.vehicleIds) ? r.vehicleIds.length : 0 })));
  }));
  router.post("/connections/:connectionId/status", asyncRoute(async (req, res) => {
    R.platformPermit(req.auth, "platform:operators:write");
    const input = z.object({ status: z.enum(["Connected", "Suspended"]), reason: z.string().trim().min(3).max(240) }).strict().parse(req.body);
    ok(res, await adminConnectionStatus(req.auth, id.parse(req.params.connectionId), input.status, input.reason, req.requestId));
  }));

  router.get(
    "/:id",
    asyncRoute(async (req, res) => {
      R.platformPermit(req.auth, "platform:operators:read");
      ok(res, await getAdminOwnerDetail(id.parse(req.params.id)));
    }),
  );

  router.patch(
    "/:id",
    asyncRoute(async (req, res) => {
      R.platformPermit(req.auth, "platform:operators:write");
      const ownerId = id.parse(req.params.id);
      const input = adminUpdateOwnerSchema.parse(req.body);
      ok(res, await updateAdminOwner(req.auth, ownerId, input, req.requestId));
    }),
  );

  router.post(
    "/:id/assignments",
    asyncRoute(async (req, res) => {
      R.platformPermit(req.auth, "platform:operators:write");
      const ownerId = id.parse(req.params.id);
      const input = adminAssignVehicleSchema.parse(req.body);
      ok(
        res,
        await assignVehicleToOwner(req.auth, ownerId, input, req.requestId),
        undefined,
        201,
      );
    }),
  );

  router.post(
    "/assignments/:assignmentId/end",
    asyncRoute(async (req, res) => {
      R.platformPermit(req.auth, "platform:operators:write");
      const assignmentId = id.parse(req.params.assignmentId);
      const { reason } = z
        .object({ reason: z.string().trim().min(3).max(240) })
        .strict()
        .parse(req.body);
      ok(
        res,
        await endVehicleAssignment(
          req.auth,
          assignmentId,
          reason,
          req.requestId,
        ),
      );
    }),
  );

  router.post(
    "/:id/agreements",
    asyncRoute(async (req, res) => {
      R.platformPermit(req.auth, "platform:operators:write");
      const ownerId = id.parse(req.params.id);
      const input = adminAgreementSchema.parse(req.body);
      ok(
        res,
        await createOwnerAgreement(req.auth, ownerId, input, req.requestId),
        undefined,
        201,
      );
    }),
  );

  router.get(
    "/:id/bookings-revenue",
    asyncRoute(async (req, res) => {
      R.platformPermit(req.auth, "platform:finance:read");
      const ownerId = id.parse(req.params.id);
      const q = z
        .object({
          from: dateOnly.optional(),
          to: dateOnly.optional(),
        })
        .parse(req.query);
      ok(res, await getAdminOwnerBookingsAndRevenue(ownerId, q.from, q.to));
    }),
  );

  router.post(
    "/:id/settlements",
    asyncRoute(async (req, res) => {
      R.platformPermit(req.auth, "platform:operators:write");
      const ownerId = id.parse(req.params.id);
      const input = adminCreateSettlementSchema.parse(req.body);
      ok(
        res,
        await createAdminSettlement(req.auth, ownerId, input, req.requestId),
        undefined,
        201,
      );
    }),
  );

  router.patch(
    "/settlements/:settlementId",
    asyncRoute(async (req, res) => {
      R.platformPermit(req.auth, "platform:operators:write");
      const settlementId = id.parse(req.params.settlementId);
      const input = adminUpdateSettlementSchema.parse(req.body);
      ok(
        res,
        await updateAdminSettlement(
          req.auth,
          settlementId,
          input,
          req.requestId,
        ),
      );
    }),
  );

  router.get(
    "/:id/fleet-compliance",
    asyncRoute(async (req, res) => {
      R.platformPermit(req.auth, "platform:operators:read");
      ok(res, await getAdminOwnerFleetSummary(id.parse(req.params.id)));
    }),
  );

  router.post(
    "/documents/:docId/verify",
    asyncRoute(async (req, res) => {
      R.platformPermit(req.auth, "platform:verification:write");
      const input = z
        .object({
          decision: z.enum(["Verified", "Rejected"]),
          reason: z.string().trim().min(3).max(240),
        })
        .strict()
        .parse(req.body);
      ok(
        res,
        await verifyAdminOwnerDocument(
          req.auth,
          id.parse(req.params.docId),
          input,
          req.requestId,
        ),
      );
    }),
  );

  router.post(
    "/drivers/:driverId/verify",
    asyncRoute(async (req, res) => {
      R.platformPermit(req.auth, "platform:verification:write");
      const input = z
        .object({
          decision: z.enum(["Verified", "Rejected"]),
          reason: z.string().trim().min(3).max(240),
        })
        .strict()
        .parse(req.body);
      ok(
        res,
        await verifyAdminOwnerDriver(
          req.auth,
          id.parse(req.params.driverId),
          input,
          req.requestId,
        ),
      );
    }),
  );

  router.get(
    "/:id/expenses",
    asyncRoute(async (req, res) => {
      R.platformPermit(req.auth, "platform:finance:read");
      ok(res, await getAdminOwnerExpensesData(id.parse(req.params.id)));
    }),
  );

  router.patch(
    "/:id/reminders",
    asyncRoute(async (req, res) => {
      R.platformPermit(req.auth, "platform:operators:write");
      const input = reminderConfigSchema.parse(req.body);
      ok(
        res,
        await updateAdminOwnerReminders(
          req.auth,
          id.parse(req.params.id),
          input,
          req.requestId,
        ),
      );
    }),
  );

  router.get(
    "/emergency/overview",
    asyncRoute(async (req, res) => {
      R.platformPermit(req.auth, "platform:operators:read");
      ok(res, await getAdminPlatformEmergencyOverview());
    }),
  );

  router.post(
    "/emergency/providers",
    asyncRoute(async (req, res) => {
      R.platformPermit(req.auth, "platform:operators:write");
      const input = createServiceProviderSchema.parse(req.body);
      ok(
        res,
        await adminCreateVerifiedProvider(req.auth, input),
        undefined,
        201,
      );
    }),
  );

  router.patch(
    "/:id/escalation",
    asyncRoute(async (req, res) => {
      R.platformPermit(req.auth, "platform:operators:write");
      const input = escalationConfigSchema.parse(req.body);
      ok(
        res,
        await adminUpdateOwnerEscalation(
          req.auth,
          id.parse(req.params.id),
          input,
        ),
      );
    }),
  );

  router.get(
    "/attachments/:attachmentId",
    asyncRoute(async (req, res) => {
      R.platformPermit(req.auth, "platform:operators:read");
      if (!config) throw new Error("Upload config unavailable");
      const { buffer, mimeType, filename } = await readOwnerPrivateAttachment(
        config,
        id.parse(req.params.attachmentId),
        {
          isPlatformAdmin: true,
          actorId: req.auth.userId,
          requestId: req.requestId,
        },
      );
      res.setHeader("Cache-Control", "private, no-store");
      res.type(mimeType).attachment(filename).send(buffer);
    }),
  );

  router.get(
    "/:id/audit-logs",
    asyncRoute(async (req, res) => {
      R.platformPermit(req.auth, "platform:audit:read");
      const ownerId = id.parse(req.params.id);
      const logs = await M.Audit.find({
        $or: [{ resourceId: ownerId }, { "metadata.ownerProfileId": ownerId }],
      })
        .sort({ createdAt: -1 })
        .limit(100)
        .lean();
      ok(
        res,
        logs.map((l: any) => ({
          id: String(l._id),
          action: l.action,
          actorId: String(l.actorId || ""),
          metadata: l.metadata || {},
          createdAt: l.createdAt,
        })),
      );
    }),
  );

  return router;
}
