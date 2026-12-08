import { effectiveOwnerPermissions } from "./owner-team-permissions.js";
import * as M from "../../../models/index.js";
import { fail } from "../../../utils/core.js";
import type { AuthorizedOwnerContext } from "../middleware/owner-context.middleware.js";

export async function getOwnerProfileData(ctx: AuthorizedOwnerContext) {
  const profile = ctx.profile;
  return {
    id: String(ctx.ownerProfileId || ctx.userId),
    userId: ctx.userId,
    name: profile?.name || ctx.user.name,
    email: profile?.email || ctx.user.email,
    phone: profile?.phone || "",
    companyName: profile?.companyName || "",
    address: profile?.address || "",
    city: profile?.city || "",
    state: profile?.state || "",
    panNumber: ctx.permissions.has("finance:view") ? profile?.panNumber || "" : "",
    gstNumber: ctx.permissions.has("finance:view") ? profile?.gstNumber || "" : "",
    bankDetails: !ctx.permissions.has("finance:view") ? undefined : profile?.bankDetails || {
      accountHolderName: "",
      bankName: "",
      accountNumberMasked: "",
      ifscCode: "",
      upiId: "",
    },
    verificationStatus: profile?.verificationStatus || "Verified",
    status: profile?.status || "Active",
    teamRole: ctx.user.ownerTeamRole || "Primary Owner",
    memberName: ctx.user.name,
    connectionSetupRequired: !ctx.ownerProfileId,
    canAuthorizeConnections: Boolean(ctx.ownerProfileId && !ctx.user.ownerTeamRole),
    permissions: effectiveOwnerPermissions(ctx.user, ctx.profile),
    preferences: profile?.preferences || {
      emailNotifications: true,
      bookingAlerts: true,
      settlementAlerts: true,
      defaultDateRange: "thisMonth",
    },
    unreadNotificationsCount: ctx.ownerProfileId
      ? await M.OwnerNotification.countDocuments({
          ownerProfileId: ctx.ownerProfileId,
          readAt: null,
        })
      : 0,
  };
}

export async function updateOwnerProfileData(
  ctx: AuthorizedOwnerContext,
  input: {
    name?: string;
    phone?: string;
    companyName?: string;
    address?: string;
    city?: string;
    state?: string;
    panNumber?: string;
    gstNumber?: string;
    bankDetails?: {
      accountHolderName?: string;
      bankName?: string;
      accountNumberMasked?: string;
      ifscCode?: string;
      upiId?: string;
    };
    preferences?: {
      emailNotifications?: boolean;
      bookingAlerts?: boolean;
      settlementAlerts?: boolean;
      defaultDateRange?: "today" | "yesterday" | "last7" | "thisMonth" | "lastMonth";
    };
  },
  requestId?: string,
) {
  if (!ctx.ownerProfileId) {
    fail(400, "PROFILE_REQUIRED", "Owner profile record not found");
  }

  const patch: Record<string, unknown> = {};
  if (input.name !== undefined) patch.name = input.name;
  if (input.phone !== undefined) patch.phone = input.phone;
  if (input.companyName !== undefined) patch.companyName = input.companyName;
  if (input.address !== undefined) patch.address = input.address;
  if (input.city !== undefined) patch.city = input.city;
  if (input.state !== undefined) patch.state = input.state;
  if (input.panNumber !== undefined) patch.panNumber = input.panNumber;
  if (input.gstNumber !== undefined) patch.gstNumber = input.gstNumber;
  if (input.bankDetails) patch.bankDetails = input.bankDetails;
  if (input.preferences) {
    patch.preferences = {
      ...(ctx.profile?.preferences || {}),
      ...input.preferences,
    };
  }

  await M.OwnerProfile.updateOne({ _id: ctx.ownerProfileId }, { $set: patch });

  if (input.name) {
    await Promise.all([
      M.User.updateOne({ _id: ctx.userId }, { $set: { name: input.name } }),
      ctx.fleetOwnerIds.length
        ? M.FleetOwner.updateMany(
            { _id: { $in: ctx.fleetOwnerIds } },
            { $set: { name: input.name } },
          )
        : Promise.resolve(),
    ]);
  }

  await M.Audit.create({
    actorId: ctx.userId,
    action: "owner.profile.update",
    resource: "OwnerProfile",
    resourceId: String(ctx.ownerProfileId),
    requestId,
    metadata: { ownerProfileId: String(ctx.ownerProfileId) },
  });

  const refreshedProfile = await M.OwnerProfile.findById(ctx.ownerProfileId).lean();
  return getOwnerProfileData({ ...ctx, profile: refreshedProfile });
}

export async function listOwnerNotificationsData(
  ctx: AuthorizedOwnerContext,
  page = 1,
  limit = 30,
) {
  if (!ctx.ownerProfileId) {
    return { items: [], unreadCount: 0, total: 0 };
  }
  const [total, unreadCount, items] = await Promise.all([
    M.OwnerNotification.countDocuments({ ownerProfileId: ctx.ownerProfileId }),
    M.OwnerNotification.countDocuments({
      ownerProfileId: ctx.ownerProfileId,
      readAt: null,
    }),
    M.OwnerNotification.find({ ownerProfileId: ctx.ownerProfileId })
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
  ]);
  return {
    unreadCount,
    total,
    items: items.map((n: any) => ({
      id: String(n._id),
      category: n.category,
      title: n.title,
      message: n.message,
      readAt: n.readAt,
      createdAt: n.createdAt,
    })),
  };
}

export async function markOwnerNotificationReadData(
  ctx: AuthorizedOwnerContext,
  notificationId: string,
) {
  if (!ctx.ownerProfileId) fail(404, "NOT_FOUND", "Notification not found");
  const updated = await M.OwnerNotification.updateOne(
    { _id: notificationId, ownerProfileId: ctx.ownerProfileId },
    { $set: { readAt: new Date() } },
  );
  if (!updated.matchedCount) fail(404, "NOT_FOUND", "Notification not found");
  return { id: notificationId, read: true };
}

export async function listOwnerSupportTicketsData(ctx: AuthorizedOwnerContext) {
  if (!ctx.ownerProfileId) return { items: [] };
  const items = await M.OwnerSupportTicket.find({
    ownerProfileId: ctx.ownerProfileId,
  })
    .sort({ createdAt: -1 })
    .limit(50)
    .lean();
  return {
    items: items.map((t: any) => ({
      id: String(t._id),
      subject: t.subject,
      category: t.category,
      message: t.message,
      status: t.status,
      createdAt: t.createdAt,
    })),
  };
}

export async function createOwnerSupportTicketData(
  ctx: AuthorizedOwnerContext,
  input: {
    subject: string;
    category: "Vehicle" | "Bookings" | "Settlements" | "Account" | "Other";
    message: string;
  },
) {
  if (!ctx.ownerProfileId) {
    fail(400, "PROFILE_REQUIRED", "Owner profile record not found");
  }
  const ticket: any = await M.OwnerSupportTicket.create({
    ownerProfileId: ctx.ownerProfileId,
    subject: input.subject,
    category: input.category,
    message: input.message,
    status: "Open",
  });
  return {
    id: String(ticket._id),
    subject: ticket.subject,
    category: ticket.category,
    message: ticket.message,
    status: ticket.status,
    createdAt: ticket.createdAt,
  };
}
