import mongoose from "mongoose";
import * as M from "../../../models/index.js";
import { normalizeRegistration } from "../services/owner-connections.service.js";

const forbidden = [
  "counter:book",
  "bookings:modify",
  "bookings:cancel",
  "refunds:request",
];
/** Read-only by default. Existing operational relationships are preserved, never expanded. */
export async function migrateOwnerConnections(apply = false, actorId?: string) {
  const [cars, buses, fleetOwners, profiles, users, trips, assignments] =
    await Promise.all([
      M.Car.find({}).lean(),
      M.Bus.find({}).lean(),
      M.FleetOwner.find({}).lean(),
      M.OwnerProfile.find({}).lean(),
      M.User.find({ role: "vehicle_owner" }).lean(),
      M.Trip.find({ ownerProfileId: null }).lean(),
      M.VehicleAssignment.find({ status: "Active" }).lean(),
    ]);
  const vehicles: any[] = [
    ...cars.map((v) => ({ ...v, kind: "Car" as const })),
    ...buses.map((v) => ({ ...v, kind: "Bus" as const })),
  ];
  const registrations = new Map<string, string[]>();
  for (const v of vehicles) {
    const reg = normalizeRegistration(
      v.registration || v.registrationNumber || "",
    );
    registrations.set(reg, [...(registrations.get(reg) || []), String(v._id)]);
  }
  const conflicts = [...registrations.entries()]
    .filter(([reg, ids]) => !reg || ids.length > 1)
    .map(([registration, vehicleIds]) => ({ registration, vehicleIds }));
  const report = {
    mode: apply ? "apply" : "dry-run",
    vehicles: vehicles.length,
    legacyFleetOwners: fleetOwners.length,
    independentProfiles: profiles.length,
    ownerLogins: users.length,
    activeAssignments: assignments.length,
    tripsWithoutProfileSnapshot: trips.length,
    duplicateRegistrations: conflicts,
    applied: false,
  };
  if (!apply) return report;
  if (conflicts.length)
    throw Error(
      "Resolve duplicate registrations before applying owner connection migration",
    );
  if (
    !actorId ||
    !(await M.User.exists({ _id: actorId, role: "super_admin", active: true }))
  )
    throw Error(
      "An active platform administrator --actor-id is required for the migration audit",
    );
  await Promise.all([
    M.OwnerOperatorConnection.createIndexes(),
    M.VehicleRegistration.createIndexes(),
    M.VehicleAssignment.createIndexes(),
  ]);
  await mongoose.connection.transaction(async (session) => {
    const byFleet = new Map<string, any>();
    for (const fo of fleetOwners as any[]) {
      let profile: any = fo.ownerProfileId
        ? await M.OwnerProfile.findById(fo.ownerProfileId).session(session)
        : await M.OwnerProfile.findOne({ legacyFleetOwnerIds: fo._id }).session(
            session,
          );
      const user = users.find((u) => String(u.fleetOwnerId) === String(fo._id));
      const email = (user?.email || fo.email || `owner-${fo._id}@owner.local`)
        .toLowerCase()
        .trim();
      if (!profile)
        profile = await M.OwnerProfile.findOne({ email }).session(session);
      if (!profile)
        [profile] = await M.OwnerProfile.create(
          [
            {
              name: fo.name,
              email,
              phone: fo.phone,
              status: fo.status === "Inactive" ? "Inactive" : "Active",
              verificationStatus: fo.verificationStatus || "Verified",
              legacyFleetOwnerIds: [fo._id],
            },
          ],
          { session },
        );
      await M.OwnerProfile.updateOne(
        { _id: profile._id },
        {
          $addToSet: { legacyFleetOwnerIds: fo._id },
          $pull: { permissions: { $in: forbidden } },
        },
        { session },
      );
      await M.FleetOwner.updateOne(
        { _id: fo._id },
        { $set: { ownerProfileId: profile._id } },
        { session },
      );
      await M.User.updateMany(
        { fleetOwnerId: fo._id, role: "vehicle_owner" },
        {
          $set: { ownerProfileId: profile._id },
          $pull: { ownerPermissions: { $in: forbidden } },
        },
        { session },
      );
      byFleet.set(String(fo._id), profile._id);
    }
    for (const v of vehicles as any[]) {
      const model = v.kind === "Bus" ? M.Bus : M.Car;
      const reg = normalizeRegistration(v.registration);
      const existing: any = await M.VehicleRegistration.findOne({
        registration: reg,
      }).session(session);
      if (existing && String(existing.vehicleId) !== String(v._id))
        throw Error(`Registration registry conflict: ${reg}`);
      if (!existing)
        await M.VehicleRegistration.create(
          [{ registration: reg, vehicleId: v._id, vehicleKind: v.kind }],
          { session },
        );
      const ownerProfileId = v.ownerProfileId || byFleet.get(String(v.ownerId));
      if (!ownerProfileId) continue;
      await model.updateOne(
        { _id: v._id },
        { $set: { ownerProfileId } },
        { session },
      );
      if (!v.operatorId) continue;
      let assignment: any = await M.VehicleAssignment.findOne({
        vehicleId: v._id,
        status: "Active",
      }).session(session);
      if (
        assignment &&
        (String(assignment.operatorId) !== String(v.operatorId) ||
          String(assignment.ownerProfileId) !== String(ownerProfileId))
      )
        throw Error(`Assignment/ownership conflict: ${reg}`);
      if (!assignment)
        [assignment] = await M.VehicleAssignment.create(
          [
            {
              ownerProfileId,
              fleetOwnerId: v.ownerId,
              operatorId: v.operatorId,
              vehicleId: v._id,
              vehicleKind: v.kind,
              vehicleRegistration: reg,
              startDate: v.createdAt,
              status: "Active",
              assignedBy: actorId,
              notes:
                "Preserved existing vehicle operation during owner connection migration",
            },
          ],
          { session },
        );
      let connection: any = await M.OwnerOperatorConnection.findOne({
        ownerProfileId,
        operatorId: v.operatorId,
      }).session(session);
      if (connection && connection.status !== "Connected")
        throw Error(
          `Review existing connection ${connection._id} before migrating ${reg}`,
        );
      if (!connection)
        [connection] = await M.OwnerOperatorConnection.create(
          [
            {
              ownerProfileId,
              operatorId: v.operatorId,
              status: "Connected",
              vehicleIds: [],
              connectedAt: assignment.startDate,
              message:
                "Existing operational relationship preserved by administrator migration",
            },
          ],
          { session },
        );
      await M.OwnerOperatorConnection.updateOne(
        { _id: connection._id },
        { $addToSet: { vehicleIds: v._id } },
        { session },
      );
      await M.VehicleAssignment.updateOne(
        { _id: assignment._id },
        { $set: { connectionId: connection._id } },
        { session },
      );
      await model.updateOne(
        { _id: v._id },
        { $set: { ownerConnectionId: connection._id } },
        { session },
      );
    }
    // Use recorded trip ownership, never today's vehicle owner, for historical snapshots.
    for (const trip of trips as any[]) {
      const ownerProfileId = byFleet.get(String(trip.fleetOwnerId));
      if (ownerProfileId)
        await M.Trip.collection.updateOne(
          { _id: trip._id, ownerProfileId: null },
          { $set: { ownerProfileId } },
          { session },
        );
    }
    await M.OwnerProfile.updateMany(
      {},
      { $pull: { permissions: { $in: forbidden } } },
      { session },
    );
    await M.User.updateMany(
      { role: "vehicle_owner" },
      { $pull: { ownerPermissions: { $in: forbidden } } },
      { session },
    );
    await M.Audit.create(
      [
        {
          actorId,
          action: "admin.owner.connections.migrate",
          resource: "OwnerOperatorConnection",
          metadata: report,
        },
      ],
      { session },
    );
  });
  return { ...report, applied: true };
}
