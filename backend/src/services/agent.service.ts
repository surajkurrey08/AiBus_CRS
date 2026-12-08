import { effectiveOwnerPermissions } from "../modules/owner-panel/services/owner-team-permissions.js";
import { partnerRolePermissions } from "../types/partner-portal.js";
import { platformIdentity } from "../types/platform.js";
import mongoose from "mongoose";
import { z } from "zod";
import * as M from "../models/index.js";
import {
  fail,
  rolePermissions,
  type Principal,
  type Role,
} from "../utils/core.js";
import { agentCapabilities, type AgentCapability } from "../types/agent.js";
import { dateOnly } from "../validators/common.schemas.js";
import { effectiveBookingCommissionPaise } from "./commission.service.js";

export async function identityFor(
  user: any,
): Promise<
  Pick<Principal, "role" | "permissions" | "agentId" | "ownerProfileId" | "ownerPermissions"> & {
    platformProfile?: string;
    partnerId?: string;
    partnerRole?: string;
  }
> {
  if (user.role === "partner") {
    const partner = user.partnerId && !user.operatorId && !user.salesPartnerId && await M.ApiPartner.findOne({ _id: user.partnerId, status: "Active", onboardingStatus: "Approved" }).lean();
    if (!partner || !partnerRolePermissions[user.partnerRole]) fail(403, "PARTNER_NOT_APPROVED", "Partner access is pending approval or suspended");
    return { role: "partner", partnerId: String(partner._id), partnerRole: user.partnerRole, permissions: partnerRolePermissions[user.partnerRole] as any };
  }
  if (user.role === "vehicle_owner") {
    const profile: any = user.ownerProfileId
      ? await M.OwnerProfile.findOne({ _id: user.ownerProfileId }).lean()
      : user.fleetOwnerId
        ? await M.OwnerProfile.findOne({ legacyFleetOwnerIds: user.fleetOwnerId }).lean()
        : null;
    if (profile) {
      if (profile.status !== "Active" || profile.verificationStatus !== "Verified") {
        fail(403, "OWNER_INACTIVE", "Your vehicle owner account is pending verification or inactive");
      }
      if (user.operatorId && user.fleetOwnerId) {
        const legacyActive = await M.FleetOwner.exists({
          _id: user.fleetOwnerId,
          operatorId: user.operatorId,
          status: "Active",
        });
        if (!legacyActive) fail(403, "OWNER_INACTIVE", "Your vehicle owner access is unavailable");
      }
      const ownerPermissions = effectiveOwnerPermissions(user, profile);
      return {
        role: "vehicle_owner",
        permissions: [],
        ownerProfileId: String(profile._id),
        ownerPermissions,
      };
    }
    if (!user.operatorId || !user.fleetOwnerId || !await M.FleetOwner.exists({
      _id: user.fleetOwnerId, operatorId: user.operatorId, status: "Active",
    })) fail(403, "OWNER_INACTIVE", "Your vehicle owner access is unavailable");
    return {
      role: "vehicle_owner",
      permissions: [],
      ownerPermissions: (Array.isArray(user.ownerPermissions) ? user.ownerPermissions : M.defaultOwnerPermissions) as string[],
    };
  }
  if (user.role !== "agent" && !user.salesPartnerId)
    return {
      role: user.role as Role,
      ...(user.role === "super_admin" ? { platformProfile: user.platformProfile || "Super Admin" } : {}),
      permissions: user.role === "super_admin" ? platformIdentity(user) : rolePermissions[user.role as Role],
    };
  if (!["agent", "booking_staff"].includes(user.role))
    fail(403, "AGENT_LINK_INVALID", "This account has an invalid agency link");
  const agency: any = await M.SalesPartner.findOne({
    _id: user.salesPartnerId,
    operatorId: user.operatorId,
    kind: "Agent",
    status: "Active",
  }).lean();
  if (!agency)
    fail(403, "AGENT_INACTIVE", "Your agency is inactive or unavailable");
  return {
    role: "agent",
    agentId: String(agency._id),
    permissions: (agency.permissions || agentCapabilities).includes("book")
      ? ["bookings:write"]
      : [],
  };
}

// Always re-read the authenticated membership. No client supplied tenant/agent is authoritative.
export async function authorizeAgent(
  auth: Principal,
  capability: AgentCapability,
  session?: mongoose.ClientSession,
  trip?: any,
) {
  if (!auth.agentId || auth.role !== "agent")
    fail(403, "AGENT_REQUIRED", "An agent account is required");
  const user = await M.User.findOne({
    _id: auth.userId,
    operatorId: auth.operatorId,
    salesPartnerId: auth.agentId,
    active: true,
    role: { $in: ["agent", "booking_staff"] },
  })
    .session(session || null)
    .lean();
  if (!user)
    fail(403, "AGENT_LINK_INVALID", "Agency membership is no longer valid");
  const filter = {
    _id: auth.agentId,
    operatorId: auth.operatorId,
    kind: "Agent",
    status: "Active",
    permissions: capability,
  };
  // A transactional write serializes booking/hold creation with deactivation and permission changes.
  const agency: any = session
    ? await M.SalesPartner.findOneAndUpdate(
        filter,
        { $inc: { __v: 1 } },
        { session, new: true },
      ).lean()
    : await M.SalesPartner.findOne(filter).lean();
  if (!agency)
    fail(403, "AGENT_FORBIDDEN", "Your agency does not have this permission");
  if (
    trip &&
    (String(trip.operatorId) !== auth.operatorId ||
      (agency.allowedBusIds?.length &&
        !agency.allowedBusIds.some(
          (bus: any) => String(bus) === String(trip.busId),
        )))
  )
    fail(404, "NOT_FOUND", "Trip not found");
  return agency;
}

export async function ownedAgent(
  operatorId: string,
  agentOrLegacyUserId: string,
) {
  let agency: any = await M.SalesPartner.findOne({
    _id: agentOrLegacyUserId,
    operatorId,
    kind: "Agent",
  }).lean();
  if (!agency) {
    const legacy: any = await M.User.findOne({
      _id: agentOrLegacyUserId,
      operatorId,
      role: { $in: ["booking_staff", "agent"] },
    }).lean();
    if (legacy?.salesPartnerId)
      agency = await M.SalesPartner.findOne({
        _id: legacy.salesPartnerId,
        operatorId,
        kind: "Agent",
      }).lean();
  }
  if (!agency) fail(404, "NOT_FOUND", "Agent not found");
  return agency;
}

export async function agentDetails(agency: any) {
  const users = await M.User.find({
    operatorId: agency.operatorId,
    salesPartnerId: agency._id,
  })
    .select("name email role active")
    .lean();
  return {
    ...agency,
    id: String(agency._id),
    agencyName: agency.name,
    active: agency.status === "Active",
    linkedUsers: users,
    linkedUserIds: users.map((u) => String(u._id)),
  };
}

export function agencyBookingScope(operatorId: string, agentId: string) {
  return {
    operatorId,
    $or: [
      { agentId },
      { salesPartnerId: agentId, agentId: { $exists: false } },
    ],
  };
}
export async function agentBookingReport(
  operatorId: string,
  agentId: string,
  page = 1,
  limit = 25,
) {
  const scope = agencyBookingScope(operatorId, agentId);
  const [rows, total] = await Promise.all([
    M.Booking.find(scope)
      .sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    M.Booking.countDocuments(scope),
  ]);
  return {
    bookings: rows.map((b: any) => ({
      id: String(b._id),
      reference: b.reference,
      pnr: b.pnr,
      tripId: b.tripId,
      seats: b.passengers.map((p: any) => p.seat),
      passengerName: b.passengers[0]?.name,
      passengersCount: b.passengers.length,
      totalPaise: b.totalPaise,
      grossPaise: b.grossPaise,
      commissionPaise: b.commissionPaise,
      commissionSnapshot: b.commissionSnapshot,
      status: b.status,
      paymentStatus: b.paymentStatus,
      createdAt: b.createdAt,
    })),
    total,
  };
}
export async function agentPerformance(operatorId: string, agencyId?: string) {
  const agencies: any[] = await M.SalesPartner.find({
    operatorId,
    kind: "Agent",
    ...(agencyId ? { _id: agencyId } : {}),
  }).lean();
  const stats = await M.Booking.aggregate([
    {
      $match: {
        operatorId: new mongoose.Types.ObjectId(operatorId),
        $or: [
          { agentId: { $in: agencies.map((a) => a._id) } },
          {
            agentId: { $exists: false },
            salesPartnerId: { $in: agencies.map((a) => a._id) },
          },
        ],
      },
    },
    {
      $group: {
        _id: { $ifNull: ["$agentId", "$salesPartnerId"] },
        totalBookings: { $sum: 1 },
        pendingBookings: {
          $sum: { $cond: [{ $eq: ["$status", "Pending payment"] }, 1, 0] },
        },
        confirmedBookings: {
          $sum: { $cond: [{ $eq: ["$status", "Confirmed"] }, 1, 0] },
        },
        cancelledBookings: {
          $sum: { $cond: [{ $eq: ["$status", "Cancelled"] }, 1, 0] },
        },
        refundedBookings: {
          $sum: { $cond: [{ $eq: ["$paymentStatus", "Refunded"] }, 1, 0] },
        },
        totalSalesPaise: {
          $sum: {
            $cond: [
              {
                $and: [
                  { $eq: ["$status", "Confirmed"] },
                  { $eq: ["$paymentStatus", "Paid"] },
                ],
              },
              "$grossPaise",
              0,
            ],
          },
        },
        commissionEarnedPaise: {
          $sum: {
            $cond: [
              {
                $and: [
                  { $eq: ["$status", "Confirmed"] },
                  { $eq: ["$paymentStatus", "Paid"] },
                ],
              },
              "$commissionPaise",
              0,
            ],
          },
        },
        lastBookingAt: { $max: "$createdAt" },
      },
    },
  ]);
  const agents = agencies.map((a) => ({
    ...a,
    id: String(a._id),
    active: a.status === "Active",
    totalBookings: 0,
    pendingBookings: 0,
    confirmedBookings: 0,
    cancelledBookings: 0,
    refundedBookings: 0,
    totalSalesPaise: 0,
    commissionEarnedPaise: 0,
    ...stats.find((s) => String(s._id) === String(a._id)),
    _id: a._id,
  }));
  return {
    agents,
    totals: {
      totalAgents: agents.length,
      activeAgents: agents.filter((a) => a.active).length,
      totalBookings: agents.reduce((n, a) => n + a.totalBookings, 0),
      totalSalesPaise: agents.reduce((n, a) => n + a.totalSalesPaise, 0),
      commissionEarnedPaise: agents.reduce(
        (n, a) => n + a.commissionEarnedPaise,
        0,
      ),
    },
  };
}

const summaryQuerySchema = z
  .object({
    from: dateOnly.optional(),
    to: dateOnly.optional(),
  })
  .strict()
  .refine(
    ({ from, to }) => (!from && !to) || (!!from && !!to && from <= to),
    "Provide both dates with end date following start date",
  );

type AgentSummaryEntry = {
  id: string;
  kind: "staff" | "agency";
  name: string;
  email?: string;
  status: string;
  commissionType: "Percent" | "Fixed";
  commissionRate: number;
  totalBookings: number;
  confirmedBookings: number;
  pendingBookings: number;
  cancelledBookings: number;
  confirmedAmountPaise: number;
  commissionCutPaise: number;
  netPayablePaise: number;
  lastBookingAt?: Date;
};

/** Summarize booking counts, sales, commission deductions, and net payable across internal booking staff and travel agencies. */
export async function agentCommissionSummary(
  operatorId: string,
  rawQuery: unknown = {},
) {
  const { from, to } = summaryQuerySchema.parse(rawQuery);
  const tenantId = new mongoose.Types.ObjectId(operatorId);
  const [agencies, staffUsers] = await Promise.all([
    M.SalesPartner.find({ operatorId: tenantId, kind: "Agent" })
      .sort({ createdAt: -1, _id: -1 })
      .lean(),
    M.User.find({
      operatorId: tenantId,
      role: { $in: ["booking_staff", "agent"] },
      $or: [{ salesPartnerId: { $exists: false } }, { salesPartnerId: null }],
    })
      .select("name email role active commissionType commissionRate")
      .sort({ createdAt: -1, _id: -1 })
      .lean(),
  ]);

  const agencyMap = new Map<string, any>();
  const staffMap = new Map<string, any>();
  const entries = new Map<string, AgentSummaryEntry>();

  for (const agency of agencies as any[]) {
    const id = String(agency._id);
    agencyMap.set(id, agency);
    entries.set(`agency:${id}`, {
      id,
      kind: "agency",
      name: agency.name,
      email: agency.email,
      status: agency.status || "Active",
      commissionType: agency.commissionType === "Fixed" ? "Fixed" : "Percent",
      commissionRate: Number(agency.commissionRate ?? 500),
      totalBookings: 0,
      confirmedBookings: 0,
      pendingBookings: 0,
      cancelledBookings: 0,
      confirmedAmountPaise: 0,
      commissionCutPaise: 0,
      netPayablePaise: 0,
    });
  }

  for (const staff of staffUsers as any[]) {
    const id = String(staff._id);
    staffMap.set(id, staff);
    entries.set(`staff:${id}`, {
      id,
      kind: "staff",
      name: staff.name,
      email: staff.email,
      status: staff.active === false ? "Inactive" : "Active",
      commissionType: staff.commissionType === "Fixed" ? "Fixed" : "Percent",
      commissionRate: Number(staff.commissionRate ?? 0),
      totalBookings: 0,
      confirmedBookings: 0,
      pendingBookings: 0,
      cancelledBookings: 0,
      confirmedAmountPaise: 0,
      commissionCutPaise: 0,
      netPayablePaise: 0,
    });
  }

  const agencyIds = agencies.map((a: any) => a._id);
  const staffIds = staffUsers.map((u: any) => u._id);

  if (agencyIds.length || staffIds.length) {
    const orFilter: Record<string, unknown>[] = [];
    if (agencyIds.length) {
      orFilter.push(
        { agentId: { $in: agencyIds } },
        { agentId: { $exists: false }, salesPartnerId: { $in: agencyIds } },
      );
    }
    if (staffIds.length) {
      orFilter.push({
        createdByUserId: { $in: staffIds },
        source: { $ne: "customer" },
      });
    }
    const bookingFilter: Record<string, unknown> = {
      operatorId: tenantId,
      $or: orFilter,
    };
    if (from && to) {
      const end = new Date(`${to}T00:00:00+05:30`);
      end.setTime(end.getTime() + 86_400_000);
      bookingFilter.createdAt = {
        $gte: new Date(`${from}T00:00:00+05:30`),
        $lt: end,
      };
    }

    const bookings: any[] = await M.Booking.find(bookingFilter)
      .select(
        "agentId salesPartnerId createdByUserId status paymentStatus source totalPaise grossPaise discountPaise commissionPaise commissionSnapshot createdAt",
      )
      .lean();

    for (const booking of bookings) {
      const linkedAgencyId = booking.agentId
        ? String(booking.agentId)
        : booking.salesPartnerId
          ? String(booking.salesPartnerId)
          : undefined;
      const agencyKey =
        linkedAgencyId && agencyMap.has(linkedAgencyId)
          ? `agency:${linkedAgencyId}`
          : undefined;
      const staffUserId = booking.createdByUserId
        ? String(booking.createdByUserId)
        : undefined;
      const key =
        agencyKey ||
        (staffUserId && staffMap.has(staffUserId) && booking.source !== "customer"
          ? `staff:${staffUserId}`
          : undefined);
      if (!key) continue;

      const entry = entries.get(key);
      if (!entry) continue;

      entry.totalBookings += 1;
      if (booking.status === "Confirmed") entry.confirmedBookings += 1;
      else if (booking.status === "Pending payment") entry.pendingBookings += 1;
      else if (booking.status === "Cancelled") entry.cancelledBookings += 1;

      if (!entry.lastBookingAt || booking.createdAt > entry.lastBookingAt) {
        entry.lastBookingAt = booking.createdAt;
      }

      if (booking.status === "Confirmed" && booking.paymentStatus === "Paid") {
        entry.confirmedAmountPaise += Number(booking.totalPaise || 0);
        const staffRule =
          entry.kind === "staff"
            ? {
                commissionType: entry.commissionType,
                commissionRate: entry.commissionRate,
              }
            : undefined;
        entry.commissionCutPaise += effectiveBookingCommissionPaise(
          booking,
          staffRule,
        );
      }
    }
  }

  const agents = [...entries.values()]
    .map((entry) => ({
      ...entry,
      netPayablePaise: Math.max(
        0,
        entry.confirmedAmountPaise - entry.commissionCutPaise,
      ),
    }))
    .sort(
      (a, b) =>
        b.confirmedAmountPaise - a.confirmedAmountPaise ||
        b.totalBookings - a.totalBookings ||
        a.name.localeCompare(b.name),
    );

  return {
    agents,
    totals: {
      totalAgents: agents.length,
      activeAgents: agents.filter((a) => a.status === "Active").length,
      totalBookings: agents.reduce((n, a) => n + a.totalBookings, 0),
      confirmedBookings: agents.reduce((n, a) => n + a.confirmedBookings, 0),
      pendingBookings: agents.reduce((n, a) => n + a.pendingBookings, 0),
      cancelledBookings: agents.reduce((n, a) => n + a.cancelledBookings, 0),
      confirmedAmountPaise: agents.reduce(
        (n, a) => n + a.confirmedAmountPaise,
        0,
      ),
      commissionCutPaise: agents.reduce((n, a) => n + a.commissionCutPaise, 0),
      netPayablePaise: agents.reduce((n, a) => n + a.netPayablePaise, 0),
    },
  };
}
