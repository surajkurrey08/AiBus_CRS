import { beforeAll, afterAll, describe, it, expect } from "vitest";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import mongoose from "mongoose";
import request from "supertest";
import { createApp } from "../../src/app.js";
import { readConfig } from "../../src/config/env.js";
import * as M from "../../src/models/index.js";
import { hashPassword } from "../../src/modules/auth/index.js";
import { backfillOwnerPanelRecords } from "../../src/modules/owner-panel/migrations/backfill-owner-panel.js";

let mongo: MongoMemoryReplSet;
const config = readConfig({
  NODE_ENV: "test",
  MONGODB_URI: "mongodb://127.0.0.1/owner_panel_phase1_test",
  JWT_SECRET: "o".repeat(64),
  WEB_ORIGIN: "http://127.0.0.1:5173",
  ADMIN_WEB_ORIGIN: "http://127.0.0.1:5176",
  OWNER_WEB_ORIGIN: "http://127.0.0.1:5177",
});
const limiter = { check: async () => true };
const app = createApp(config, limiter, async () => true);

const istDate = (d = new Date()) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(d);

describe("Independent Vehicle Owner Panel — Phase 1 Integration", () => {
  let adminToken: string;
  let op1: any;
  let op2: any;
  let carA1: any;
  let carA2: any;
  let carB1: any;
  let route1: any;
  let route2: any;
  let trip1: any;
  let trip2: any;
  let tripB: any;
  let bookingConfirmed: any;
  let bookingAgent: any;
  let bookingCancelled: any;

  let ownerAId: string;
  let ownerBId: string;
  let ownerAToken: string;
  let ownerBToken: string;

  beforeAll(async () => {
    mongo = await MongoMemoryReplSet.create({
      replSet: { count: 1 },
      binary: { version: "7.0.14" },
    });
    await mongoose.connect(mongo.getUri("owner_panel_phase1_test"));
    await Promise.all(
      Object.values(mongoose.models).map((model) => model.init()),
    );

    const passwordHash = await hashPassword("StrongPass@2026");

    await M.User.create({
      name: "Platform Super Admin",
      email: "superadmin@crs.test",
      passwordHash,
      role: "super_admin",
      platformFinanceRead: true,
      active: true,
    });

    const adminLogin = await request(app)
      .post("/api/v1/auth/login")
      .set("X-Aibus-Client", "admin")
      .send({ email: "superadmin@crs.test", password: "StrongPass@2026" });
    expect(adminLogin.status).toBe(200);
    adminToken = adminLogin.body.data.accessToken;

    let opUser: any;
    op1 = await M.Operator.create({
      company: "Deccan Travels",
      email: "op1@crs.test",
      status: "approved",
    });
    op2 = await M.Operator.create({
      company: "Konkan Mobility",
      email: "op2@crs.test",
      status: "approved",
    });

    opUser = await M.User.create({
      operatorId: op1._id,
      name: "Op Staff",
      email: "op1staff@crs.test",
      passwordHash,
      role: "operator_admin",
      active: true,
    });

    route1 = await M.Route.create({
      operatorId: op1._id,
      source: "Pune",
      destination: "Mumbai",
      boarding: [{ name: "Swargate", time: "08:00" }],
      dropping: [{ name: "Dadar", time: "12:00" }],
      departure: "08:00",
      arrival: "12:00",
      durationMinutes: 240,
      status: "Active",
    });
    route2 = await M.Route.create({
      operatorId: op2._id,
      source: "Pune",
      destination: "Nashik",
      boarding: [{ name: "Shivajinagar", time: "09:00" }],
      dropping: [{ name: "Nashik CBS", time: "14:00" }],
      departure: "09:00",
      arrival: "14:00",
      durationMinutes: 300,
      status: "Active",
    });
    (route1 as any)._testUserId = opUser._id;

    carA1 = await M.Car.create({
      operatorId: op1._id,
      registration: "MH12AA1001",
      registrationNumber: "MH-12-AA-1001",
      make: "Maruti",
      model: "Ertiga",
      vehicleCategory: "MUV",
      totalPhysicalSeats: 8,
      bookablePassengerCapacity: 7,
      status: "Active",
    });
    carA2 = await M.Car.create({
      operatorId: op2._id,
      registration: "MH14BB2002",
      registrationNumber: "MH-14-BB-2002",
      make: "Force",
      model: "Traveller",
      vehicleCategory: "Tempo Traveller",
      totalPhysicalSeats: 13,
      bookablePassengerCapacity: 12,
      status: "Active",
    });
    carB1 = await M.Car.create({
      operatorId: op1._id,
      registration: "MH01CC3003",
      registrationNumber: "MH-01-CC-3003",
      make: "Hyundai",
      model: "Aura",
      vehicleCategory: "Sedan",
      totalPhysicalSeats: 5,
      bookablePassengerCapacity: 4,
      status: "Active",
    });
  });

  afterAll(async () => {
    await mongoose.disconnect();
    if (mongo) await mongo.stop();
  });

  it("1-3. Admin creates independent Owners A & B; Owner logs in with empty zero-dummy dashboard and cookie refresh", async () => {
    const createA = await request(app)
      .post("/api/v1/platform/owners")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        name: "Rajesh Owner A",
        email: "ownera@crs.test",
        password: "OwnerPass@2026",
        phone: "9898989898",
        companyName: "Rajesh Fleet Services",
        city: "Pune",
        state: "MH",
        verificationStatus: "Verified",
        status: "Active",
        reason: "Phase 1 owner onboarding",
      });
    expect(createA.status).toBe(201);
    ownerAId = createA.body.data.id;

    const createB = await request(app)
      .post("/api/v1/platform/owners")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        name: "Suresh Owner B",
        email: "ownerb@crs.test",
        password: "OwnerPass@2026",
        verificationStatus: "Verified",
        status: "Active",
        reason: "Second owner isolation check",
      });
    expect(createB.status).toBe(201);
    ownerBId = createB.body.data.id;

    // Independent owner login with X-Aibus-Client: owner
    const loginA = await request(app)
      .post("/api/v1/auth/login")
      .set("X-Aibus-Client", "owner")
      .send({ email: "ownera@crs.test", password: "OwnerPass@2026" });
    expect(loginA.status).toBe(200);
    expect(loginA.body.data.user.role).toBe("vehicle_owner");
    expect(loginA.body.data.user.operatorId).toBeNull();
    ownerAToken = loginA.body.data.accessToken;

    const cookies = loginA.headers["set-cookie"] as unknown as string[];
    expect(cookies.some((c) => c.startsWith("aibus_owner_refresh="))).toBe(true);

    // Refresh via owner cookie (with Origin matching OWNER_WEB_ORIGIN for CSRF guard)
    const refreshA = await request(app)
      .post("/api/v1/auth/refresh")
      .set("Origin", "http://127.0.0.1:5177")
      .set("X-Aibus-Client", "owner")
      .set("Cookie", cookies);
    expect(refreshA.status).toBe(200);
    ownerAToken = refreshA.body.data.accessToken;

    const loginB = await request(app)
      .post("/api/v1/auth/login")
      .set("X-Aibus-Client", "owner")
      .send({ email: "ownerb@crs.test", password: "OwnerPass@2026" });
    expect(loginB.status).toBe(200);
    ownerBToken = loginB.body.data.accessToken;

    // Cross-panel isolation: owner token rejected on Operator and Platform Admin routes
    const opForbidden = await request(app)
      .get("/api/v1/operator/overview")
      .set("Authorization", `Bearer ${ownerAToken}`);
    expect(opForbidden.status).toBe(403);

    const adminForbidden = await request(app)
      .get("/api/v1/platform/owners")
      .set("Authorization", `Bearer ${ownerAToken}`);
    expect(adminForbidden.status).toBe(403);

    // Empty Dashboard returns strict zeros (no hardcoded data)
    const emptyDash = await request(app)
      .get("/api/v1/owner/dashboard?preset=today")
      .set("Authorization", `Bearer ${ownerAToken}`);
    expect(emptyDash.status).toBe(200);
    expect(emptyDash.body.data.summary).toMatchObject({
      totalVehicles: 0,
      todaysBookings: 0,
      todaysGrossRevenuePaise: 0,
      todaysOwnerEarningsPaise: 0,
      pendingSettlementsPaise: 0,
    });
  });

  it("rotates and revokes an Expo owner's session and serves the owner tab endpoints", async () => {
    const login = await request(app)
      .post("/api/v1/auth/login")
      .set("X-Aibus-Client", "owner-mobile")
      .send({ email: "ownera@crs.test", password: "OwnerPass@2026" });
    expect(login.status).toBe(200);
    expect(login.headers["set-cookie"]).toBeUndefined();
    const firstSession = login.body.data;
    expect(firstSession.refreshToken).toMatch(/^[A-Za-z0-9_-]{64}$/);

    const refreshed = await request(app)
      .post("/api/v1/auth/refresh")
      .set("X-Aibus-Client", "owner-mobile")
      .send({ refreshToken: firstSession.refreshToken });
    expect(refreshed.status).toBe(200);
    const session = refreshed.body.data;
    expect(session.refreshToken).not.toBe(firstSession.refreshToken);
    const authorization = `Bearer ${session.accessToken}`;
    for (const endpoint of [
      "dashboard?preset=today", "vehicles?page=1", "trips?page=1",
      "documents", "document-requests", "connections", "operators",
      "bookings?page=1", "settlements", "reports", "profile", "notifications", "support",
    ]) {
      const response = await request(app)
        .get(`/api/v1/owner/${endpoint}`)
        .set("X-Aibus-Client", "owner-mobile")
        .set("Authorization", authorization);
      expect(response.status, endpoint).toBe(200);
    }
    const ticket = await request(app)
      .post("/api/v1/owner/support")
      .set("Authorization", authorization)
      .send({ subject: "[SOS] Vehicle breakdown", category: "Other", message: "The vehicle is parked on the shoulder." });
    expect(ticket.status).toBe(201);

    const logout = await request(app)
      .post("/api/v1/auth/logout")
      .set("X-Aibus-Client", "owner-mobile")
      .send({ refreshToken: session.refreshToken });
    expect(logout.status).toBe(200);
    const afterLogout = await request(app)
      .get("/api/v1/owner/vehicles")
      .set("Authorization", authorization);
    expect(afterLogout.status).toBe(401);
  });

  it("4-8. Admin assigns multi-operator vehicles & commercial agreements; Owner sees all channels & isolation", async () => {
    // Assign Car A1 -> Op1, Car A2 -> Op2 for Owner A; Car B1 -> Op1 for Owner B
    const a1 = await request(app)
      .post(`/api/v1/platform/owners/${ownerAId}/assignments`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        vehicleId: String(carA1._id),
        vehicleKind: "Car",
        operatorId: String(op1._id),
        reason: "Assign Ertiga to Deccan Travels",
      });
    expect(a1.status).toBe(201);

    const a2 = await request(app)
      .post(`/api/v1/platform/owners/${ownerAId}/assignments`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        vehicleId: String(carA2._id),
        vehicleKind: "Car",
        operatorId: String(op2._id),
        reason: "Assign Traveller to Konkan Mobility",
      });
    expect(a2.status).toBe(201);

    const b1 = await request(app)
      .post(`/api/v1/platform/owners/${ownerBId}/assignments`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        vehicleId: String(carB1._id),
        vehicleKind: "Car",
        operatorId: String(op1._id),
        reason: "Assign Aura to Owner B",
      });
    expect(b1.status).toBe(201);

    // Configure REVENUE_SHARE agreement for Owner A + Op1: 80% ownerShare, 5% platform fee
    const agr = await request(app)
      .post(`/api/v1/platform/owners/${ownerAId}/agreements`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        operatorId: String(op1._id),
        modelType: "REVENUE_SHARE",
        ownerShareBps: 8000,
        operatorCommissionBps: 0,
        platformFeeBps: 500,
        taxRateBps: 0,
        reason: "80/15/5 split",
      });
    expect(agr.status).toBe(201);

    const today = istDate();
    const dep = new Date(Date.now() + 3600_000);
    const dep2 = new Date(Date.now() + 7200_000);
    const dep3 = new Date(Date.now() + 10_800_000);
    const arr = new Date(Date.now() + 14_400_000);

    trip1 = await M.Trip.create({
      operatorId: op1._id,
      routeId: route1._id,
      carId: carA1._id,
      carRegistration: carA1.registrationNumber,
      routeName: route1.name,
      journeyDate: today,
      departureAt: dep,
      arrivalAt: arr,
      baseFarePaise: 100000,
      bookableCapacity: 2,
      seats: [
        { number: "1", state: "booked", farePaise: 100000 },
        { number: "2", state: "available", farePaise: 100000 },
        { number: "D", state: "blocked", isDriver: true, isBookable: false },
      ],
      status: "Scheduled",
    });

    trip2 = await M.Trip.create({
      operatorId: op2._id,
      routeId: route2._id,
      carId: carA2._id,
      carRegistration: carA2.registrationNumber,
      routeName: route2.name,
      journeyDate: today,
      departureAt: dep2,
      arrivalAt: arr,
      baseFarePaise: 80000,
      bookableCapacity: 2,
      seats: [
        { number: "1", state: "booked", farePaise: 80000 },
        { number: "2", state: "available", farePaise: 80000 },
      ],
      status: "Scheduled",
    });

    tripB = await M.Trip.create({
      operatorId: op1._id,
      routeId: route1._id,
      carId: carB1._id,
      carRegistration: carB1.registrationNumber,
      routeName: route1.name,
      journeyDate: today,
      departureAt: dep3,
      arrivalAt: arr,
      baseFarePaise: 90000,
      bookableCapacity: 1,
      seats: [{ number: "1", state: "booked", farePaise: 90000 }],
      status: "Scheduled",
    });

    bookingConfirmed = await M.Booking.create({
      operatorId: op1._id,
      tripId: trip1._id,
      userId: (route1 as any)._testUserId,
      holdId: "11111111-1111-4111-8111-111111111111",
      idempotencyKey: "owner-test-idem-1001",
      requestHash: "owner-test-hash-1001",
      reference: "CRS-OWN-1001",
      pnr: "PNR1001",
      source: "operator",
      passengers: [{ seat: "1", name: "Amit Shah", phone: "9800000001", boarding: "Swargate", dropping: "Dadar" }],
      grossPaise: 100000,
      totalPaise: 100000,
      status: "Confirmed",
      paymentStatus: "Paid",
    });

    bookingAgent = await M.Booking.create({
      operatorId: op2._id,
      tripId: trip2._id,
      userId: (route1 as any)._testUserId,
      holdId: "22222222-2222-4222-8222-222222222222",
      idempotencyKey: "owner-test-idem-1002",
      requestHash: "owner-test-hash-1002",
      reference: "CRS-OWN-1002",
      pnr: "PNR1002",
      source: "agent",
      commissionPaise: 4000,
      passengers: [{ seat: "1", name: "Neha Kulkarni", phone: "9800000002", boarding: "Shivajinagar", dropping: "Nashik CBS" }],
      grossPaise: 80000,
      totalPaise: 80000,
      status: "Confirmed",
      paymentStatus: "Paid",
    });

    bookingCancelled = await M.Booking.create({
      operatorId: op1._id,
      tripId: trip1._id,
      userId: (route1 as any)._testUserId,
      holdId: "33333333-3333-4333-8333-333333333333",
      idempotencyKey: "owner-test-idem-1003",
      requestHash: "owner-test-hash-1003",
      reference: "CRS-OWN-1003",
      pnr: "PNR1003",
      source: "customer",
      passengers: [{ seat: "2", name: "Rohan Joshi", phone: "9800000003" }],
      grossPaise: 100000,
      totalPaise: 100000,
      status: "Cancelled",
      paymentStatus: "Refunded",
    });

    await M.Booking.create({
      operatorId: op1._id,
      tripId: tripB._id,
      userId: (route1 as any)._testUserId,
      holdId: "44444444-4444-4444-8444-444444444444",
      idempotencyKey: "owner-test-idem-b001",
      requestHash: "owner-test-hash-b001",
      reference: "CRS-OWN-B001",
      pnr: "PNRB001",
      source: "external",
      passengers: [{ seat: "1", name: "Owner B Customer", phone: "9800000004" }],
      grossPaise: 90000,
      totalPaise: 90000,
      status: "Confirmed",
      paymentStatus: "Paid",
    });

    // Dashboard verification for Owner A:
    // - 2 vehicles (Active)
    // - 2 confirmed bookings today (Op1 ₹1,000 + Op2 ₹800 = ₹1,800 gross = 180000 paise)
    // - 1 cancelled ticket today (not counted as confirmed!)
    // - Op1 has 80% agreement after 5% platform fee => 95000 * 0.8 = 76000 paise
    // - Op2 has NO agreement configured => 0 payable (no hardcoded split!)
    const dashA = await request(app)
      .get("/api/v1/owner/dashboard?preset=today")
      .set("Authorization", `Bearer ${ownerAToken}`);
    expect(dashA.status).toBe(200);
    expect(dashA.body.data.summary).toMatchObject({
      totalVehicles: 2,
      activeVehicles: 2,
      inactiveVehicles: 0,
      todaysBookings: 2,
      todaysBookedSeats: 2,
      todaysCancelledTickets: 1,
      todaysGrossRevenuePaise: 180000,
      todaysOwnerEarningsPaise: 76000,
    });
    expect(dashA.body.data.periodSummary).toEqual({
      bookings: 2,
      bookedSeats: 2,
      cancelledBookings: 1,
      grossRevenuePaise: 180000,
      ownerEarningsPaise: 76000,
    });
    const yesterday = await request(app)
      .get("/api/v1/owner/dashboard?preset=yesterday")
      .set("Authorization", `Bearer ${ownerAToken}`);
    expect(yesterday.status).toBe(200);
    expect(yesterday.body.data.periodSummary.bookings).toBe(0);
    expect(yesterday.body.data.summary.todaysBookings).toBe(2);

    // Isolation verification: Owner B only sees Car B1 and Booking B001
    const dashB = await request(app)
      .get("/api/v1/owner/dashboard?preset=today")
      .set("Authorization", `Bearer ${ownerBToken}`);
    expect(dashB.status).toBe(200);
    expect(dashB.body.data.summary.totalVehicles).toBe(1);
    expect(dashB.body.data.summary.todaysGrossRevenuePaise).toBe(90000);

    const crossVehicle = await request(app)
      .get(`/api/v1/owner/vehicles/${carA1._id}`)
      .set("Authorization", `Bearer ${ownerBToken}`);
    expect(crossVehicle.status).toBe(404);

    const crossBooking = await request(app)
      .get(`/api/v1/owner/bookings/${bookingConfirmed._id}`)
      .set("Authorization", `Bearer ${ownerBToken}`);
    expect(crossBooking.status).toBe(403);
  });

  it("9-13. Bookings filters, RBAC cancellation permission, Vehicle submission & approval, Settlements & Exports", async () => {
    // Filter Owner A bookings by source=agent -> only PNR1002
    const agentOnly = await request(app)
      .get("/api/v1/owner/bookings?source=agent")
      .set("Authorization", `Bearer ${ownerAToken}`);
    expect(agentOnly.status).toBe(200);
    expect(agentOnly.body.data.bookings).toHaveLength(1);
    expect(agentOnly.body.data.bookings[0].pnr).toBe("PNR1002");
    const mobileList = await request(app)
      .get("/api/v1/owner/bookings?search=PNR1002&status=Confirmed&page=1")
      .set("Authorization", `Bearer ${ownerAToken}`);
    expect(mobileList.status).toBe(200);
    expect(mobileList.body.data.pagination).toMatchObject({ pages: 1, total: 1 });
    expect(mobileList.body.data.bookings[0]).toMatchObject({
      bookingId: String(bookingAgent._id),
      bookingStatus: "Confirmed",
    });

    // Default read-only: cancelling operator booking fails with 403 OWNER_PERMISSION_DENIED
    const deniedCancel = await request(app)
      .post(`/api/v1/owner/bookings/${bookingAgent._id}/cancel`)
      .set("Authorization", `Bearer ${ownerAToken}`)
      .send({ reason: "No permission yet" });
    expect(deniedCancel.status).toBe(403);

    // Owner submits new vehicle request -> Admin approves it
    const subRes = await request(app)
      .post("/api/v1/owner/vehicles/submissions")
      .set("Authorization", `Bearer ${ownerAToken}`)
      .send({
        action: "CREATE",
        registrationNumber: "MH-12-NEW-4004",
        vehicleName: "Innova Crysta",
        make: "Toyota",
        model: "Innova Crysta",
        vehicleCategory: "MUV",
        seatingCapacity: 7,
        fuelType: "Diesel",
        status: "Active",
      });
    expect(subRes.status).toBe(201);

    const reviewRes = await request(app)
      .post(`/api/v1/platform/owners/vehicle-submissions/${subRes.body.data.id}/review`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        decision: "Approved",
        reviewReason: "RC verified",
      });
    expect(reviewRes.status).toBe(409);
    expect(subRes.body.data.status).toBe("Approved");

    // Owner A now has 3 vehicles
    const vehiclesRes = await request(app)
      .get("/api/v1/owner/vehicles")
      .set("Authorization", `Bearer ${ownerAToken}`);
    expect(vehiclesRes.status).toBe(200);
    expect(vehiclesRes.body.data.vehicles).toHaveLength(3);

    // Revenue summary
    const revRes = await request(app)
      .get("/api/v1/owner/revenue")
      .set("Authorization", `Bearer ${ownerAToken}`);
    expect(revRes.status).toBe(200);
    expect(revRes.body.data.summary.grossTicketRevenuePaise).toBe(180000);
    expect(revRes.body.data.summary.netOwnerPayablePaise).toBe(76000);

    // Admin creates settlement -> Owner views settlement & downloads PDF statement
    const today = istDate();
    const createSettle = await request(app)
      .post(`/api/v1/platform/owners/${ownerAId}/settlements`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        operatorId: String(op1._id),
        periodFrom: today,
        periodTo: today,
        paidPaise: 50000,
        paymentMethod: "BANK_TRANSFER",
        transactionReference: "UTR12345",
        status: "Partially Paid",
        reason: "Partial bank transfer",
      });
    expect(createSettle.status).toBe(201);
    const settlementId = createSettle.body.data.id;
    expect(createSettle.body.data.outstandingPaise).toBe(26000);

    const pdfStmt = await request(app)
      .get(`/api/v1/owner/settlements/${settlementId}/statement`)
      .set("Authorization", `Bearer ${ownerAToken}`);
    expect(pdfStmt.status).toBe(200);
    expect(pdfStmt.headers["content-type"]).toContain("application/pdf");

    // Report CSV, XLSX, and PDF exports
    const csvRep = await request(app)
      .get("/api/v1/owner/reports/export?reportType=daily-booking&format=csv")
      .set("Authorization", `Bearer ${ownerAToken}`);
    expect(csvRep.status).toBe(200);
    expect(csvRep.text).toContain("Confirmed Bookings");

    const xlsxRep = await request(app)
      .get("/api/v1/owner/reports/export?reportType=vehicle-sales&format=xlsx")
      .set("Authorization", `Bearer ${ownerAToken}`);
    expect(xlsxRep.status).toBe(200);
    expect(xlsxRep.headers["content-type"]).toContain("spreadsheetml");

    const pdfRep = await request(app)
      .get("/api/v1/owner/reports/export?reportType=occupancy&format=pdf")
      .set("Authorization", `Bearer ${ownerAToken}`);
    expect(pdfRep.status).toBe(200);
    expect(pdfRep.headers["content-type"]).toContain("application/pdf");
  });

  it("14-16. Historical assignment preservation, Profile & Support, Audit logs, Backfill idempotency", async () => {
    // Admin cannot bypass the independent owner sharing/acceptance workflow.
    const reassign = await request(app)
      .post(`/api/v1/platform/owners/${ownerAId}/assignments`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        vehicleId: String(carA1._id),
        vehicleKind: "Car",
        operatorId: String(op2._id),
        reason: "Fleet operator rotation",
      });
    expect(reassign.status).toBe(403);

    const detailA = await request(app)
      .get(`/api/v1/platform/owners/${ownerAId}`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(detailA.status).toBe(200);
    const carA1History = detailA.body.data.assignments.filter(
      (a: any) => a.vehicleId === String(carA1._id),
    );
    expect(carA1History.length).toBe(1);
    expect(carA1History.some((a: any) => a.status === "Ended")).toBe(false);
    expect(carA1History.some((a: any) => a.status === "Active")).toBe(true);

    // Owner updates profile & creates support ticket
    const profRes = await request(app)
      .patch("/api/v1/owner/profile")
      .set("Authorization", `Bearer ${ownerAToken}`)
      .send({ gstNumber: "27ABCDE1234F1Z5" });
    expect(profRes.status).toBe(200);
    expect(profRes.body.data.gstNumber).toBe("27ABCDE1234F1Z5");

    const ticketRes = await request(app)
      .post("/api/v1/owner/support")
      .set("Authorization", `Bearer ${ownerAToken}`)
      .send({
        subject: "Settlement confirmation",
        category: "Settlements",
        message: "Please share UTR receipt for UTR12345.",
      });
    expect(ticketRes.status).toBe(201);

    // Backfill runs cleanly & idempotently
    const bf1 = await backfillOwnerPanelRecords();
    const bf2 = await backfillOwnerPanelRecords();
    expect(bf2.profilesCreated).toBe(0);
    expect(bf2.assignmentsCreated).toBe(0);
    expect(bf1).toBeDefined();

    // Audit trail contains admin actions for Owner A
    const audits = await request(app)
      .get(`/api/v1/platform/owners/${ownerAId}/audit-logs`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(audits.status).toBe(200);
    expect(audits.body.data.length).toBeGreaterThanOrEqual(3);
  });
});
