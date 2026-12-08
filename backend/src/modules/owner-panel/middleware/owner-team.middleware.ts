import type { RequestHandler } from "express";
import { AppError } from "../../../utils/errors.js";
import { resolveOwnerContext } from "./owner-context.middleware.js";

/** Enforce delegated roles on old and new owner endpoints, including direct API calls. */
export const ownerTeamGate: RequestHandler = async (req, _res, next) => {
  try {
    const ctx = await resolveOwnerContext(req);
    if (!ctx.user.ownerTeamRole) return next();
    const path = req.path;
    const read = req.method === "GET" || req.method === "HEAD";
    let permission = "vehicles:view";
    if (path.startsWith("/profile") || path.startsWith("/settings") || path.startsWith("/notifications") || path.startsWith("/support")) permission = "support:view";
    else if (path.startsWith("/dashboard")) permission = "dashboard:view";
    else if (path.startsWith("/workspace/team")) permission = read ? "team:view" : "team:manage";
    else if (path.startsWith("/workspace/tutorials")) permission = "tutorials:view";
    else if (path.startsWith("/workspace/feedback")) permission = read ? "feedback:view" : "feedback:manage";
    else if (/^\/(?:revenue|reports|settlements|expenses|challans|tolls|fleet\/profitability|workspace\/statements)/.test(path)) permission = "finance:view";
    else if (/^\/(?:bookings|booking-records)/.test(path)) permission = "bookings:view";
    else if (/^\/(?:trips|workspace\/services|workspace\/assignments)/.test(path)) permission = "services:view";
    if (!read && ctx.user.ownerTeamRole !== "Manager") {
      const allowed = ctx.user.ownerTeamRole === "Call Center" && (path.startsWith("/workspace/feedback/") || path === "/support");
      if (!allowed) throw new AppError(403, "OWNER_TEAM_READ_ONLY", "Your team role cannot make this change");
    }
    if (!read && /^\/(profile|settings)/.test(path)) throw new AppError(403, "PRIMARY_OWNER_REQUIRED", "Only the primary owner can update the owner account profile");
    if (!ctx.permissions.has(permission)) throw new AppError(403, "OWNER_PERMISSION_DENIED", "Your team role does not have access to this module");
    next();
  } catch (error) { next(error); }
};
