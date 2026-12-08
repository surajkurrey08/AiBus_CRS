import mongoose from "mongoose";
import * as M from "../../../models/index.js";
import { fail } from "../../../utils/core.js";
import {
  requireOwnerPermission,
  type AuthorizedOwnerContext,
} from "../middleware/owner-context.middleware.js";
import {
  durableEmergency,
  atomicEmergency,
  emergencyCheckpoint,
} from "./owner-workflow.service.js";
import { queueEmergencyNotification } from "./owner-notification-outbox.service.js";
import { computeDocumentStatus } from "./owner-compliance.service.js";
import { evaluateVehicleReadinessAndUpdateStatus } from "./owner-emergency-core.service.js";

const idOf = (d: any) => ({ ...d.toObject(), id: String(d._id) });
export async function reserveEmergencyVehicle(
  ctx: AuthorizedOwnerContext,
  req: any,
  capacity: number,
) {
  const existing: any = await M.EmergencyReservation.findOne({
    replacementRequestId: req._id,
    activeVehicleId: req.replacementVehicleId,
  });
  if (
    existing &&
    String(existing.driverId || "") === String(req.assignedDriverId || "")
  )
    return existing;
  const boarding = await M.EmergencyPassengerAllocation.exists({
    replacementRequestId: req._id,
    status: { $in: ["Transferring", "Transferred", "Journey Resumed"] },
  });
  if (boarding)
    return fail(
      409,
      "PASSENGERS_ON_BOARD",
      "Cannot change a replacement carrying passengers",
    );
  await M.EmergencyReservation.updateMany(
    { replacementRequestId: req._id, activeVehicleId: { $exists: true } },
    {
      $set: {
        status: "Released",
        releaseReason: "Vehicle changed",
        releasedAt: new Date(),
      },
      $unset: { activeVehicleId: 1, activeDriverId: 1 },
    },
  );
  // Writes the same vehicle document as scheduling; concurrent fleet changes conflict.
  const model = (await M.Car.exists({ _id: req.replacementVehicleId }))
    ? M.Car
    : M.Bus;
  const vehicle: any = await model.findById(req.replacementVehicleId).lean();
  if (!vehicle || !["Active", "Available"].includes(vehicle.status))
    return fail(
      409,
      "VEHICLE_UNAVAILABLE",
      "Replacement vehicle is unavailable",
    );
  await model.updateOne(
    { _id: vehicle._id },
    { $inc: { schedulingRevision: 1 } },
  );
  if (req.assignedDriverId) {
    const driver: any = await M.OwnerDriverProfile.findOne({
      _id: req.assignedDriverId,
      ownerProfileId: ctx.ownerProfileId,
      employmentStatus: "Active",
      availabilityStatus: { $in: ["Available", "Assigned"] },
    });
    if (
      !driver ||
      !driver.licenceExpiryDate ||
      driver.licenceExpiryDate <
        new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(
          new Date(),
        )
    )
      return fail(
        409,
        "DRIVER_UNAVAILABLE",
        "Driver availability and valid licence are required",
      );
    driver.assignmentRevision = (driver.assignmentRevision || 0) + 1;
    await driver.save();
    if (
      await M.Trip.exists({
        crewIds: driver.crewMemberId || driver._id,
        status: { $in: ["Scheduled", "Boarding", "On Road"] },
        departureAt: { $lt: req.reservationEndsAt },
        arrivalAt: { $gt: req.reservationStartsAt },
      })
    )
      return fail(409, "DRIVER_UNAVAILABLE", "Driver has an overlapping trip");
  }
  const startsAt = req.reservationStartsAt || new Date(),
    expiresAt = req.reservationEndsAt || new Date(Date.now() + 60 * 60000);
  const reservations = await M.EmergencyReservation.create({
    ownerProfileId: ctx.ownerProfileId,
    incidentId: req.incidentId,
    replacementRequestId: req._id,
    vehicleId: req.replacementVehicleId,
    activeVehicleId: req.replacementVehicleId,
    driverId: req.assignedDriverId,
    activeDriverId: req.assignedDriverId || undefined,
    capacity,
    startsAt,
    expiresAt,
    status: req.approvalStatus === "Approved" ? "Confirmed" : "Reserved",
    tripId: req.originalTripId || undefined,
    history: [{ at: startsAt, actorId: ctx.userId, status: "Reserved" }],
  });
  emergencyCheckpoint("reservationWritten", "approveReplacementVehicle");
  return reservations;
}

export async function ensureSafetyHold(
  inc: any,
  actorId: string,
  accidentId?: string,
) {
  let hold: any = await M.AccidentSafetyClearance.findOne({
    incidentId: inc._id,
  });
  if (hold) {
    if (accidentId) {
      hold.accidentId = accidentId;
      await hold.save();
    }
    return hold;
  }
  const inspection: any = await M.VehicleSafetyInspection.create({
    ownerProfileId: inc.ownerProfileId,
    vehicleId: inc.vehicleId,
    inspectionDateIst: new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
    }).format(new Date()),
    checklistResults: [
      {
        category: "Emergency safety hold",
        result: "Failed",
        remarks: inc.description,
      },
    ],
    overallResult: "Failed",
    severity: "Critical",
    dispatchBlocked: true,
    approvalStatus: "Dispatch Restricted",
    notes: `Incident ${inc._id}: formal safety clearance required`,
  });
  hold = await M.AccidentSafetyClearance.create({
    ownerProfileId: inc.ownerProfileId,
    vehicleId: inc.vehicleId,
    incidentId: inc._id,
    accidentId,
    holdInspectionId: inspection._id,
    reason: inc.description,
    history: [{ status: "Safety Hold", at: new Date(), actorId }],
  });
  return hold;
}

export async function releaseEmergencyReservation(
  ctx: AuthorizedOwnerContext,
  reservation: any,
  status: string,
  reason: string,
  allowTransportEnd = false,
) {
  const transporting = await M.EmergencyPassengerAllocation.exists({
    reservationId: reservation._id,
    status: { $in: ["Transferring", "Transferred", "Journey Resumed"] },
  });
  if (transporting && !allowTransportEnd)
    return fail(
      409,
      "PASSENGERS_ON_BOARD",
      "Confirm arrival before releasing a vehicle carrying passengers",
    );
  if (["Released", "Expired", "Cancelled"].includes(reservation.status))
    return reservation;
  if (
    reservation.status === "Converted to Trip Assignment" &&
    !allowTransportEnd
  )
    return fail(
      409,
      "ACTIVE_REPLACEMENT_TRIP",
      "Replacement journey is still active",
    );
  reservation.status = status;
  reservation.releaseReason = reason;
  reservation.releasedAt = new Date();
  reservation.activeVehicleId = undefined;
  reservation.activeDriverId = undefined;
  reservation.history.push({
    at: new Date(),
    actorId: ctx.userId,
    status,
    reason,
  });
  await reservation.save();
  await M.EmergencyOperation.updateMany(
    {
      ownerProfileId: reservation.ownerProfileId,
      kind: "reservationReview",
      key: String(reservation._id),
      state: "Manual Intervention",
    },
    {
      $set: {
        state: "Completed",
        checkpoint: "Coordinator confirmed release",
        result: { releasedAt: reservation.releasedAt },
      },
    },
  );
  return reservation;
}

export async function replacementLifecycle(
  ctx: AuthorizedOwnerContext,
  requestId: string,
  input: any,
) {
  requireOwnerPermission(ctx, "replacements:manage");
  return durableEmergency(
    ctx,
    "replacementLifecycle",
    [requestId, input],
    input.idempotencyKey,
    async () => {
      const req: any = await M.ReplacementVehicleRequest.findOne({
        _id: requestId,
        ownerProfileId: ctx.ownerProfileId,
      });
      if (!req) return fail(404, "NOT_FOUND", "Replacement not found");
      const inc: any = await M.EmergencyIncident.findById(req.incidentId);
      if (!inc) return fail(404, "NOT_FOUND", "Incident not found");
      const res: any = await M.EmergencyReservation.findOne({
        replacementRequestId: req._id,
        activeVehicleId: { $exists: true },
      });
      const allocations: any[] = await M.EmergencyPassengerAllocation.find({
        replacementRequestId: req._id,
        status: { $ne: "Cancelled" },
      });
      if (["alternative", "alternative-complete"].includes(input.action)) {
        if (input.action === "alternative") {
          const targets: any[] = [...(input.passengers || [])];
          for (const allocationId of input.allocationIds || []) {
            const allocation: any = await M.EmergencyPassengerAllocation.findOne({ _id: allocationId, incidentId: inc._id, replacementRequestId: req._id });
            if (!allocation) return fail(404, "PASSENGER_NOT_FOUND", "Passenger outcome is not authorized for this request");
            targets.push({ bookingId: allocation.bookingId, passengerIndex: allocation.passengerIndex });
          }
          for (const target of targets) {
            const booking: any = await M.Booking.findOne({ _id: target.bookingId, tripId: req.originalTripId, status: "Confirmed" });
            if (!booking?.passengers[target.passengerIndex]) return fail(404, "PASSENGER_NOT_FOUND", "Original passenger not found");
            const passengerKey = `${booking._id}:${target.passengerIndex}`;
            const previous: any = await M.EmergencyPassengerAllocation.findOne({ incidentId: inc._id, passengerKey });
            if (previous && !["Allocated", "Transferring", "Cancelled", "Alternative Arrangement"].includes(previous.status)) return fail(409, "PASSENGER_ALREADY_TRANSFERRED", "Cannot change the outcome of a boarded passenger");
            await M.EmergencyPassengerAllocation.updateOne({ incidentId: inc._id, passengerKey }, { $set: { ownerProfileId: ctx.ownerProfileId, tripId: req.originalTripId, bookingId: booking._id, passengerIndex: target.passengerIndex, replacementRequestId: req._id, status: "Alternative Arrangement", seat: "Alternative", reservationId: null, vehicleId: null }, $unset: { activeSeatKey: 1 }, $push: { history: { status: "Alternative Arrangement", actorId: ctx.userId, at: new Date(), notes: input.notes } } }, { upsert: true });
          }
        } else for (const allocationId of input.allocationIds || []) {
          const changed = await M.EmergencyPassengerAllocation.updateOne({ _id: allocationId, incidentId: inc._id, replacementRequestId: req._id, status: "Alternative Arrangement" }, { $set: { status: "Alternative Completed" }, $push: { history: { status: "Alternative Completed", actorId: ctx.userId, at: new Date(), notes: input.notes } } });
          if (!changed.modifiedCount) return fail(409, "INVALID_PASSENGER_STATE", "Alternative must be awaiting arrangement before confirmation");
        }
      } else if (["cancel", "fail", "reject", "release"].includes(input.action)) {
        if (res)
          await releaseEmergencyReservation(
            ctx,
            res,
            input.action === "cancel" ? "Cancelled" : "Released",
            input.notes || input.action,
          );
        await M.EmergencyPassengerAllocation.updateMany(
          { replacementRequestId: req._id, status: "Allocated" },
          {
            $set: { status: "Cancelled" },
            $unset: { activeSeatKey: 1 },
            $push: {
              history: {
                at: new Date(),
                action: input.action,
                actorId: ctx.userId,
              },
            },
          },
        );
        req.transferStatus = "Cancelled";
        if (input.action === "reject") req.approvalStatus = "Rejected";
      } else {
        if (
          !res ||
          (["allocate", "start"].includes(input.action) && new Date(res.expiresAt) <= new Date() &&
            res.status !== "Converted to Trip Assignment")
        )
          return fail(
            409,
            "RESERVATION_EXPIRED",
            "Reserve an available replacement vehicle again",
          );
        if (req.approvalStatus !== "Approved")
          return fail(
            409,
            "APPROVAL_REQUIRED",
            "Owner and operator approvals are required",
          );
        if (input.action === "allocate") {
          if (!["Reserved", "Requested"].includes(req.transferStatus))
            return fail(
              409,
              "INVALID_TRANSITION",
              "Allocation is closed for this replacement",
            );
          for (const passenger of input.passengers || []) {
            const booking: any = await M.Booking.findOne({
              _id: passenger.bookingId,
              tripId: req.originalTripId,
              status: "Confirmed",
            }).lean();
            if (!booking || !booking.passengers[passenger.passengerIndex])
              return fail(
                400,
                "PASSENGER_NOT_FOUND",
                "Passenger is not on the original confirmed booking",
              );
            const seatNumber = Number(passenger.seat);
            if (
              !Number.isInteger(seatNumber) ||
              seatNumber < 1 ||
              seatNumber > res.capacity
            )
              return fail(
                409,
                "SEAT_CAPACITY",
                "Replacement seat is outside reserved capacity",
              );
            const passengerKey = `${booking._id}:${passenger.passengerIndex}`;
            const previous: any = await M.EmergencyPassengerAllocation.findOne({
              incidentId: inc._id,
              passengerKey,
            });
            if (
              previous &&
              !["Cancelled", "Alternative Arrangement"].includes(
                previous.status,
              )
            )
              return fail(
                409,
                "PASSENGER_ALREADY_ALLOCATED",
                "Passenger already has an allocation or transfer",
              );
            await M.EmergencyPassengerAllocation.findOneAndUpdate(
              { incidentId: inc._id, passengerKey },
              {
                $set: {
                  ownerProfileId: ctx.ownerProfileId,
                  tripId: req.originalTripId,
                  bookingId: booking._id,
                  passengerIndex: passenger.passengerIndex,
                  replacementRequestId: req._id,
                  reservationId: res._id,
                  vehicleId: res.vehicleId,
                  seat: passenger.seat,
                  activeSeatKey: passenger.seat,
                  status: "Allocated",
                },
                $push: {
                  history: {
                    at: new Date(),
                    status: "Allocated",
                    actorId: ctx.userId,
                  },
                },
              },
              { upsert: true },
            );
          }
          const count = await M.EmergencyPassengerAllocation.countDocuments({
            reservationId: res._id,
            status: { $ne: "Cancelled" },
          });
          if (!count || count > res.capacity)
            return fail(
              409,
              "CAPACITY_EXCEEDED",
              "Allocation exceeds reserved capacity",
            );
          res.status = "Confirmed";
          await res.save();
        } else if (input.action === "start") {
          if (req.transferStatus !== "Reserved" || !allocations.length)
            return fail(
              409,
              "INVALID_TRANSITION",
              "Confirm passenger allocation before transfer",
            );
          req.transferStatus = "Transfer In Progress";
          await M.EmergencyPassengerAllocation.updateMany(
            { replacementRequestId: req._id, status: "Allocated" },
            {
              $set: { status: "Transferring" },
              $push: {
                history: {
                  at: new Date(),
                  status: "Transferring",
                  actorId: ctx.userId,
                },
              },
            },
          );
        } else if (input.action === "record") {
          if (req.transferStatus !== "Transfer In Progress")
            return fail(
              409,
              "INVALID_TRANSITION",
              "Start the passenger transfer first",
            );
          for (const allocationId of input.allocationIds || []) {
            const changed = await M.EmergencyPassengerAllocation.updateOne(
              {
                _id: allocationId,
                replacementRequestId: req._id,
                status: "Transferring",
              },
              {
                $set: { status: "Transferred", transferredAt: new Date() },
                $push: {
                  history: {
                    at: new Date(),
                    status: "Transferred",
                    actorId: ctx.userId,
                  },
                },
              },
            );
            if (!changed.modifiedCount)
              return fail(
                409,
                "PASSENGER_ALREADY_TRANSFERRED",
                "Passenger was already transferred or is not allocated here",
              );
          }
        } else if (input.action === "alternative") {
          for (const allocationId of input.allocationIds || []) {
            const changed = await M.EmergencyPassengerAllocation.updateOne(
              {
                _id: allocationId,
                replacementRequestId: req._id,
                status: { $in: ["Allocated", "Transferring"] },
              },
              {
                $set: { status: "Alternative Arrangement" },
                $unset: { activeSeatKey: 1 },
                $push: {
                  history: {
                    at: new Date(),
                    status: "Alternative Arrangement",
                    notes: input.notes,
                    actorId: ctx.userId,
                  },
                },
              },
            );
            if (!changed.modifiedCount)
              return fail(
                409,
                "INVALID_PASSENGER_STATE",
                "Passenger cannot be reassigned after boarding",
              );
          }
        } else if (input.action === "complete") {
          if (
            req.transferStatus !== "Transfer In Progress" ||
            !allocations.length ||
            allocations.some(
              (a) =>
                !["Transferred", "Alternative Arrangement", "Alternative Completed"].includes(a.status),
            )
          )
            return fail(
              409,
              "TRANSFER_INCOMPLETE",
              "Record every passenger as transferred or requiring alternative arrangements",
            );
          req.transferStatus = "Transferred";
        } else if (input.action === "journey") {
          if (req.transferStatus !== "Transferred")
            return fail(
              409,
              "INVALID_TRANSITION",
              "Complete transfer before journey continuation",
            );
          req.transferStatus = "Journey Resumed";
          res.status = "Converted to Trip Assignment";
          await res.save();
          await M.EmergencyPassengerAllocation.updateMany(
            { replacementRequestId: req._id, status: "Transferred" },
            {
              $set: { status: "Journey Resumed", journeyResumedAt: new Date() },
              $push: {
                history: {
                  at: new Date(),
                  status: "Journey Resumed",
                  actorId: ctx.userId,
                },
              },
            },
          );
        } else if (input.action === "arrived") {
          if (req.transferStatus !== "Journey Resumed")
            return fail(
              409,
              "INVALID_TRANSITION",
              "Journey continuation must be recorded before arrival",
            );
          await releaseEmergencyReservation(
            ctx,
            res,
            "Released",
            input.notes || "Coordinator confirmed safe arrival",
            true,
          );
        }
      }
      await req.save(); // Serializes concurrent allocations and lifecycle mutations.
      await M.EmergencyActivityLog.create({
        ownerProfileId: ctx.ownerProfileId,
        incidentId: inc._id,
        actorRole: "coordinator",
        actorId: ctx.userId,
        action: `replacement.${input.action}`,
        notes: input.notes,
      });
      await M.PassengerTransferRecord.updateMany(
        { replacementRequestId: req._id },
        {
          $set: {
            transferStatus:
              req.transferStatus === "Reserved"
                ? "Replacement Arranged"
                : req.transferStatus === "Cancelled"
                  ? "Alternative Arrangement Required"
                  : req.transferStatus,
          },
        },
      );
      await queueEmergencyNotification(
        inc,
        `transfer:${req._id}:${input.idempotencyKey}`,
        "Passenger transfer update",
        `Replacement ${req._id}: ${input.action}`,
      );
      emergencyCheckpoint("transferWritten", "replacementLifecycle");
      return idOf(req);
    },
  );
}

const clearanceNext: Record<string, string[]> = {
  "Safety Hold": ["Inspection Pending"],
  "Inspection Pending": ["Inspection In Progress"],
  "Inspection In Progress": ["Repairs Required", "Awaiting Approval"],
  "Repairs Required": ["Reinspection Required"],
  "Reinspection Required": ["Inspection In Progress"],
  "Awaiting Approval": ["Cleared for Service", "Clearance Rejected"],
  "Clearance Rejected": ["Inspection Pending"],
  "Cleared for Service": [],
};
export async function safetyClearanceLifecycle(
  ctx: AuthorizedOwnerContext,
  clearanceId: string,
  input: any,
) {
  requireOwnerPermission(ctx, "inspections:manage");
  const decision = ["Cleared for Service", "Clearance Rejected"].includes(
    input.status,
  );
  if (
    decision &&
    ctx.user.role !== "super_admin" &&
    !ctx.user.permissions?.includes("platform:verification:write")
  )
    return fail(
      403,
      "APPROVER_REQUIRED",
      "Platform safety approval authority is required",
    );
  return durableEmergency(
    ctx,
    "safetyClearanceLifecycle",
    [clearanceId, input],
    input.idempotencyKey,
    async () => {
      const doc: any = await M.AccidentSafetyClearance.findOne({
        _id: clearanceId,
        ownerProfileId: ctx.ownerProfileId,
      });
      if (!doc) return fail(404, "NOT_FOUND", "Clearance not found");
      if (!clearanceNext[doc.status]?.includes(input.status))
        return fail(
          409,
          "INVALID_TRANSITION",
          "Invalid safety clearance transition",
        );
      if (input.inspectionId) doc.inspectionId = input.inspectionId;
      if (input.repairId) doc.repairId = input.repairId;
      if (input.documents) doc.documents = input.documents;
      if (input.findings) doc.findings = input.findings;
      if (["Awaiting Approval", "Cleared for Service"].includes(input.status)) {
        const inspection: any = await M.VehicleSafetyInspection.findOne({
          _id: doc.inspectionId,
          ownerProfileId: ctx.ownerProfileId,
          vehicleId: doc.vehicleId,
          overallResult: "Passed",
          dispatchBlocked: false,
          severity: { $nin: ["Critical", "High"] },
          inspectedAt: { $gte: doc.createdAt },
        }).lean();
        if (
          !inspection ||
          !doc.findings ||
          (!inspection.inspectorName && !inspection.inspectorId) ||
          !doc.documents.length
        )
          return fail(
            409,
            "EVIDENCE_REQUIRED",
            "Recent passed inspection, inspector identity, findings and supporting evidence are required",
          );
        const count = await M.OwnerPrivateAttachment.countDocuments({
          _id: { $in: doc.documents },
          ownerProfileId: ctx.ownerProfileId,
          vehicleId: doc.vehicleId,
        });
        if (count !== doc.documents.length)
          return fail(
            404,
            "EVIDENCE_NOT_FOUND",
            "Supporting evidence is not authorized for this vehicle",
          );
        const repair = await M.VehicleMaintenanceRecord.exists({
          _id: doc.repairId,
          ownerProfileId: ctx.ownerProfileId,
          vehicleId: doc.vehicleId,
          status: "Completed",
          updatedAt: { $gte: doc.createdAt },
        });
        if (!repair)
          return fail(
            409,
            "REPAIR_REQUIRED",
            "Completed post-incident maintenance evidence is required",
          );
        const formalHoldIds = await M.AccidentSafetyClearance.find({
          vehicleId: doc.vehicleId,
        }).distinct("holdInspectionId");
        const blocked = await M.VehicleSafetyInspection.exists({
          vehicleId: doc.vehicleId,
          dispatchBlocked: true,
          _id: { $nin: formalHoldIds },
        });
        const maintenance = await M.VehicleMaintenanceRecord.exists({
          vehicleId: doc.vehicleId,
          makesVehicleUnavailable: true,
          status: { $nin: ["Completed", "Cancelled"] },
        });
        const documents: any[] = await M.OwnerVehicleDocument.find({
          ownerProfileId: ctx.ownerProfileId,
          vehicleId: doc.vehicleId,
        }).lean();
        if (
          blocked ||
          maintenance ||
          documents.some(
            (d) =>
              d.requiredForVehicle !== false &&
              !["Valid", "Expiring Soon", "Not Applicable"].includes(
                computeDocumentStatus(d),
              ),
          )
        )
          return fail(
            409,
            "UNRESOLVED_RESTRICTIONS",
            "Critical defects, maintenance or compliance restrictions remain",
          );
        doc.inspectorIdentity =
          inspection.inspectorName || String(inspection.inspectorId);
        doc.inspectedAt = inspection.inspectedAt;
      }
      if (decision) {
        doc.approvalAuthority = ctx.userId;
        doc.approvedAt = new Date();
        doc.decision = input.status;
      }
      if (input.status === "Cleared for Service")
        await M.VehicleSafetyInspection.updateOne(
          { _id: doc.holdInspectionId, dispatchBlocked: true },
          {
            $set: {
              dispatchBlocked: false,
              approvalStatus: "Resolved",
              correctiveAction: `Cleared by ${ctx.userId}: ${input.notes}`,
            },
          },
        );
      doc.status = input.status;
      doc.notes = input.notes;
      doc.history.push({
        at: new Date(),
        actorId: ctx.userId,
        status: input.status,
        notes: input.notes,
        inspectionId: doc.inspectionId,
        repairId: doc.repairId,
      });
      await doc.save();
      await evaluateVehicleReadinessAndUpdateStatus(
        String(doc.vehicleId),
        doc.ownerProfileId,
      );
      const inc: any = await M.EmergencyIncident.findById(
        doc.incidentId,
      ).lean();
      await queueEmergencyNotification(
        inc,
        `clearance:${doc._id}:${input.idempotencyKey}`,
        "Vehicle safety clearance",
        `${doc.status}: ${input.notes}`,
      );
      await M.Audit.create({
        actorId: ctx.userId,
        action: "owner.safety.clearance",
        resource: "AccidentSafetyClearance",
        resourceId: String(doc._id),
        metadata: {
          ownerProfileId: String(ctx.ownerProfileId),
          decision: doc.status,
        },
      });
      return idOf(doc);
    },
  );
}

export async function reconcileEmergencyReservations() {
  const expired: any[] = await M.EmergencyReservation.find({
    activeVehicleId: { $exists: true },
    expiresAt: { $lte: new Date() },
    status: { $in: ["Reserved", "Confirmed"] },
  })
    .limit(100)
    .lean();
  let released = 0,
    manual = 0;
  for (const row of expired)
    await atomicEmergency(async () => {
      const res: any = await M.EmergencyReservation.findOne({
        _id: row._id,
        activeVehicleId: { $exists: true },
      });
      if (!res) return;
      const transporting = await M.EmergencyPassengerAllocation.exists({
        reservationId: res._id,
        status: { $in: ["Transferring", "Transferred", "Journey Resumed"] },
      });
      if (transporting) {
        await M.EmergencyOperation.updateOne(
          {
            ownerProfileId: res.ownerProfileId,
            kind: "reservationReview",
            key: String(res._id),
          },
          {
            $setOnInsert: {
              actorId: "reservation-reconciler",
              payload: [String(res.replacementRequestId)],
              state: "Manual Intervention",
              checkpoint: "Expiry while passengers in transit",
              lastError:
                "Do not release: coordinator must confirm actual arrival",
            },
          },
          { upsert: true },
        );
        manual++;
        return;
      }
      await releaseEmergencyReservation(
        { userId: "reservation-reconciler" } as AuthorizedOwnerContext,
        res,
        "Expired",
        "Reservation expired without boarding",
      );
      await M.EmergencyPassengerAllocation.updateMany(
        { reservationId: res._id, status: "Allocated" },
        { $set: { status: "Cancelled" }, $unset: { activeSeatKey: 1 } },
      );
      await M.ReplacementVehicleRequest.updateOne(
        { _id: res.replacementRequestId },
        { $set: { transferStatus: "Cancelled" } },
      );
      const inc: any = await M.EmergencyIncident.findById(
        res.incidentId,
      ).lean();
      await queueEmergencyNotification(
        inc,
        `reservation-expired:${res._id}`,
        "Replacement reservation expired",
        "Arrange another vehicle or review passenger assistance.",
      );
      released++;
    });
  return { examined: expired.length, released, manual };
}
