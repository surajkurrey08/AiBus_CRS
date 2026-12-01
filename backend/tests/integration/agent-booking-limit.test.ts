import { beforeAll, afterAll, beforeEach, it, expect } from "vitest";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import mongoose from "mongoose";
import { randomUUID } from "node:crypto";
import * as M from "../../src/models/index.js";
import {
  bookingAllowance,
  reserveBookingAllowance,
  changeBookingAllowance,
} from "../../src/services/agent-booking-limit.service.js";
import { bookingRecords } from "../../src/services/booking-records.service.js";
import type { Principal } from "../../src/utils/core.js";
let mongo: MongoMemoryReplSet;
let auth: Principal;
let admin: Principal;
beforeAll(async () => {
  mongo = await MongoMemoryReplSet.create({
    replSet: { count: 1 },
    binary: { version: "7.0.14" },
  });
  await mongoose.connect(mongo.getUri("agent_limits"));
  await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
});
afterAll(async () => {
  await mongoose.disconnect();
  await mongo.stop();
});
beforeEach(async () => {
  await Promise.all(
    Object.values(mongoose.models).map((m) => m.collection.deleteMany({})),
  );
  const operatorId = String(new mongoose.Types.ObjectId());
  const user = await M.User.create({
    operatorId,
    name: "Booking Agent",
    email: "agent@test.example",
    passwordHash: "test",
    role: "booking_staff",
  });
  auth = {
    operatorId,
    userId: String(user._id),
    role: "booking_staff",
    permissions: ["bookings:write"],
  } as Principal;
  admin = {
    ...auth,
    userId: String(new mongoose.Types.ObjectId()),
    role: "operator_admin",
  };
});
async function sale(amount: number, actor = auth, createdAt?: Date) {
  return mongoose.connection.transaction(async (session) => {
    await reserveBookingAllowance(actor, amount, session);
    const [b] = await M.Booking.create(
      [
        {
          operatorId: actor.operatorId,
          userId: actor.userId,
          createdByUserId: actor.userId,
          tripId: new mongoose.Types.ObjectId(),
          holdId: randomUUID(),
          reference: randomUUID(),
          grossPaise: amount,
          totalPaise: amount,
          idempotencyKey: randomUUID(),
          requestHash: "test",
          ...(createdAt ? { createdAt } : {}),
        },
      ],
      { session },
    );
    return b;
  });
}
it("allows exactly ₹3000, notifies operator, and rejects the next reservation", async () => {
  await sale(300000);
  expect(
    (await bookingAllowance(auth.operatorId!, auth.userId)).remainingPaise,
  ).toBe(0);
  expect(
    await M.Notification.countDocuments({ operatorId: auth.operatorId }),
  ).toBe(1);
  await expect(sale(1)).rejects.toMatchObject({ code: "AGENT_BOOKING_LIMIT" });
  expect(await M.Booking.countDocuments()).toBe(1);
});
it("serializes concurrent reservations so only one can cross the remaining threshold", async () => {
  const results = await Promise.allSettled([sale(200000), sale(200000)]);
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  expect(await M.Booking.countDocuments()).toBe(1);
});
it("rolls back allowance locks and notification when booking transaction fails", async () => {
  await expect(
    mongoose.connection.transaction(async (session) => {
      await reserveBookingAllowance(auth, 300000, session);
      throw new Error("abort");
    }),
  ).rejects.toThrow("abort");
  expect(
    (await bookingAllowance(auth.operatorId!, auth.userId)).usedPaise,
  ).toBe(0);
  expect(await M.Notification.countDocuments()).toBe(0);
});
it("only the owning operator admin can restore or remove limits, preserving an audit", async () => {
  await sale(300000);
  const current = await bookingAllowance(auth.operatorId!, auth.userId);
  const body = {
    restorePaise: 100000,
    receivedPaise: 285000,
    reference: "Bank receipt 123",
    revision: current.revision,
  };
  await expect(
    changeBookingAllowance(auth, auth.userId, body),
  ).rejects.toMatchObject({ code: "FORBIDDEN" });
  await expect(
    changeBookingAllowance(
      { ...admin, operatorId: String(new mongoose.Types.ObjectId()) },
      auth.userId,
      body,
    ),
  ).rejects.toMatchObject({ code: "NOT_FOUND" });
  const restored = await changeBookingAllowance(admin, auth.userId, body);
  expect(restored?.remainingPaise).toBe(100000);
  await expect(
    changeBookingAllowance(admin, auth.userId, body),
  ).rejects.toMatchObject({ code: "LIMIT_CHANGED" });
  await sale(100000);
  const latest = await bookingAllowance(auth.operatorId!, auth.userId);
  await changeBookingAllowance(admin, auth.userId, {
    limitPaise: null,
    reference: "Unlimited approved",
    revision: latest.revision,
  });
  await sale(900000);
  expect(
    await M.Audit.countDocuments({ action: "agent.booking-limit.change" }),
  ).toBe(2);
});
it("counts reservations across all dates without an automatic reset", async () => {
  const old = await sale(100000, auth, new Date(Date.now() - 86400000 * 2));
  await M.Booking.updateOne({ _id: old._id }, { status: "Cancelled" });
  const today = await sale(200000);
  await M.Booking.updateOne({ _id: today._id }, { status: "Cancelled" });
  expect(
    (await bookingAllowance(auth.operatorId!, auth.userId)).usedPaise,
  ).toBe(300000);
  await expect(sale(1)).rejects.toMatchObject({ code: "AGENT_BOOKING_LIMIT" });
  const value = await bookingAllowance(auth.operatorId!, auth.userId);
  await changeBookingAllowance(admin, auth.userId, {
    restorePaise: 100000,
    receivedPaise: 285000,
    reference: "Verified remittance",
    revision: value.revision,
  });
  // An old daily marker must not expire a restored cumulative allowance.
  await M.User.updateOne(
    { _id: auth.userId },
    { bookingAllowanceDay: "2020-01-01" },
  );
  expect(
    (await bookingAllowance(auth.operatorId!, auth.userId)).remainingPaise,
  ).toBe(100000);
  await sale(100000);
});
it("history filters by actor and booking dates, retaining commission details", async () => {
  await sale(50000);
  await M.Booking.create({
    operatorId: auth.operatorId,
    userId: admin.userId,
    createdByUserId: admin.userId,
    tripId: new mongoose.Types.ObjectId(),
    holdId: randomUUID(),
    reference: randomUUID(),
    grossPaise: 60000,
    totalPaise: 60000,
    idempotencyKey: randomUUID(),
    requestHash: "test",
  });
  const report = await bookingRecords(
    auth.operatorId!,
    {},
    { staffUserId: auth.userId },
    true,
  );
  expect(report.bookings).toHaveLength(1);
  const found = await bookingRecords(
    auth.operatorId!,
    { q: report.bookings[0].reference },
    { staffUserId: auth.userId },
    true,
  );
  expect(found.bookings).toHaveLength(1);
  const notFound = await bookingRecords(
    auth.operatorId!,
    { q: "[.*]" },
    { staffUserId: auth.userId },
    true,
  );
  expect(notFound.bookings).toHaveLength(0);
  const otherActor = await bookingRecords(
    auth.operatorId!,
    { q: report.bookings[0].reference },
    { staffUserId: admin.userId },
    true,
  );
  expect(otherActor.bookings).toHaveLength(0);
  const empty = await bookingRecords(
    auth.operatorId!,
    { from: "2020-01-01", to: "2020-01-02" },
    { staffUserId: auth.userId },
    true,
  );
  expect(empty.bookings).toHaveLength(0);
});
