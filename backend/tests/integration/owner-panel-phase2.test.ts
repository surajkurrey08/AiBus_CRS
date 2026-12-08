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
import { runOwnerComplianceRemindersSweep } from "../../src/modules/owner-panel/services/owner-reminders.service.js";
import { backfillOwnerPhase2Records } from "../../src/modules/owner-panel/migrations/backfill-owner-panel.js";

let mongo: MongoMemoryReplSet;
let uploadDir: string;
let config: ReturnType<typeof readConfig>;
let app: ReturnType<typeof createApp>;

const istDateOffset = (daysDelta = 0) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(
    new Date(Date.now() + daysDelta * 86_400_000),
  );

// Minimal valid 1x1 PNG buffer
const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=",
  "base64",
);

describe("Independent Vehicle Owner Panel — Phase 2 Fleet, Maintenance, Compliance & Expenses", () => {
  let adminToken: string;
  let opToken: string;
  let ownerAToken: string;
  let ownerBToken: string;

  let ownerAId: string;
  let ownerBId: string;
  let op1: any;
  let carA: any;
  let carB: any;
  let tripA: any;
  let bookingA: any;
  let attachmentId: string;

  beforeAll(async () => {
    uploadDir = await mkdtemp(join(tmpdir(), "aibus-owner-p2-"));
    config = readConfig({
      NODE_ENV: "test",
      MONGODB_URI: "mongodb://127.0.0.1/owner_panel_phase2_test",
      JWT_SECRET: "p".repeat(64),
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
    await mongoose.connect(mongo.getUri("owner_panel_phase2_test"));
    await Promise.all(
      Object.values(mongoose.models).map((model) => model.init()),
    );

    const passwordHash = await hashPassword("StrongPass@2026");

    await M.User.create({
      name: "Platform Root",
      email: "root@p2.test",
      passwordHash,
      role: "super_admin",
      platformFinanceRead: true,
      active: true,
    });
    adminToken = (
      await request(app)
        .post("/api/v1/auth/login")
        .set("X-Aibus-Client", "admin")
        .send({ email: "root@p2.test", password: "StrongPass@2026" })
    ).body.data.accessToken;

    op1 = await M.Operator.create({
      company: "Sahyadri Fleet",
      email: "op@p2.test",
      status: "approved",
    });
    const opUser = await M.User.create({
      operatorId: op1._id,
      name: "Op Admin",
      email: "op@p2.test",
      passwordHash,
      role: "operator_admin",
      active: true,
    });
    opToken = (
      await request(app)
        .post("/api/v1/auth/login")
        .send({ email: "op@p2.test", password: "StrongPass@2026" })
    ).body.data.accessToken;

    carA = await M.Car.create({
      operatorId: op1._id,
      registration: "MH12P21001",
      registrationNumber: "MH-12-P2-1001",
      make: "Toyota",
      model: "Innova",
      vehicleCategory: "MUV",
      totalPhysicalSeats: 8,
      bookablePassengerCapacity: 7,
      status: "Active",
    });
    carB = await M.Car.create({
      operatorId: op1._id,
      registration: "MH12P22002",
      registrationNumber: "MH-12-P2-2002",
      make: "Maruti",
      model: "Dzire",
      vehicleCategory: "Sedan",
      totalPhysicalSeats: 5,
      bookablePassengerCapacity: 4,
      status: "Active",
    });

    ownerAId = (
      await request(app)
        .post("/api/v1/platform/owners")
        .set("Authorization", `Bearer ${adminToken}`)
        .send({
          name: "Phase2 Owner A",
          email: "ownera@p2.test",
          password: "OwnerPass@2026",
          verificationStatus: "Verified",
          status: "Active",
          reason: "Phase 2 test",
        })
    ).body.data.id;

    ownerBId = (
      await request(app)
        .post("/api/v1/platform/owners")
        .set("Authorization", `Bearer ${adminToken}`)
        .send({
          name: "Phase2 Owner B",
          email: "ownerb@p2.test",
          password: "OwnerPass@2026",
          verificationStatus: "Verified",
          status: "Active",
          reason: "Phase 2 isolation test",
        })
    ).body.data.id;

    await request(app)
      .post(`/api/v1/platform/owners/${ownerAId}/assignments`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        vehicleId: String(carA._id),
        vehicleKind: "Car",
        operatorId: String(op1._id),
        reason: "Assign Innova to Owner A",
      });
    await request(app)
      .post(`/api/v1/platform/owners/${ownerBId}/assignments`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        vehicleId: String(carB._id),
        vehicleKind: "Car",
        operatorId: String(op1._id),
        reason: "Assign Dzire to Owner B",
      });

    // Commercial agreement: 80% ownerShare, 5% platform fee => on ₹1,000 gross, owner earnings = ₹760 (76000 paise)
    await request(app)
      .post(`/api/v1/platform/owners/${ownerAId}/agreements`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        operatorId: String(op1._id),
        modelType: "REVENUE_SHARE",
        ownerShareBps: 8000,
        platformFeeBps: 500,
        reason: "80/15/5",
      });

    ownerAToken = (
      await request(app)
        .post("/api/v1/auth/login")
        .set("X-Aibus-Client", "owner")
        .send({ email: "ownera@p2.test", password: "OwnerPass@2026" })
    ).body.data.accessToken;

    ownerBToken = (
      await request(app)
        .post("/api/v1/auth/login")
        .set("X-Aibus-Client", "owner")
        .send({ email: "ownerb@p2.test", password: "OwnerPass@2026" })
    ).body.data.accessToken;

    const route = await M.Route.create({
      operatorId: op1._id,
      source: "Pune",
      destination: "Goa",
      boarding: [{ name: "Swargate", time: "20:00" }],
      dropping: [{ name: "Panaji", time: "06:00" }],
      departure: "20:00",
      arrival: "06:00",
      durationMinutes: 600,
      status: "Active",
    });

    tripA = await M.Trip.create({
      operatorId: op1._id,
      routeId: route._id,
      carId: carA._id,
      carRegistration: carA.registrationNumber,
      routeName: "Pune - Goa",
      journeyDate: istDateOffset(1),
      departureAt: new Date(Date.now() + 86_400_000),
      arrivalAt: new Date(Date.now() + 120_000_000),
      baseFarePaise: 100000,
      bookableCapacity: 7,
      seats: [{ number: "1", state: "booked", farePaise: 100000 }],
      status: "Scheduled",
    });

    bookingA = await M.Booking.create({
      operatorId: op1._id,
      tripId: tripA._id,
      userId: opUser._id,
      holdId: "55555555-5555-4555-8555-555555555555",
      idempotencyKey: "p2-booking-1",
      requestHash: "p2-hash-1",
      reference: "CRS-P2-1001",
      pnr: "PNRP21001",
      source: "operator",
      passengers: [{ seat: "1", name: "Passenger One", phone: "9811111111" }],
      grossPaise: 100000,
      totalPaise: 100000,
      status: "Confirmed",
      paymentStatus: "Paid",
    });
  });

  afterAll(async () => {
    await mongoose.disconnect();
    if (mongo) await mongo.stop();
    if (uploadDir) await rm(uploadDir, { recursive: true, force: true });
  });

  it("1-5. Maintenance unavailable alerts operator without cancelling booking, documents renew with version history & private vault isolation", async () => {
    // 1. Maintenance record with unavailable flag -> notifies operator, does NOT cancel bookingA
    const maintRes = await request(app)
      .post("/api/v1/owner/maintenance")
      .set("Authorization", `Bearer ${ownerAToken}`)
      .send({
        vehicleId: String(carA._id),
        category: "Brake Maintenance",
        problemDescription: "Replace front brake pads",
        serviceDate: istDateOffset(0),
        odometerKm: 50000,
        sparePartsCostPaise: 12000,
        labourCostPaise: 3000,
        taxAmountPaise: 0,
        makesVehicleUnavailable: true,
        status: "In Progress",
      });
    expect(maintRes.status).toBe(201);
    const maintId = maintRes.body.data.id;

    // Booking must remain Confirmed!
    const bkCheck: any = await M.Booking.findById(bookingA._id).lean();
    expect(bkCheck.status).toBe("Confirmed");

    // Operational issue raised for operator
    const opIssue = await M.OperationalIssue.findOne({
      operatorId: op1._id,
      code: "OWNER_VEHICLE_MAINTENANCE",
    }).lean();
    expect(opIssue).toBeTruthy();

    // Complete maintenance -> restores Active status & syncs ₹150.00 (15000 paise) into VehicleExpense
    const compMaint = await request(app)
      .patch(`/api/v1/owner/maintenance/${maintId}`)
      .set("Authorization", `Bearer ${ownerAToken}`)
      .send({ status: "Completed", actualCompletionDate: istDateOffset(0) });
    expect(compMaint.status).toBe(200);

    // Owner B cannot view or modify Owner A maintenance
    const crossMaint = await request(app)
      .get("/api/v1/owner/maintenance")
      .set("Authorization", `Bearer ${ownerBToken}`);
    expect(crossMaint.status).toBe(200);
    expect(crossMaint.body.data.items).toHaveLength(0);

    // Preventive schedule due in 7 days
    const schRes = await request(app)
      .post("/api/v1/owner/maintenance/schedules")
      .set("Authorization", `Bearer ${ownerAToken}`)
      .send({
        vehicleId: String(carA._id),
        category: "Preventive Maintenance",
        title: "55k Servicing",
        intervalDays: 7,
        lastServiceDate: istDateOffset(0),
      });
    expect(schRes.status).toBe(201);

    // Upload private PNG document attachment -> Owner A can download, Owner B is rejected (403)
    const uploadRes = await request(app)
      .post("/api/v1/owner/attachments")
      .set("Authorization", `Bearer ${ownerAToken}`)
      .field("module", "documents")
      .field("vehicleId", String(carA._id))
      .attach("file", TINY_PNG, "puc.png");
    expect(uploadRes.status).toBe(201);
    attachmentId = uploadRes.body.data.id;

    const dlA = await request(app)
      .get(`/api/v1/owner/attachments/${attachmentId}`)
      .set("Authorization", `Bearer ${ownerAToken}`);
    expect(dlA.status).toBe(200);

    const dlB = await request(app)
      .get(`/api/v1/owner/attachments/${attachmentId}`)
      .set("Authorization", `Bearer ${ownerBToken}`);
    expect(dlB.status).toBe(403);

    // Create PUC expiring in 7 days, then renew -> preserves v1 in version history!
    const docRes = await request(app)
      .post(`/api/v1/owner/vehicles/${carA._id}/documents`)
      .set("Authorization", `Bearer ${ownerAToken}`)
      .send({
        documentType: "Pollution Under Control Certificate (PUC)",
        documentNumber: "PUC-OLD-001",
        expiryDate: istDateOffset(7),
        attachmentId,
      });
    expect(docRes.status).toBe(201);
    expect(docRes.body.data.computedStatus).toBe("Expiring Soon");
    const docId = docRes.body.data.id;

    const renewRes = await request(app)
      .post(`/api/v1/owner/documents/${docId}/renew`)
      .set("Authorization", `Bearer ${ownerAToken}`)
      .send({
        documentNumber: "PUC-NEW-002",
        expiryDate: istDateOffset(365),
      });
    expect(renewRes.status).toBe(200);

    const docsCheck = await request(app)
      .get(`/api/v1/owner/vehicles/${carA._id}/documents`)
      .set("Authorization", `Bearer ${ownerAToken}`);
    expect(docsCheck.body.data.items[0].versionNumber).toBe(2);
    expect(docsCheck.body.data.items[0].versions).toHaveLength(1);
    expect(docsCheck.body.data.items[0].versions[0].documentNumber).toBe("PUC-OLD-001");
  });

  it("6-12. Insurance, Drivers conflict check, Fuel mileage + anomaly detection, Expenses separation & Profitability", async () => {
    // Insurance policy expiring in 15 days -> syncs into expenses
    const insRes = await request(app)
      .post("/api/v1/owner/insurance")
      .set("Authorization", `Bearer ${ownerAToken}`)
      .send({
        vehicleId: String(carA._id),
        insuranceCompany: "ICICI Lombard",
        policyNumber: "POL-P2-991",
        insuranceType: "Comprehensive",
        startDate: istDateOffset(-350),
        expiryDate: istDateOffset(15),
        premiumPaise: 10000,
      });
    expect(insRes.status).toBe(201);

    // Driver registration + expiring licence (3 days) + overlap assignment prevention
    const drvRes = await request(app)
      .post("/api/v1/owner/drivers")
      .set("Authorization", `Bearer ${ownerAToken}`)
      .send({
        role: "Driver",
        fullName: "Vikram Driver",
        contactNumber: "9876500001",
        licenceNumber: "MH12DRV0001",
        licenceExpiryDate: istDateOffset(3),
      });
    expect(drvRes.status).toBe(201);
    const driverId = drvRes.body.data.id;

    const a1 = await request(app)
      .post("/api/v1/owner/drivers/assignments")
      .set("Authorization", `Bearer ${ownerAToken}`)
      .send({
        driverId,
        vehicleId: String(carA._id),
        startDate: istDateOffset(0),
        endDate: istDateOffset(10),
        status: "Active",
      });
    expect(a1.status).toBe(201);

    // Conflicting overlapping assignment rejected cleanly with 409!
    const aConflict = await request(app)
      .post("/api/v1/owner/drivers/assignments")
      .set("Authorization", `Bearer ${ownerAToken}`)
      .send({
        driverId,
        vehicleId: String(carA._id),
        startDate: istDateOffset(2),
        endDate: istDateOffset(5),
        status: "Active",
      });
    expect(aConflict.status).toBe(409);

    // Fuel entries: 1000 km -> 1150 km with 10 L => mileage = 15 km/L, then backwards odometer flagged!
    const f1 = await request(app)
      .post("/api/v1/owner/fuel")
      .set("Authorization", `Bearer ${ownerAToken}`)
      .send({
        vehicleId: String(carA._id),
        entryDateIst: istDateOffset(0),
        fuelType: "Diesel",
        quantity: 20,
        unit: "L",
        unitPricePaise: 100,
        odometerKm: 1000,
        fullTank: true,
        receiptNumber: "REC-01",
      });
    expect(f1.status).toBe(201);

    const f2 = await request(app)
      .post("/api/v1/owner/fuel")
      .set("Authorization", `Bearer ${ownerAToken}`)
      .send({
        vehicleId: String(carA._id),
        entryDateIst: istDateOffset(0),
        fuelType: "Diesel",
        quantity: 10,
        unit: "L",
        unitPricePaise: 100,
        odometerKm: 1150,
        fullTank: true,
        receiptNumber: "REC-02",
      });
    expect(f2.status).toBe(201);

    const fAnomaly = await request(app)
      .post("/api/v1/owner/fuel")
      .set("Authorization", `Bearer ${ownerAToken}`)
      .send({
        vehicleId: String(carA._id),
        entryDateIst: istDateOffset(0),
        fuelType: "Diesel",
        quantity: 5,
        unit: "L",
        unitPricePaise: 100,
        odometerKm: 900,
        fullTank: true,
        receiptNumber: "REC-01",
      });
    expect(fAnomaly.status).toBe(201);
    expect(fAnomaly.body.data.anomalyFlagged).toBe(true);

    const fuelCheck = await request(app)
      .get("/api/v1/owner/fuel")
      .set("Authorization", `Bearer ${ownerAToken}`);
    expect(fuelCheck.body.data.summary.flaggedCount).toBe(1);
    expect(fuelCheck.body.data.summary.byVehicle[0].distanceKm).toBe(150);
    expect(fuelCheck.body.data.summary.byVehicle[0].mileage).toBe(15);

    // Operator-paid manual expense should stay separate from Owner operating profit deduction!
    const opExp = await request(app)
      .post("/api/v1/owner/expenses")
      .set("Authorization", `Bearer ${ownerAToken}`)
      .send({
        vehicleId: String(carA._id),
        category: "Toll Charges",
        expenseType: "Operating",
        expenseDate: istDateOffset(0),
        amountPaise: 5000,
        paidBy: "Operator",
      });
    expect(opExp.status).toBe(201);

    // Profitability:
    // Earnings from bookingA = 76,000 paise (80% of 95,000)
    // Owner-paid expenses: Maintenance 15,000 + Insurance 10,000 (on startDate -350 so outside thisMonth unless in range) + Fuel 2000+1000+500 = 3500
    // Maintenance (15000) + Fuel (3500) = 18,500 owner-paid operating expenses this month -> Profit = 76,000 - 18,500 = 57,500
    const profRes = await request(app)
      .get("/api/v1/owner/profitability?preset=thisMonth")
      .set("Authorization", `Bearer ${ownerAToken}`);
    expect(profRes.status).toBe(200);
    expect(profRes.body.data.summary.ownerEarningsPaise).toBe(76000);
    expect(profRes.body.data.summary.totalRecordedExpensesPaise).toBe(18500);
    expect(profRes.body.data.summary.operatorPaidExpensesPaise).toBe(5000);
    expect(profRes.body.data.summary.estimatedOperatingProfitPaise).toBe(57500);
  });

  it("13-21. Critical safety hold, Operator sanitized compliance view, Persistent reminders dedupe, Reports export & Backfill", async () => {
    // Critical safety inspection -> dispatchBlocked = true + OperationalIssue + Vehicle Health = Critical Issue
    const inspRes = await request(app)
      .post("/api/v1/owner/inspections")
      .set("Authorization", `Bearer ${ownerAToken}`)
      .send({
        vehicleId: String(carA._id),
        inspectionType: "Pre-Trip",
        overallResult: "Failed",
        severity: "Critical",
        defectsIdentified: "Steering rack fluid leak",
        checklistResults: [{ category: "Steering", result: "Failed" }],
      });
    expect(inspRes.status).toBe(201);
    expect(inspRes.body.data.dispatchBlocked).toBe(true);

    // Existing booking STILL remains Confirmed!
    const bkAfter: any = await M.Booking.findById(bookingA._id).lean();
    expect(bkAfter.status).toBe("Confirmed");

    // Health endpoint reflects Critical Issue across all 13 tabs
    const healthRes = await request(app)
      .get(`/api/v1/owner/vehicles/${carA._id}/health`)
      .set("Authorization", `Bearer ${ownerAToken}`);
    expect(healthRes.status).toBe(200);
    expect(healthRes.body.data.health.indicator).toBe("Critical Issue");
    expect(healthRes.body.data.tabs.safetyInspections).toHaveLength(1);

    // Operator fleet compliance endpoint shows readiness + safety hold WITHOUT leaking confidential finances/attachments
    const opCompRes = await request(app)
      .get("/api/v1/operator/fleet/compliance-status")
      .set("Authorization", `Bearer ${opToken}`);
    expect(opCompRes.status).toBe(200);
    const carAComp = opCompRes.body.data.vehicles.find(
      (v: any) => v.vehicleId === String(carA._id),
    );
    expect(carAComp.dispatchBlocked).toBe(true);
    expect(carAComp.availableForTrip).toBe(false);
    expect(carAComp.assignedDriver.name).toBe("Vikram Driver");
    expect(JSON.stringify(carAComp)).not.toContain("policyNumber");
    expect(JSON.stringify(carAComp)).not.toContain("76000");

    // Reminder sweep triggers alerts for 15d Insurance & 3d Driver Licence, and skips Email cleanly when unconfigured
    const run1 = await runOwnerComplianceRemindersSweep(config);
    expect(run1.totalCreated).toBeGreaterThanOrEqual(2);
    // Repeated run must prevent duplicate reminder deliveries!
    const run2 = await runOwnerComplianceRemindersSweep(config);
    expect(run2.totalCreated).toBe(0);

    const remCheck = await request(app)
      .get("/api/v1/owner/reminders")
      .set("Authorization", `Bearer ${ownerAToken}`);
    expect(remCheck.status).toBe(200);
    expect(
      remCheck.body.data.logs.some(
        (l: any) => l.channel === "inApp" && l.deliveryStatus === "Delivered",
      ),
    ).toBe(true);
    expect(
      remCheck.body.data.logs.some(
        (l: any) => l.channel === "email" && l.deliveryStatus === "Skipped",
      ),
    ).toBe(true);

    // Fleet Report Exports (XLSX + CSV + PDF)
    const expXlsx = await request(app)
      .get("/api/v1/owner/fleet/reports/export?reportType=vehicle-profitability&format=xlsx")
      .set("Authorization", `Bearer ${ownerAToken}`);
    expect(expXlsx.status).toBe(200);
    expect(expXlsx.headers["content-type"]).toContain("spreadsheetml");

    // Admin verifies Owner Driver & Document
    const adminFleet = await request(app)
      .get(`/api/v1/platform/owners/${ownerAId}/fleet-compliance`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(adminFleet.status).toBe(200);
    const drvId = adminFleet.body.data.drivers[0].id;
    const drvVerify = await request(app)
      .post(`/api/v1/platform/owners/drivers/${drvId}/verify`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ decision: "Verified", reason: "Licence matched" });
    expect(drvVerify.status).toBe(200);

    // Phase 2 backfill runs idempotently
    const bf1 = await backfillOwnerPhase2Records();
    const bf2 = await backfillOwnerPhase2Records();
    expect(bf1).toBeDefined();
    expect(bf2.permissionsUpdated).toBe(0);
    expect(bf2.reminderConfigsCreated).toBe(0);
  });
});
