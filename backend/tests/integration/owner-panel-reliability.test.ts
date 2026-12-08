import { beforeAll, beforeEach, afterAll, afterEach, expect, it } from "vitest";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import mongoose from "mongoose";
import request from "supertest";
import * as M from "../../src/models/index.js";
import { createApp } from "../../src/app.js";
import { readConfig } from "../../src/config/env.js";
import { hashPassword } from "../../src/modules/auth/index.js";
import { buildOwnerContextByProfileId } from "../../src/modules/owner-panel/services/owner-admin.service.js";
import {
  createEmergencyIncident,
  createBreakdown,
  transitionIncidentStatus,
} from "../../src/modules/owner-panel/services/owner-emergency-core.service.js";
import {
  createReplacementRequest,
  approveReplacementVehicle,
  createTowingRequest,
  updateTowingRequest,
  createMechanicAssistance,
} from "../../src/modules/owner-panel/services/owner-assistance-replacement.service.js";
import { migratePhase3Reliability } from "../../src/modules/owner-panel/migrations/phase3-reliability.js";
import {
  replacementLifecycle,
  safetyClearanceLifecycle,
  reconcileEmergencyReservations,
} from "../../src/modules/owner-panel/services/owner-emergency-lifecycle.service.js";
import {
  setEmergencyFailureInjector,
  recoverEmergencyOperations,
} from "../../src/modules/owner-panel/services/owner-workflow.service.js";
import {
  queueEmergencyNotification,
  deliverEmergencyNotifications,
} from "../../src/modules/owner-panel/services/owner-notification-outbox.service.js";
import { reliableEscalationSweep } from "../../src/modules/owner-panel/services/owner-escalation-reliable.service.js";
import { persistValidatedLocationEvent } from "../../src/modules/owner-panel/services/owner-tracking.service.js";

let mongo: MongoMemoryReplSet, passwordHash: string;
let ctx: any,
  owner: any,
  user: any,
  operator: any,
  original: any,
  cars: any[],
  trip: any,
  booking: any,
  incident: any;
let ownerToken: string;
const config = readConfig({
  NODE_ENV: "test",
  MONGODB_URI: "mongodb://127.0.0.1/reliability_test",
  JWT_SECRET: "r".repeat(64),
  WEB_ORIGIN: "http://127.0.0.1:5173",
});
const app = createApp(config, { check: async () => true }, async () => true);
const date = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(
    new Date(),
  );
beforeAll(async () => {
  mongo = await MongoMemoryReplSet.create({
    binary: { version: "7.0.14" },
    replSet: { count: 1 },
  });
  await mongoose.connect(mongo.getUri("reliability_test"));
  await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
  passwordHash = await hashPassword("StrongPass@2026");
});
beforeEach(async () => {
  // Only this disposable in-memory database is reset; production append-only
  // model guards remain enabled for the application under test.
  await Promise.all(
    Object.values(mongoose.models).map((m) => m.collection.deleteMany({})),
  );
  operator = await M.Operator.create({
    company: "Reliability Operator",
    email: "op@reliability.test",
    status: "approved",
  });
  owner = await M.OwnerProfile.create({
    name: "Reliability Owner",
    email: "owner@reliability.test",
  });
  user = await M.User.create({
    name: "Owner",
    email: owner.email,
    role: "vehicle_owner",
    passwordHash,
    ownerProfileId: owner._id,
    active: true,
    ownerPermissions: M.defaultOwnerPermissions,
  });
  cars = [];
  for (let i = 0; i < 4; i++) {
    const car = await M.Car.create({
      operatorId: operator._id,
      ownerProfileId: owner._id,
      registration: `MH12R100${i}`,
      registrationNumber: `MH12R100${i}`,
      make: "Toyota",
      model: "Innova",
      status: "Active",
      totalPhysicalSeats: 8,
      bookablePassengerCapacity: 7,
    });
    await M.VehicleAssignment.create({
      ownerProfileId: owner._id,
      operatorId: operator._id,
      vehicleId: car._id,
      vehicleKind: "Car",
      status: "Active",
    });
    cars.push(car);
  }
  original = cars[0];
  const route = await M.Route.create({
    operatorId: operator._id,
    source: "Pune",
    destination: "Mumbai",
    departure: "09:00",
    arrival: "13:00",
    durationMinutes: 240,
    status: "Active",
  });
  trip = await M.Trip.create({
    operatorId: operator._id,
    routeId: route._id,
    carId: original._id,
    journeyDate: date(),
    departureAt: new Date(Date.now() - 60000),
    arrivalAt: new Date(Date.now() + 3600000),
    status: "On Road",
    seats: [
      { number: "1", state: "booked" },
      { number: "2", state: "booked" },
    ],
    baseFarePaise: 10000,
  });
  booking = await M.Booking.create({
    operatorId: operator._id,
    tripId: trip._id,
    userId: user._id,
    holdId: "rel-hold",
    idempotencyKey: "rel-booking",
    requestHash: "hash",
    reference: "REL-PNR",
    pnr: "REL-PNR",
    passengers: [
      { name: "One", seat: "1" },
      { name: "Two", seat: "2" },
    ],
    totalPaise: 20000,
    grossPaise: 20000,
    status: "Confirmed",
    paymentStatus: "Paid",
    source: "operator",
  });
  ctx = await buildOwnerContextByProfileId(String(owner._id));
  ctx.permissions = new Set(user.ownerPermissions);
  const logged = await request(app)
    .post("/api/v1/auth/login")
    .set("X-Aibus-Client", "owner")
    .send({ email: owner.email, password: "StrongPass@2026" });
  expect(logged.status, JSON.stringify(logged.body)).toBe(200);
  ownerToken = logged.body.data.accessToken;
  incident = await createEmergencyIncident(
    ctx,
    {
      vehicleId: String(original._id),
      tripId: String(trip._id),
      incidentType: "Mechanical Breakdown",
      severity: "High",
      description: "Vehicle needs roadside assistance",
      idempotencyKey: "fixture-incident",
    },
    { role: "vehicle_owner", id: String(user._id) },
  );
});
afterEach(() => setEmergencyFailureInjector());
afterAll(async () => {
  await mongoose.disconnect();
  await mongo?.stop();
});

async function replacement(car = cars[1]) {
  const req = await createReplacementRequest(ctx, {
    incidentId: incident.id,
    originalTripId: String(trip._id),
    transferLocation: "Roadside stop",
    requiredCapacity: 1,
    passengerCount: 2,
  });
  await approveReplacementVehicle(ctx, req.id, {
    replacementVehicleId: String(car._id),
    ownerApproved: true,
    operatorApproved: true,
  });
  return req;
}
let counter = 0;
const action = (req: any, action: string, rest: any = {}) =>
  replacementLifecycle(ctx, req.id, {
    action,
    notes: "Verified coordinator action",
    idempotencyKey: `test-action-${++counter}`,
    ...rest,
  });
const passenger = (index: number, seat = String(index + 1)) => ({
  bookingId: String(booking._id),
  passengerIndex: index,
  seat,
});
async function allocated(indices = [0, 1], car = cars[1]) {
  const req = await replacement(car);
  await action(req, "allocate", {
    passengers: indices.map((i) => passenger(i)),
  });
  return req;
}
async function recorded(req: any) {
  await action(req, "start");
  const rows = await M.EmergencyPassengerAllocation.find({
    replacementRequestId: req.id,
  }).lean();
  await action(req, "record", {
    allocationIds: rows.map((a: any) => String(a._id)),
  });
}
async function evidence() {
  const critical: any = await createEmergencyIncident(
    ctx,
    {
      vehicleId: String(cars[3]._id),
      incidentType: "Vehicle Accident",
      severity: "Critical",
      description: "Accident damage requires repair",
      idempotencyKey: "critical-hold",
    },
    { role: "vehicle_owner", id: ctx.userId },
  );
  const hold: any = await M.AccidentSafetyClearance.findOne({
    incidentId: critical.id,
  }).lean();
  const attachment: any = await M.OwnerPrivateAttachment.create({
    ownerProfileId: owner._id,
    vehicleId: cars[3]._id,
    module: "safety",
    storageKey: "test-evidence.pdf",
    originalName: "evidence.pdf",
    mimeType: "application/pdf",
    sizeBytes: 1,
    uploadedBy: user._id,
  });
  const inspection: any = await M.VehicleSafetyInspection.create({
    ownerProfileId: owner._id,
    vehicleId: cars[3]._id,
    inspectionDateIst: date(),
    inspectorName: "Qualified inspector",
    checklistResults: [{ category: "Brakes", result: "Passed" }],
    overallResult: "Passed",
    severity: "None",
  });
  const repair: any = await M.VehicleMaintenanceRecord.create({
    ownerProfileId: owner._id,
    vehicleId: cars[3]._id,
    category: "Accident Repair",
    problemDescription: "Post accident repairs completed",
    serviceDate: date(),
    status: "Completed",
  });
  const input = {
    inspectionId: String(inspection._id),
    repairId: String(repair._id),
    documents: [String(attachment._id)],
    findings: "All critical checks passed",
    notes: "Inspected and reviewed",
  };
  const step = (status: string, rest: any = {}) =>
    safetyClearanceLifecycle(ctx, String(hold._id), {
      status,
      idempotencyKey: `safety-${++counter}`,
      notes: "Coordinator safety action",
      ...rest,
    });
  await step("Inspection Pending");
  await step("Inspection In Progress");
  return { hold, input, step };
}

it("completes transfer, continuation, safe arrival and preserves booking/payment identity", async () => {
  const req = await allocated();
  await recorded(req);
  await action(req, "complete");
  await action(req, "journey");
  expect(
    (await M.EmergencyReservation.findOne({ replacementRequestId: req.id }))
      ?.status,
  ).toBe("Converted to Trip Assignment");
  await action(req, "arrived");
  const reservation: any = await M.EmergencyReservation.findOne({
    replacementRequestId: req.id,
  }).lean();
  expect(reservation.status).toBe("Released");
  expect(reservation.activeVehicleId).toBeUndefined();
  expect(await M.Booking.countDocuments({ pnr: "REL-PNR" })).toBe(1);
  expect((await M.Booking.findById(booking._id))?.totalPaise).toBe(20000);
  await transitionIncidentStatus(
    ctx,
    incident.id,
    { status: "Resolved" },
    { role: "vehicle_owner", id: ctx.userId },
  );
});
it("records a partial transfer with passengers still awaiting boarding", async () => {
  const req = await allocated();
  await action(req, "start");
  const rows: any[] = await M.EmergencyPassengerAllocation.find({
    replacementRequestId: req.id,
  }).lean();
  await action(req, "record", { allocationIds: [String(rows[0]._id)] });
  expect(
    await M.EmergencyPassengerAllocation.countDocuments({
      status: "Transferring",
    }),
  ).toBe(1);
  await expect(action(req, "complete")).rejects.toMatchObject({
    code: "TRANSFER_INCOMPLETE",
  });
});
it("prevents duplicate passenger transfers and allocation into another replacement", async () => {
  const req = await allocated([0]);
  await recorded(req);
  const row: any = await M.EmergencyPassengerAllocation.findOne({
    replacementRequestId: req.id,
  });
  await expect(
    action(req, "record", { allocationIds: [String(row._id)] }),
  ).rejects.toMatchObject({ code: "PASSENGER_ALREADY_TRANSFERRED" });
  const other = await replacement(cars[2]);
  await expect(
    action(other, "allocate", { passengers: [passenger(0)] }),
  ).rejects.toMatchObject({ code: "PASSENGER_ALREADY_ALLOCATED" });
});
it("allocates different passengers across multiple replacement vehicles", async () => {
  await allocated([0], cars[1]);
  await allocated([1], cars[2]);
  expect(
    await M.EmergencyPassengerAllocation.countDocuments({
      incidentId: incident.id,
    }),
  ).toBe(2);
  expect(
    await M.EmergencyReservation.countDocuments({
      activeVehicleId: { $exists: true },
    }),
  ).toBe(2);
});
it("releases unused reservation idempotently", async () => {
  const req = await replacement();
  await action(req, "release");
  await action(req, "release");
  expect(
    (await M.EmergencyReservation.findOne({ replacementRequestId: req.id }))
      ?.status,
  ).toBe("Released");
});
it("expires unused reservations and cancels stale seat allocations", async () => {
  const req = await allocated();
  await M.EmergencyReservation.updateOne(
    { replacementRequestId: req.id },
    { $set: { expiresAt: new Date(0) } },
  );
  expect((await reconcileEmergencyReservations()).released).toBe(1);
  expect((await reconcileEmergencyReservations()).released).toBe(0);
  expect(
    await M.EmergencyPassengerAllocation.countDocuments({
      status: "Allocated",
    }),
  ).toBe(0);
});
it("prevents unsafe release and expiry while passengers are boarding or travelling", async () => {
  const req = await allocated();
  await recorded(req);
  await action(req, "complete");
  await action(req, "journey");
  await expect(action(req, "release")).rejects.toMatchObject({
    code: "PASSENGERS_ON_BOARD",
  });
  await M.EmergencyReservation.updateOne(
    { replacementRequestId: req.id },
    { $set: { expiresAt: new Date(0) } },
  );
  await reconcileEmergencyReservations();
  expect(
    await M.EmergencyReservation.countDocuments({
      activeVehicleId: cars[1]._id,
    }),
  ).toBe(1);
});
it("serializes competing replacement reservations for the same vehicle", async () => {
  const create = () =>
    createReplacementRequest(ctx, {
      incidentId: incident.id,
      transferLocation: "Roadside",
      requiredCapacity: 1,
    });
  const a = await create(),
    b = await create();
  const results = await Promise.allSettled(
    [a, b].map((r) =>
      approveReplacementVehicle(ctx, r.id, {
        replacementVehicleId: String(cars[1]._id),
        ownerApproved: true,
        operatorApproved: true,
      }),
    ),
  );
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  expect(
    await M.EmergencyReservation.countDocuments({
      activeVehicleId: cars[1]._id,
    }),
  ).toBe(1);
});
it.each(["cancel", "reject", "fail"])(
  "cleans reservation and allocations on %s",
  async (actionName) => {
    const req = await allocated();
    await action(req, actionName);
    expect(
      await M.EmergencyReservation.countDocuments({
        activeVehicleId: cars[1]._id,
      }),
    ).toBe(0);
    expect(
      await M.EmergencyPassengerAllocation.countDocuments({
        activeSeatKey: { $exists: true },
      }),
    ).toBe(0);
  },
);
it("retains critical accident safety hold after incident resolution", async () => {
  const { hold } = await evidence();
  const critical: any = await M.EmergencyIncident.findById(hold.incidentId);
  await transitionIncidentStatus(
    ctx,
    String(critical._id),
    { status: "Acknowledged" },
    { role: "vehicle_owner", id: ctx.userId },
  );
  await transitionIncidentStatus(
    ctx,
    String(critical._id),
    { status: "Resolved" },
    { role: "vehicle_owner", id: ctx.userId },
  );
  expect((await M.Car.findById(cars[3]._id))?.status).toBe("Under Maintenance");
});
it("denies owner safety clearance approval and validates required evidence", async () => {
  const { hold, step, input } = await evidence();
  await expect(step("Awaiting Approval")).rejects.toMatchObject({
    code: "EVIDENCE_REQUIRED",
  });
  await step("Awaiting Approval", input);
  await expect(step("Cleared for Service", input)).rejects.toMatchObject({
    code: "APPROVER_REQUIRED",
  });
  expect((await M.AccidentSafetyClearance.findById(hold._id))?.status).toBe(
    "Awaiting Approval",
  );
});
it("records inspection evidence, authorized approval and complete audit history", async () => {
  const { hold, step, input } = await evidence();
  await step("Awaiting Approval", input);
  const admin = { ...ctx, user: { role: "super_admin" } };
  await safetyClearanceLifecycle(admin, String(hold._id), {
    ...input,
    status: "Cleared for Service",
    idempotencyKey: "admin-clearance",
  });
  const row: any = await M.AccidentSafetyClearance.findById(hold._id);
  expect(row.history.map((h: any) => h.status)).toEqual([
    "Safety Hold",
    "Inspection Pending",
    "Inspection In Progress",
    "Awaiting Approval",
    "Cleared for Service",
  ]);
  expect(row.approvalAuthority).toBe(ctx.userId);
  expect(await M.Audit.countDocuments({ resourceId: String(hold._id) })).toBe(
    4,
  );
});
it("rejects safety clearance while another unresolved critical defect exists", async () => {
  const { step, input } = await evidence();
  await M.VehicleSafetyInspection.create({
    ownerProfileId: owner._id,
    vehicleId: cars[3]._id,
    inspectionDateIst: date(),
    checklistResults: [{ category: "Steering", result: "Failed" }],
    overallResult: "Failed",
    severity: "Critical",
    dispatchBlocked: true,
  });
  await expect(step("Awaiting Approval", input)).rejects.toMatchObject({
    code: "UNRESOLVED_RESTRICTIONS",
  });
});
it.each(["transferWritten", "afterWrites"])(
  "rolls back and recovers passenger transfer crash at %s",
  async (point) => {
    const req = await replacement();
    let failed = false;
    setEmergencyFailureInjector((p, k) => {
      if (!failed && p === point && k === "replacementLifecycle") {
        failed = true;
        throw Error("injected crash");
      }
    });
    await expect(
      action(req, "allocate", { passengers: [passenger(0)] }),
    ).rejects.toThrow("injected crash");
    expect(await M.EmergencyPassengerAllocation.countDocuments({})).toBe(0);
    setEmergencyFailureInjector();
    await M.EmergencyOperation.updateMany(
      { state: "Retry Scheduled" },
      { $set: { nextAttemptAt: new Date(0) } },
    );
    await recoverEmergencyOperations();
    expect(await M.EmergencyPassengerAllocation.countDocuments({})).toBe(1);
  },
);
it("recovers reservation crash without orphaning inventory", async () => {
  const req = await createReplacementRequest(ctx, {
    incidentId: incident.id,
    transferLocation: "Roadside",
    requiredCapacity: 1,
    idempotencyKey: "crash-reservation-request",
  });
  setEmergencyFailureInjector((p) => {
    if (p === "reservationWritten") throw Error("reservation crash");
  });
  await expect(
    approveReplacementVehicle(ctx, req.id, {
      replacementVehicleId: String(cars[1]._id),
      ownerApproved: true,
      operatorApproved: true,
    }),
  ).rejects.toThrow();
  expect(await M.EmergencyReservation.countDocuments({})).toBe(0);
  setEmergencyFailureInjector();
  await M.EmergencyOperation.updateMany(
    { state: "Retry Scheduled" },
    { $set: { nextAttemptAt: new Date(0) } },
  );
  await recoverEmergencyOperations();
  expect(
    await M.EmergencyReservation.countDocuments({
      activeVehicleId: cars[1]._id,
    }),
  ).toBe(1);
});
it("recovers interrupted incident expense creation without duplicate ledger records", async () => {
  setEmergencyFailureInjector((p, k) => {
    if (p === "afterWrites" && k === "createBreakdown")
      throw Error("expense crash");
  });
  await expect(
    createBreakdown(ctx, {
      vehicleId: String(cars[2]._id),
      location: "Roadside",
      category: "Battery Failure",
      problemDescription: "Battery repair",
      repairCostPaise: 12000,
      idempotencyKey: "breakdown-crash-key",
    }),
  ).rejects.toThrow();
  expect(await M.VehicleExpense.countDocuments({})).toBe(0);
  setEmergencyFailureInjector();
  await M.EmergencyOperation.updateMany(
    { state: "Retry Scheduled" },
    { $set: { nextAttemptAt: new Date(0) } },
  );
  await recoverEmergencyOperations();
  expect(
    await M.VehicleExpense.countDocuments({ sourceModule: "Breakdown" }),
  ).toBe(1);
});
it("recovers abandoned worker leases and returns committed response after client disconnect", async () => {
  const req = await replacement();
  const input = {
    action: "allocate",
    notes: "Verified passenger",
    passengers: [passenger(0)],
    idempotencyKey: "commit-disconnect-key",
  };
  setEmergencyFailureInjector((p, k) => {
    if (p === "afterCommit" && k === "replacementLifecycle")
      throw Error("client disconnected");
  });
  await expect(replacementLifecycle(ctx, req.id, input)).rejects.toThrow();
  setEmergencyFailureInjector();
  await replacementLifecycle(ctx, req.id, input);
  expect(await M.EmergencyPassengerAllocation.countDocuments({})).toBe(1);
  await M.EmergencyOperation.updateMany(
    { kind: "replacementLifecycle" },
    {
      $set: {
        state: "Processing",
        leaseUntil: new Date(0),
        nextAttemptAt: new Date(0),
      },
    },
  );
  await recoverEmergencyOperations();
  expect(await M.EmergencyPassengerAllocation.countDocuments({})).toBe(1);
});
it("prevents duplicate notifications and multiple workers sending the same delivery", async () => {
  await Promise.all([
    queueEmergencyNotification(
      { ...incident, _id: incident.id },
      "dedupe-event",
      "Alert",
      "Emergency update",
    ),
    queueEmergencyNotification(
      { ...incident, _id: incident.id },
      "dedupe-event",
      "Alert",
      "Emergency update",
    ),
  ]);
  const sender = async () => ({ messageId: "provider-ref" });
  await Promise.all([
    deliverEmergencyNotifications(config, sender),
    deliverEmergencyNotifications(config, sender),
  ]);
  expect(
    await M.EmergencyNotificationDelivery.countDocuments({
      eventKey: "dedupe-event",
      recipientRole: "owner",
      channel: "inApp",
    }),
  ).toBe(1);
  expect(
    (
      await M.EmergencyNotificationDelivery.findOne({
        eventKey: "dedupe-event",
        channel: "inApp",
        recipientRole: "owner",
      })
    )?.attempts,
  ).toBe(1);
});
it("persists retry backoff then successful SMTP acceptance without inventing delivery", async () => {
  const smtp = {
    ...config,
    SMTP_HOST: "smtp.test",
    MAIL_FROM: "sender@test.invalid",
  };
  await queueEmergencyNotification(
    { ...incident, _id: incident.id },
    "retry-event",
    "Alert",
    "Emergency update",
    { email: true },
  );
  await deliverEmergencyNotifications(smtp, async () => {
    throw Error("Provider unavailable");
  });
  const failed: any = await M.EmergencyNotificationDelivery.findOne({
    eventKey: "retry-event",
    channel: "email",
    recipientRole: "owner",
  });
  expect(failed.status).toBe("Retry Scheduled");
  expect(failed.failureReason).toContain("unavailable");
  await M.EmergencyNotificationDelivery.updateMany(
    { eventKey: "retry-event" },
    { $set: { nextAttemptAt: new Date(0) } },
  );
  await deliverEmergencyNotifications(smtp, async () => ({
    messageId: "real-provider-reference",
  }));
  const sent: any = await M.EmergencyNotificationDelivery.findById(failed._id);
  expect(sent.status).toBe("Sent");
  expect(sent.deliveredAt).toBeUndefined();
  expect(sent.providerMessageId).toBe("real-provider-reference");
});
it("retains permanently failed delivery and uncertain worker outcomes for manual review", async () => {
  await queueEmergencyNotification(
    { ...incident, _id: incident.id },
    "dead-letter",
    "Alert",
    "Emergency update",
    { email: true },
  );
  await M.EmergencyNotificationDelivery.updateMany(
    { channel: "email" },
    { $set: { maxAttempts: 1 } },
  );
  await deliverEmergencyNotifications(
    { ...config, SMTP_HOST: "smtp.test", MAIL_FROM: "sender@test.invalid" },
    async () => {
      throw Error("Provider rejected");
    },
  );
  expect(
    await M.EmergencyNotificationDelivery.countDocuments({
      status: "Permanently Failed",
    }),
  ).toBeGreaterThan(0);
  await M.EmergencyNotificationDelivery.updateOne(
    { eventKey: "dead-letter", channel: "email", recipientRole: "owner" },
    { $set: { status: "Processing", leaseUntil: new Date(0) } },
  );
  await deliverEmergencyNotifications(config);
  expect(
    (
      await M.EmergencyNotificationDelivery.findOne({
        eventKey: "dead-letter",
        channel: "email",
        recipientRole: "owner",
      })
    )?.failureReason,
  ).toContain("uncertain");
});
it("marks unconfigured channels Skipped rather than Delivered", async () => {
  await queueEmergencyNotification(
    { ...incident, _id: incident.id },
    "unconfigured",
    "Alert",
    "Emergency update",
    { email: true, sms: true, whatsapp: true, push: true },
  );
  await deliverEmergencyNotifications(config);
  expect(
    await M.EmergencyNotificationDelivery.countDocuments({
      eventKey: "unconfigured",
      status: "Delivered",
    }),
  ).toBe(0);
  expect(
    await M.EmergencyNotificationDelivery.countDocuments({
      eventKey: "unconfigured",
      status: "Skipped",
    }),
  ).toBe(10);
});
it("retrieves missed in-app notifications after disconnect with owner isolation", async () => {
  await deliverEmergencyNotifications(config);
  const res = await request(app)
    .get("/api/v1/owner/emergency/workflows")
    .set("Authorization", `Bearer ${ownerToken}`);
  expect(res.status).toBe(200);
  expect(res.body.data.notifications.length).toBeGreaterThan(0);
  const other = await M.OwnerProfile.create({
    name: "Other",
    email: "other@test.invalid",
  });
  const otherUser = await M.User.create({
    name: "Other",
    email: other.email,
    passwordHash,
    role: "vehicle_owner",
    ownerProfileId: other._id,
    active: true,
  });
  const login = await request(app)
    .post("/api/v1/auth/login")
    .set("X-Aibus-Client", "owner")
    .send({ email: otherUser.email, password: "StrongPass@2026" });
  const cross = await request(app)
    .post(
      `/api/v1/owner/emergency/workflows/replacements/${(await replacement()).id}`,
    )
    .set("Authorization", `Bearer ${login.body.data.accessToken}`)
    .send({
      action: "cancel",
      notes: "Cross owner attempt",
      idempotencyKey: "cross-owner-key",
    });
  expect(cross.status).toBe(404);
});
it("recovers escalation from persistent incident state without repeated events", async () => {
  await M.EmergencyEscalationConfig.updateOne(
    { ownerProfileId: owner._id },
    {
      $set: {
        acknowledgeWithinMinutes: 1,
        channels: { inApp: true, email: false, sms: false, whatsapp: false },
      },
    },
    { upsert: true },
  );
  await M.EmergencyIncident.updateOne(
    { _id: incident.id },
    { $set: { reportedAt: new Date(Date.now() - 5 * 60000) } },
  );
  await Promise.all([reliableEscalationSweep(), reliableEscalationSweep()]);
  await reliableEscalationSweep();
  expect(
    await M.EmergencyEscalationEvent.countDocuments({
      incidentId: incident.id,
    }),
  ).toBe(1);
  expect(
    await M.EmergencyNotificationDelivery.countDocuments({
      eventKey: `escalation:${incident.id}:Unacknowledged`,
      channel: "inApp",
      recipientRole: "admin",
    }),
  ).toBe(1);
});
it("handles first concurrent GPS writes and retains the newest real event", async () => {
  const device: any = await M.VehicleTrackingDevice.create({
    ownerProfileId: owner._id,
    vehicleId: original._id,
    deviceId: "GPS-CONCURRENT",
    secretHash: "x",
    providerType: "GPS Hardware",
    status: "Active",
  });
  const now = Date.now();
  await Promise.all(
    [0, 1, 2, 3].map((i) =>
      persistValidatedLocationEvent(device, {
        latitude: 18 + i / 100,
        longitude: 73,
        deviceTimestamp: new Date(now - i * 1000).toISOString(),
        locationSource: "GPS Hardware",
      }),
    ),
  );
  const latest: any = await M.VehicleLatestLocation.findOne({
    vehicleId: original._id,
  });
  expect(latest.latitude).toBe(18);
  expect(latest.expiresAt).toBeInstanceOf(Date);
  expect(
    await M.VehicleLatestLocation.countDocuments({ vehicleId: original._id }),
  ).toBe(1);
});

it("serializes concurrent boarding and prevents two passengers occupying one replacement seat", async () => {
  const req = await replacement();
  const results = await Promise.allSettled(
    [0, 1].map((i) =>
      action(req, "allocate", { passengers: [passenger(i, "1")] }),
    ),
  );
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  expect(
    await M.EmergencyPassengerAllocation.countDocuments({
      reservationId: { $exists: true },
      activeSeatKey: "1",
    }),
  ).toBe(1);
});
it("prevents concurrent duplicate SOS creation and rejects key reuse for another incident payload", async () => {
  const input = {
    vehicleId: String(cars[2]._id),
    incidentType: "Driver Emergency",
    severity: "High",
    description: "Concurrent SOS retry",
    idempotencyKey: "same-sos-key",
  };
  await Promise.allSettled([
    createEmergencyIncident(ctx, input, {
      role: "vehicle_owner",
      id: ctx.userId,
    }),
    createEmergencyIncident(ctx, input, {
      role: "vehicle_owner",
      id: ctx.userId,
    }),
  ]);
  const replay = await createEmergencyIncident(ctx, input, {
    role: "vehicle_owner",
    id: ctx.userId,
  });
  expect(replay.duplicatePrevented).toBe(true);
  expect(
    await M.EmergencyIncident.countDocuments({
      idempotencyKey: "same-sos-key",
    }),
  ).toBe(1);
  await expect(
    createEmergencyIncident(
      ctx,
      { ...input, description: "Different emergency" },
      { role: "vehicle_owner", id: ctx.userId },
    ),
  ).rejects.toMatchObject({ code: "IDEMPOTENCY_CONFLICT" });
});
it("deduplicates simultaneous mechanic assignments and towing completion expenses", async () => {
  const input = {
    incidentId: incident.id,
    mechanicName: "Confirmed provider",
    labourPaise: 10000,
  };
  await Promise.allSettled([
    createMechanicAssistance(ctx, input),
    createMechanicAssistance(ctx, input),
  ]);
  expect(
    await M.MechanicAssistance.countDocuments({ incidentId: incident.id }),
  ).toBe(1);
  const tow = await createTowingRequest(ctx, {
    incidentId: incident.id,
    towingProviderName: "Recovery provider",
    pickupLocation: "Roadside",
    destinationGarage: "Garage",
  });
  await Promise.all([
    updateTowingRequest(ctx, tow.id, {
      status: "Completed",
      confirmedByProvider: true,
      finalPaise: 20000,
    }),
    updateTowingRequest(ctx, tow.id, {
      status: "Completed",
      confirmedByProvider: true,
      finalPaise: 20000,
    }),
  ]);
  expect(
    await M.VehicleExpense.countDocuments({
      sourceModule: "TowingRequest",
      sourceRecordId: tow.id,
    }),
  ).toBe(1);
});
it("records only one incident resolution under concurrent closure requests", async () => {
  await transitionIncidentStatus(
    ctx,
    incident.id,
    { status: "Acknowledged" },
    { role: "vehicle_owner", id: ctx.userId },
  );
  const results = await Promise.allSettled(
    [0, 1].map(() =>
      transitionIncidentStatus(
        ctx,
        incident.id,
        { status: "Resolved" },
        { role: "vehicle_owner", id: ctx.userId },
      ),
    ),
  );
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  expect(
    await M.EmergencyActivityLog.countDocuments({
      incidentId: incident.id,
      toStatus: "Resolved",
    }),
  ).toBe(1);
});
it("serializes concurrent authorized safety approval with a single final decision", async () => {
  const { hold, step, input } = await evidence();
  await step("Awaiting Approval", input);
  const admin = { ...ctx, user: { role: "super_admin" } };
  const results = await Promise.allSettled(
    [0, 1].map((i) =>
      safetyClearanceLifecycle(admin, String(hold._id), {
        ...input,
        status: "Cleared for Service",
        idempotencyKey: `concurrent-clear-${i}`,
      }),
    ),
  );
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  const row: any = await M.AccidentSafetyClearance.findById(hold._id);
  expect(
    row.history.filter((h: any) => h.status === "Cleared for Service"),
  ).toHaveLength(1);
});
it("enforces operator incident scope and prevents operator safety clearance bypass", async () => {
  const req = await replacement();
  const opUser: any = await M.User.create({
    operatorId: operator._id,
    name: "Operator",
    email: "operator@test.invalid",
    passwordHash,
    role: "operator_admin",
    active: true,
  });
  const logged = await request(app)
    .post("/api/v1/auth/login")
    .send({ email: opUser.email, password: "StrongPass@2026" });
  expect(logged.status).toBe(200);
  const response = await request(app)
    .post(`/api/v1/operator/emergency/workflows/replacements/${req.id}`)
    .set("Authorization", `Bearer ${logged.body.data.accessToken}`)
    .send({
      action: "allocate",
      notes: "Operator allocation verified",
      idempotencyKey: "operator-allocate-key",
      passengers: [passenger(0)],
    });
  expect(response.status, JSON.stringify(response.body)).toBe(200);
  const otherOp: any = await M.Operator.create({
    company: "Other Operator",
    email: "other-op@test.invalid",
    status: "approved",
  });
  const otherUser: any = await M.User.create({
    operatorId: otherOp._id,
    name: "Other",
    email: otherOp.email,
    passwordHash,
    role: "operator_admin",
    active: true,
  });
  const other = await request(app)
    .post("/api/v1/auth/login")
    .send({ email: otherUser.email, password: "StrongPass@2026" });
  const denied = await request(app)
    .post(`/api/v1/operator/emergency/workflows/replacements/${req.id}`)
    .set("Authorization", `Bearer ${other.body.data.accessToken}`)
    .send({
      action: "cancel",
      notes: "Unauthorized request",
      idempotencyKey: "operator-denied-key",
    });
  expect(denied.status).toBe(404);
  const { hold } = await evidence();
  const safety = await request(app)
    .post(`/api/v1/operator/emergency/workflows/clearances/${hold._id}`)
    .set("Authorization", `Bearer ${logged.body.data.accessToken}`)
    .send({
      status: "Cleared for Service",
      notes: "Unauthorized decision",
      idempotencyKey: "operator-safety-key",
    });
  expect(safety.status).toBe(403);
});
it("keeps migration dry-run read-only and reports legacy reservations needing reconciliation", async () => {
  const req = await replacement();
  await M.EmergencyReservation.collection.deleteMany({
    replacementRequestId: new mongoose.Types.ObjectId(req.id),
  });
  const before = await M.EmergencyReservation.countDocuments({});
  const report = await migratePhase3Reliability();
  expect(report.missingReservations).toBe(1);
  expect(report.apply).toBe(false);
  expect(await M.EmergencyReservation.countDocuments({})).toBe(before);
});
it("recovers an expired in-app worker lease without losing the persisted inbox", async () => {
  const delivery: any = await M.EmergencyNotificationDelivery.findOne({
    channel: "inApp",
    recipientRole: "owner",
  });
  await M.EmergencyNotificationDelivery.updateOne(
    { _id: delivery._id },
    { $set: { status: "Processing", leaseUntil: new Date(0) } },
  );
  await deliverEmergencyNotifications(config);
  expect(
    (await M.EmergencyNotificationDelivery.findById(delivery._id))?.status,
  ).toBe("Sent");
  expect(
    await M.EmergencyNotificationDelivery.countDocuments({ _id: delivery._id }),
  ).toBe(1);
});

it("requires confirmation of alternative arrangements before closing an incident",async()=>{
  const req=await replacement();await action(req,"alternative",{passengers:[passenger(0),passenger(1)]});await action(req,"release");
  await expect(transitionIncidentStatus(ctx,incident.id,{status:"Resolved"},{role:"vehicle_owner",id:ctx.userId})).rejects.toMatchObject({code:"PASSENGERS_AWAITING_ASSISTANCE"});
  const rows:any[]=await M.EmergencyPassengerAllocation.find({incidentId:incident.id});await action(req,"alternative-complete",{allocationIds:rows.map(r=>String(r._id))});
  await transitionIncidentStatus(ctx,incident.id,{status:"Resolved"},{role:"vehicle_owner",id:ctx.userId});expect((await M.EmergencyIncident.findById(incident.id))?.status).toBe("Resolved");
});
it("allows actual journey recovery after reservation expiry without releasing passengers",async()=>{
  const req=await allocated();await recorded(req);await M.EmergencyReservation.updateOne({replacementRequestId:req.id},{$set:{expiresAt:new Date(0)}});await reconcileEmergencyReservations();
  expect(await M.EmergencyOperation.countDocuments({kind:"reservationReview",state:"Manual Intervention"})).toBe(1);
  await action(req,"complete");await action(req,"journey");await action(req,"arrived");expect(await M.EmergencyOperation.countDocuments({kind:"reservationReview",state:"Completed"})).toBe(1);
});
it("fails closed if reservation uniqueness indexes were not deployed",async()=>{
  const indexes=await M.EmergencyReservation.collection.indexes();const index:any=indexes.find(i=>i.key.activeVehicleId);
  await M.EmergencyReservation.collection.dropIndex(index.name);
  try{await expect(replacement()).rejects.toMatchObject({code:"EMERGENCY_INDEX_REQUIRED"});expect(await M.EmergencyReservation.countDocuments({})).toBe(0);}finally{await M.EmergencyReservation.createIndexes();}
});
