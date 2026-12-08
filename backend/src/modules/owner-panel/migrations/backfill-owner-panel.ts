import * as M from "../../../models/index.js";

/**
 * Safe, idempotent backfill that ensures legacy operator-scoped FleetOwner
 * records and assigned Car/Bus vehicles have matching OwnerProfile and
 * active VehicleAssignment records without altering bookings or trips.
 */
export async function backfillOwnerPanelRecords() {
  const owners = await M.FleetOwner.find({}).lean();
  let profilesCreated = 0;
  let assignmentsCreated = 0;

  for (const owner of owners as any[]) {
    const email = (owner.email || `owner-${String(owner._id)}@owner.local`)
      .trim()
      .toLowerCase();

    let profile: any = await M.OwnerProfile.findOne({
      $or: [{ legacyFleetOwnerIds: owner._id }, { email }],
    });

    if (!profile) {
      profile = await M.OwnerProfile.create({
        name: owner.name || "Vehicle Owner",
        email,
        phone: owner.phone || undefined,
        address: owner.address || undefined,
        status: owner.status === "Inactive" ? "Inactive" : "Active",
        verificationStatus: owner.verificationStatus || "Verified",
        legacyFleetOwnerIds: [owner._id],
      });
      profilesCreated += 1;
    } else if (
      !(profile.legacyFleetOwnerIds || []).some(
        (id: any) => String(id) === String(owner._id),
      )
    ) {
      await M.OwnerProfile.updateOne(
        { _id: profile._id },
        { $addToSet: { legacyFleetOwnerIds: owner._id } },
      );
    }

    if (!owner.ownerProfileId) {
      await M.FleetOwner.updateOne(
        { _id: owner._id },
        { $set: { ownerProfileId: profile._id } },
      );
    }

    await M.User.updateMany(
      {
        fleetOwnerId: owner._id,
        role: "vehicle_owner",
        $or: [{ ownerProfileId: { $exists: false } }, { ownerProfileId: null }],
      },
      { $set: { ownerProfileId: profile._id } },
    );

    const [cars, buses] = await Promise.all([
      M.Car.find({ ownerId: owner._id }).lean(),
      M.Bus.find({ ownerId: owner._id }).lean(),
    ]);

    for (const car of cars as any[]) {
      if (!car.ownerProfileId) {
        await M.Car.updateOne(
          { _id: car._id },
          { $set: { ownerProfileId: profile._id } },
        );
      }
      const exists = await M.VehicleAssignment.exists({
        vehicleId: car._id,
        status: "Active",
      });
      if (!exists) {
        await M.VehicleAssignment.create({
          ownerProfileId: profile._id,
          fleetOwnerId: owner._id,
          operatorId: car.operatorId,
          vehicleId: car._id,
          vehicleKind: "Car",
          vehicleRegistration: car.registrationNumber || car.registration,
          startDate: car.createdAt || new Date(),
          status: car.status === "Inactive" ? "Inactive" : "Active",
        });
        assignmentsCreated += 1;
      }
    }

    for (const bus of buses as any[]) {
      if (!bus.ownerProfileId) {
        await M.Bus.updateOne(
          { _id: bus._id },
          { $set: { ownerProfileId: profile._id } },
        );
      }
      const exists = await M.VehicleAssignment.exists({
        vehicleId: bus._id,
        status: "Active",
      });
      if (!exists) {
        await M.VehicleAssignment.create({
          ownerProfileId: profile._id,
          fleetOwnerId: owner._id,
          operatorId: bus.operatorId,
          vehicleId: bus._id,
          vehicleKind: "Bus",
          vehicleRegistration: bus.registration,
          startDate: bus.createdAt || new Date(),
          status: bus.status === "Inactive" ? "Inactive" : "Active",
        });
        assignmentsCreated += 1;
      }
    }
  }

  return { profilesCreated, assignmentsCreated };
}

/**
 * Idempotent Phase 2 backfill upgrading existing OwnerProfile accounts with
 * default Phase 2 permissions and initializing OwnerReminderConfig defaults.
 */
export async function backfillOwnerPhase2Records() {
  const { defaultOwnerPermissions } = await import("../models/owner-profile.model.js");
  const profiles: any[] = await M.OwnerProfile.find({}).lean();
  let permissionsUpdated = 0;
  let reminderConfigsCreated = 0;

  for (const p of profiles) {
    const existing = new Set<string>(p.permissions || []);
    let changed = false;
    for (const perm of defaultOwnerPermissions) {
      if (!existing.has(perm)) {
        existing.add(perm);
        changed = true;
      }
    }
    if (changed) {
      await M.OwnerProfile.updateOne(
        { _id: p._id },
        { $set: { permissions: [...existing] } },
      );
      await M.User.updateMany(
        { ownerProfileId: p._id, role: "vehicle_owner" },
        { $set: { ownerPermissions: [...existing] } },
      );
      permissionsUpdated += 1;
    }

    const cfgExists = await M.OwnerReminderConfig.exists({ ownerProfileId: p._id });
    if (!cfgExists) {
      await M.OwnerReminderConfig.create({ ownerProfileId: p._id });
      reminderConfigsCreated += 1;
    }
  }

  return { permissionsUpdated, reminderConfigsCreated };
}

/**
 * Idempotent Phase 3 backfill upgrading existing OwnerProfile accounts with
 * default Phase 3 tracking/emergency permissions and initializing
 * EmergencyEscalationConfig defaults.
 */
export async function backfillOwnerPhase3Records() {
  const { defaultOwnerPermissions } = await import("../models/owner-profile.model.js");
  const profiles: any[] = await M.OwnerProfile.find({}).lean();
  let permissionsUpdated = 0;
  let escalationConfigsCreated = 0;

  for (const p of profiles) {
    const existing = new Set<string>(p.permissions || []);
    let changed = false;
    const phase3 = ["tracking:view", "tracking:manage", "emergency:view", "emergency:manage", "providers:manage", "replacements:manage", "claims:manage"];
    const baseline = defaultOwnerPermissions.filter((p) => !phase3.includes(p));
    // Only migrate the full default role; never broaden an intentionally restricted role.
    for (const perm of baseline.every((p) => existing.has(p)) ? phase3 : []) {
      if (!existing.has(perm)) {
        existing.add(perm);
        changed = true;
      }
    }
    if (changed) {
      await M.OwnerProfile.updateOne(
        { _id: p._id },
        { $set: { permissions: [...existing] } },
      );
      await M.User.updateMany(
        { ownerProfileId: p._id, role: "vehicle_owner", $or: [{ ownerPermissions: { $exists: false } }, { ownerPermissions: p.permissions }] },
        { $set: { ownerPermissions: [...existing] } },
      );
      permissionsUpdated += 1;
    }

    const cfgExists = await M.EmergencyEscalationConfig.exists({ ownerProfileId: p._id });
    if (!cfgExists) {
      await M.EmergencyEscalationConfig.create({ ownerProfileId: p._id });
      escalationConfigsCreated += 1;
    }
  }

  return { permissionsUpdated, escalationConfigsCreated };
}
