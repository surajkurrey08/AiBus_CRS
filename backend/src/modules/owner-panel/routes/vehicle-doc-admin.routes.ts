import { Router } from "express";
import multer from "multer";
import { z } from "zod";
import type { Config } from "../../../config/env.js";
import * as M from "../../../models/index.js";
import * as R from "../../../services/platform-read.service.js";
import { asyncRoute, fail, id, ok, type Principal } from "../../../utils/core.js";
import {
  adminAssistanceStatusSchema,
  adminCaseAssignSchema,
  adminDocumentQueueQuerySchema,
  adminDocumentVerifyDecisionSchema,
  adminRequirementRuleSchema,
  documentSubmissionItemSchema,
} from "../validators/vehicle-document-workflow.schemas.js";
import {
  listAllRequirementRules,
  resetRequirementSeedCache,
} from "../services/vehicle-doc-requirements.service.js";
import {
  adminUploadDocumentOnBehalf,
  adminVerifyDocumentDecision,
  assignAdminDocumentCase,
  getAdminDocumentQueueDashboard,
  getAdminDocumentRequestDetail,
  getDocumentWorkflowSettings,
  readAdminVehicleDocumentAttachment,
  saveAdminVehicleDocumentAttachment,
  updateAdminAssistanceStatus,
} from "../services/vehicle-doc-workflow.service.js";

function permitAnyAdminDocPermission(
  auth: Principal,
  allowed: (
    | "platform:operators:read"
    | "platform:operators:write"
    | "platform:verification:write"
    | "platform:documents:assist"
    | "platform:documents:verify"
    | "platform:settings:write"
    | "platform:manage"
  )[],
) {
  if (auth.role !== "super_admin" || auth.operatorId || auth.agentId) {
    fail(403, "FORBIDDEN", "Platform admin access is required");
  }
  const hasPerm = allowed.some((p) => auth.permissions.includes(p as any));
  if (!hasPerm) {
    fail(
      403,
      "FORBIDDEN",
      `Requires one of permissions: ${allowed.join(", ")}`,
    );
  }
}

export function adminVehicleDocumentRouter(config?: Config) {
  const router = Router();
  router.get("/expiry-reminders", asyncRoute(async (req,res) => {
    permitAnyAdminDocPermission(req.auth,["platform:documents:assist","platform:documents:verify","platform:verification:write","platform:manage"]);
    const reminders = await M.AdminDocumentExpiryReminder.find().sort({createdAt:-1}).limit(100).lean();
    const docs = await M.OwnerVehicleDocument.find({_id:{$in:reminders.map(r=>r.documentId)}}).select("expiryDate").lean();
    const current = new Map(docs.map(d=>[String(d._id),d.expiryDate]));
    ok(res,reminders.filter(r=>current.get(String(r.documentId))===r.expiryDate));
  }));
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 8 * 1024 * 1024, files: 1, fields: 4, fieldSize: 2048 },
  });

  // Centralized Monitoring & Verification Queue
  router.get(
    "/",
    asyncRoute(async (req, res) => {
      permitAnyAdminDocPermission(req.auth, [
        "platform:operators:read",
        "platform:documents:assist",
        "platform:documents:verify",
        "platform:verification:write",
        "platform:manage",
      ]);
      const query = adminDocumentQueueQuerySchema.parse(req.query);
      ok(
        res,
        await getAdminDocumentQueueDashboard(req.auth.userId, query, config),
      );
    }),
  );

  // List Admin team members assignable to document cases
  router.get(
    "/team-members",
    asyncRoute(async (req, res) => {
      permitAnyAdminDocPermission(req.auth, [
        "platform:operators:read",
        "platform:documents:assist",
        "platform:documents:verify",
        "platform:manage",
      ]);
      const admins = await M.User.find({
        role: "super_admin",
        active: true,
        operatorId: null,
        salesPartnerId: null,
      })
        .select("name email platformProfile platformPermissions")
        .sort({ name: 1 })
        .lean();
      ok(
        res,
        (admins as any[]).map((a) => ({
          id: String(a._id),
          name: a.name,
          email: a.email,
          platformProfile: a.platformProfile || "Super Admin",
          platformPermissions: a.platformPermissions || [],
        })),
      );
    }),
  );

  // Configurable Requirement Matrix
  router.get(
    "/requirements",
    asyncRoute(async (req, res) => {
      permitAnyAdminDocPermission(req.auth, [
        "platform:operators:read",
        "platform:documents:assist",
        "platform:documents:verify",
        "platform:settings:read" as any,
        "platform:manage",
      ]);
      ok(res, {
        requirements: await listAllRequirementRules(),
        workflowSettings: await getDocumentWorkflowSettings(config),
      });
    }),
  );

  router.post(
    "/requirements",
    asyncRoute(async (req, res) => {
      permitAnyAdminDocPermission(req.auth, [
        "platform:settings:write",
        "platform:operators:write",
        "platform:manage",
      ]);
      const input = adminRequirementRuleSchema.parse(req.body);
      const updated = await M.VehicleDocumentRequirement.findOneAndUpdate(
        { code: input.code.toLowerCase() },
        {
          $set: {
            ...input,
            code: input.code.toLowerCase(),
            updatedBy: req.auth.userId,
          },
        },
        { upsert: true, new: true },
      ).lean();
      resetRequirementSeedCache();
      ok(res, { ...updated, id: String((updated as any)._id) }, undefined, 201);
    }),
  );

  router.patch(
    "/workflow-settings",
    asyncRoute(async (req, res) => {
      permitAnyAdminDocPermission(req.auth, [
        "platform:settings:write",
        "platform:manage",
      ]);
      const input = z
        .object({
          officialWhatsAppNumber: z.string().trim().max(32).optional(),
          whatsappDisplayName: z.string().trim().max(80).optional(),
          enforceMakerChecker: z.boolean().optional(),
          expiringWarningDays: z.coerce.number().int().min(1).max(90).optional(),
        })
        .strict()
        .parse(req.body);
      const existing: any = await M.PlatformSettings.findOne({ key: "platform" });
      const nextWf = {
        ...(existing?.documentWorkflow || {}),
        ...input,
      };
      await M.PlatformSettings.findOneAndUpdate(
        { key: "platform" },
        {
          $set: { documentWorkflow: nextWf, updatedBy: req.auth.userId },
          $setOnInsert: { key: "platform", displayName: "TripCRS" },
        },
        { upsert: true, new: true },
      );
      ok(res, await getDocumentWorkflowSettings(config));
    }),
  );

  // Attachment Vault Upload / Download for Admin Assistance & Verification
  router.post(
    "/:caseId/attachments",
    upload.single("file"),
    asyncRoute(async (req, res) => {
      permitAnyAdminDocPermission(req.auth, [
        "platform:documents:assist",
        "platform:verification:write",
        "platform:manage",
      ]);
      const cfg = config;
      if (!cfg) return fail(500, "CONFIG_MISSING", "Upload storage config unavailable");
      const caseId = id.parse(req.params.caseId);
      ok(
        res,
        await saveAdminVehicleDocumentAttachment(cfg, req.auth, req.file, {
          caseId,
          requestId: req.requestId,
        }),
        undefined,
        201,
      );
    }),
  );

  router.get(
    "/attachments/:attachmentId",
    asyncRoute(async (req, res) => {
      permitAnyAdminDocPermission(req.auth, [
        "platform:operators:read",
        "platform:documents:assist",
        "platform:documents:verify",
        "platform:verification:write",
        "platform:manage",
      ]);
      const cfg = config;
      if (!cfg) return fail(500, "CONFIG_MISSING", "Storage config unavailable");
      const attId = id.parse(req.params.attachmentId);
      const { buffer, mimeType, filename } =
        await readAdminVehicleDocumentAttachment(
          cfg,
          req.auth,
          attId,
          req.requestId,
        );
      res.setHeader("Cache-Control", "private, no-store");
      res.type(mimeType).attachment(filename).send(buffer);
    }),
  );

  // Single Verification Case Detail
  router.get(
    "/:caseId",
    asyncRoute(async (req, res) => {
      permitAnyAdminDocPermission(req.auth, [
        "platform:operators:read",
        "platform:documents:assist",
        "platform:documents:verify",
        "platform:verification:write",
        "platform:manage",
      ]);
      ok(
        res,
        await getAdminDocumentRequestDetail(id.parse(req.params.caseId), config),
      );
    }),
  );

  // Assign Case to Admin Executive / Verifier
  router.post(
    "/:caseId/assign",
    asyncRoute(async (req, res) => {
      permitAnyAdminDocPermission(req.auth, [
        "platform:documents:assist",
        "platform:documents:verify",
        "platform:operators:write",
        "platform:manage",
      ]);
      const input = adminCaseAssignSchema.parse(req.body);
      ok(
        res,
        await assignAdminDocumentCase(
          req.auth,
          id.parse(req.params.caseId),
          input,
          req.requestId,
        ),
      );
    }),
  );

  // Update WhatsApp Assistance Status / Mark Documents Received
  router.post(
    "/:caseId/assistance-status",
    asyncRoute(async (req, res) => {
      permitAnyAdminDocPermission(req.auth, [
        "platform:documents:assist",
        "platform:operators:write",
        "platform:manage",
      ]);
      const input = adminAssistanceStatusSchema.parse(req.body);
      ok(
        res,
        await updateAdminAssistanceStatus(
          req.auth,
          id.parse(req.params.caseId),
          input,
          req.requestId,
        ),
      );
    }),
  );

  // Admin Upload Document on Behalf of Owner (NEVER auto-approves!)
  router.post(
    "/:caseId/upload-on-behalf",
    asyncRoute(async (req, res) => {
      permitAnyAdminDocPermission(req.auth, [
        "platform:documents:assist",
        "platform:operators:write",
        "platform:manage",
      ]);
      const input = documentSubmissionItemSchema.parse(req.body);
      ok(
        res,
        await adminUploadDocumentOnBehalf(
          req.auth,
          id.parse(req.params.caseId),
          input,
          req.requestId,
        ),
        undefined,
        201,
      );
    }),
  );

  // Admin Verify / Approve / Reject / Request Correction / Mark N/A per Document
  router.post(
    "/documents/:documentId/verify",
    asyncRoute(async (req, res) => {
      permitAnyAdminDocPermission(req.auth, [
        "platform:documents:verify",
        "platform:verification:write",
        "platform:manage",
      ]);
      const input = adminDocumentVerifyDecisionSchema.parse(req.body);
      ok(
        res,
        await adminVerifyDocumentDecision(
          req.auth,
          id.parse(req.params.documentId),
          input,
          req.requestId,
        ),
      );
    }),
  );

  return router;
}
