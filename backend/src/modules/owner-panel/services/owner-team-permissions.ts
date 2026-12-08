import * as M from "../../../models/index.js";
export const ownerTeamRoles = ["Manager", "Accountant", "Call Center", "Read Only Viewer"] as const;
export type OwnerTeamRole = typeof ownerTeamRoles[number];
const blocked = ["counter:book", "bookings:modify", "bookings:cancel", "refunds:request"];
export const workspacePermissions = ["dashboard:view", "vehicles:view", "team:view", "team:manage", "services:view", "services:request", "assignments:request", "tutorials:view", "support:view", "feedback:view", "feedback:manage"];
export const ownerRolePermissions: Record<OwnerTeamRole, string[]> = {
  Manager: [...new Set([...M.defaultOwnerPermissions, ...workspacePermissions])],
  Accountant: ["dashboard:view", "finance:view", "settlements:view", "reports:export", "tutorials:view", "support:view"],
  "Call Center": ["dashboard:view", "tutorials:view", "support:view", "feedback:view", "feedback:manage"],
  "Read Only Viewer": [...new Set([...M.defaultOwnerPermissions, ...workspacePermissions])].filter(p => p.endsWith(":view") || p === "reports:export"),
};
export function effectiveOwnerPermissions(user: any, profile: any) {
  const base: string[] = Array.isArray(user.ownerPermissions) ? user.ownerPermissions : Array.isArray(profile?.permissions) ? profile.permissions : M.defaultOwnerPermissions;
  if (!user.ownerTeamRole) return [...new Set([...base, ...workspacePermissions])].filter(p => !blocked.includes(p));
  const role = ownerRolePermissions[user.ownerTeamRole as OwnerTeamRole] || [];
  const allowed = new Set([...(profile?.permissions || M.defaultOwnerPermissions), ...workspacePermissions]);
  return role.filter(p => allowed.has(p) && !blocked.includes(p));
}
