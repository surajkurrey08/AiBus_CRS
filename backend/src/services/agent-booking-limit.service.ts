import mongoose from "mongoose";
import { createHash } from "node:crypto";
import * as M from "../models/index.js";
import { fail, type Principal } from "../utils/core.js";
import { effectiveBookingCommissionPaise } from "./commission.service.js";

export const isBookingAgent = (role: string) =>
  ["agent", "booking_staff"].includes(role);
function period() {
  const day = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  return { day };
}
export async function bookingAllowance(
  operatorId: string,
  userId: string,
  session?: mongoose.ClientSession,
) {
  const user = await M.User.findOne({
    _id: userId,
    operatorId,
    role: { $in: ["agent", "booking_staff"] },
  })
    .session(session || null)
    .lean();
  if (!user) return fail(404, "NOT_FOUND", "Booking agent not found");
  const { day } = period();
  // Count every accepted reservation, including pending/cancelled ones. Retries and
  // cancellations cannot recycle sales allowance; only an operator can restore it.
  const rows: any[] = await M.Booking.find({
    operatorId,
    createdByUserId: userId,
  })
    .select("totalPaise grossPaise discountPaise commissionPaise commissionSnapshot status paymentStatus source")
    .session(session || null)
    .lean();
  const usedPaise = rows.reduce((n, b) => n + Number(b.totalPaise || 0), 0);
  const paid = rows.filter(
    (b) => b.status === "Confirmed" && b.paymentStatus === "Paid",
  );
  const confirmedPaise = paid.reduce(
    (n, b) => n + Number(b.totalPaise || 0),
    0,
  );
  const staffRule = user.salesPartnerId
    ? undefined
    : {
        commissionType:
          typeof user.commissionType === "string"
            ? user.commissionType
            : undefined,
        commissionRate:
          typeof user.commissionRate === "number"
            ? user.commissionRate
            : undefined,
      };
  const commissionPaise = paid.reduce(
    (n, b) => n + effectiveBookingCommissionPaise(b, staffRule),
    0,
  );
  // Retain a previously configured value without a destructive data migration.
  const configured = user.bookingLimitPaise !== undefined
    ? user.bookingLimitPaise : user.dailyBookingLimitPaise;
  const limitPaise = configured === null ? null : Number(configured ?? 300000);
  const allowancePaise = Number(user.bookingAllowancePaise || 0);
  return {
    day,
    mode: "cumulative",
    limitPaise,
    allowancePaise,
    usedPaise,
    remainingPaise:
      limitPaise === null
        ? null
        : Math.max(0, limitPaise + allowancePaise - usedPaise),
    confirmedPaise,
    commissionPaise,
    netPayablePaise: Math.max(0, confirmedPaise - commissionPaise),
    revision: Number(user.bookingLimitRevision || 0),
  };
}
export async function reserveBookingAllowance(
  auth: Principal,
  amount: number,
  session: mongoose.ClientSession,
) {
  if (!isBookingAgent(auth.role)) return;
  // Serializes reservations and operator allowance changes on the same document.
  const locked = await M.User.updateOne(
    { _id: auth.userId, operatorId: auth.operatorId, active: true },
    { $inc: { bookingLimitRevision: 1 } },
    { session },
  );
  if (!locked.matchedCount)
    fail(403, "FORBIDDEN", "Agent account is unavailable");
  const value = await bookingAllowance(auth.operatorId!, auth.userId, session);
  if (value.remainingPaise !== null && amount > value.remainingPaise)
    fail(
      409,
      "AGENT_BOOKING_LIMIT",
      "Booking limit exceeded. Ask your operator to increase the limit or verify your remittance and restore allowance.",
    );
  if (value.remainingPaise === amount) await notifyLimitReached(auth, session);
}
export async function notifyLimitReached(
  auth: Principal,
  session?: mongoose.ClientSession,
) {
  const user = await M.User.findOne({
    _id: auth.userId,
    operatorId: auth.operatorId,
  })
    .select("name email bookingAllowancePaise bookingLimitPaise dailyBookingLimitPaise")
    .session(session || null)
    .lean();
  const title = `Agent booking limit reached: ${user?.name || auth.userId}`;
  const cycle = Number(user?.bookingAllowancePaise || 0);
  const notificationId = new mongoose.Types.ObjectId(createHash("sha256").update(`${auth.operatorId}:${auth.userId}:${cycle}:${user?.bookingLimitPaise ?? user?.dailyBookingLimitPaise ?? 300000}`).digest("hex").slice(0, 24));
  await M.Notification.updateOne(
    { _id: notificationId, operatorId: auth.operatorId },
    {
      $setOnInsert: {
        title,
        message: `${user?.name || "Agent"} (${user?.email || auth.userId}) cannot make further bookings within the remaining allowance. This limit does not reset daily. Review their bookings and remittance before restoring allowance.`,
      },
    },
    { upsert: true, session },
  );
}
export async function changeBookingAllowance(
  auth: Principal,
  userId: string,
  input: {
    limitPaise?: number | null;
    restorePaise?: number;
    receivedPaise?: number;
    reference: string;
    revision: number;
  },
) {
  if (auth.role !== "operator_admin" || !auth.operatorId)
    fail(403, "FORBIDDEN", "Only the operator admin can change booking limits");
  return mongoose.connection.transaction(async (session) => {
    const before = await bookingAllowance(auth.operatorId!, userId, session);
    if (before.revision !== input.revision)
      fail(409, "LIMIT_CHANGED", "Allowance changed. Reload and review again");
    const changes: Record<string, unknown> = {};
    if (input.limitPaise !== undefined)
      changes.bookingLimitPaise = input.limitPaise;
    if (input.restorePaise) {
      changes.bookingAllowancePaise =
        before.allowancePaise + input.restorePaise;
    }
    const updated = await M.User.updateOne(
      {
        _id: userId,
        operatorId: auth.operatorId,
        ...(before.revision
          ? { bookingLimitRevision: before.revision }
          : {
              $or: [
                { bookingLimitRevision: 0 },
                { bookingLimitRevision: { $exists: false } },
              ],
            }),
      },
      { $set: changes, $inc: { bookingLimitRevision: 1 } },
      { session },
    );
    if (!updated.matchedCount)
      fail(409, "LIMIT_CHANGED", "Allowance changed. Reload and review again");
    await M.Audit.create(
      [
        {
          operatorId: auth.operatorId,
          actorId: auth.userId,
          action: "agent.booking-limit.change",
          resource: "user",
          resourceId: userId,
          metadata: { before, ...input, receiptAcknowledgementOnly: true },
        },
      ],
      { session },
    );
    return bookingAllowance(auth.operatorId!, userId, session);
  });
}
