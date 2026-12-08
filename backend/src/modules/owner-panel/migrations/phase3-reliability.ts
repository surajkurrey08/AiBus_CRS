import * as M from "../../../models/index.js";
import mongoose from "mongoose";
import { atomicEmergency } from "../services/owner-workflow.service.js";
import { ensureSafetyHold } from "../services/owner-emergency-lifecycle.service.js";

/** Read-only by default. Never infers physical boarding or modifies bookings. */
export async function migratePhase3Reliability(
  apply = false,
  actorId = "migration-review",
) {
  const requests: any[] = await M.ReplacementVehicleRequest.find({
    transferStatus: {
      $in: [
        "Reserved",
        "Transfer In Progress",
        "Transferred",
        "Journey Resumed",
      ],
    },
  }).lean();
  const incidents: any[] = await M.EmergencyIncident.find({
    $or: [{ severity: "Critical" }, { incidentType: "Vehicle Accident" }],
  }).lean();
  const missingReservations: any[] = [];
  for (const request of requests)
    if (
      !(await M.EmergencyReservation.exists({
        replacementRequestId: request._id,
      }))
    )
      missingReservations.push(request);
  const vehicles = new Set<string>(),
    conflicts: string[] = [];
  for (const request of missingReservations) {
    const vehicle = String(request.replacementVehicleId);
    if (vehicle === "null" || vehicles.has(vehicle))
      conflicts.push(String(request._id));
    vehicles.add(vehicle);
  }
  const holds: any[] = [];
  for (const incident of incidents)
    if (!(await M.AccidentSafetyClearance.exists({ incidentId: incident._id })))
      holds.push(incident);
  const report = {
    apply,
    missingReservations: missingReservations.length,
    missingSafetyHolds: holds.length,
    latestLocationsWithoutExpiry: await M.VehicleLatestLocation.countDocuments({ expiresAt: { $exists: false } }),
    conflicts,
    manualReviewRequests: missingReservations
      .filter((r) => r.transferStatus !== "Reserved")
      .map((r) => String(r._id)),
  };
  if (!apply) return report;
  if (conflicts.length)
    throw new Error("Resolve conflicting legacy reservations before migration");
  if (!mongoose.isValidObjectId(actorId)) throw new Error("Supply the authorized platform root actor ID");
  const authority: any = await M.User.findOne({
    _id: actorId,
    role: "super_admin",
    active: true,
  }).lean();
  if (!authority)
    throw new Error(
      "Active platform root authority is required to apply migration",
    );
  const latest: any[] = await M.VehicleLatestLocation.find({ expiresAt: { $exists: false } }).lean();
  for (const location of latest) {
    const device: any = await M.VehicleTrackingDevice.findOne({ vehicleId: location.vehicleId, ownerProfileId: location.ownerProfileId }).lean();
    const receivedAt = new Date(location.receivedAt || location.deviceAt || 0).getTime();
    await M.VehicleLatestLocation.updateOne({ _id: location._id, expiresAt: { $exists: false } }, { $set: { expiresAt: new Date(receivedAt + (device?.locationRetentionDays || 30) * 86400000) } });
  }
  for (const inc of holds)
    await atomicEmergency(async () => {
      const accident: any = await M.AccidentRecord.findOne({
        incidentId: inc._id,
      }).lean();
      const previous: any = accident
        ? await M.VehicleSafetyInspection.findOne({
            vehicleId: inc.vehicleId,
            dispatchBlocked: true,
            notes: `Accident ${accident._id}: safety clearance required`,
          }).lean()
        : null;
      if (previous)
        await M.AccidentSafetyClearance.updateOne(
          { incidentId: inc._id },
          {
            $setOnInsert: {
              ownerProfileId: inc.ownerProfileId,
              vehicleId: inc.vehicleId,
              accidentId: accident._id,
              holdInspectionId: previous._id,
              reason: inc.description,
              history: [
                {
                  status: "Safety Hold",
                  actorId,
                  at: new Date(),
                  source: "Legacy migration",
                },
              ],
            },
          },
          { upsert: true },
        );
      else
        await ensureSafetyHold(
          inc,
          actorId,
          accident ? String(accident._id) : undefined,
        );
      await M.Car.updateOne(
        { _id: inc.vehicleId, status: { $in: ["Active", "Available"] } },
        { $set: { status: "Under Maintenance" } },
      );
      await M.Bus.updateOne(
        { _id: inc.vehicleId, status: { $in: ["Active", "Available"] } },
        { $set: { status: "Under Maintenance" } },
      );
    });
  for (const request of missingReservations)
    await atomicEmergency(async () => {
      const uncertain = request.transferStatus !== "Reserved";
      await M.EmergencyReservation.create({
        ownerProfileId: request.ownerProfileId,
        incidentId: request.incidentId,
        replacementRequestId: request._id,
        vehicleId: request.replacementVehicleId,
        activeVehicleId: request.replacementVehicleId,
        driverId: request.assignedDriverId,
        activeDriverId: request.assignedDriverId || undefined,
        capacity: request.availableCapacity || request.requiredCapacity,
        startsAt: request.transferAt || request.createdAt,
        expiresAt: new Date(Date.now() + 3600000),
        status: uncertain ? "Converted to Trip Assignment" : "Reserved",
        tripId: request.originalTripId || undefined,
        history: [
          {
            at: new Date(),
            actorId,
            reason: uncertain
              ? "Legacy physical transfer unknown: manual arrival review required"
              : "Migrated unused legacy reservation",
          },
        ],
      });
      if (uncertain)
        await M.EmergencyOperation.updateOne(
          {
            ownerProfileId: request.ownerProfileId,
            kind: "legacyReservationReview",
            key: String(request._id),
          },
          {
            $setOnInsert: {
              actorId,
              payload: [String(request._id)],
              state: "Manual Intervention",
              checkpoint: "Legacy physical state unknown",
              lastError:
                "Confirm passenger and vehicle state before releasing inventory",
            },
          },
          { upsert: true },
        );
    });
  return report;
}
