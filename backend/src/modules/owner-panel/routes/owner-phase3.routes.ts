import { Router } from "express";
import { ownerReliabilityRouter } from "./owner-reliability.routes.js";
import multer from "multer";
import { z } from "zod";
import type { Config } from "../../../config/env.js";
import type { Limiter } from "../../../middleware/auth.middleware.js";
import { rateLimit } from "../../../middleware/auth.middleware.js";
import { asyncRoute, fail, ok } from "../../../utils/core.js";
import { dateOnly, id } from "../../../validators/common.schemas.js";
import * as M from "../../../models/index.js";
import {
  requireOwnerPermission,
  resolveOwnerContext,
} from "../middleware/owner-context.middleware.js";
import { saveOwnerPrivateAttachment } from "../services/owner-attachment.service.js";
import { buildOwnerContextByProfileId } from "../services/owner-admin.service.js";
import {
  approveReplacementVehicle,
  createMechanicAssistance,
  createReplacementRequest,
  createServiceProvider,
  createTowingRequest,
  findReplacementCandidates,
  listMechanicAssistance,
  listReplacements,
  listServiceProviders,
  listTowingRequests,
  updateMechanicAssistance,
  updateTowingRequest,
} from "../services/owner-assistance-replacement.service.js";
import {
  createAccidentRecord,
  createInsuranceClaim,
  getEscalationSettings,
  listAccidents,
  listInsuranceClaims,
  runEmergencyEscalationSweep,
  updateEscalationSettings,
  updateInsuranceClaim,
} from "../services/owner-accidents-claims.service.js";
import {
  authenticateDriverToken,
  configureDriverPortalPin,
  getDriverPortalOverview,
  loginDriverPortal,
  submitDriverLocationUpdate,
  toggleDriverTripShift,
} from "../services/owner-driver-portal.service.js";
import {
  createBreakdown,
  createEmergencyIncident,
  getEmergencyControlCentreDashboard,
  getEmergencyIncidentDetail,
  listBreakdowns,
  listEmergencyIncidents,
  transitionIncidentStatus,
  updateBreakdown,
} from "../services/owner-emergency-core.service.js";
import {
  exportPhase3EmergencyReportBuffer,
  getPhase3EmergencyReport,
} from "../services/owner-phase3-reports.service.js";
import {
  getVehicleLocationDetail,
  getVehicleLocationHistory,
  ingestGpsDeviceLocation,
  listTrackedVehicles,
  registerTrackingDevice,
} from "../services/owner-tracking.service.js";
import {
  approveReplacementSchema,
  createAccidentSchema,
  createBreakdownSchema,
  createInsuranceClaimSchema,
  createMechanicAssistanceSchema,
  createReplacementRequestSchema,
  createServiceProviderSchema,
  createSosIncidentSchema,
  createTowingRequestSchema,
  emergencyReportQuerySchema,
  escalationConfigSchema,
  gpsIngestEventSchema,
  registerTrackingDeviceSchema,
  updateBreakdownSchema,
  updateIncidentStatusSchema,
  updateInsuranceClaimSchema,
  updateMechanicAssistanceSchema,
  updateTowingRequestSchema,
} from "../validators/owner-panel-phase3.schemas.js";

const driverUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024, files: 1 },
});

export function ownerPhase3Router(config: Config) {
  const router = Router();
  router.use("/emergency", ownerReliabilityRouter("owner"));

  // ---- Tracking Endpoints ----
  router.get(
    "/tracking/vehicles",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const q = z
        .object({
          vehicleId: id.optional(),
          category: z.string().optional(),
          operatorId: id.optional(),
          trackingStatus: z.string().optional(),
          emergencyStatus: z.string().optional(),
          vehicleStatus: z.string().optional(),
        })
        .parse(req.query);
      ok(res, await listTrackedVehicles(ctx, q));
    }),
  );

  router.post(
    "/tracking/devices",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const input = registerTrackingDeviceSchema.parse(req.body);
      ok(
        res,
        await registerTrackingDevice(ctx, input, req.requestId),
        undefined,
        201,
      );
    }),
  );

  router.get(
    "/tracking/vehicles/:id/location",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      ok(res, await getVehicleLocationDetail(ctx, id.parse(req.params.id)));
    }),
  );

  router.get(
    "/tracking/vehicles/:id/history",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const q = z
        .object({
          from: dateOnly.optional(),
          to: dateOnly.optional(),
          limit: z.coerce.number().int().min(1).max(500).optional(),
        })
        .parse(req.query);
      ok(res, await getVehicleLocationHistory(ctx, id.parse(req.params.id), q));
    }),
  );

  // ---- Emergency Control Centre & SOS ----
  router.get(
    "/emergency/dashboard",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const q = z
        .object({
          preset: z
            .enum([
              "today",
              "yesterday",
              "last7",
              "thisMonth",
              "lastMonth",
              "custom",
            ])
            .default("thisMonth"),
          from: dateOnly.optional(),
          to: dateOnly.optional(),
        })
        .parse(req.query);
      ok(res, await getEmergencyControlCentreDashboard(ctx, q));
    }),
  );

  router.get(
    "/emergency/escalation",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      ok(res, await getEscalationSettings(ctx));
    }),
  );

  router.patch(
    "/emergency/escalation",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const input = escalationConfigSchema.parse(req.body);
      ok(res, await updateEscalationSettings(ctx, input));
    }),
  );

  router.post(
    "/emergency/escalation/run",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      requireOwnerPermission(ctx, "emergency:manage");
      if (!ctx.ownerProfileId)
        return fail(400, "PROFILE_REQUIRED", "Owner profile required");
      ok(
        res,
        await runEmergencyEscalationSweep(config, String(ctx.ownerProfileId)),
      );
    }),
  );

  router.get(
    "/emergency/reports",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const q = emergencyReportQuerySchema.parse(req.query);
      ok(res, await getPhase3EmergencyReport(ctx, q));
    }),
  );

  router.get(
    "/emergency/reports/export",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const q = emergencyReportQuerySchema
        .extend({ format: z.enum(["xlsx", "csv", "pdf"]).default("xlsx") })
        .parse(req.query);
      const { filename, contentType, buffer } =
        await exportPhase3EmergencyReportBuffer(ctx, q);
      res.type(contentType).attachment(filename).send(buffer);
    }),
  );

  router.get(
    "/emergency/incidents",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const q = z
        .object({
          status: z.string().optional(),
          severity: z.string().optional(),
          vehicleId: id.optional(),
          from: dateOnly.optional(),
          to: dateOnly.optional(),
        })
        .parse(req.query);
      ok(res, await listEmergencyIncidents(ctx, q));
    }),
  );

  router.post(
    "/emergency/incidents",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const input = createSosIncidentSchema.parse(req.body);
      ok(
        res,
        await createEmergencyIncident(
          ctx,
          input,
          { role: "vehicle_owner", id: ctx.userId },
          req.requestId,
        ),
        undefined,
        201,
      );
    }),
  );

  router.get(
    "/emergency/incidents/:id",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      ok(res, await getEmergencyIncidentDetail(ctx, id.parse(req.params.id)));
    }),
  );

  router.patch(
    "/emergency/incidents/:id/status",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const input = updateIncidentStatusSchema.parse(req.body);
      ok(
        res,
        await transitionIncidentStatus(
          ctx,
          id.parse(req.params.id),
          input,
          { role: "vehicle_owner", id: ctx.userId },
          req.requestId,
        ),
      );
    }),
  );

  // ---- Breakdowns ----
  router.get(
    "/breakdowns",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const vid = req.query.vehicleId
        ? id.parse(req.query.vehicleId)
        : undefined;
      ok(res, await listBreakdowns(ctx, vid));
    }),
  );

  router.post(
    "/breakdowns",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const input = createBreakdownSchema.parse(req.body);
      ok(res, await createBreakdown(ctx, input, req.requestId), undefined, 201);
    }),
  );

  router.patch(
    "/breakdowns/:id",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const input = updateBreakdownSchema.parse(req.body);
      ok(res, await updateBreakdown(ctx, id.parse(req.params.id), input));
    }),
  );

  // ---- Service Provider Directory & Roadside Assistance ----
  router.get(
    "/service-providers",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const q = z
        .object({
          category: z.string().optional(),
          city: z.string().optional(),
        })
        .parse(req.query);
      ok(res, await listServiceProviders(ctx, q));
    }),
  );

  router.get(
    "/service-providers/nearby",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const q = z
        .object({
          lat: z.coerce.number().min(-90).max(90),
          lng: z.coerce.number().min(-180).max(180),
          maxKm: z.coerce.number().positive().default(100),
          category: z.string().optional(),
        })
        .parse(req.query);
      ok(res, await listServiceProviders(ctx, q));
    }),
  );

  router.post(
    "/service-providers",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const input = createServiceProviderSchema.parse(req.body);
      ok(res, await createServiceProvider(ctx, input, false), undefined, 201);
    }),
  );

  router.get(
    "/assistance/mechanics",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      ok(res, await listMechanicAssistance(ctx));
    }),
  );

  router.post(
    "/assistance/mechanics",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const input = createMechanicAssistanceSchema.parse(req.body);
      ok(res, await createMechanicAssistance(ctx, input), undefined, 201);
    }),
  );

  router.patch(
    "/assistance/mechanics/:id",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const input = updateMechanicAssistanceSchema.parse(req.body);
      ok(
        res,
        await updateMechanicAssistance(ctx, id.parse(req.params.id), input),
      );
    }),
  );

  router.get(
    "/assistance/towing",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      ok(res, await listTowingRequests(ctx));
    }),
  );

  router.post(
    "/assistance/towing",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const input = createTowingRequestSchema.parse(req.body);
      ok(res, await createTowingRequest(ctx, input), undefined, 201);
    }),
  );

  router.patch(
    "/assistance/towing/:id",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const input = updateTowingRequestSchema.parse(req.body);
      ok(res, await updateTowingRequest(ctx, id.parse(req.params.id), input));
    }),
  );

  // ---- Replacement Vehicles ----
  router.get(
    "/replacements",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      ok(res, await listReplacements(ctx));
    }),
  );

  router.post(
    "/replacements",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const input = createReplacementRequestSchema.parse(req.body);
      ok(res, await createReplacementRequest(ctx, input), undefined, 201);
    }),
  );

  router.get(
    "/replacements/:id/candidates",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      ok(res, await findReplacementCandidates(ctx, id.parse(req.params.id)));
    }),
  );

  router.post(
    "/replacements/:id/approve",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const input = approveReplacementSchema.parse(req.body);
      ok(
        res,
        await approveReplacementVehicle(ctx, id.parse(req.params.id), {
          ...input,
          operatorApproved: false,
        }),
      );
    }),
  );

  // ---- Accidents & Insurance Claims ----
  router.get(
    "/accidents",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const vid = req.query.vehicleId
        ? id.parse(req.query.vehicleId)
        : undefined;
      ok(res, await listAccidents(ctx, vid));
    }),
  );

  router.post(
    "/accidents",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const input = createAccidentSchema.parse(req.body);
      ok(
        res,
        await createAccidentRecord(ctx, input, req.requestId),
        undefined,
        201,
      );
    }),
  );

  router.get(
    "/insurance/claims",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const vid = req.query.vehicleId
        ? id.parse(req.query.vehicleId)
        : undefined;
      ok(res, await listInsuranceClaims(ctx, vid));
    }),
  );

  router.post(
    "/insurance/claims",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const input = createInsuranceClaimSchema.parse(req.body);
      ok(
        res,
        await createInsuranceClaim(ctx, input, req.requestId),
        undefined,
        201,
      );
    }),
  );

  router.patch(
    "/insurance/claims/:id",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const input = updateInsuranceClaimSchema.parse(req.body);
      ok(
        res,
        await updateInsuranceClaim(
          ctx,
          id.parse(req.params.id),
          input,
          req.requestId,
        ),
      );
    }),
  );

  // Enable driver portal PIN cleanly from Owner Portal
  router.post(
    "/drivers/:id/portal-access",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const input = z
        .object({ enabled: z.boolean(), pin: z.string().trim().min(4).max(16) })
        .strict()
        .parse(req.body);
      ok(
        res,
        await configureDriverPortalPin(ctx, id.parse(req.params.id), input),
      );
    }),
  );

  return router;
}

export function gpsIngestionRouter(limiter?: Limiter) {
  const router = Router();
  if (limiter) {
    router.use(rateLimit(limiter, "gps-ingest", 120, 60));
  }
  router.post(
    "/ingest",
    asyncRoute(async (req, res) => {
      const input = gpsIngestEventSchema.parse(req.body);
      const deviceSecret = String(req.get("x-device-key") || "");
      ok(
        res,
        await ingestGpsDeviceLocation(input, deviceSecret),
        undefined,
        201,
      );
    }),
  );
  return router;
}

export function driverPortalRouter(config: Config, limiter?: Limiter) {
  const router = Router();

  router.post(
    "/auth/login",
    ...(limiter ? [rateLimit(limiter, "driver-login", 10, 60)] : []),
    asyncRoute(async (req, res) => {
      const input = z
        .object({
          contactOrLicence: z.string().trim().min(3).max(60),
          pin: z.string().trim().min(4).max(16),
        })
        .strict()
        .parse(req.body);
      ok(res, await loginDriverPortal(config, input));
    }),
  );

  router.get(
    "/me",
    asyncRoute(async (req, res) => {
      const dCtx = await authenticateDriverToken(
        config,
        req.get("authorization"),
      );
      ok(res, await getDriverPortalOverview(dCtx));
    }),
  );

  router.post(
    "/shift",
    asyncRoute(async (req, res) => {
      const dCtx = await authenticateDriverToken(
        config,
        req.get("authorization"),
      );
      const input = z
        .object({
          action: z.enum(["start", "end"]),
          tripId: id.nullable().optional(),
        })
        .strict()
        .parse(req.body);
      ok(res, await toggleDriverTripShift(dCtx, input.action, input.tripId));
    }),
  );

  router.post(
    "/location",
    asyncRoute(async (req, res) => {
      const dCtx = await authenticateDriverToken(
        config,
        req.get("authorization"),
      );
      const input = z
        .object({
          latitude: z.coerce.number().min(-90).max(90),
          longitude: z.coerce.number().min(-180).max(180),
          speedKmh: z.coerce.number().min(0).max(300).optional(),
          heading: z.coerce.number().min(0).max(360).optional(),
          accuracyMeters: z.coerce.number().min(0).max(10000).optional(),
        })
        .strict()
        .parse(req.body);
      ok(res, await submitDriverLocationUpdate(dCtx, input), undefined, 201);
    }),
  );

  router.post(
    "/attachments",
    driverUpload.single("file"),
    asyncRoute(async (req, res) => {
      const dCtx = await authenticateDriverToken(
        config,
        req.get("authorization"),
      );
      if (!dCtx.assignedVehicleId) {
        return fail(
          403,
          "NO_ASSIGNED_VEHICLE",
          "Driver must have an assigned vehicle",
        );
      }
      const ownerCtx = await buildOwnerContextByProfileId(dCtx.ownerProfileId);
      ok(
        res,
        await saveOwnerPrivateAttachment(
          config,
          { ...ownerCtx, userId: dCtx.driverId },
          req.file,
          {
            module: "emergency-driver",
            vehicleId: dCtx.assignedVehicleId,
            requestId: req.requestId,
          },
        ),
        undefined,
        201,
      );
    }),
  );

  router.post(
    "/incidents",
    asyncRoute(async (req, res) => {
      const dCtx = await authenticateDriverToken(
        config,
        req.get("authorization"),
      );
      const input = createSosIncidentSchema.parse(req.body);
      if (
        !dCtx.assignedVehicleId ||
        input.vehicleId !== dCtx.assignedVehicleId
      ) {
        return fail(
          403,
          "VEHICLE_FORBIDDEN",
          "Driver can only report incidents for their assigned vehicle",
        );
      }
      const ownerCtx = await buildOwnerContextByProfileId(dCtx.ownerProfileId);
      ok(
        res,
        await createEmergencyIncident(
          ownerCtx,
          { ...input, driverId: dCtx.driverId },
          { role: "driver", id: dCtx.driverId },
          req.requestId,
        ),
        undefined,
        201,
      );
    }),
  );

  router.patch(
    "/incidents/:id/status",
    asyncRoute(async (req, res) => {
      const dCtx = await authenticateDriverToken(
        config,
        req.get("authorization"),
      );
      const incId = id.parse(req.params.id);
      const inc: any = await M.EmergencyIncident.findById(incId).lean();
      if (
        !inc ||
        String(inc.ownerProfileId) !== dCtx.ownerProfileId ||
        !dCtx.assignedVehicleId ||
        String(inc.vehicleId) !== dCtx.assignedVehicleId
      ) {
        return fail(
          403,
          "FORBIDDEN",
          "Incident is not assigned to this driver's vehicle",
        );
      }
      const input = updateIncidentStatusSchema.parse(req.body);
      const ownerCtx = await buildOwnerContextByProfileId(dCtx.ownerProfileId);
      ok(
        res,
        await transitionIncidentStatus(
          ownerCtx,
          incId,
          input,
          { role: "driver", id: dCtx.driverId },
          req.requestId,
        ),
      );
    }),
  );

  return router;
}
