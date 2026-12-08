import mongoose from "mongoose";
import { readConfig } from "../config/env.js";
import * as M from "../models/index.js";

// Narrow, opt-in migration for an existing owner login with no owned vehicles.
// No merging, vehicle reassignment, credential changes or existing-record deletion.
const value = (key: string) =>
  process.argv.find((a) => a.startsWith(`--${key}=`))?.slice(key.length + 3);
const userId = value("user-id");
const actorId = value("actor-id");
const apply = process.argv.includes("--apply");
if (!userId || !mongoose.isValidObjectId(userId))
  throw Error("A valid --user-id is required");
await mongoose.connect(readConfig().MONGODB_URI, {
  autoIndex: false,
  autoCreate: false,
  serverSelectionTimeoutMS: 10000,
});
try {
  async function review(session?: mongoose.ClientSession) {
    const user: any = await M.User.findOne({
      _id: userId,
      role: "vehicle_owner",
      active: true,
    })
      .session(session || null)
      .lean();
    if (
      !user ||
      user.ownerTeamRole ||
      user.ownerProfileId ||
      !user.fleetOwnerId
    )
      throw Error("Target must be an active unlinked primary legacy owner");
    const fleet: any = await M.FleetOwner.findOne({
      _id: user.fleetOwnerId,
      status: "Active",
      operatorId: user.operatorId,
    })
      .session(session || null)
      .lean();
    if (!fleet || fleet.ownerProfileId)
      throw Error("Legacy fleet profile is missing or already linked");
    const email = user.email.toLowerCase().trim();
    if (
      await M.OwnerProfile.exists({
        $or: [{ email }, { legacyFleetOwnerIds: fleet._id }],
      }).session(session || null)
    )
      throw Error(
        "Existing independent profile needs manual review; no automatic merge",
      );
    const vehicles =
      (await M.Car.countDocuments({ ownerId: fleet._id }).session(
        session || null,
      )) +
      (await M.Bus.countDocuments({ ownerId: fleet._id }).session(
        session || null,
      ));
    const assignments = await M.VehicleAssignment.countDocuments({
      fleetOwnerId: fleet._id,
    }).session(session || null);
    if (vehicles || assignments)
      throw Error(
        "Use the full reviewed migration for owners with vehicles or assignments",
      );
    return { user, fleet, email };
  }
  const target = await review();
  const report: Record<string, unknown> = {
    mode: apply ? "apply" : "dry-run",
    ownerName: target.user.name,
    userId,
    fleetOwnerId: String(target.fleet._id),
    vehicles: 0,
    assignments: 0,
    changes: [
      "Create independent OwnerProfile",
      "Link existing User and FleetOwner",
      "Record Admin migration audit",
    ],
    applied: false,
  };
  if (apply) {
    if (
      !actorId ||
      !mongoose.isValidObjectId(actorId) ||
      !(await M.User.exists({
        _id: actorId,
        role: "super_admin",
        active: true,
      }))
    )
      throw Error("An active administrator --actor-id is required");
    await M.OwnerProfile.createIndexes();
    await M.OwnerConnectionInvitation.createIndexes();
    await M.OwnerOperatorConnection.createIndexes();
    await M.VehicleAssignment.createIndexes();
    await mongoose.connection.transaction(async (session) => {
      const { user, fleet, email } = await review(session);
      const [profile] = await M.OwnerProfile.create(
        [
          {
            name: user.name,
            email,
            phone: fleet.phone || "",
            status: "Active",
            verificationStatus: "Verified",
            legacyFleetOwnerIds: [fleet._id],
          },
        ],
        { session },
      );
      const updated = await M.User.updateOne(
        {
          _id: user._id,
          ownerProfileId: null,
          fleetOwnerId: fleet._id,
          role: "vehicle_owner",
          active: true,
        },
        { $set: { ownerProfileId: profile._id } },
        { session },
      );
      if (updated.modifiedCount !== 1)
        throw Error("Owner changed during migration");
      await M.FleetOwner.updateOne(
        { _id: fleet._id, ownerProfileId: null },
        { $set: { ownerProfileId: profile._id } },
        { session },
      );
      await M.Audit.create(
        [
          {
            actorId,
            operatorId: fleet.operatorId,
            action: "owner.legacy.empty-profile.link",
            resourceId: String(profile._id),
            metadata: {
              userId: String(user._id),
              fleetOwnerId: String(fleet._id),
            },
          },
        ],
        { session },
      );
      report.ownerProfileId = String(profile._id);
    });
    report.applied = true;
  }
  console.log(JSON.stringify(report, null, 2));
} finally {
  await mongoose.disconnect();
}
