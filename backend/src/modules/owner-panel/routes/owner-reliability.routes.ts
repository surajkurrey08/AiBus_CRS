import { Router } from "express";
import { z } from "zod";
import mongoose from "mongoose";
import * as M from "../../../models/index.js";
import { asyncRoute, fail, ok } from "../../../utils/core.js";
import { id } from "../../../validators/common.schemas.js";
import {
  requireOwnerPermission,
  resolveOwnerContext,
} from "../middleware/owner-context.middleware.js";
import { buildOwnerContextByProfileId } from "../services/owner-admin.service.js";
import {
  replacementLifecycle,
  safetyClearanceLifecycle,
} from "../services/owner-emergency-lifecycle.service.js";

const transferInput = z
  .object({
    action: z.enum([
      "allocate",
      "start",
      "record",
      "alternative",
      "alternative-complete",
      "complete",
      "journey",
      "arrived",
      "cancel",
      "fail",
      "reject",
      "release",
    ]),
    idempotencyKey: z.string().min(8).max(120),
    notes: z.string().trim().min(4).max(500),
    passengers: z
      .array(
        z
          .object({
            bookingId: id,
            passengerIndex: z.number().int().min(0).max(149),
            seat: z.string().regex(/^\d{1,3}$/),
          })
          .strict(),
      )
      .min(1)
      .max(150)
      .optional(),
    allocationIds: z.array(id).min(1).max(150).optional(),
  })
  .strict()
  .superRefine((v, c) => {
    if (
      (v.action === "allocate" && !v.passengers?.length) ||
      (["record", "alternative-complete"].includes(v.action) && !v.allocationIds?.length) ||
      (v.action === "alternative" && !v.allocationIds?.length && !v.passengers?.length)
    )
      c.addIssue({
        code: "custom",
        message: "Select passengers for this action",
      });
  });
const safetyInput = z
  .object({
    status: z.enum([
      "Inspection Pending",
      "Inspection In Progress",
      "Repairs Required",
      "Reinspection Required",
      "Awaiting Approval",
      "Cleared for Service",
      "Clearance Rejected",
    ]),
    idempotencyKey: z.string().min(8).max(120),
    notes: z.string().trim().min(4).max(500),
    inspectionId: id.optional(),
    repairId: id.optional(),
    documents: z.array(id).max(10).optional(),
    findings: z.string().trim().min(4).max(1000).optional(),
  })
  .strict();

export function ownerReliabilityRouter(mode: "owner" | "operator" | "admin") {
  const router = Router();
  router.get(
    "/workflows/health",
    asyncRoute(async (req, res) => {
      if (
        mode !== "admin" ||
        !req.auth.permissions.includes("platform:operators:read")
      )
        return fail(403, "FORBIDDEN", "Platform monitoring authority required");
      const hello = await mongoose.connection.db!.admin().command({ hello: 1 });
      const reservations = await M.EmergencyReservation.collection.indexes();
      const allocations =
        await M.EmergencyPassengerAllocation.collection.indexes();
      const indexesReady =
        reservations.some((i: any) => i.unique && i.key.activeVehicleId) &&
        reservations.some((i: any) => i.unique && i.key.activeDriverId) &&
        allocations.some((i: any) => i.unique && i.key.passengerKey);
      const jobs = await M.OperationalJob.find({
        key: {
          $in: [
            "owner-emergency-recovery",
            "owner-reservation-reconciliation",
            "owner-notification-outbox",
            "owner-emergency-escalation",
          ],
        },
      })
        .select("key state nextRunAt lastSuccessAt failures")
        .lean();
      ok(res, {
        transactionCapable: !!(hello.setName || hello.msg === "isdbgrid"),
        indexesReady,
        jobs,
        manualOperations: await M.EmergencyOperation.countDocuments({
          state: "Manual Intervention",
        }),
        failedDeliveries: await M.EmergencyNotificationDelivery.countDocuments({
          status: "Permanently Failed",
        }),
        expiredActiveReservations: await M.EmergencyReservation.countDocuments({
          activeVehicleId: { $exists: true },
          expiresAt: { $lt: new Date() },
        }),
      });
    }),
  );
  async function context(req: any, resource?: any) {
    if (mode === "owner") return resolveOwnerContext(req);
    if (mode === "admin") {
      if (!req.auth.permissions.includes("platform:operators:read"))
        return fail(403, "FORBIDDEN", "Platform access required");
      if (req.method !== "GET" && !req.path.includes("/clearances/") && !req.path.endsWith("/ack") && !req.auth.permissions.includes("platform:operators:write")) return fail(403, "FORBIDDEN", "Platform workflow write authority required");
    } else if (
      !req.auth.operatorId ||
      req.auth.agentId ||
      !req.auth.permissions.includes("fleet:write")
    )
      return fail(403, "FORBIDDEN", "Operator fleet authority required");
    let ownerId = resource?.ownerProfileId || req.query.ownerProfileId;
    if (!ownerId) return fail(400, "OWNER_REQUIRED", "Select an owner profile");
    if (mode === "operator") {
      const incident = await M.EmergencyIncident.exists({
        _id: resource?.incidentId,
        ownerProfileId: ownerId,
        operatorId: req.auth.operatorId,
      });
      if (!incident)
        return fail(404, "NOT_FOUND", "Incident not found for this operator");
    }
    const ctx = await buildOwnerContextByProfileId(String(ownerId));
    return {
      ...ctx,
      userId: req.auth.userId,
      user: { ...req.auth, role: req.auth.role },
      permissions: new Set([
        ...ctx.permissions,
        "emergency:view",
        "replacements:manage",
        "inspections:manage",
      ]),
    };
  }
  router.get(
    "/workflows",
    asyncRoute(async (req, res) => {
      let filter: any;
      if (mode === "owner") {
        const ctx = await context(req);
        requireOwnerPermission(ctx, "emergency:view");
        filter = { ownerProfileId: ctx.ownerProfileId };
      } else if (mode === "operator") {
        if (
          !req.auth.operatorId ||
          req.auth.agentId ||
          !req.auth.permissions.includes("read")
        )
          return fail(403, "FORBIDDEN", "Operator staff required");
        filter = {
          incidentId: {
            $in: await M.EmergencyIncident.find({
              operatorId: req.auth.operatorId,
            }).distinct("_id"),
          },
        };
      } else {
        if (!req.auth.permissions.includes("platform:operators:read"))
          return fail(403, "FORBIDDEN", "Platform access required");
        filter = req.query.ownerProfileId
          ? { ownerProfileId: id.parse(req.query.ownerProfileId) }
          : {};
      }
      const [reservations, allocations, clearances, operations, notifications] =
        await Promise.all([
          M.EmergencyReservation.find(filter)
            .sort({ createdAt: -1 })
            .limit(200)
            .lean(),
          M.EmergencyPassengerAllocation.find(filter)
            .sort({ createdAt: -1 })
            .limit(500)
            .lean(),
          M.AccidentSafetyClearance.find(filter)
            .sort({ createdAt: -1 })
            .limit(200)
            .lean(),
          mode === "operator"
            ? []
            : M.EmergencyOperation.find(filter)
                .select("-payload -result -leaseToken")
                .sort({ createdAt: -1 })
                .limit(200)
                .lean(),
          M.EmergencyNotificationDelivery.find({
            ...filter,
            recipientRole: mode === "owner" ? "owner" : mode,
          })
            .select("-leaseToken")
            .sort({ createdAt: -1 })
            .limit(200)
            .lean(),
        ]);
      const tripIds = [
        ...new Set(
          reservations
            .map((r: any) => String(r.tripId))
            .filter((v) => v !== "undefined"),
        ),
      ];
      const vehicleIds = clearances.map((c: any) => c.vehicleId);
      const evidenceFilter = {
        vehicleId: { $in: mode === "operator" ? [] : vehicleIds },
        ...(mode === "owner" ? { ownerProfileId: filter.ownerProfileId } : {}),
      };
      const inspections = await M.VehicleSafetyInspection.find(evidenceFilter)
        .select(
          "ownerProfileId vehicleId inspectionDateIst inspectorName overallResult",
        )
        .lean();
      const repairs = await M.VehicleMaintenanceRecord.find(evidenceFilter)
        .select("ownerProfileId vehicleId category serviceDate status")
        .lean();
      const documents = await M.OwnerPrivateAttachment.find(evidenceFilter)
        .select("ownerProfileId vehicleId originalName")
        .lean();
      const bookings: any[] = await M.Booking.find({
        tripId: { $in: tripIds },
        status: "Confirmed",
      })
        .select("tripId passengers.seat pnr reference")
        .lean();
      ok(res, {
        reservations,
        allocations,
        clearances,
        operations,
        notifications,
        inspections,
        repairs,
        documents,
        passengers: bookings.flatMap((b) =>
          b.passengers.map((p: any, passengerIndex: number) => ({
            bookingId: String(b._id),
            tripId: String(b.tripId),
            passengerIndex,
            seat: p.seat,
            reference: b.pnr || b.reference,
          })),
        ),
      });
    }),
  );
  router.post(
    "/workflows/replacements/:id",
    asyncRoute(async (req, res) => {
      const resource: any = await M.ReplacementVehicleRequest.findById(
        id.parse(req.params.id),
      ).lean();
      if (!resource) return fail(404, "NOT_FOUND", "Replacement not found");
      const ctx = await context(req, resource);
      ok(
        res,
        await replacementLifecycle(
          ctx,
          String(resource._id),
          transferInput.parse(req.body),
        ),
      );
    }),
  );
  router.post(
    "/workflows/clearances/:id",
    asyncRoute(async (req, res) => {
      const resource: any = await M.AccidentSafetyClearance.findById(
        id.parse(req.params.id),
      ).lean();
      if (!resource) return fail(404, "NOT_FOUND", "Clearance not found");
      const ctx = await context(req, resource);
      if (mode === "operator")
        return fail(
          403,
          "FORBIDDEN",
          "Owner inspection staff or platform safety authority required",
        );
      if (
        mode === "admin" &&
        !req.auth.permissions.includes("platform:verification:write")
      )
        return fail(
          403,
          "APPROVER_REQUIRED",
          "Platform verification authority required",
        );
      ok(
        res,
        await safetyClearanceLifecycle(
          ctx,
          String(resource._id),
          safetyInput.parse(req.body),
        ),
      );
    }),
  );
  router.post(
    "/workflows/operations/:id/retry",
    asyncRoute(async (req, res) => {
      if (mode === "operator")
        return fail(403, "FORBIDDEN", "Owner management required");
      const operation: any = await M.EmergencyOperation.findById(
        id.parse(req.params.id),
      ).lean();
      if (!operation) return fail(404, "NOT_FOUND", "Operation not found");
      const ctx = await context(req, operation);
      requireOwnerPermission(ctx, "emergency:manage");
      if (String(ctx.ownerProfileId) !== String(operation.ownerProfileId))
        return fail(404, "NOT_FOUND", "Operation not found");
      if (
        (operation.leaseUntil && new Date(operation.leaseUntil) > new Date()) ||
        operation.state === "Completed"
      )
        return fail(
          409,
          "OPERATION_ACTIVE",
          "Operation is active or completed",
        );
      if (
        ["reservationReview", "legacyReservationReview"].includes(
          operation.kind,
        )
      )
        return fail(
          409,
          "PHYSICAL_REVIEW_REQUIRED",
          "Use the reservation workflow to confirm actual arrival; this review cannot be automatically retried",
        );
      await M.EmergencyOperation.updateOne(
        { _id: operation._id, state: operation.state },
        {
          $set: {
            state: "Retry Scheduled",
            nextAttemptAt: new Date(),
            attempts: 0,
          },
          $unset: { leaseUntil: 1, leaseToken: 1 },
          $push: {
            history: {
              at: new Date(),
              actorId: ctx.userId,
              state: "Retry Scheduled",
            },
          },
        },
      );
      ok(res, { queued: true });
    }),
  );
  router.post(
    "/workflows/notifications/:id/:action",
    asyncRoute(async (req, res) => {
      const delivery: any = await M.EmergencyNotificationDelivery.findById(
        id.parse(req.params.id),
      ).lean();
      if (!delivery) return fail(404, "NOT_FOUND", "Delivery not found");
      const ctx = await context(req, delivery);
      if (
        (mode === "owner" &&
          String(ctx.ownerProfileId) !== String(delivery.ownerProfileId)) ||
        delivery.recipientRole !== mode
      )
        return fail(404, "NOT_FOUND", "Delivery not found");
      const action = z.enum(["ack", "retry"]).parse(req.params.action);
      if (action === "ack") {
        if (
          delivery.channel !== "inApp" ||
          !["Sent", "Delivered"].includes(delivery.status)
        )
          return fail(
            409,
            "INVALID_DELIVERY",
            "Only persisted in-app delivery may be acknowledged",
          );
        await M.EmergencyNotificationDelivery.updateOne(
          { _id: delivery._id },
          { $set: { status: "Delivered", deliveredAt: new Date() } },
        );
      } else {
        requireOwnerPermission(ctx, "emergency:manage");
        const body = z
          .object({
            reason: z.string().min(4).max(300),
            providerConfirmedNotSent: z.boolean().default(false),
          })
          .strict()
          .parse(req.body);
        if (
          ![
            "Failed",
            "Retry Scheduled",
            "Skipped",
            "Permanently Failed",
          ].includes(delivery.status)
        )
          return fail(409, "INVALID_DELIVERY", "Delivery cannot be retried");
        if (
          delivery.failureReason?.includes("uncertain") &&
          (mode !== "admin" || !body.providerConfirmedNotSent)
        )
          return fail(
            409,
            "RECONCILIATION_REQUIRED",
            "Admin must verify the provider did not send this notification",
          );
        await M.EmergencyNotificationDelivery.updateOne(
          { _id: delivery._id, status: delivery.status },
          {
            $set: { status: "Queued", attempts: 0, nextAttemptAt: new Date() },
            $push: {
              history: {
                at: new Date(),
                actorId: ctx.userId,
                status: "Queued",
                reason: body.reason,
              },
            },
          },
        );
      }
      ok(res, { updated: true });
    }),
  );
  return router;
}
