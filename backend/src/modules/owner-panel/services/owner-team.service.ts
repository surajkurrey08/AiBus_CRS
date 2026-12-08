import mongoose from "mongoose";
import { requireUniqueIndex } from "./owner-connections.service.js";
import * as M from "../../../models/index.js";
import { fail } from "../../../utils/core.js";
import { hashPassword } from "../../../services/auth.service.js";
import type { AuthorizedOwnerContext } from "../middleware/owner-context.middleware.js";
import { ownerRolePermissions, ownerTeamRoles, type OwnerTeamRole } from "./owner-team-permissions.js";

export async function ownerTeam(ctx: AuthorizedOwnerContext) {
  if (!ctx.permissions.has("team:view") && !ctx.permissions.has("team:manage")) fail(403, "FORBIDDEN", "Team management permission required");
  const members = await M.User.find({ ownerProfileId: ctx.ownerProfileId, role: "vehicle_owner", ownerTeamRole: { $in: ownerTeamRoles } }).select("name email phone ownerLoginId ownerTeamRole active createdAt").sort({ createdAt: -1 }).lean();
  return { members: members.map(u => ({ id: String(u._id), name: u.name, email: u.email, mobile: u.phone, loginId: u.ownerLoginId, role: u.ownerTeamRole, active: u.active })), roles: Object.entries(ownerRolePermissions).map(([name, permissions]) => ({ name, permissions })) };
}
export async function saveOwnerTeamMember(ctx: AuthorizedOwnerContext, input: { firstName?: string; lastName?: string; loginId?: string; email?: string; mobile?: string; password?: string; role?: OwnerTeamRole; active?: boolean }, memberId?: string, requestId?: string) {
  if (!ctx.ownerProfileId || !ctx.permissions.has("team:manage")) fail(403, "FORBIDDEN", "Team management permission required");
  if (memberId === ctx.userId) fail(409, "SELF_EDIT_DENIED", "Ask the primary owner to change your role or access");
  await requireUniqueIndex(M.User, ["ownerLoginId"]);
  const passwordHash = input.password ? await hashPassword(input.password) : undefined;
  return mongoose.connection.transaction(async session => {
    const actor = await M.User.findOneAndUpdate({ _id: ctx.userId, ownerProfileId: ctx.ownerProfileId, active: true, $or: [{ ownerTeamRole: null }, { ownerTeamRole: "Manager" }] }, { $inc: { __v: 1 } }, { session });
    if (!actor) fail(403, "FORBIDDEN", "Your current account cannot manage this team");
    const patch: Record<string, unknown> = {};
    if (input.firstName && input.lastName) patch.name = `${input.firstName} ${input.lastName}`;
    if (input.loginId) patch.ownerLoginId = input.loginId;
    if (input.email) patch.email = input.email;
    if (input.mobile) patch.phone = input.mobile;
    if (input.role) patch.ownerTeamRole = input.role;
    if (input.active !== undefined) patch.active = input.active;
    if (passwordHash) patch.passwordHash = passwordHash;
    let member: any;
    if (memberId) {
      member = await M.User.findOneAndUpdate({ _id: memberId, ownerProfileId: ctx.ownerProfileId, role: "vehicle_owner", ownerTeamRole: { $in: ownerTeamRoles } }, { $set: patch }, { new: true, runValidators: true, session });
      if (!member) fail(404, "TEAM_MEMBER_NOT_FOUND", "Team member not found");
      await M.Session.updateMany({ userId: member._id, revokedAt: null }, { $set: { revokedAt: new Date() } }, { session });
    } else {
      [member] = await M.User.create([{ ...patch, role: "vehicle_owner", ownerProfileId: ctx.ownerProfileId, ownerCreatedBy: ctx.userId, active: true }], { session });
    }
    await M.Audit.create([{ actorId: ctx.userId, action: memberId ? "owner.team.update" : "owner.team.create", resource: "User", resourceId: String(member._id), requestId, metadata: { ownerProfileId: String(ctx.ownerProfileId), role: member.ownerTeamRole, active: member.active } }], { session });
    return { id: String(member._id), name: member.name, email: member.email, loginId: member.ownerLoginId, role: member.ownerTeamRole, active: member.active };
  });
}
