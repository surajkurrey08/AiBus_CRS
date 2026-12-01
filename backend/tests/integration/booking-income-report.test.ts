import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import mongoose from "mongoose";
import request from "supertest";
import { createApp } from "../../src/app.js";
import { readConfig } from "../../src/config/env.js";
import * as M from "../../src/models/index.js";
import * as P from "../../src/models/public-api.model.js";
import { hashPassword } from "../../src/modules/auth/index.js";
import { postJournalInTransaction } from "../../src/services/ledger.service.js";

let mongo: MongoMemoryReplSet;
const config = readConfig({
  NODE_ENV: "test",
  MONGODB_URI: "mongodb://127.0.0.1/booking_income_report_test",
  JWT_SECRET: "r".repeat(64),
  WEB_ORIGIN: "http://127.0.0.1:5173",
});
const limiter = { check: async () => true };
const app = createApp(config, limiter, async () => true);

const binaryParser = (res: any, callback: (err: Error | null, data?: Buffer) => void) => {
  const chunks: Buffer[] = [];
  res.on("data", (chunk: Buffer) => chunks.push(chunk));
  res.on("end", () => callback(null, Buffer.concat(chunks)));
};

describe("Operator & Admin Booking & Income Reports Integration", () => {
  let mavenOp: any;
  let otherOp: any;
  let mavenToken: string;
  let otherToken: string;
  let superAdminToken: string;
  let adminOpsNoFinanceToken: string;
  let mavenTrip: any;
  let otherTrip: any;
  let mavenCar: any;
  let mavenRoute: any;
  let agency: any;
  let staffAgent: any;
  let apiPartner: any;

  beforeAll(async () => {
    mongo = await MongoMemoryReplSet.create({
      replSet: { count: 1 },
      binary: { version: "7.0.14" },
    });
    await mongoose.connect(mongo.getUri("booking_income_report_test"));
    await Promise.all(
      Object.values(mongoose.models).map((model) => model.init()),
    );
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await mongo?.stop();
  });

  beforeEach(async () => {
    for (const model of Object.values(mongoose.models)) {
      await model.collection.deleteMany({});
    }
    const passwordHash = await hashPassword("SecurePass123!");

    mavenOp = await M.Operator.create({
      company: "MavenTech Pune",
      email: "ops@maventech.test",
      status: "approved",
    });
    otherOp = await M.Operator.create({
      company: "Other Fleet Mumbai",
      email: "ops@otherfleet.test",
      status: "approved",
    });

    const mavenAdmin = await M.User.create({
      operatorId: mavenOp._id,
      name: "Maven Admin",
      email: "ops@maventech.test",
      passwordHash,
      role: "operator_admin",
      active: true,
    });
    const otherAdmin = await M.User.create({
      operatorId: otherOp._id,
      name: "Other Admin",
      email: "ops@otherfleet.test",
      passwordHash,
      role: "operator_admin",
      active: true,
    });
    await M.User.create({
      name: "Platform Root",
      email: "root@platform.test",
      passwordHash,
      role: "super_admin",
      platformFinanceRead: true,
      active: true,
    });
    await M.User.create({
      name: "Platform Ops Viewer",
      email: "opsviewer@platform.test",
      passwordHash,
      role: "super_admin",
      platformProfile: "Platform Operations",
      platformPermissions: ["platform:reports:read", "platform:bookings:read", "platform:operators:read"],
      platformFinanceRead: false,
      active: true,
    });

    mavenToken = (
      await request(app)
        .post("/api/v1/auth/login")
        .send({ email: "ops@maventech.test", password: "SecurePass123!" })
    ).body.data.accessToken;
    otherToken = (
      await request(app)
        .post("/api/v1/auth/login")
        .send({ email: "ops@otherfleet.test", password: "SecurePass123!" })
    ).body.data.accessToken;
    superAdminToken = (
      await request(app)
        .post("/api/v1/auth/login")
        .set("X-Aibus-Client", "admin")
        .send({ email: "root@platform.test", password: "SecurePass123!" })
    ).body.data.accessToken;
    adminOpsNoFinanceToken = (
      await request(app)
        .post("/api/v1/auth/login")
        .set("X-Aibus-Client", "admin")
        .send({ email: "opsviewer@platform.test", password: "SecurePass123!" })
    ).body.data.accessToken;

    mavenRoute = await M.Route.create({
      operatorId: mavenOp._id,
      source: "Pune",
      destination: "Mumbai",
      departure: "08:00",
      arrival: "11:00",
      durationMinutes: 180,
      status: "Active",
    });
    const otherRoute = await M.Route.create({
      operatorId: otherOp._id,
      source: "Mumbai",
      destination: "Nashik",
      departure: "09:00",
      arrival: "13:00",
      durationMinutes: 240,
      status: "Active",
    });

    mavenCar = await M.Car.create({
      operatorId: mavenOp._id,
      registrationNumber: "MH-12-MT-1001",
      registration: "MH12MT1001",
      make: "Toyota",
      model: "Innova Hycross",
      modelName: "Innova Hycross",
      vehicleCategory: "7-Passenger MUV",
      category: "7-Passenger MUV",
      bookablePassengerCapacity: 7,
      totalPhysicalSeats: 8,
      status: "Active",
    });
    const otherCar = await M.Car.create({
      operatorId: otherOp._id,
      registrationNumber: "MH-01-OT-9001",
      registration: "MH01OT9001",
      make: "Maruti",
      model: "Ertiga",
      modelName: "Ertiga",
      vehicleCategory: "7-Passenger MUV",
      category: "7-Passenger MUV",
      bookablePassengerCapacity: 7,
      totalPhysicalSeats: 8,
      status: "Active",
    });

    const fleetOwner = await M.FleetOwner.create({
      operatorId: mavenOp._id,
      name: "Pune Owner",
      email: "owner@maventech.test",
      phone: "9876543201",
      status: "Active",
    });
    const ownerUser = await M.User.create({
      operatorId: mavenOp._id,
      fleetOwnerId: fleetOwner._id,
      name: "Owner Counter",
      email: "owner@maventech.test",
      passwordHash,
      role: "vehicle_owner",
      active: true,
    });

    agency = await M.SalesPartner.create({
      operatorId: mavenOp._id,
      kind: "Agent",
      name: "Sahyadri Travels",
      email: "sahyadri@agent.test",
      commissionType: "Percent",
      commissionRate: 1000,
    });
    staffAgent = await M.User.create({
      operatorId: mavenOp._id,
      name: "Som Counter Agent",
      email: "som@maventech.test",
      passwordHash,
      role: "booking_staff",
      commissionType: "Percent",
      commissionRate: 1000,
      active: true,
    });
    apiPartner = await P.ApiPartner.create({
      publicId: "partner-x",
      name: "API Partner X",
      onboardingStatus: "Approved",
      status: "Active",
      productionAccess: {
        status: "Enabled",
        operatorIds: [mavenOp._id],
      },
    });

    mavenTrip = await M.Trip.create({
      operatorId: mavenOp._id,
      routeId: mavenRoute._id,
      carId: mavenCar._id,
      busId: mavenCar._id,
      fleetOwnerId: fleetOwner._id,
      carRegistration: "MH12MT1001",
      vehicleCategory: "7-Passenger MUV",
      routeName: "Pune → Mumbai",
      journeyDate: "2026-12-15",
      departureAt: new Date("2026-12-15T08:00:00+05:30"),
      arrivalAt: new Date("2026-12-15T11:00:00+05:30"),
      inventoryOwner: "internal",
      status: "Scheduled",
      seats: [],
    });
    otherTrip = await M.Trip.create({
      operatorId: otherOp._id,
      routeId: otherRoute._id,
      carId: otherCar._id,
      busId: otherCar._id,
      carRegistration: "MH01OT9001",
      vehicleCategory: "7-Passenger MUV",
      routeName: "Mumbai → Nashik",
      journeyDate: "2026-12-15",
      departureAt: new Date("2026-12-15T09:00:00+05:30"),
      arrivalAt: new Date("2026-12-15T13:00:00+05:30"),
      inventoryOwner: "internal",
      status: "Scheduled",
      seats: [],
    });

    const createdAtDec01 = new Date("2026-12-01T10:00:00+05:30");

    // 1. Multi-seat Confirmed Operator Counter booking (2 seats = 1 booking, 2 seats, ₹1,200)
    await M.Booking.create({
      operatorId: mavenOp._id,
      tripId: mavenTrip._id,
      userId: mavenAdmin._id,
      createdByUserId: mavenAdmin._id,
      holdId: "h-op-1",
      reference: "AB-OP-1",
      pnr: "PNR-OP-1",
      source: "operator",
      status: "Confirmed",
      paymentStatus: "Paid",
      passengers: [
        { name: "Pax 1", seat: "2L" },
        { name: "Pax 2", seat: "2R" },
      ],
      grossPaise: 120000,
      commissionPaise: 0,
      totalPaise: 120000,
      idempotencyKey: "k-op-1",
      requestHash: "r-op-1",
      createdAt: createdAtDec01,
    });

    // 2. Internal booking_staff Agent Confirmed booking (₹1,000, 10% commission = ₹100)
    await M.Booking.create({
      operatorId: mavenOp._id,
      tripId: mavenTrip._id,
      userId: staffAgent._id,
      createdByUserId: staffAgent._id,
      holdId: "h-st-1",
      reference: "AB-ST-1",
      pnr: "PNR-ST-1",
      source: "operator",
      status: "Confirmed",
      paymentStatus: "Paid",
      passengers: [{ name: "Agent Pax", seat: "2M" }],
      grossPaise: 100000,
      commissionPaise: 10000,
      commissionSnapshot: { partnerKind: "BookingStaff", partnerName: "Som Counter Agent" },
      totalPaise: 100000,
      idempotencyKey: "k-st-1",
      requestHash: "r-st-1",
      createdAt: createdAtDec01,
    });

    // 3. External SalesPartner Agency booking WITH approved cancellation adjustment
    const agCancelBooking: any = await M.Booking.create({
      operatorId: mavenOp._id,
      tripId: mavenTrip._id,
      userId: agency._id,
      agentId: agency._id,
      salesPartnerId: agency._id,
      holdId: "h-ag-1",
      reference: "AB-AG-CANC",
      pnr: "PNR-AG-1",
      source: "agent",
      status: "Cancelled",
      paymentStatus: "Refunded",
      passengers: [{ name: "Cancelled Agency Pax", seat: "3L" }],
      grossPaise: 100000,
      commissionPaise: 10000,
      commissionSnapshot: { partnerKind: "Agent", partnerName: "Sahyadri Travels" },
      totalPaise: 100000,
      idempotencyKey: "k-ag-1",
      requestHash: "r-ag-1",
      createdAt: createdAtDec01,
    });
    const fakePaymentId = new mongoose.Types.ObjectId();
    const cancelQuote: any = await M.CancellationQuote.create({
      operatorId: mavenOp._id,
      bookingId: agCancelBooking._id,
      paymentId: fakePaymentId,
      requestedBy: mavenAdmin._id,
      policyVersion: 1,
      accountingPolicyVersion: 1,
      bookingVersion: 0,
      seats: ["3L"],
      originalPaise: 100000,
      refundPaise: 70000,
      retainedPaise: 30000,
      commissionReversePaise: 7000,
      taxRefundPaise: 0,
      chargeRefundPaise: 0,
      baseRefundPaise: 70000,
      expiresAt: new Date(Date.now() + 60000),
    });
    await M.Cancellation.create({
      operatorId: mavenOp._id,
      bookingId: agCancelBooking._id,
      status: "Approved",
      acceptedQuoteId: cancelQuote._id,
      refundPaise: 70000,
    });

    // 4. Vehicle Owner Confirmed booking (₹500)
    await M.Booking.create({
      operatorId: mavenOp._id,
      tripId: mavenTrip._id,
      userId: ownerUser._id,
      createdByUserId: ownerUser._id,
      bookedByVehicleOwner: true,
      holdId: "h-ow-1",
      reference: "AB-OW-1",
      pnr: "PNR-OW-1",
      source: "operator",
      status: "Confirmed",
      paymentStatus: "Paid",
      passengers: [{ name: "Owner Pax", seat: "FP" }],
      grossPaise: 50000,
      commissionPaise: 0,
      totalPaise: 50000,
      idempotencyKey: "k-ow-1",
      requestHash: "r-ow-1",
      createdAt: createdAtDec01,
    });

    // 5. API Partner X booking on MavenTech Pune inventory (₹800 + posted ₹25 CRS platform commission)
    const apiBooking: any = await M.Booking.create({
      operatorId: mavenOp._id,
      tripId: mavenTrip._id,
      userId: apiPartner._id,
      holdId: "h-api-1",
      reference: "AB-API-1",
      pnr: "PNR-API-1",
      source: "external",
      status: "Confirmed",
      paymentStatus: "Paid",
      passengers: [{ name: "Partner Pax", seat: "3R" }],
      grossPaise: 80000,
      commissionPaise: 0,
      totalPaise: 80000,
      idempotencyKey: "k-api-1",
      requestHash: "r-api-1",
      createdAt: createdAtDec01,
    });
    await P.PartnerBookingReference.create({
      partnerId: apiPartner._id,
      publicId: "pub-api-1",
      reference: "PARTNER-REF-1",
      operatorId: mavenOp._id,
      bookingId: apiBooking._id,
      funded: true,
    });

    // Post explicit platform-commission journal for apiBooking (2500 paise = ₹25)
    const session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        await postJournalInTransaction(
          {
            operatorId: String(mavenOp._id),
            idempotencyKey: "plat-comm-api-1",
            currency: "INR",
            kind: "Booking captured",
            reason: "Configured API platform fee",
            bookingId: String(apiBooking._id),
            lines: [
              {
                account: { ownerType: "Platform", ownerId: "aibus", code: "payment-clearing" },
                debitPaise: 80000,
                creditPaise: 0,
              },
              {
                account: { ownerType: "Operator", ownerId: String(mavenOp._id), code: "operator-payable" },
                debitPaise: 0,
                creditPaise: 77500,
              },
              {
                account: { ownerType: "Platform", ownerId: "aibus", code: "platform-commission" },
                debitPaise: 0,
                creditPaise: 2500,
              },
            ],
          },
          session,
        );
      });
    } finally {
      await session.endSession();
    }

    // 6. Pending payment & Failed bookings on MavenTech (must remain separate from sales)
    await M.Booking.create({
      operatorId: mavenOp._id,
      tripId: mavenTrip._id,
      userId: mavenAdmin._id,
      createdByUserId: mavenAdmin._id,
      holdId: "h-pend-1",
      reference: "AB-PEND-1",
      source: "operator",
      status: "Pending payment",
      paymentStatus: "Pending",
      passengers: [{ name: "Pending Pax", seat: "3M" }],
      grossPaise: 45000,
      totalPaise: 45000,
      idempotencyKey: "k-pend-1",
      requestHash: "r-pend-1",
      createdAt: createdAtDec01,
    });
    await M.Booking.create({
      operatorId: mavenOp._id,
      tripId: mavenTrip._id,
      userId: mavenAdmin._id,
      createdByUserId: mavenAdmin._id,
      holdId: "h-fail-1",
      reference: "AB-FAIL-1",
      source: "operator",
      status: "Failed",
      paymentStatus: "Failed",
      passengers: [{ name: "Failed Pax", seat: "3R" }],
      grossPaise: 50000,
      totalPaise: 50000,
      idempotencyKey: "k-fail-1",
      requestHash: "r-fail-1",
      createdAt: createdAtDec01,
    });

    // 7. Other Fleet Mumbai booking (must never appear in MavenTech Pune report)
    await M.Booking.create({
      operatorId: otherOp._id,
      tripId: otherTrip._id,
      userId: otherAdmin._id,
      createdByUserId: otherAdmin._id,
      holdId: "h-other-1",
      reference: "AB-OTHER-1",
      pnr: "PNR-OTHER-1",
      source: "operator",
      status: "Confirmed",
      paymentStatus: "Paid",
      passengers: [{ name: "Mumbai Pax", seat: "FP" }],
      grossPaise: 90000,
      commissionPaise: 0,
      totalPaise: 90000,
      idempotencyKey: "k-other-1",
      requestHash: "r-other-1",
      createdAt: createdAtDec01,
    });
  });

  it("enforces operator isolation, attributes API Partner bookings to owning operator, calculates commission/cancellations accurately in integer paise", async () => {
    // Operator B must never see MavenTech Pune records or pass operatorId to elevate scope
    const crossTenant = await request(app)
      .get(`/api/v1/operator/reports/booking-income?operatorId=${mavenOp._id}`)
      .set("Authorization", `Bearer ${otherToken}`);
    expect(crossTenant.status).toBe(403);

    const otherRes = await request(app)
      .get("/api/v1/operator/reports/booking-income?month=2026-12&dateBasis=booking")
      .set("Authorization", `Bearer ${otherToken}`);
    expect(otherRes.status).toBe(200);
    expect(otherRes.body.data.totals.bookingCount).toBe(1);
    expect(otherRes.body.data.byApiPartner).toEqual([]);

    // MavenTech Pune report sees Operator, Agent, Owner, API Partner X, plus pending/failed/cancelled separately
    const mavenRes = await request(app)
      .get("/api/v1/operator/reports/booking-income?month=2026-12&dateBasis=booking")
      .set("Authorization", `Bearer ${mavenToken}`);
    expect(mavenRes.status).toBe(200);
    const report = mavenRes.body.data;

    expect(report.disclaimer).toContain("not a verified unpaid ledger balance");
    expect(report.totals).toMatchObject({
      bookingCount: 7,
      confirmedBookings: 4,
      pendingBookings: 1,
      failedBookings: 1,
      cancelledBookings: 1,
      // Confirmed seats = 2 (Op) + 1 (Som) + 1 (Owner) + 1 (API) = 5 seats (not doubled)
      seatsBooked: 5,
      // Confirmed gross = 120000 + 100000 + 50000 + 80000 = 350000
      confirmedAmountPaise: 350000,
      retainedCancellationPaise: 30000,
      effectiveGrossPaise: 380000,
      // Commission = 10000 (Som) + (10000 - 7000 reversed = 3000 from Sahyadri) = 13000
      commissionPaise: 13000,
      commissionReversedPaise: 7000,
      // Platform fee posted on API booking = 2500 -> Net payable = 380000 - 13000 - 2500 = 364500
      netPayablePaise: 364500,
      pendingAmountPaise: 45000,
      failedAmountPaise: 50000,
    });

    // API Partner X appears under MavenTech Pune
    expect(report.byApiPartner).toHaveLength(1);
    expect(report.byApiPartner[0]).toMatchObject({
      name: "API Partner X",
      bookingCount: 1,
      seatsBooked: 1,
      confirmedAmountPaise: 80000,
      commissionPaise: 0,
      netPayablePaise: 77500,
    });

    // Agent-wise adjustment: Sahyadri had ₹1,000 cancelled -> ₹300 retained - ₹30 remaining comm = ₹270 net
    const sahyadri = report.byAgent.find((a: any) => a.name === "Sahyadri Travels");
    expect(sahyadri).toMatchObject({
      cancelledBookings: 1,
      retainedCancellationPaise: 30000,
      commissionPaise: 3000,
      commissionReversedPaise: 7000,
      netPayablePaise: 27000,
    });
    const som = report.byAgent.find((a: any) => a.name === "Som Counter Agent");
    expect(som).toMatchObject({
      confirmedBookings: 1,
      confirmedAmountPaise: 100000,
      commissionPaise: 10000,
      netPayablePaise: 90000,
    });

    // Channel-wise includes Vehicle Owner separately from Operator Counter
    const ownerCh = report.byChannel.find((c: any) => c.id === "vehicle_owner");
    const counterCh = report.byChannel.find((c: any) => c.id === "operator_counter");
    expect(ownerCh).toMatchObject({ confirmedBookings: 1, confirmedAmountPaise: 50000 });
    expect(counterCh).toMatchObject({ confirmedBookings: 1, seatsBooked: 2, confirmedAmountPaise: 120000 });

    // Date basis distinction: Booking Date = 2026-12-01 vs Journey Date = 2026-12-15
    const byBookingDate = await request(app)
      .get("/api/v1/operator/reports/booking-income?dateBasis=booking&from=2026-12-01&to=2026-12-01")
      .set("Authorization", `Bearer ${mavenToken}`);
    expect(byBookingDate.body.data.totals.bookingCount).toBe(7);

    const byJourneyOnDec01 = await request(app)
      .get("/api/v1/operator/reports/booking-income?dateBasis=journey&from=2026-12-01&to=2026-12-01")
      .set("Authorization", `Bearer ${mavenToken}`);
    expect(byJourneyOnDec01.body.data.totals.bookingCount).toBe(0);

    const byJourneyOnDec15 = await request(app)
      .get("/api/v1/operator/reports/booking-income?dateBasis=journey&from=2026-12-15&to=2026-12-15")
      .set("Authorization", `Bearer ${mavenToken}`);
    expect(byJourneyOnDec15.body.data.totals.bookingCount).toBe(7);
  });

  it("provides platform-wide Admin reports separating Gross Value, Commission, Operator Net and CRS Platform Income, and enforces finance RBAC", async () => {
    const adminRes = await request(app)
      .get("/api/v1/platform/reports/booking-income?month=2026-12&dateBasis=booking")
      .set("Authorization", `Bearer ${superAdminToken}`);
    expect(adminRes.status).toBe(200);
    const data = adminRes.body.data;

    expect(data.financeRestricted).toBe(false);
    // 7 from MavenTech + 1 from Other Fleet = 8 total bookings, 6 confirmed seats
    expect(data.totals).toMatchObject({
      bookingCount: 8,
      confirmedBookings: 5,
      seatsBooked: 6,
      confirmedAmountPaise: 440000,
      commissionPaise: 13000,
      netPayablePaise: 454500, // 440000 + 30000 retained - 13000 comm - 2500 platform fee
      platformIncomePaise: 2500, // Only the posted platform-commission ledger entry!
    });
    expect(data.byOperator).toHaveLength(2);
    expect(data.byApiPartner).toHaveLength(1);
    expect(data.byApiPartner[0]).toMatchObject({
      name: "API Partner X",
      platformIncomePaise: 2500,
    });

    // Platform Ops Viewer without platform:finance:read sees counts only, no monetary fields
    const restrictedRes = await request(app)
      .get("/api/v1/platform/reports/booking-income?month=2026-12&dateBasis=booking")
      .set("Authorization", `Bearer ${adminOpsNoFinanceToken}`);
    expect(restrictedRes.status).toBe(200);
    expect(restrictedRes.body.data.financeRestricted).toBe(true);
    expect(restrictedRes.body.data.totals.confirmedBookings).toBe(5);
    expect(restrictedRes.body.data.totals.confirmedAmountPaise).toBeUndefined();
    expect(restrictedRes.body.data.totals.platformIncomePaise).toBeUndefined();
  });

  it("exports complete matching records (beyond page size 1) in Excel (.xlsx) and PDF (.pdf)", async () => {
    // Request page=1&limit=1 in query: export must still contain ALL 7 matching MavenTech bookings!
    const xlsxRes = await request(app)
      .get("/api/v1/operator/reports/booking-income/export?scope=details&format=xlsx&month=2026-12&page=1&limit=1")
      .set("Authorization", `Bearer ${mavenToken}`)
      .buffer(true)
      .parse(binaryParser);

    expect(xlsxRes.status).toBe(200);
    expect(xlsxRes.headers["content-type"]).toContain(
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(xlsxRes.body);
    const sheet = wb.getWorksheet("Booking Details");
    expect(sheet).toBeTruthy();
    const cellTexts = sheet!
      .getSheetValues()
      .flat()
      .map((v) => String(v ?? ""));
    expect(cellTexts.some((t) => t.includes("AB-OP-1"))).toBe(true);
    expect(cellTexts.some((t) => t.includes("AB-API-1"))).toBe(true);
    expect(cellTexts.some((t) => t.includes("AB-PEND-1"))).toBe(true);
    // Must NEVER leak Other Fleet Mumbai records into MavenTech export
    expect(cellTexts.some((t) => t.includes("AB-OTHER-1"))).toBe(false);

    // Verify Admin PDF export starts with %PDF- signature
    const pdfRes = await request(app)
      .get("/api/v1/platform/reports/booking-income/export?scope=summary&format=pdf&month=2026-12")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .buffer(true)
      .parse(binaryParser);
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers["content-type"]).toContain("application/pdf");
    expect(pdfRes.body.subarray(0, 5).toString("utf8")).toBe("%PDF-");

    // Verify Agent-wise Excel and API-Partner PDF exports
    const agentXlsx = await request(app)
      .get("/api/v1/operator/reports/booking-income/export?scope=agents&format=xlsx&month=2026-12")
      .set("Authorization", `Bearer ${mavenToken}`)
      .buffer(true)
      .parse(binaryParser);
    expect(agentXlsx.status).toBe(200);
    const agentWb = new ExcelJS.Workbook();
    await agentWb.xlsx.load(agentXlsx.body);
    const agentCells = agentWb
      .getWorksheet("Agent-wise Report")!
      .getSheetValues()
      .flat()
      .map((v) => String(v ?? ""));
    expect(agentCells.some((t) => t.includes("Sahyadri Travels"))).toBe(true);
    expect(agentCells.some((t) => t.includes("Som Counter Agent"))).toBe(true);
    expect(
      agentCells.some((t) => t.includes("Agent Bookings Line-by-Line")),
    ).toBe(true);
    expect(agentCells.some((t) => t.includes("AB-OP-1"))).toBe(false);
    expect(agentCells.some((t) => t.includes("AB-OW-1"))).toBe(false);
    expect(agentCells.some((t) => t.includes("AB-API-1"))).toBe(false);
    const agentSheet = agentWb.getWorksheet("Agent-wise Report")!;
    let headerNumber = 0;
    agentSheet.eachRow((row) => {
      if (row.getCell(1).value === "Agent Name") headerNumber = row.number;
    });
    expect(agentSheet.getRow(headerNumber).getCell(3).value).toBe("Date Period (IST)");
    expect(agentSheet.getRow(headerNumber).getCell(8).value).toBe("Commission (INR)");
    expect(agentSheet.getRow(headerNumber).getCell(9).value).toBe("Net Amount (INR)");
    expect(agentSheet.getRow(headerNumber + 1).getCell(9).type).toBe(ExcelJS.ValueType.Number);
    expect(agentSheet.getRow(headerNumber + 1).getCell(9).numFmt).toContain("#,##0.00");
    expect(agentSheet.getColumn(1).width).toBeGreaterThanOrEqual(18);

    // Verify Summary export also includes line-by-line Agents & Bookings on Sheet 1
    const summaryXlsx = await request(app)
      .get("/api/v1/operator/reports/booking-income/export?scope=summary&format=xlsx&month=2026-12")
      .set("Authorization", `Bearer ${mavenToken}`)
      .buffer(true)
      .parse(binaryParser);
    expect(summaryXlsx.status).toBe(200);
    const summaryWb = new ExcelJS.Workbook();
    await summaryWb.xlsx.load(summaryXlsx.body);
    const summaryTexts = summaryWb
      .getWorksheet("Summary")!
      .getSheetValues()
      .flat()
      .map((v) => String(v ?? ""));
    expect(summaryTexts.some((t) => t.includes("Som Counter Agent"))).toBe(true);
    expect(summaryTexts.some((t) => t.includes("AB-OP-1"))).toBe(true);
    expect(summaryTexts.some((t) => t.includes("2026-12-01"))).toBe(true);

    const partnerPdf = await request(app)
      .get("/api/v1/operator/reports/booking-income/export?scope=api-partners&format=pdf&month=2026-12")
      .set("Authorization", `Bearer ${mavenToken}`)
      .buffer(true)
      .parse(binaryParser);
    expect(partnerPdf.status).toBe(200);
    expect(partnerPdf.body.subarray(0, 5).toString("utf8")).toBe("%PDF-");
  });
});
