import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import mongoose from "mongoose";
import request from "supertest";
import * as M from "../../src/models/index.js";
import { createApp } from "../../src/app.js";
import { readConfig } from "../../src/config/env.js";
import { hashPassword } from "../../src/modules/auth/index.js";
import { createScheduledTrip } from "../../src/services/trip-scheduling.service.js";
import { assertOwnerVehicleScheduling } from "../../src/modules/owner-panel/services/owner-connections.service.js";
import { findOwnerTrips } from "../../src/modules/owner-panel/services/owner-shared.service.js";
import { resolveOwnerContext } from "../../src/modules/owner-panel/middleware/owner-context.middleware.js";
import type { Request } from "express";
import { migrateOwnerConnections } from "../../src/modules/owner-panel/migrations/owner-connections.js";

const app = createApp(
  readConfig({
    NODE_ENV: "test",
    VEHICLE_IMAGE_STORAGE: "local",
    MONGODB_URI: "mongodb://127.0.0.1/connections",
    JWT_SECRET: "c".repeat(64),
    WEB_ORIGIN: "http://127.0.0.1:5173",
    OWNER_WEB_ORIGIN: "http://127.0.0.1:5177",
    ADMIN_WEB_ORIGIN: "http://127.0.0.1:5176",
  }),
  { check: async () => true },
  async () => true,
);
const vehicle = {
  registrationNumber: "MH12CON1001",
  make: "Tata",
  model: "Test",
  vehicleCategory: "Sedan",
  seatingCapacity: 4,
  action: "CREATE",
};
let mongo: MongoMemoryReplSet;
let admin: string,
  owner: string,
  owner2: string,
  operator: string,
  operator2: string;
let profileId: string,
  profile2Id: string,
  connectionId: string,
  token: string,
  carId: string;
let op: any, op2: any, opUser: any, ownerUser: any;
const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
const version = async (id: string) =>
  Number((await M.OwnerOperatorConnection.findById(id))?.revision || 0);

describe("Owner-controlled operator connections", () => {
  beforeAll(async () => {
    mongo = await MongoMemoryReplSet.create({
      replSet: { count: 1 },
      binary: { version: "7.0.14" },
    });
    await mongoose.connect(mongo.getUri());
    await Promise.all(
      Object.values(mongoose.models).map((model) => model.init()),
    );
    const passwordHash = await hashPassword("1234");
    await M.User.create({
      name: "Admin",
      email: "admin@connections.test",
      passwordHash,
      role: "super_admin",
      active: true,
    });
    op = await M.Operator.create({
      company: "Approved Operator",
      email: "op@connections.test",
      status: "approved",
    });
    op2 = await M.Operator.create({
      company: "Other Operator",
      email: "op2@connections.test",
      status: "approved",
    });
    await M.Operator.create({
      company: "Pending Operator",
      email: "pending@connections.test",
      status: "pending",
    });
    opUser = await M.User.create({
      operatorId: op._id,
      name: "Operator",
      email: "op@connections.test",
      passwordHash,
      role: "operator_admin",
      active: true,
    });
    await M.User.create({
      operatorId: op2._id,
      name: "Other Operator",
      email: "op2@connections.test",
      passwordHash,
      role: "operator_admin",
      active: true,
    });
    async function login(email: string, client: string) {
      const res = await request(app)
        .post("/api/v1/auth/login")
        .set("X-Aibus-Client", client)
        .send({ email, password: "1234" });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      return res.body.data.accessToken;
    }
    admin = await login("admin@connections.test", "admin");
    operator = await login("op@connections.test", "operator");
    operator2 = await login("op2@connections.test", "operator");
    for (const suffix of ["one", "two"]) {
      const res = await request(app)
        .post("/api/v1/platform/owners")
        .set(auth(admin))
        .send({
          name: `Owner ${suffix}`,
          email: `${suffix}@connections.test`,
          password: "1234",
          reason: "Independent onboarding",
        });
      expect(res.status, JSON.stringify(res.body)).toBe(201);
      const loginToken = await login(`${suffix}@connections.test`, "owner");
      if (suffix === "one") {
        owner = loginToken;
        profileId = res.body.data.id;
      } else {
        owner2 = loginToken;
        profile2Id = res.body.data.id;
      }
    }
    ownerUser = await M.User.findOne({ ownerProfileId: profileId });
  });
  afterAll(async () => {
    await mongoose.disconnect();
    if (mongo) await mongo.stop();
  });

  it("creates accounts only in Admin and prevents owner booking operations even with old grants", async () => {
    expect(
      (
        await request(app)
          .post("/api/v1/operator/vehicle-owners")
          .set(auth(operator))
          .send({
            name: "Unauthorized",
            email: "no@connections.test",
            password: "1234",
          })
      ).status,
    ).toBe(403);
    expect((await M.User.findById(ownerUser._id))?.operatorId).toBeFalsy();
    await M.User.updateOne(
      { _id: ownerUser._id },
      { $set: { ownerPermissions: ["counter:book", "bookings:cancel"] } },
    );
    expect(
      (
        await request(app)
          .post("/api/v1/owner/counter/bookings")
          .set(auth(owner))
          .send({})
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .post(
            `/api/v1/owner/bookings/${new mongoose.Types.ObjectId()}/cancel`,
          )
          .set(auth(owner))
          .send({})
      ).status,
    ).toBe(403);
    await M.User.updateOne(
      { _id: ownerUser._id },
      { $set: { ownerPermissions: M.defaultOwnerPermissions } },
    );
  });
  it("approves an owner vehicle without requiring an operator and blocks duplicate registrations", async () => {
    const submission = await request(app)
      .post("/api/v1/owner/vehicles/submissions")
      .set(auth(owner))
      .send(vehicle);
    expect(submission.status, JSON.stringify(submission.body)).toBe(201);
    const review = await request(app)
      .post(
        `/api/v1/platform/owners/vehicle-submissions/${submission.body.data.id}/review`,
      )
      .set(auth(admin))
      .send({
        decision: "Approved",
        reviewReason: "Verified registration and specifications",
      });
    expect(review.status, JSON.stringify(review.body)).toBe(409);
    expect(submission.body.data.status).toBe("Approved");
    carId = submission.body.data.vehicleId;
    const car: any = await M.Car.findById(carId);
    expect(car.operatorId).toBeFalsy();
    expect(String(car.ownerProfileId)).toBe(profileId);
    expect(car.seatLayout).toHaveLength(5);
    expect(
      (
        await request(app)
          .post("/api/v1/owner/vehicles/submissions")
          .set(auth(owner2))
          .send(vehicle)
      ).status,
    ).toBe(409);
    const repeat = await request(app)
      .post(
        `/api/v1/platform/owners/vehicle-submissions/${submission.body.data.id}/review`,
      )
      .set(auth(admin))
      .send({ decision: "Approved", reviewReason: "Repeated approval" });
    expect(repeat.status).toBe(409);
  });
  it("lists only approved operators and creates a scoped, expiring connection invitation", async () => {
    const overview = await request(app)
      .get("/api/v1/owner/connections")
      .set(auth(owner));
    expect(overview.status).toBe(200);
    expect(overview.body.data.operators).toHaveLength(2);
    const req = await request(app)
      .post("/api/v1/owner/connections")
      .set(auth(owner))
      .send({
        operatorId: String(op._id),
        vehicleIds: [carId],
        message: "Please operate my vehicle",
      });
    expect(req.status, JSON.stringify(req.body)).toBe(201);
    connectionId = req.body.data.connection.id;
    token = req.body.data.token;
    expect(
      await M.Notification.countDocuments({
        operatorId: op._id,
        title: "Owner connection request",
      }),
    ).toBe(1);
    expect(
      (
        await request(app)
          .post("/api/v1/owner/connections")
          .set(auth(owner))
          .send({ operatorId: String(op._id) })
      ).status,
    ).toBe(409);
    expect(
      (
        await request(app)
          .post("/api/v1/operator/owner-connections/preview")
          .set(auth(operator2))
          .send({ token })
      ).status,
    ).toBe(404);
    expect(
      (
        await request(app)
          .post(`/api/v1/owner/connections/${connectionId}/link`)
          .set(auth(owner2))
      ).status,
    ).toBe(409);
    const regenerated = await request(app)
      .post(`/api/v1/owner/connections/${connectionId}/link`)
      .set(auth(owner));
    expect(regenerated.status).toBe(200);
    expect(
      (
        await request(app)
          .post("/api/v1/operator/owner-connections/preview")
          .set(auth(operator))
          .send({ token })
      ).status,
    ).toBe(404);
    token = regenerated.body.data.token;
    const preview = await request(app)
      .post("/api/v1/operator/owner-connections/preview")
      .set(auth(operator))
      .send({ token });
    expect(preview.status).toBe(200);
    expect(preview.body.data.vehicles[0].id).toBe(carId);
  });
  it("accepts once, assigns only selected vehicles, and isolates other operators", async () => {
    const stale = await request(app)
      .post(`/api/v1/operator/owner-connections/${connectionId}/decision`)
      .set(auth(operator))
      .send({ decision: "Connected", expectedRevision: 0 });
    expect(stale.status).toBe(409);
    expect(
      (
        await request(app)
          .post(`/api/v1/operator/owner-connections/${connectionId}/decision`)
          .set(auth(operator2))
          .send({
            decision: "Connected",
            expectedRevision: await version(connectionId),
          })
      ).status,
    ).toBe(409);
    const accepted = await request(app)
      .post(`/api/v1/operator/owner-connections/${connectionId}/decision`)
      .set(auth(operator))
      .send({
        decision: "Connected",
        expectedRevision: await version(connectionId),
      });
    expect(accepted.status, JSON.stringify(accepted.body)).toBe(200);
    expect(String((await M.Car.findById(carId))?.operatorId)).toBe(
      String(op._id),
    );
    expect(
      await M.VehicleAssignment.countDocuments({
        vehicleId: carId,
        status: "Active",
      }),
    ).toBe(1);
    expect(
      (
        await request(app)
          .post("/api/v1/operator/owner-connections/preview")
          .set(auth(operator))
          .send({ token })
      ).status,
    ).toBe(404);
    expect(
      (
        await request(app)
          .post(`/api/v1/operator/owner-connections/${connectionId}/decision`)
          .set(auth(operator))
          .send({
            decision: "Connected",
            expectedRevision: await version(connectionId),
          })
      ).status,
    ).toBe(409);
    expect(
      (
        await request(app)
          .get(`/api/v1/operator/cars/${carId}`)
          .set(auth(operator2))
      ).status,
    ).toBe(404);
    expect(
      (
        await request(app)
          .patch(`/api/v1/operator/cars/${carId}/owner`)
          .set(auth(operator))
          .send({ ownerId: null, expectedOwnerId: null })
      ).status,
    ).toBe(403);
    const other = await request(app)
      .post("/api/v1/owner/connections")
      .set(auth(owner))
      .send({ operatorId: String(op2._id), vehicleIds: [carId] });
    expect(other.status).toBe(201);
    expect(
      (
        await request(app)
          .post(
            `/api/v1/operator/owner-connections/${other.body.data.connection.id}/decision`,
          )
          .set(auth(operator2))
          .send({
            decision: "Connected",
            expectedRevision: await version(other.body.data.connection.id),
          })
      ).status,
    ).toBe(409);
  });
  it("requires owner confirmation for operator vehicle submission before admin review", async () => {
    const submission = await request(app)
      .post(`/api/v1/operator/owner-connections/${connectionId}/vehicles`)
      .set(auth(operator))
      .send({ ...vehicle, registrationNumber: "MH12CON1002" });
    expect(submission.status).toBe(201);
    const sid = submission.body.data.id;
    expect(
      (
        await request(app)
          .post(`/api/v1/platform/owners/vehicle-submissions/${sid}/review`)
          .set(auth(admin))
          .send({ decision: "Approved", reviewReason: "Vehicle approved" })
      ).status,
    ).toBe(409);
    expect(
      (
        await request(app)
          .post(`/api/v1/owner/vehicle-confirmations/${sid}`)
          .set(auth(owner2))
          .send({ confirmed: true })
      ).status,
    ).toBe(409);
    expect(
      (
        await request(app)
          .post(`/api/v1/owner/vehicle-confirmations/${sid}`)
          .set(auth(owner))
          .send({ confirmed: true })
      ).status,
    ).toBe(200);
    const review = await request(app)
      .post(`/api/v1/platform/owners/vehicle-submissions/${sid}/review`)
      .set(auth(admin))
      .send({ decision: "Approved", reviewReason: "Vehicle approved" });
    expect(review.status, JSON.stringify(review.body)).toBe(409);
    const newCarId = String((await M.OwnerVehicleSubmission.findById(sid))!.vehicleId);
    expect((await M.Car.findById(newCarId))?.operatorId).toBeFalsy();
    const shared = await request(app)
      .post(`/api/v1/owner/connections/${connectionId}/vehicles`)
      .set(auth(owner))
      .send({ vehicleIds: [newCarId] });
    expect(shared.status).toBe(200);
    expect(String((await M.Car.findById(newCarId))?.operatorId)).toBe(
      String(op._id),
    );
  });
  it("expires, regenerates and withdraws empty-fleet requests without granting vehicle access", async () => {
    const created = await request(app)
      .post("/api/v1/owner/connections")
      .set(auth(owner2))
      .send({ operatorId: String(op2._id), vehicleIds: [] });
    expect(created.status).toBe(201);
    const cid = created.body.data.connection.id;
    await M.OwnerOperatorConnection.updateOne(
      { _id: cid },
      { $set: { expiresAt: new Date(Date.now() - 1) } },
    );
    expect(
      (
        await request(app)
          .post(`/api/v1/operator/owner-connections/${cid}/decision`)
          .set(auth(operator2))
          .send({ decision: "Connected", expectedRevision: await version(cid) })
      ).status,
    ).toBe(409);
    expect(
      (
        await request(app)
          .post("/api/v1/operator/owner-connections/preview")
          .set(auth(operator2))
          .send({ token: created.body.data.token })
      ).status,
    ).toBe(404);
    const regenerated = await request(app)
      .post(`/api/v1/owner/connections/${cid}/link`)
      .set(auth(owner2));
    expect(regenerated.status).toBe(200);
    const withdrawn = await request(app)
      .post(`/api/v1/owner/connections/${cid}/close`)
      .set(auth(owner2));
    expect(withdrawn.body.data.status).toBe("Withdrawn");
    expect(
      (
        await request(app)
          .post("/api/v1/operator/owner-connections/preview")
          .set(auth(operator2))
          .send({ token: regenerated.body.data.token })
      ).status,
    ).toBe(404);
    const retry = await request(app)
      .post("/api/v1/owner/connections")
      .set(auth(owner2))
      .send({ operatorId: String(op2._id) });
    expect(retry.status).toBe(201);
    const decisions = await Promise.all(
      [1, 2].map(async () =>
        request(app)
          .post(
            `/api/v1/operator/owner-connections/${retry.body.data.connection.id}/decision`,
          )
          .set(auth(operator2))
          .send({
            decision: "Connected",
            expectedRevision: await version(retry.body.data.connection.id),
          }),
      ),
    );
    expect(decisions.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(
      await M.VehicleAssignment.countDocuments({ ownerProfileId: profile2Id }),
    ).toBe(0);
  });
  it("enforces administrator suspension and physical vehicle safety independently of operator status changes", async () => {
    const suspended = await request(app)
      .post(`/api/v1/platform/owners/connections/${connectionId}/status`)
      .set(auth(admin))
      .send({ status: "Suspended", reason: "Operational review" });
    expect(suspended.status).toBe(200);
    await expect(
      mongoose.connection.transaction(async (session) =>
        assertOwnerVehicleScheduling(
          await M.Car.findById(carId).lean(),
          String(op._id),
          session,
        ),
      ),
    ).rejects.toThrow("does not allow new trips");
    expect(
      (
        await request(app)
          .post(`/api/v1/platform/owners/connections/${connectionId}/status`)
          .set(auth(operator))
          .send({ status: "Connected", reason: "Unauthorized resume" })
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .post(`/api/v1/platform/owners/connections/${connectionId}/status`)
          .set(auth(admin))
          .send({ status: "Connected", reason: "Review complete" })
      ).status,
    ).toBe(200);
    const clearance = await M.AccidentSafetyClearance.create({
      ownerProfileId: profileId,
      vehicleId: carId,
      incidentId: new mongoose.Types.ObjectId(),
      reason: "Accident safety inspection required",
      status: "Safety Hold",
    });
    await expect(
      mongoose.connection.transaction(async (session) =>
        assertOwnerVehicleScheduling(
          await M.Car.findById(carId).lean(),
          String(op._id),
          session,
        ),
      ),
    ).rejects.toThrow("accident safety clearance");
    await M.AccidentSafetyClearance.deleteOne({ _id: clearance._id });
  });
  it("schedules through the operator, blocks new trips while disconnecting, preserves past trip ownership", async () => {
    const route: any = await M.Route.create({
      operatorId: op._id,
      source: "Pune",
      destination: "Mumbai",
      boarding: [],
      dropping: [],
      departure: "08:00",
      arrival: "12:00",
      durationMinutes: 240,
      status: "Active",
    });
    const departure = new Date(Date.now() + 86400000);
    const journeyDate = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
    }).format(departure);
    const trip: any = await createScheduledTrip(
      {
        userId: String(opUser._id),
        operatorId: String(op._id),
        role: "operator_admin",
        permissions: ["routes:write", "pricing:write"],
      },
      {
        carId,
        routeId: String(route._id),
        journeyDate,
        departureAt: departure.toISOString(),
        baseFarePaise: 10000,
      },
    );
    expect(String(trip.ownerProfileId)).toBe(profileId);
    const closed = await request(app)
      .post(`/api/v1/owner/connections/${connectionId}/close`)
      .set(auth(owner));
    expect(closed.status).toBe(200);
    expect(closed.body.data.status).toBe("Disconnecting");
    await expect(
      mongoose.connection.transaction(async (session) =>
        assertOwnerVehicleScheduling(
          await M.Car.findById(carId).lean(),
          String(op._id),
          session,
        ),
      ),
    ).rejects.toThrow("does not allow new trips");
    await M.Trip.updateOne(
      { _id: trip._id },
      { $set: { status: "Completed" } },
    );
    const finished = await request(app)
      .post(`/api/v1/owner/connections/${connectionId}/close`)
      .set(auth(owner));
    expect(finished.body.data.status).toBe("Disconnected");
    expect((await M.Car.findById(carId))?.operatorId).toBeFalsy();
    expect(
      (
        await request(app)
          .get(`/api/v1/operator/cars/${carId}`)
          .set(auth(operator))
      ).status,
    ).toBe(404);
    const ctx = await resolveOwnerContext({
      auth: { userId: String(ownerUser._id), role: "vehicle_owner" },
    } as Request);
    expect(
      (await findOwnerTrips(ctx)).some(
        (t) => String(t._id) === String(trip._id),
      ),
    ).toBe(true);
    const bookingCount = await M.Booking.countDocuments({ tripId: trip._id });
    expect(bookingCount).toBe(0);
  });
  it("releases a single vehicle without disconnecting the operator or losing trips", async () => {
    const reconnected = await request(app)
      .post("/api/v1/owner/connections")
      .set(auth(owner))
      .send({ operatorId: String(op._id), vehicleIds: [carId] });
    expect(reconnected.status).toBe(201);
    expect(
      (
        await request(app)
          .post(`/api/v1/operator/owner-connections/${connectionId}/decision`)
          .set(auth(operator))
          .send({
            decision: "Connected",
            expectedRevision: await version(connectionId),
          })
      ).status,
    ).toBe(200);
    const route: any = await M.Route.findOne({ operatorId: op._id });
    const departure = new Date(Date.now() + 3 * 86400000);
    const trip: any = await createScheduledTrip(
      {
        userId: String(opUser._id),
        operatorId: String(op._id),
        role: "operator_admin",
        permissions: ["routes:write", "pricing:write"],
      },
      {
        carId,
        routeId: String(route._id),
        journeyDate: new Intl.DateTimeFormat("en-CA", {
          timeZone: "Asia/Kolkata",
        }).format(departure),
        departureAt: departure.toISOString(),
        baseFarePaise: 10000,
      },
    );
    const release = await request(app)
      .post(
        `/api/v1/owner/connections/${connectionId}/vehicles/${carId}/release`,
      )
      .set(auth(owner));
    expect(release.status).toBe(200);
    expect(release.body.data.status).toBe("ReleasePending");
    await expect(
      mongoose.connection.transaction(async (session) =>
        assertOwnerVehicleScheduling(
          await M.Car.findById(carId).lean(),
          String(op._id),
          session,
        ),
      ),
    ).rejects.toThrow("assignment is not active");
    expect(
      (await M.OwnerOperatorConnection.findById(connectionId))?.status,
    ).toBe("Connected");
    await M.Trip.updateOne(
      { _id: trip._id },
      { $set: { status: "Completed" } },
    );
    const finish = await request(app)
      .post(
        `/api/v1/owner/connections/${connectionId}/vehicles/${carId}/release`,
      )
      .set(auth(owner));
    expect(finish.body.data.status).toBe("Released");
    expect((await M.Car.findById(carId))?.operatorId).toBeFalsy();
    expect(await M.Trip.exists({ _id: trip._id })).toBeTruthy();
  });
  it("refuses new invitations when required uniqueness indexes are missing", async () => {
    await M.OwnerOperatorConnection.collection.dropIndex(
      "ownerProfileId_1_operatorId_1",
    );
    const res = await request(app)
      .post("/api/v1/owner/connections")
      .set(auth(owner2))
      .send({ operatorId: String(op._id) });
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe("OWNER_CONNECTION_INDEXES_REQUIRED");
    await M.OwnerOperatorConnection.createIndexes();
  });
  it("runs migration read-only first, preserves legacy operation and is idempotent", async () => {
    const legacy: any = await M.FleetOwner.create({
      operatorId: op._id,
      name: "Legacy Owner",
      email: "legacy@connections.test",
    });
    const car: any = await M.Car.create({
      operatorId: op._id,
      ownerId: legacy._id,
      registration: "MH12LEGACY1",
      registrationNumber: "MH12LEGACY1",
      make: "Tata",
      model: "Sedan",
      vehicleCategory: "Sedan",
      bookablePassengerCapacity: 4,
      totalPhysicalSeats: 5,
    });
    const auditCount = await M.Audit.countDocuments();
    const profileCount = await M.OwnerProfile.countDocuments();
    const dry = await migrateOwnerConnections();
    expect(dry.applied).toBe(false);
    expect(dry.duplicateRegistrations).toEqual([]);
    expect(await M.Audit.countDocuments()).toBe(auditCount);
    expect(await M.OwnerProfile.countDocuments()).toBe(profileCount);
    const actor: any = await M.User.findOne({ role: "super_admin" });
    expect(
      (await migrateOwnerConnections(true, String(actor._id))).applied,
    ).toBe(true);
    const migrated: any = await M.Car.findById(car._id);
    expect(migrated.ownerConnectionId).toBeTruthy();
    expect(String(migrated.operatorId)).toBe(String(op._id));
    const count = await M.OwnerOperatorConnection.countDocuments();
    const registryCount = await M.VehicleRegistration.countDocuments();
    await migrateOwnerConnections(true, String(actor._id));
    expect(await M.OwnerOperatorConnection.countDocuments()).toBe(count);
    expect(await M.VehicleRegistration.countDocuments()).toBe(registryCount);
    const duplicate: any = await M.Car.create({
      operatorId: op2._id,
      registration: car.registration,
      registrationNumber: car.registration,
      make: "Tata",
      model: "Duplicate",
      vehicleCategory: "Sedan",
      bookablePassengerCapacity: 4,
      totalPhysicalSeats: 5,
    });
    expect(
      (await migrateOwnerConnections()).duplicateRegistrations,
    ).toHaveLength(1);
    await expect(
      migrateOwnerConnections(true, String(actor._id)),
    ).rejects.toThrow("Resolve duplicate registrations");
    await M.Car.deleteOne({ _id: duplicate._id });
  });
  describe("Owner API Plugin approval and access controls", () => {
    let pluginOperator: string,
      invitation: string,
      pluginId: string,
      pluginCar: string,
      pluginOpId: string;
    it("rotates invitations, reveals minimum identity and requires owner approval", async () => {
      const op = await M.Operator.create({
        company: "Plugin Operator",
        email: "plugin@connections.test",
        status: "approved",
      });
      pluginOpId = String(op._id);
      await M.User.create({
        operatorId: op._id,
        name: "Plugin Operator",
        email: "plugin@connections.test",
        passwordHash: await hashPassword("1234"),
        role: "operator_admin",
        active: true,
      });
      const login = await request(app)
        .post("/api/v1/auth/login")
        .set("X-Aibus-Client", "operator")
        .send({ email: "plugin@connections.test", password: "1234" });
      pluginOperator = login.body.data.accessToken;
      const old = await request(app)
        .post("/api/v1/owner/connections/invitation")
        .set(auth(owner2))
        .send({});
      expect(old.status).toBe(201);
      const rotated = await request(app)
        .post("/api/v1/owner/connections/invitation")
        .set(auth(owner2))
        .send({});
      invitation = rotated.body.data.token;
      expect(
        (
          await request(app)
            .post("/api/v1/operator/owner-connections/plugin/preview")
            .set(auth(pluginOperator))
            .send({ token: old.body.data.token })
        ).status,
      ).toBe(404);
      const preview = await request(app)
        .post("/api/v1/operator/owner-connections/plugin/preview")
        .set(auth(pluginOperator))
        .send({ token: invitation });
      expect(preview.status).toBe(200);
      expect(preview.body.data.email).toBeUndefined();
      expect(preview.body.data.vehicles).toBeUndefined();
      const asked = await request(app)
        .post("/api/v1/operator/owner-connections/plugin/request")
        .set(auth(pluginOperator))
        .send({ token: invitation, message: "Please connect my fleet" });
      expect(asked.status, JSON.stringify(asked.body)).toBe(201);
      pluginId = asked.body.data.id;
      expect(asked.body.data.status).toBe("AwaitingOwnerApproval");
      expect(asked.body.data.connectionPermissions).toEqual([]);
      expect(
        (
          await request(app)
            .post("/api/v1/operator/owner-connections/plugin/request")
            .set(auth(pluginOperator))
            .send({ token: invitation })
        ).status,
      ).toBe(409);
      expect(
        (
          await request(app)
            .post(`/api/v1/operator/owner-connections/${pluginId}/decision`)
            .set(auth(pluginOperator))
            .send({
              decision: "Connected",
              expectedRevision: await version(pluginId),
            })
        ).status,
      ).toBe(409);
      expect(
        (
          await request(app)
            .post(`/api/v1/owner/connections/${pluginId}/approval`)
            .set(auth(owner))
            .send({
              decision: "Approve",
              expectedRevision: await version(pluginId),
              vehicleIds: [],
              permissions: ["vehicles:view"],
            })
        ).status,
      ).toBe(409);
    });
    it("scopes approved vehicles and permissions and blocks native API bypasses", async () => {
      const car = await M.Car.create({
        ownerProfileId: profile2Id,
        operatorId: null,
        registration: "MH12PLUGIN",
        registrationNumber: "MH12PLUGIN",
        make: "Tata",
        model: "Plugin",
        vehicleCategory: "Sedan",
        approvalStatus: "Approved",
        bookablePassengerCapacity: 4,
        totalPhysicalSeats: 5,
      });
      pluginCar = String(car._id);
      const approval = await request(app)
        .post(`/api/v1/owner/connections/${pluginId}/approval`)
        .set(auth(owner2))
        .send({
          decision: "Approve",
          expectedRevision: await version(pluginId),
          vehicleIds: [pluginCar],
          permissions: ["vehicles:view"],
        });
      expect(approval.status, JSON.stringify(approval.body)).toBe(200);
      expect(String((await M.Car.findById(pluginCar))?.operatorId)).toBe(
        pluginOpId,
      );
      const tokenRow: any = await M.OwnerConnectionInvitation.findOne({
        ownerProfileId: profile2Id,
      }).select("+tokenHash");
      expect(tokenRow.tokenHash).not.toBe(invitation);
      expect(
        (
          await request(app)
            .patch(`/api/v1/operator/cars/${pluginCar}/status`)
            .set(auth(pluginOperator))
            .send({ status: "Inactive" })
        ).status,
      ).toBe(403);
      await expect(
        mongoose.connection.transaction(async (session) => {
          await assertOwnerVehicleScheduling(
            await M.Car.findById(pluginCar).session(session).lean(),
            pluginOpId,
            session,
          );
        }),
      ).rejects.toThrow();
      expect(
        (
          await request(app)
            .post(`/api/v1/operator/owner-connections/${pluginId}/vehicles`)
            .set(auth(pluginOperator))
            .send({ ...vehicle, registrationNumber: "MH12DENIED" })
        ).status,
      ).toBe(403);
      const rows = await request(app)
        .get("/api/v1/operator/cars")
        .set(auth(pluginOperator));
      expect(rows.status).toBe(200);
      expect(JSON.stringify(rows.body)).toContain("MH12PLUGIN");
    });
    it("disables access immediately, preserves records, and allows owner-only re-enabling", async () => {
      const rev = await version(pluginId);
      const disabled = await request(app)
        .patch(`/api/v1/owner/connections/${pluginId}/access`)
        .set(auth(owner2))
        .send({ expectedRevision: rev, accessEnabled: false });
      expect(disabled.status).toBe(200);
      expect(
        (
          await request(app)
            .patch(`/api/v1/owner/connections/${pluginId}/access`)
            .set(auth(owner2))
            .send({ expectedRevision: rev, accessEnabled: true })
        ).status,
      ).toBe(409);
      expect(
        (
          await request(app)
            .get(`/api/v1/operator/cars/${pluginCar}`)
            .set(auth(pluginOperator))
        ).status,
      ).toBe(403);
      const hidden = await request(app)
        .get("/api/v1/operator/cars")
        .set(auth(pluginOperator));
      expect(JSON.stringify(hidden.body)).not.toContain("MH12PLUGIN");
      expect(await M.Car.exists({ _id: pluginCar })).toBeTruthy();
      expect(
        (
          await request(app)
            .patch(`/api/v1/owner/connections/${pluginId}/access`)
            .set(auth(owner))
            .send({
              expectedRevision: await version(pluginId),
              accessEnabled: true,
            })
        ).status,
      ).toBe(409);
      expect(
        (
          await request(app)
            .patch(`/api/v1/owner/connections/${pluginId}/access`)
            .set(auth(owner2))
            .send({
              expectedRevision: await version(pluginId),
              accessEnabled: true,
              permissions: ["vehicles:view", "trips:manage"],
            })
        ).status,
      ).toBe(200);
      expect(
        (
          await request(app)
            .get(`/api/v1/operator/cars/${pluginCar}`)
            .set(auth(pluginOperator))
        ).status,
      ).toBe(200);
    });
    it("revokes access but permits audited completion of an already-running trip", async () => {
      const running = await M.Trip.create({
        operatorId: pluginOpId,
        routeId: new mongoose.Types.ObjectId(),
        carId: pluginCar,
        ownerProfileId: profile2Id,
        journeyDate: "2026-01-01",
        departureAt: new Date(Date.now() - 3600000),
        status: "On Road",
      });
      const future = await M.Trip.create({
        operatorId: pluginOpId,
        routeId: new mongoose.Types.ObjectId(),
        carId: pluginCar,
        ownerProfileId: profile2Id,
        journeyDate: "2030-01-01",
        departureAt: new Date(Date.now() + 86400000),
        status: "Scheduled",
      });
      expect(
        (
          await request(app)
            .post(`/api/v1/owner/connections/${pluginId}/revoke`)
            .set(auth(owner2))
            .send({})
        ).status,
      ).toBe(200);
      expect(
        (await M.OwnerOperatorConnection.findById(pluginId))?.revokedAt,
      ).toBeTruthy();
      expect(
        (
          await request(app)
            .patch(`/api/v1/owner/connections/${pluginId}/access`)
            .set(auth(owner2))
            .send({
              expectedRevision: await version(pluginId),
              accessEnabled: true,
            })
        ).status,
      ).toBe(409);
      expect(
        (
          await request(app)
            .post(
              `/api/v1/operator/owner-connections/${pluginId}/completion/trips/${future._id}`,
            )
            .set(auth(pluginOperator))
            .send({ reason: "Resolve outstanding trip" })
        ).status,
      ).toBe(409);
      const complete = await request(app)
        .post(
          `/api/v1/operator/owner-connections/${pluginId}/completion/trips/${running._id}`,
        )
        .set(auth(pluginOperator))
        .send({ reason: "Driver confirmed journey completed" });
      expect(complete.status, JSON.stringify(complete.body)).toBe(200);
      expect((await M.Trip.findById(running._id))?.status).toBe("Completed");
      expect((await M.Trip.findById(future._id))?.status).toBe("Scheduled");
      expect(
        await M.Audit.exists({
          resourceId: String(running._id),
          action: "owner.api.restricted.trip.complete",
        }),
      ).toBeTruthy();
    });
    it("expires invitation codes and denies delegated authorization", async () => {
      const member = await M.User.create({ ownerProfileId: profile2Id, name: "Delegated Manager", email: "manager-plugin@connections.test", passwordHash: await hashPassword("1234"), role: "vehicle_owner", ownerTeamRole: "Manager", active: true });
      const login = await request(app).post("/api/v1/auth/login").set("X-Aibus-Client", "owner").send({ email: member.email, password: "1234" }); expect(login.status).toBe(200);
      expect((await request(app).post("/api/v1/owner/connections/invitation").set(auth(login.body.data.accessToken)).send({})).status).toBe(403);
      expect((await request(app).patch(`/api/v1/owner/connections/${pluginId}/access`).set(auth(login.body.data.accessToken)).send({ expectedRevision: await version(pluginId), accessEnabled: true })).status).toBe(403);
      expect((await request(app).delete("/api/v1/owner/connections/invitation").set(auth(owner2))).status).toBe(200);
      expect((await request(app).post("/api/v1/operator/owner-connections/plugin/preview").set(auth(pluginOperator)).send({ token: invitation })).status).toBe(404);
      expect(await M.OwnerNotification.exists({ ownerProfileId: profile2Id, title: "Owner API access request" })).toBeTruthy();
      expect(await M.Audit.exists({ action: "owner.api.invitation.expire" })).toBeTruthy();
    });

  });
  it("identifies legacy owner setup separately from delegated authorization", async () => {
    const fleet = await M.FleetOwner.create({ operatorId: op._id, name: "Legacy Setup Owner", status: "Active" });
    await M.User.create({ operatorId: op._id, fleetOwnerId: fleet._id, name: "Legacy Setup Owner", email: "legacy-setup@connections.test", role: "vehicle_owner", active: true, passwordHash: await hashPassword("1234") });
    const login = await request(app).post("/api/v1/auth/login").set("X-Aibus-Client", "owner").send({ email: "legacy-setup@connections.test", password: "1234" });
    expect(login.status).toBe(200);
    const headers = auth(login.body.data.accessToken);
    const profile = await request(app).get("/api/v1/owner/profile").set(headers);
    expect(profile.status).toBe(200);
    expect(profile.body.data.connectionSetupRequired).toBe(true);
    expect(profile.body.data.canAuthorizeConnections).toBe(false);
    const invite = await request(app).post("/api/v1/owner/connections/invitation").set(headers).send({});
    expect(invite.status).toBe(409);
    expect(invite.body.error.code).toBe("OWNER_MIGRATION_REQUIRED");
  });

  it("creates an owner-assigned vehicle with real photos, scoped visibility without an Admin approval hold", async () => {
    const uploadOperator = await M.Operator.create({ company: "Photo Fleet Operator", email: "photo-fleet@connections.test", status: "approved" });
    await M.User.create({ operatorId: uploadOperator._id, name: "Photo Fleet Operator", email: "photo-fleet@connections.test", passwordHash: await hashPassword("1234"), role: "operator_admin", active: true });
    const login = await request(app).post("/api/v1/auth/login").set("X-Aibus-Client", "operator").send({ email: "photo-fleet@connections.test", password: "1234" }); expect(login.status).toBe(200);
    const headers = auth(login.body.data.accessToken);
    const fleet = await M.FleetOwner.create({ operatorId: uploadOperator._id, ownerProfileId: profile2Id, name: "Owner two", status: "Active" });
    const connection = await M.OwnerOperatorConnection.create({ operatorId: uploadOperator._id, ownerProfileId: profile2Id, status: "Connected", accessEnabled: true, connectionPermissions: ["vehicles:view", "vehicles:submit", "photos:manage", "trips:manage"], vehicleIds: [] });
    const image = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aV5kAAAAASUVORK5CYII=", "base64");
    const payload = { registrationNumber: "MH12UP1234", make: "Tata", model: "Photo Sedan", vehicleCategory: "4-Passenger Sedan", totalPhysicalSeats: 5, bookablePassengerCapacity: 4, year: 2026 };
    const key = "a31b6f48-dcb8-4e8f-b90a-618f0860c424";
    const endpoint = `/api/v1/operator/owner-connections/${connection._id}/fleet-vehicles`;
    const create = () => request(app).post(endpoint).set(headers).field("creationKey", key).field("vehicle", JSON.stringify(payload)).attach("images", image, "vehicle.png");
    const deniedPhoto = await request(app).post(endpoint).set(auth(operator2)).field("creationKey", key).field("vehicle", JSON.stringify(payload)).attach("images", image, "vehicle.png"); expect(deniedPhoto.status).toBe(403);
    const badPhoto = await request(app).post(endpoint).set(headers).field("creationKey", key).field("vehicle", JSON.stringify(payload)).attach("images", Buffer.from("not an image"), "bad.png"); expect(badPhoto.status).toBe(400);
    const forged = await request(app).post(endpoint).set(headers).field("creationKey", key).field("vehicle", JSON.stringify({ ...payload, ownerProfileId: profileId })).attach("images", image, "vehicle.png"); expect(forged.status).toBe(400);
    const saved = await create(); expect(saved.status, JSON.stringify(saved.body)).toBe(201);
    const vehicleId = saved.body.data._id, imageName = saved.body.data.images[0];
    expect(String(saved.body.data.ownerProfileId)).toBe(profile2Id); expect(String(saved.body.data.ownerId)).toBe(String(fleet._id)); expect(saved.body.data.approvalStatus).toBe("Approved");
    expect((await create()).body.data._id).toBe(vehicleId); expect(await M.Car.countDocuments({ registration: payload.registrationNumber })).toBe(1);
    const ownerVehicles = await request(app).get("/api/v1/owner/vehicles").set(auth(owner2)); expect(JSON.stringify(ownerVehicles.body)).toContain(payload.registrationNumber); expect(JSON.stringify(ownerVehicles.body)).toContain(`/api/v1/owner/vehicles/${vehicleId}/photos/`);
    expect(JSON.stringify((await request(app).get("/api/v1/owner/vehicles").set(auth(owner))).body)).not.toContain(payload.registrationNumber);
    const ownerPhoto = await request(app).get(`/api/v1/owner/vehicles/${vehicleId}/photos/${imageName}`).set(auth(owner2)); expect(ownerPhoto.status).toBe(200); expect(ownerPhoto.headers["content-type"]).toContain("image/png");
    expect((await request(app).get(`/api/v1/owner/vehicles/${vehicleId}/photos/${imageName}`).set(auth(owner))).status).toBe(404);
    const operatorPhoto = await request(app).get(`${endpoint}/${vehicleId}/photos/${imageName}`).set(headers); expect(operatorPhoto.status).toBe(200);
    const grouped = await request(app).get(`/api/v1/operator/vehicle-owners/${fleet._id}/vehicles`).set(headers); expect(JSON.stringify(grouped.body)).toContain(payload.registrationNumber);
    await expect(mongoose.connection.transaction(async session => assertOwnerVehicleScheduling(await M.Car.findById(vehicleId).session(session).lean(), String(uploadOperator._id), session))).resolves.toBeUndefined();
    const submission: any = await M.OwnerVehicleSubmission.findOne({ vehicleId });
    expect(submission.ownershipConfirmation).toBe("NotRequired");
    const reviewed = await request(app).post(`/api/v1/platform/owners/vehicle-submissions/${submission._id}/review`).set(auth(admin)).send({ decision: "Approved", reviewReason: "Verified operator submitted ownership and specifications" }); expect(reviewed.status, JSON.stringify(reviewed.body)).toBe(409);
    expect((await M.Car.findById(vehicleId))?.approvalStatus).toBe("Approved");
    await M.Car.updateOne({ _id: vehicleId }, { $set: { approvalStatus: "Pending" } });
    await expect(mongoose.connection.transaction(async session => assertOwnerVehicleScheduling(await M.Car.findById(vehicleId).session(session).lean(), String(uploadOperator._id), session))).resolves.toBeUndefined();
    await M.Car.updateOne({ _id: vehicleId }, { $set: { approvalStatus: "Rejected" } });
    await expect(mongoose.connection.transaction(async session => assertOwnerVehicleScheduling(await M.Car.findById(vehicleId).session(session).lean(), String(uploadOperator._id), session))).rejects.toThrow("ownership rejection");
    await M.Car.updateOne({ _id: vehicleId }, { $set: { approvalStatus: "Approved" } });
    await M.OwnerVehicleDocument.create({ ownerProfileId: profile2Id, vehicleId, documentType: "Registration Certificate (RC)", documentNumber: "OWNER-RC-123", expiryDate: "2030-12-31" });
    const adminFleet = await request(app).get(`/api/v1/platform/owners/${profile2Id}/fleet-compliance`).set(auth(admin));
    expect(adminFleet.status, JSON.stringify(adminFleet.body)).toBe(200);
    expect(adminFleet.body.data.documents.some((document: any) => document.documentNumber === "OWNER-RC-123" && String(document.vehicleId) === vehicleId)).toBe(true);
    // Cloud-backed creation exposes the same saved CDN photos in both panels.
    const cloudApp = createApp(readConfig({ NODE_ENV: "test", MONGODB_URI: "mongodb://127.0.0.1/connections", JWT_SECRET: "c".repeat(64), CLOUDINARY_CLOUD_NAME: "test-cloud", CLOUDINARY_API_KEY: "test-key", CLOUDINARY_API_SECRET: "test-secret" }), { check: async () => true });
    const cloudFetch = vi.fn(async (url: string, options: RequestInit) => {
      const body = options.body as FormData;
      if (url.endsWith("/destroy")) return new Response(JSON.stringify({ result: "ok" }));
      return new Response(JSON.stringify({ public_id: body.get("public_id"), asset_id: "saved-asset", secure_url: `https://res.cloudinary.com/test-cloud/image/upload/v1/${body.get("public_id")}.webp`, bytes: 100, format: "webp", width: 1, height: 1 }));
    });
    vi.stubGlobal("fetch", cloudFetch);
    try {
      const cloudCreate = (registrationNumber: string, creationKey: string) => request(cloudApp).post(endpoint).set(headers).field("creationKey", creationKey).field("vehicle", JSON.stringify({ ...payload, registrationNumber })).attach("images", image, "vehicle.png");
      const cloudKey = "e63c49d9-939d-4bbf-9ae9-f472a3d2e53f";
      const cloudSaved = await cloudCreate("MH12CD9876", cloudKey); expect(cloudSaved.status, JSON.stringify(cloudSaved.body)).toBe(201);
      expect(cloudSaved.body.data.imageAssets[0]).toMatchObject({ provider: "cloudinary", assetId: "saved-asset", format: "webp" });
      const photoUrl = cloudSaved.body.data.images[0]; expect(photoUrl).toContain("https://res.cloudinary.com/test-cloud/");
      expect(JSON.stringify((await request(app).get("/api/v1/owner/vehicles").set(auth(owner2))).body)).toContain(photoUrl);
      expect(JSON.stringify((await request(app).get(`/api/v1/operator/vehicle-owners/${fleet._id}/vehicles`).set(headers)).body)).toContain(photoUrl);
      expect((await cloudCreate("MH12CD9876", cloudKey)).status).toBe(200); expect(cloudFetch).toHaveBeenCalledTimes(1);
      const duplicate = await cloudCreate(payload.registrationNumber, "da94980f-855a-4469-882c-ec538cebb07d"); expect(duplicate.status).toBe(409);
      expect(cloudFetch.mock.calls.filter(([url]) => url.endsWith("/destroy"))).toHaveLength(1);
      expect(await M.Car.countDocuments({ registration: "MH12CD9876" })).toBe(1);
    } finally { vi.unstubAllGlobals(); }
    await M.OwnerOperatorConnection.updateOne({ _id: connection._id }, { $set: { accessEnabled: false } });
    expect((await request(app).get(`${endpoint}/${vehicleId}/photos/${imageName}`).set(headers)).status).toBe(403);
    const blocked = await request(app).post(endpoint).set(headers).field("creationKey", "108ac526-514c-44d9-aa85-68064ed41b31").field("vehicle", JSON.stringify({ ...payload, registrationNumber: "MH12UP5678" })).attach("images", image, "vehicle.png"); expect(blocked.status).toBe(403);
    expect(await M.Car.exists({ registration: "MH12UP5678" })).toBeFalsy();
    await import("node:fs/promises").then(fs => fs.unlink(new URL(`../../var/uploads/${uploadOperator._id}/${imageName}`, import.meta.url))).catch(() => {});
  });

});
