import { beforeAll, afterAll, describe, it, expect } from "vitest";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import mongoose from "mongoose";
import request from "supertest";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createApp } from "../../src/app.js";
import { readConfig } from "../../src/config/env.js";
import * as M from "../../src/models/index.js";
import { hashPassword } from "../../src/modules/auth/index.js";
import { runEmergencyEscalationSweep } from "../../src/modules/owner-panel/services/owner-accidents-claims.service.js";
import { backfillOwnerPhase3Records } from "../../src/modules/owner-panel/migrations/backfill-owner-panel.js";

let mongo: MongoMemoryReplSet;
let uploadDir: string;
let config: ReturnType<typeof readConfig>;
let app: ReturnType<typeof createApp>;

const istDateOffset = (daysDelta = 0) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(
    new Date(Date.now() + daysDelta * 86_400_000),
  );

const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=",
  "base64",
);

describe("Independent Vehicle Owner Panel — Phase 3 Tracking, Emergency & Breakdowns", () => {
  let adminToken: string;
  let opToken: string;
  let ownerAToken: string;
  let ownerBToken: string;

  let ownerAId: string;
  let ownerBId: string;
  let op1: any;
  let carA: any;
  let carARepGood: any;
  let carASmall: any;
  let carAHold: any;
  let carB: any;
  let driverAId: string;
  let driverToken: string;
  let policyAId: string;
  let tripA: any;

  let deviceSecretA = "";
  let incidentId = "";
  let replacementId = "";

  beforeAll(async () => {
    uploadDir = await mkdtemp(join(tmpdir(), "aibus-owner-p3-"));
    config = readConfig({
      NODE_ENV: "test",
      MONGODB_URI: "mongodb://127.0.0.1/owner_panel_phase3_test",
      JWT_SECRET: "q".repeat(64),
      WEB_ORIGIN: "http://127.0.0.1:5173",
      ADMIN_WEB_ORIGIN: "http://127.0.0.1:5176",
      OWNER_WEB_ORIGIN: "http://127.0.0.1:5177",
      UPLOAD_DIR: uploadDir,
    });
    app = createApp(config, { check: async () => true }, async () => true);

    mongo = await MongoMemoryReplSet.create({
      replSet: { count: 1 },
      binary: { version: "7.0.14" },
    });
    await mongoose.connect(mongo.getUri("owner_panel_phase3_test"));
    await Promise.all(
      Object.values(mongoose.models).map((model) => model.init()),
    );

    const passwordHash = await hashPassword("StrongPass@2026");

    await M.User.create({
      name: "Platform Root",
      email: "root@p3.test",
      passwordHash,
      role: "super_admin",
      platformFinanceRead: true,
      active: true,
    });
    adminToken = (
      await request(app)
        .post("/api/v1/auth/login")
        .set("X-Aibus-Client", "admin")
        .send({ email: "root@p3.test", password: "StrongPass@2026" })
    ).body.data.accessToken;

    op1 = await M.Operator.create({
      company: "Deccan Express",
      email: "op@p3.test",
      status: "approved",
    });
    const opUser = await M.User.create({
      operatorId: op1._id,
      name: "Op Staff",
      email: "op@p3.test",
      passwordHash,
      role: "operator_admin",
      active: true,
    });
    opToken = (
      await request(app)
        .post("/api/v1/auth/login")
        .send({ email: "op@p3.test", password: "StrongPass@2026" })
    ).body.data.accessToken;

    carA = await M.Car.create({
      operatorId: op1._id,
      registration: "MH12P31001",
      registrationNumber: "MH-12-P3-1001",
      make: "Toyota",
      model: "Innova",
      vehicleCategory: "MUV",
      totalPhysicalSeats: 8,
      bookablePassengerCapacity: 7,
      status: "Active",
    });
    carARepGood = await M.Car.create({
      operatorId: op1._id,
      registration: "MH12P31002",
      registrationNumber: "MH-12-P3-1002",
      make: "Force",
      model: "Traveller",
      vehicleCategory: "Tempo Traveller",
      totalPhysicalSeats: 13,
      bookablePassengerCapacity: 12,
      status: "Active",
    });
    carASmall = await M.Car.create({
      operatorId: op1._id,
      registration: "MH12P31003",
      registrationNumber: "MH-12-P3-1003",
      make: "Maruti",
      model: "Dzire",
      vehicleCategory: "Sedan",
      totalPhysicalSeats: 5,
      bookablePassengerCapacity: 4,
      status: "Active",
    });
    carAHold = await M.Car.create({
      operatorId: op1._id,
      registration: "MH12P31004",
      registrationNumber: "MH-12-P3-1004",
      make: "Toyota",
      model: "Innova",
      vehicleCategory: "MUV",
      totalPhysicalSeats: 8,
      bookablePassengerCapacity: 7,
      status: "Active",
    });
    carB = await M.Car.create({
      operatorId: op1._id,
      registration: "MH12P39999",
      registrationNumber: "MH-12-P3-9999",
      make: "Tata",
      model: "Safari",
      vehicleCategory: "SUV",
      totalPhysicalSeats: 7,
      bookablePassengerCapacity: 6,
      status: "Active",
    });

    ownerAId = (
      await request(app)
        .post("/api/v1/platform/owners")
        .set("Authorization", `Bearer ${adminToken}`)
        .send({
          name: "Phase3 Owner A",
          email: "ownera@p3.test",
          password: "OwnerPass@2026",
          verificationStatus: "Verified",
          status: "Active",
          reason: "Phase 3 test",
        })
    ).body.data.id;

    ownerBId = (
      await request(app)
        .post("/api/v1/platform/owners")
        .set("Authorization", `Bearer ${adminToken}`)
        .send({
          name: "Phase3 Owner B",
          email: "ownerb@p3.test",
          password: "OwnerPass@2026",
          verificationStatus: "Verified",
          status: "Active",
          reason: "Phase 3 isolation",
        })
    ).body.data.id;

    for (const c of [carA, carARepGood, carASmall, carAHold]) {
      await request(app)
        .post(`/api/v1/platform/owners/${ownerAId}/assignments`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({
          vehicleId: String(c._id),
          vehicleKind: "Car",
          operatorId: String(op1._id),
          reason: "Assign fleet to Owner A",
        });
    }
    await request(app)
      .post(`/api/v1/platform/owners/${ownerBId}/assignments`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        vehicleId: String(carB._id),
        vehicleKind: "Car",
        operatorId: String(op1._id),
        reason: "Assign to Owner B",
      });

    await request(app)
      .post(`/api/v1/platform/owners/${ownerAId}/agreements`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        operatorId: String(op1._id),
        modelType: "REVENUE_SHARE",
        ownerShareBps: 8000,
        platformFeeBps: 500,
        reason: "Phase 3 commercial terms",
      });

    ownerAToken = (
      await request(app)
        .post("/api/v1/auth/login")
        .set("X-Aibus-Client", "owner")
        .send({ email: "ownera@p3.test", password: "OwnerPass@2026" })
    ).body.data.accessToken;

    ownerBToken = (
      await request(app)
        .post("/api/v1/auth/login")
        .set("X-Aibus-Client", "owner")
        .send({ email: "ownerb@p3.test", password: "OwnerPass@2026" })
    ).body.data.accessToken;

    // Safety hold on carAHold & Driver + Insurance on carA
    await M.VehicleSafetyInspection.create({
      ownerProfileId: ownerAId,
      vehicleId: carAHold._id,
      inspectionDateIst: istDateOffset(0),
      inspectorName: "QA Lead",
      checklistResults: [
        { category: "Brakes", result: "Failed", remarks: "Hydraulic leak" },
      ],
      overallResult: "Failed",
      severity: "Critical",
      dispatchBlocked: true,
    });

    const route = await M.Route.create({
      operatorId: op1._id,
      source: "Pune",
      destination: "Mumbai",
      boarding: [{ name: "Wakad", time: "09:00" }],
      dropping: [{ name: "Dadar", time: "13:00" }],
      departure: "09:00",
      arrival: "13:00",
      durationMinutes: 240,
      status: "Active",
    });
    tripA = await M.Trip.create({
      operatorId: op1._id,
      routeId: route._id,
      carId: carA._id,
      carRegistration: carA.registrationNumber,
      routeName: "Pune - Mumbai",
      journeyDate: istDateOffset(1),
      departureAt: new Date(Date.now() + 86_400_000),
      arrivalAt: new Date(Date.now() + 100_800_000),
      baseFarePaise: 120000,
      bookableCapacity: 7,
      seats: [{ number: "1", state: "booked", farePaise: 120000 }],
      status: "Scheduled",
    });
    await M.Booking.create({
      operatorId: op1._id,
      tripId: tripA._id,
      userId: opUser._id,
      holdId: "77777777-7777-4777-8777-777777777777",
      idempotencyKey: "p3-booking-1",
      requestHash: "p3-hash-1",
      reference: "CRS-P3-1001",
      pnr: "PNRP31001",
      source: "operator",
      passengers: [{ seat: "1", name: "Rohan Joshi", phone: "9822222222" }],
      grossPaise: 120000,
      totalPaise: 120000,
      status: "Confirmed",
      paymentStatus: "Paid",
    });

    const drvRes = await request(app)
      .post("/api/v1/owner/drivers")
      .set("Authorization", `Bearer ${ownerAToken}`)
      .send({
        role: "Driver",
        fullName: "Vikram Shinde",
        contactNumber: "9812345678",
        licenceNumber: "MH12-DRV-P3",
        licenceExpiryDate: istDateOffset(180),
        availabilityStatus: "Available",
      });
    driverAId = drvRes.body.data.id;

    const assignment = await request(app)
      .post("/api/v1/owner/drivers/assignments")
      .set("Authorization", `Bearer ${ownerAToken}`)
      .send({
        driverId: driverAId,
        vehicleId: String(carA._id),
        startDate: istDateOffset(-1),
        status: "Active",
      });
    expect(assignment.status, JSON.stringify(assignment.body)).toBe(201);

    const portalAccess = await request(app)
      .post(`/api/v1/owner/drivers/${driverAId}/portal-access`)
      .set("Authorization", `Bearer ${ownerAToken}`)
      .send({ enabled: true, pin: "4321" });
    expect(portalAccess.status, JSON.stringify(portalAccess.body)).toBe(200);

    const polRes = await request(app)
      .post("/api/v1/owner/insurance")
      .set("Authorization", `Bearer ${ownerAToken}`)
      .send({
        vehicleId: String(carA._id),
        insuranceCompany: "New India Assurance",
        policyNumber: "NIA-P3-9001",
        insuranceType: "Comprehensive",
        startDate: istDateOffset(-60),
        expiryDate: istDateOffset(300),
        premiumPaise: 2400000,
      });
    expect(polRes.status, JSON.stringify(polRes.body)).toBe(201);
    policyAId = polRes.body.data.id;
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await mongo.stop();
    await rm(uploadDir, { recursive: true, force: true });
  });

  it("enforces GPS device auth, validation, duplicate/out-of-order safety, TTL & stale thresholds", async () => {
    // Reject unauthorized ingestion
    const unauth = await request(app)
      .post("/api/v1/tracking/ingest")
      .set("x-device-key", "invalid-secret")
      .send({
        deviceId: "UNKNOWN-IMEI",
        latitude: 18.5204,
        longitude: 73.8567,
        speedKmh: 45,
        deviceTimestamp: new Date().toISOString(),
        locationSource: "GPS Hardware",
      });
    expect(unauth.status).toBe(401);

    // Register GPS device
    const reg = await request(app)
      .post("/api/v1/owner/tracking/devices")
      .set("Authorization", `Bearer ${ownerAToken}`)
      .send({
        vehicleId: String(carA._id),
        deviceId: "IMEI-P3-1001",
        providerType: "GPS Hardware",
        freshnessThresholdSeconds: 180,
        locationRetentionDays: 30,
      });
    expect(reg.status).toBe(201);
    deviceSecretA = reg.body.data.deviceSecret;
    expect(deviceSecretA).toBeTruthy();

    // Invalid lat & future timestamps fail validation
    const badCoord = await request(app)
      .post("/api/v1/tracking/ingest")
      .set("x-device-key", deviceSecretA)
      .send({
        deviceId: "IMEI-P3-1001",
        latitude: 95,
        longitude: 73.8567,
        deviceTimestamp: new Date().toISOString(),
      });
    expect(badCoord.status).toBe(400);

    const futureTs = await request(app)
      .post("/api/v1/tracking/ingest")
      .set("x-device-key", deviceSecretA)
      .send({
        deviceId: "IMEI-P3-1001",
        latitude: 18.52,
        longitude: 73.85,
        deviceTimestamp: new Date(Date.now() + 3600_000).toISOString(),
      });
    expect(futureTs.status).toBe(400);

    // Ingest newer point T2 then duplicate T2 then older out-of-order T1
    const t2 = new Date(Date.now() - 10_000).toISOString();
    const t1 = new Date(Date.now() - 60_000).toISOString();

    const okT2 = await request(app)
      .post("/api/v1/tracking/ingest")
      .set("x-device-key", deviceSecretA)
      .send({
        deviceId: "IMEI-P3-1001",
        latitude: 18.555,
        longitude: 73.888,
        speedKmh: 58,
        deviceTimestamp: t2,
      });
    expect(okT2.status).toBe(201);

    const dupT2 = await request(app)
      .post("/api/v1/tracking/ingest")
      .set("x-device-key", deviceSecretA)
      .send({
        deviceId: "IMEI-P3-1001",
        latitude: 18.555,
        longitude: 73.888,
        speedKmh: 58,
        deviceTimestamp: t2,
      });
    expect(dupT2.body.data.duplicate).toBe(true);

    const outOfOrderT1 = await request(app)
      .post("/api/v1/tracking/ingest")
      .set("x-device-key", deviceSecretA)
      .send({
        deviceId: "IMEI-P3-1001",
        latitude: 18.111,
        longitude: 73.111,
        speedKmh: 12,
        deviceTimestamp: t1,
      });
    expect(outOfOrderT1.status).toBe(201);

    // Latest point must still be T2 (18.555, 58 km/h), never overwritten by older T1
    const liveDetail = await request(app)
      .get(`/api/v1/owner/tracking/vehicles/${carA._id}/location`)
      .set("Authorization", `Bearer ${ownerAToken}`);
    expect(liveDetail.body.data.location.latitude).toBeCloseTo(18.555, 3);
    expect(liveDetail.body.data.trackingStatus).toBe("Live");

    // Verify TTL index expiresAt exists on VehicleLocationEvent
    const ev: any = await M.VehicleLocationEvent.findOne({
      vehicleId: carA._id,
    }).lean();
    expect(ev.expiresAt).toBeInstanceOf(Date);
    expect(ev.expiresAt.getTime()).toBeGreaterThan(
      Date.now() + 20 * 86_400_000,
    );

    // Backdating VehicleLatestLocation beyond threshold moves status from Live -> Delayed/Offline
    await M.VehicleLatestLocation.updateOne(
      { vehicleId: carA._id },
      { $set: { deviceAt: new Date(Date.now() - 400_000) } },
    );
    const staleDetail = await request(app)
      .get(`/api/v1/owner/tracking/vehicles/${carA._id}/location`)
      .set("Authorization", `Bearer ${ownerAToken}`);
    expect(["Delayed", "Offline"]).toContain(
      staleDetail.body.data.trackingStatus,
    );
  });

  it("enforces driver portal shift-gated privacy, vehicle scoping & attachments", async () => {
    const badPin = await request(app)
      .post("/api/v1/driver/auth/login")
      .send({ contactOrLicence: "9812345678", pin: "0000" });
    expect(badPin.status).toBe(401);

    const loginRes = await request(app)
      .post("/api/v1/driver/auth/login")
      .send({ contactOrLicence: "9812345678", pin: "4321" });
    expect(loginRes.status).toBe(200);
    driverToken = loginRes.body.data.accessToken;

    // Location update outside active shift is forbidden
    const noShift = await request(app)
      .post("/api/v1/driver/location")
      .set("Authorization", `Bearer ${driverToken}`)
      .send({ latitude: 18.6, longitude: 73.7 });
    expect(noShift.status).toBe(403);

    // Start shift -> location succeeds -> end shift -> blocks again
    await request(app)
      .post("/api/v1/driver/shift")
      .set("Authorization", `Bearer ${driverToken}`)
      .send({ action: "start", tripId: String(tripA._id) });

    const inShift = await request(app)
      .post("/api/v1/driver/location")
      .set("Authorization", `Bearer ${driverToken}`)
      .send({ latitude: 18.62, longitude: 73.75, speedKmh: 62 });
    expect(inShift.status, JSON.stringify(inShift.body)).toBe(201);

    await request(app)
      .post("/api/v1/driver/shift")
      .set("Authorization", `Bearer ${driverToken}`)
      .send({ action: "end" });

    const afterShift = await request(app)
      .post("/api/v1/driver/location")
      .set("Authorization", `Bearer ${driverToken}`)
      .send({ latitude: 18.63, longitude: 73.76 });
    expect(afterShift.status).toBe(403);

    // Driver cannot trigger SOS on another vehicle
    const wrongVehicle = await request(app)
      .post("/api/v1/driver/incidents")
      .set("Authorization", `Bearer ${driverToken}`)
      .send({
        vehicleId: String(carB._id),
        incidentType: "Driver Emergency",
        severity: "High",
        description: "Unauthorized test",
      });
    expect(wrongVehicle.status).toBe(403);

    // Driver photo upload works cleanly
    const att = await request(app)
      .post("/api/v1/driver/attachments")
      .set("Authorization", `Bearer ${driverToken}`)
      .attach("file", TINY_PNG, "breakdown.png");
    expect(att.status).toBe(201);
  });

  it("handles SOS idempotency, escalation sweep, state transitions, mechanic confirmation & breakdown expenses", async () => {
    const sosKey = "sos-dedupe-key-1";
    const s1 = await request(app)
      .post("/api/v1/driver/incidents")
      .set("Authorization", `Bearer ${driverToken}`)
      .send({
        vehicleId: String(carA._id),
        tripId: String(tripA._id),
        incidentType: "Mechanical Breakdown",
        severity: "Critical",
        description: "Engine belt snapped near Lonavala exit",
        manualAddress: "Mumbai-Pune Expressway KM 52",
        passengerCount: 5,
        assistanceRequired: {
          mechanic: true,
          towing: false,
          replacement: true,
          medicalOrPolice: false,
        },
        idempotencyKey: sosKey,
      });
    expect(s1.status).toBe(201);
    incidentId = s1.body.data.id;

    // Repeated retry with same idempotencyKey must not duplicate incidents
    const s2 = await request(app)
      .post("/api/v1/driver/incidents")
      .set("Authorization", `Bearer ${driverToken}`)
      .send({
        vehicleId: String(carA._id),
        tripId: String(tripA._id),
        incidentType: "Mechanical Breakdown",
        severity: "Critical",
        description: "Engine belt snapped near Lonavala exit",
        manualAddress: "Mumbai-Pune Expressway KM 52",
        passengerCount: 5,
        assistanceRequired: {
          mechanic: true,
          towing: false,
          replacement: true,
          medicalOrPolice: false,
        },
        idempotencyKey: sosKey,
      });
    expect(s2.status, JSON.stringify(s2.body)).toBe(201);
    expect(s2.body.data.duplicatePrevented).toBe(true);
    expect(
      await M.EmergencyIncident.countDocuments({ idempotencyKey: sosKey }),
    ).toBe(1);

    // OperationalIssue linked
    const opIssue = await M.OperationalIssue.findOne({
      key: `owner-sos:${carA._id}:${incidentId}`,
    });
    expect(opIssue?.status).toBe("Open");

    // Escalation sweep idempotency
    await M.EmergencyEscalationConfig.findOneAndUpdate(
      { ownerProfileId: ownerAId },
      {
        $set: {
          ownerProfileId: ownerAId,
          acknowledgeWithinMinutes: 10,
          escalateToAdmin: true,
          channels: { inApp: true, email: false, sms: false, whatsapp: false },
          active: true,
        },
      },
      { upsert: true },
    );
    await M.EmergencyIncident.updateOne(
      { _id: incidentId },
      { $set: { reportedAt: new Date(Date.now() - 20 * 60_000) } },
    );
    const esc1 = await runEmergencyEscalationSweep(config);
    expect(esc1.escalatedCount).toBe(1);
    const esc2 = await runEmergencyEscalationSweep(config);
    expect(esc2.escalatedCount).toBe(0);

    // Invalid transition Reported -> Closed rejected
    const badTrans = await request(app)
      .patch(`/api/v1/owner/emergency/incidents/${incidentId}/status`)
      .set("Authorization", `Bearer ${ownerAToken}`)
      .send({ status: "Closed" });
    expect(badTrans.status).toBe(409);

    // Valid transition Reported -> Acknowledged
    const ack = await request(app)
      .patch(`/api/v1/owner/emergency/incidents/${incidentId}/status`)
      .set("Authorization", `Bearer ${ownerAToken}`)
      .send({ status: "Acknowledged", notes: "Owner acknowledged alert" });
    expect(ack.status).toBe(200);
    expect(ack.body.data.status).toBe("Acknowledged");

    // Mechanic confirmation enforcement + expense sync
    const mech = await request(app)
      .post("/api/v1/owner/assistance/mechanics")
      .set("Authorization", `Bearer ${ownerAToken}`)
      .send({
        incidentId,
        mechanicName: "Highway Motors",
        mechanicPhone: "9800001111",
        labourPaise: 150000,
        sparePartsPaise: 50000,
      });
    expect(mech.status).toBe(201);
    expect(mech.body.data.status).toBe("Awaiting Confirmation");

    // Cannot jump to Completed without confirmedByProvider
    const unconfirmedDone = await request(app)
      .patch(`/api/v1/owner/assistance/mechanics/${mech.body.data.id}`)
      .set("Authorization", `Bearer ${ownerAToken}`)
      .send({ status: "Completed" });
    expect(unconfirmedDone.status).toBe(409);

    const confirmedDone = await request(app)
      .patch(`/api/v1/owner/assistance/mechanics/${mech.body.data.id}`)
      .set("Authorization", `Bearer ${ownerAToken}`)
      .send({
        status: "Completed",
        confirmedByProvider: true,
        finalCostPaise: 200000,
      });
    expect(confirmedDone.status).toBe(200);

    const mechExpenses = await M.VehicleExpense.find({
      sourceModule: "MechanicAssistance",
      sourceRecordId: mech.body.data.id,
    }).lean();
    expect(mechExpenses).toHaveLength(1);
    expect(mechExpenses[0].amountPaise).toBe(200000);

    // Towing + Breakdown expense sync
    const tow = await request(app)
      .post("/api/v1/owner/assistance/towing")
      .set("Authorization", `Bearer ${ownerAToken}`)
      .send({
        incidentId,
        towingProviderName: "Sahyadri Towing",
        pickupLocation: "KM 52",
        destinationGarage: "Pune Hub",
        estimatedPaise: 350000,
      });
    expect(tow.status).toBe(201);
    await request(app)
      .patch(`/api/v1/owner/assistance/towing/${tow.body.data.id}`)
      .set("Authorization", `Bearer ${ownerAToken}`)
      .send({
        status: "Completed",
        confirmedByProvider: true,
        finalPaise: 350000,
      });
    expect(
      await M.VehicleExpense.countDocuments({
        sourceModule: "TowingRequest",
        sourceRecordId: tow.body.data.id,
      }),
    ).toBe(1);
  });

  it("enforces replacement eligibility, preserves PNRs, locks accident safety hold & isolates claims", async () => {
    const repReq = await request(app)
      .post("/api/v1/owner/replacements")
      .set("Authorization", `Bearer ${ownerAToken}`)
      .send({
        incidentId,
        originalTripId: String(tripA._id),
        transferLocation: "Lonavala Food Mall",
        passengerCount: 5,
        requiredCapacity: 7,
      });
    expect(repReq.status).toBe(201);
    replacementId = repReq.body.data.id;

    // Candidate check marks carASmall (capacity) and carAHold (safety hold) ineligible, carARepGood eligible
    const candRes = await request(app)
      .get(`/api/v1/owner/replacements/${replacementId}/candidates`)
      .set("Authorization", `Bearer ${ownerAToken}`);
    const list = candRes.body.data.candidates as any[];
    expect(
      list.find((c) => c.vehicleId === String(carASmall._id))?.eligible,
    ).toBe(false);
    expect(
      list.find((c) => c.vehicleId === String(carAHold._id))?.eligible,
    ).toBe(false);
    expect(
      list.find((c) => c.vehicleId === String(carARepGood._id))?.eligible,
    ).toBe(true);

    // Approving ineligible vehicle blocked
    const badApprove = await request(app)
      .post(`/api/v1/owner/replacements/${replacementId}/approve`)
      .set("Authorization", `Bearer ${ownerAToken}`)
      .send({ replacementVehicleId: String(carAHold._id) });
    expect(badApprove.status).toBe(409);

    // Owner consents to the eligible vehicle before operator coordination.
    const ownerApproval = await request(app)
      .post(`/api/v1/owner/replacements/${replacementId}/approve`)
      .set("Authorization", `Bearer ${ownerAToken}`)
      .send({ replacementVehicleId: String(carARepGood._id) });
    expect(ownerApproval.status, JSON.stringify(ownerApproval.body)).toBe(200);

    // Operator approves eligible carARepGood
    const okApprove = await request(app)
      .post(`/api/v1/operator/emergency/replacements/${replacementId}/approve`)
      .set("Authorization", `Bearer ${opToken}`)
      .send({
        replacementVehicleId: String(carARepGood._id),
        allocationPlanNotes: "Passengers transferred",
      });
    expect(okApprove.status).toBe(200);
    expect(okApprove.body.data.approvalStatus).toBe("Approved");

    // Original booking/PNR stays unique & unduplicated
    expect(await M.Booking.countDocuments({ pnr: "PNRP31001" })).toBe(1);
    expect(
      await M.PassengerTransferRecord.countDocuments({
        replacementRequestId: replacementId,
      }),
    ).toBe(1);

    // Accident puts vehicle on Critical hold; closing critical incident requires safety clearance inspection
    const accRes = await request(app)
      .post("/api/v1/owner/accidents")
      .set("Authorization", `Bearer ${ownerAToken}`)
      .send({
        vehicleId: String(carA._id),
        location: "KM 52 Shoulder",
        description: "Minor rear bumper collision during stop",
        emergencyServicesContacted: true,
        policeReportRef: "FIR-2026-88",
        repairEstimatePaise: 1500000,
      });
    expect(accRes.status, JSON.stringify(accRes.body)).toBe(201);

    const accIncId = accRes.body.data.incidentId;
    await request(app)
      .patch(`/api/v1/owner/emergency/incidents/${accIncId}/status`)
      .set("Authorization", `Bearer ${ownerAToken}`)
      .send({ status: "Acknowledged" });

    // Resolving critical accident incident without passed inspection keeps vehicle out of Active
    await request(app)
      .patch(`/api/v1/owner/emergency/incidents/${accIncId}/status`)
      .set("Authorization", `Bearer ${ownerAToken}`)
      .send({ status: "Resolved" });
    const carAAfterResolve: any = await M.Car.findById(carA._id).lean();
    expect(carAAfterResolve.status).not.toBe("Active");

    // Insurance claim lifecycle tracked without inflating ticket revenue
    const claimRes = await request(app)
      .post("/api/v1/owner/insurance/claims")
      .set("Authorization", `Bearer ${ownerAToken}`)
      .send({
        vehicleId: String(carA._id),
        policyId: policyAId,
        incidentId: accIncId,
        accidentId: accRes.body.data.id,
        claimReferenceNumber: "CLM-P3-1001",
        claimType: "Accident Damage",
        submissionDate: istDateOffset(0),
        claimAmountPaise: 1200000,
      });
    expect(claimRes.status).toBe(201);

    await request(app)
      .patch(`/api/v1/owner/insurance/claims/${claimRes.body.data.id}`)
      .set("Authorization", `Bearer ${ownerAToken}`)
      .send({
        status: "Settled",
        settlementAmountPaise: 900000,
        settlementDate: istDateOffset(0),
      });

    // Dashboard ticket gross stays exactly 120000 (not 120000 + 900000!)
    const dash = await request(app)
      .get("/api/v1/owner/dashboard?preset=thisMonth")
      .set("Authorization", `Bearer ${ownerAToken}`);
    expect(dash.body.data.summary.todaysGrossRevenuePaise).toBe(120000);
  });

  it("enforces cross-owner isolation, sanitized operator access, export privacy & backfill idempotency", async () => {
    const crossLoc = await request(app)
      .get(`/api/v1/owner/tracking/vehicles/${carA._id}/location`)
      .set("Authorization", `Bearer ${ownerBToken}`);
    expect(crossLoc.status).toBe(403);

    const crossInc = await request(app)
      .get(`/api/v1/owner/emergency/incidents/${incidentId}`)
      .set("Authorization", `Bearer ${ownerBToken}`);
    expect(crossInc.status).toBe(404);

    // Operator emergency view omits private financial bank details
    const opList = await request(app)
      .get("/api/v1/operator/emergency/incidents")
      .set("Authorization", `Bearer ${opToken}`);
    expect(opList.status).toBe(200);
    expect(opList.body.data.incidents.length).toBeGreaterThanOrEqual(1);
    expect(JSON.stringify(opList.body.data)).not.toContain("CLM-P3-1001");

    // Admin emergency overview + verified provider creation
    const admProv = await request(app)
      .post("/api/v1/platform/owners/emergency/providers")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        businessName: "National Highway Recovery",
        category: "Towing Service",
        contactNumber: "1800112233",
        address: "Expressway Zone",
        city: "Lonavala",
        latitude: 18.7557,
        longitude: 73.4091,
      });
    expect(admProv.status).toBe(201);

    const nearby = await request(app)
      .get(
        "/api/v1/owner/service-providers/nearby?lat=18.75&lng=73.41&maxKm=25",
      )
      .set("Authorization", `Bearer ${ownerAToken}`);
    expect(nearby.status).toBe(200);
    expect(nearby.body.data.items[0].distanceNote).toContain("Straight-line");

    // Emergency report & masked CSV export
    const csvExp = await request(app)
      .get(
        "/api/v1/owner/emergency/reports/export?reportType=location-history&format=csv",
      )
      .set("Authorization", `Bearer ${ownerAToken}`);
    expect(csvExp.status).toBe(200);
    expect(csvExp.text).toContain((18.555).toFixed(2));
    expect(csvExp.text).not.toContain("18.555");

    // Backfill idempotency
    const b1 = await backfillOwnerPhase3Records();
    const b2 = await backfillOwnerPhase3Records();
    expect(b1).toBeDefined();
    expect(b2.permissionsUpdated).toBe(0);
    expect(b2.escalationConfigsCreated).toBe(0);
  });

  it("rejects read-only owner mutations and protects tracking and claim reports", async () => {
    const user: any = await M.User.findOne({ ownerProfileId: ownerAId });
    const permissions = user.ownerPermissions;
    await M.User.updateOne(
      { _id: user._id },
      { $set: { ownerPermissions: ["emergency:view"] } },
    );
    try {
      for (const [path, payload] of [
        [
          "/emergency/incidents",
          {
            vehicleId: String(carA._id),
            incidentType: "Driver Emergency",
            severity: "High",
            description: "Read-only attempt",
          },
        ],
        [`/drivers/${driverAId}/portal-access`, { enabled: true, pin: "9999" }],
        ["/emergency/escalation/run", {}],
      ] as const) {
        const response = await request(app)
          .post(`/api/v1/owner${path}`)
          .set("Authorization", `Bearer ${ownerAToken}`)
          .send(payload);
        expect(response.status, path).toBe(403);
      }
      for (const reportType of [
        "location-history",
        "insurance-claims",
        "emergency-expenses",
      ]) {
        const response = await request(app)
          .get(`/api/v1/owner/emergency/reports?reportType=${reportType}`)
          .set("Authorization", `Bearer ${ownerAToken}`);
        expect(response.status, reportType).toBe(403);
      }
    } finally {
      await M.User.updateOne(
        { _id: user._id },
        { $set: { ownerPermissions: permissions } },
      );
    }
  });

  it("rejects foreign driver trips and unconfirmed towing completion", async () => {
    const shift = await request(app)
      .post("/api/v1/driver/shift")
      .set("Authorization", `Bearer ${driverToken}`)
      .send({ action: "start", tripId: String(new mongoose.Types.ObjectId()) });
    expect(shift.status).toBe(403);
    const tow = await request(app)
      .post("/api/v1/owner/assistance/towing")
      .set("Authorization", `Bearer ${ownerAToken}`)
      .send({
        incidentId,
        towingProviderName: "Manual coordinator",
        pickupLocation: "Test pickup",
        destinationGarage: "Test garage",
      });
    expect(tow.status).toBe(201);
    const complete = await request(app)
      .patch(`/api/v1/owner/assistance/towing/${tow.body.data.id}`)
      .set("Authorization", `Bearer ${ownerAToken}`)
      .send({ status: "Completed" });
    expect(complete.status).toBe(409);
    expect(
      await M.VehicleExpense.countDocuments({
        sourceRecordId: tow.body.data.id,
      }),
    ).toBe(0);
  });

  it("syncs repeated breakdown resolution to one maintenance record and one expense", async () => {
    const breakdown = await request(app)
      .post("/api/v1/owner/breakdowns")
      .set("Authorization", `Bearer ${ownerAToken}`)
      .send({
        vehicleId: String(carASmall._id),
        location: "Garage entrance",
        problemDescription: "Battery replacement needed",
        repairCostPaise: 10000,
      });
    expect(breakdown.status, JSON.stringify(breakdown.body)).toBe(201);
    const resolve = () =>
      request(app)
        .patch(`/api/v1/owner/breakdowns/${breakdown.body.data.id}`)
        .set("Authorization", `Bearer ${ownerAToken}`)
        .send({ resolutionStatus: "Resolved", repairCostPaise: 12000 });
    const responses = await Promise.all([resolve(), resolve()]);
    for (const response of responses)
      expect(response.status, JSON.stringify(response.body)).toBe(200);
    expect(responses[0].body.data.maintenanceRecordId).toBe(
      responses[1].body.data.maintenanceRecordId,
    );
    expect(
      await M.VehicleMaintenanceRecord.countDocuments({
        vehicleId: carASmall._id,
      }),
    ).toBe(1);
    const expenses: any[] = await M.VehicleExpense.find({
      sourceModule: "Breakdown",
      sourceRecordId: breakdown.body.data.id,
    }).lean();
    expect(expenses).toHaveLength(1);
    expect(expenses[0].amountPaise).toBe(12000);
    expect(
      await M.VehicleExpense.countDocuments({
        sourceModule: "Maintenance",
        vehicleId: carASmall._id,
      }),
    ).toBe(0);
  });
});
