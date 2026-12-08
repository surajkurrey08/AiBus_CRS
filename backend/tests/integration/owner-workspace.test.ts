import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import mongoose from "mongoose";
import request from "supertest";
import ExcelJS from "exceljs";
import * as M from "../../src/models/index.js";
import { readConfig } from "../../src/config/env.js";
import { createApp } from "../../src/app.js";
import { hashPassword } from "../../src/services/auth.service.js";
import { createScheduledTrip } from "../../src/services/trip-scheduling.service.js";
import { addDaysIst, istToday } from "../../src/modules/owner-panel/services/owner-shared.service.js";

const app = createApp(readConfig({ NODE_ENV: "test", MONGODB_URI: "mongodb://127.0.0.1/workspace", JWT_SECRET: "w".repeat(64), WEB_ORIGIN: "http://127.0.0.1:5173", ADMIN_WEB_ORIGIN: "http://127.0.0.1:5176", OWNER_WEB_ORIGIN: "http://127.0.0.1:5177" }), { check: async () => true }, async () => true);
let mongo: MongoMemoryReplSet; let admin: string, owner: string, otherOwner: string, operator: string, otherOperator: string;
let profile: any, otherProfile: any, op: any, opUser: any, route: any, car: any, trip: any, driver: any;
const date = addDaysIst(istToday(), 2); const tokens: Record<string, string> = {}; const members: Record<string, string> = {};
const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
async function login(email: string, client = "owner") { const res = await request(app).post("/api/v1/auth/login").set("X-Aibus-Client", client).send({ email, password: "1234" }); expect(res.status, JSON.stringify(res.body)).toBe(200); return res.body.data.accessToken; }
const workspace = "/api/v1/owner/workspace";
const adminWorkspace = "/api/v1/platform/owners/workspace";

describe("Owner workspace screenshots — functional modules and permissions", () => {
  beforeAll(async () => {
    mongo = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: "7.0.14" } }); await mongoose.connect(mongo.getUri());
    await Promise.all(Object.values(mongoose.models).map(model => model.init())); const passwordHash = await hashPassword("1234");
    await M.User.create({ name: "Platform Admin", email: "admin@workspace.test", role: "super_admin", passwordHash, platformFinanceRead: true });
    profile = await M.OwnerProfile.create({ name: "Main Fleet Owner", email: "owner@workspace.test" }); otherProfile = await M.OwnerProfile.create({ name: "Other Fleet Owner", email: "other@workspace.test" });
    await M.User.create({ name: profile.name, email: profile.email, role: "vehicle_owner", ownerProfileId: profile._id, passwordHash }); await M.User.create({ name: otherProfile.name, email: otherProfile.email, role: "vehicle_owner", ownerProfileId: otherProfile._id, passwordHash });
    op = await M.Operator.create({ company: "Connected Operator", email: "op@workspace.test", status: "approved" }); const op2 = await M.Operator.create({ company: "Other Operator", email: "op2@workspace.test", status: "approved" });
    opUser = await M.User.create({ name: "Operator", email: op.email, role: "operator_admin", operatorId: op._id, passwordHash }); await M.User.create({ name: "Other Operator", email: op2.email, role: "operator_admin", operatorId: op2._id, passwordHash });
    const fleet = await M.FleetOwner.create({ operatorId: op._id, ownerProfileId: profile._id, name: profile.name, email: profile.email });
    const connection = await M.OwnerOperatorConnection.create({ ownerProfileId: profile._id, operatorId: op._id, status: "Connected", vehicleIds: [] });
    car = await M.Car.create({ registration: "MH12WORK01", registrationNumber: "MH12WORK01", operatorId: op._id, ownerProfileId: profile._id, ownerId: fleet._id, ownerConnectionId: connection._id, make: "Tata", model: "Sedan", vehicleCategory: "4-Passenger Sedan", totalPhysicalSeats: 5, bookablePassengerCapacity: 4, images: ["https://example.test/photo.jpg"], panoramaUrl: "https://example.test/panorama.jpg" });
    await M.VehicleAssignment.create({ ownerProfileId: profile._id, fleetOwnerId: fleet._id, operatorId: op._id, connectionId: connection._id, vehicleId: car._id, vehicleKind: "Car", startDate: new Date(), status: "Active" });
    await M.OwnerOperatorConnection.updateOne({ _id: connection._id }, { $set: { vehicleIds: [car._id] } });
    route = await M.Route.create({ operatorId: op._id, source: "Pune", destination: "Mumbai", viaStops: [{ city: "Lonavala" }], boarding: [], dropping: [], departure: "08:00", arrival: "12:00", durationMinutes: 240, status: "Active" });
    trip = await createScheduledTrip({ userId: String(opUser._id), operatorId: String(op._id), role: "operator_admin", permissions: ["routes:write", "pricing:write"] }, { carId: String(car._id), routeId: String(route._id), journeyDate: date, departureAt: `${date}T08:00:00+05:30`, arrivalAt: `${date}T12:00:00+05:30`, baseFarePaise: 10000 });
    driver = await M.OwnerDriverProfile.create({ ownerProfileId: profile._id, fullName: "Verified Driver", contactNumber: "9876543210", role: "Driver", licenceNumber: "MH-LIC-001", licenceExpiryDate: addDaysIst(istToday(), 365), verificationStatus: "Verified", employmentStatus: "Active" });
    admin = await login("admin@workspace.test", "admin"); owner = await login(profile.email); otherOwner = await login(otherProfile.email); operator = await login(op.email, "operator"); otherOperator = await login(op2.email, "operator");
  });
  afterAll(async () => { await mongoose.disconnect(); if (mongo) await mongo.stop(); });

  it("creates four separately authenticated team roles with login IDs and never returns password hashes", async () => {
    for (const [index, role] of ["Manager", "Accountant", "Call Center", "Read Only Viewer"].entries()) {
      const loginId = `fleet-team-${index}`;
      const res = await request(app).post(`${workspace}/team`).set(auth(owner)).send({ firstName: "Team", lastName: `Member${index}`, loginId, email: `team${index}@workspace.test`, mobile: "9876543210", password: "1234", role });
      expect(res.status, JSON.stringify(res.body)).toBe(201); expect(res.body.data).not.toHaveProperty("passwordHash"); members[role] = res.body.data.id; tokens[role] = await login(loginId);
    }
    const team = await request(app).get(`${workspace}/team`).set(auth(owner)); expect(team.status).toBe(200); expect(team.body.data.members).toHaveLength(4); expect(team.body.data.roles).toHaveLength(4); expect(JSON.stringify(team.body)).not.toContain("scrypt-v1");
    const duplicate = await request(app).post(`${workspace}/team`).set(auth(otherOwner)).send({ firstName: "Other", lastName: "Member", loginId: "fleet-team-0", email: "unique@workspace.test", mobile: "9876543210", password: "1234", role: "Manager" }); expect(duplicate.status).toBe(409);
    expect((await request(app).post("/api/v1/auth/login").set("X-Aibus-Client", "operator").send({ email: "fleet-team-0", password: "1234" })).status).toBe(400);
  });
  it("enforces owner isolation and delegated roles for direct API calls, including existing endpoints", async () => {
    expect((await request(app).get(`${workspace}/statements`).set(auth(tokens["Call Center"]))).status).toBe(403);
    expect((await request(app).get(`${workspace}/safety`).set(auth(tokens.Accountant))).status).toBe(403);
    expect((await request(app).get(`${workspace}/team`).set(auth(tokens.Accountant))).status).toBe(403);
    expect((await request(app).get(`${workspace}/team`).set(auth(tokens["Read Only Viewer"]))).status).toBe(200);
    expect((await request(app).post("/api/v1/owner/vehicles/submissions").set(auth(tokens["Read Only Viewer"])).send({})).status).toBe(403);
    expect((await request(app).post(`${workspace}/team`).set(auth(tokens["Read Only Viewer"])).send({})).status).toBe(403);
    expect((await request(app).patch(`${workspace}/team/${members.Manager}`).set(auth(otherOwner)).send({ active: false })).status).toBe(404);
    expect((await request(app).get("/api/v1/operator/cars").set(auth(tokens.Manager))).status).toBe(403);
    const dashboard = await request(app).get("/api/v1/owner/dashboard").set(auth(tokens["Call Center"])); expect(dashboard.status).toBe(200); expect(dashboard.body.data.financeVisible).toBe(false); expect(dashboard.body.data.summary).not.toHaveProperty("todaysGrossRevenuePaise"); expect(dashboard.body.data.recentFinancialTransactions).toEqual([]);
    const profileResult = await request(app).get("/api/v1/owner/profile").set(auth(tokens["Read Only Viewer"])); expect(profileResult.body.data.permissions).not.toContain("vehicles:submit");
  });
  it("revokes team sessions on role changes and cannot modify the primary owner", async () => {
    const primary: any = await M.User.findOne({ email: profile.email });
    expect((await request(app).patch(`${workspace}/team/${primary._id}`).set(auth(tokens.Manager)).send({ active: false })).status).toBe(404);
    const update = await request(app).patch(`${workspace}/team/${members.Accountant}`).set(auth(owner)).send({ role: "Read Only Viewer" }); expect(update.status).toBe(200);
    expect((await request(app).get(`${workspace}/statements`).set(auth(tokens.Accountant))).status).toBe(401);
    tokens.Accountant = await login("fleet-team-1");
    await request(app).patch(`${workspace}/team/${members.Accountant}`).set(auth(owner)).send({ active: false });
    expect((await request(app).post("/api/v1/auth/login").set("X-Aibus-Client", "owner").send({ email: "fleet-team-1", password: "1234" })).status).toBe(401);
  });
  it("publishes actual tutorials and keeps draft videos and administrator APIs private", async () => {
    expect((await request(app).post(`${adminWorkspace}/tutorials`).set(auth(owner)).send({})).status).toBe(403);
    const draft = await request(app).post(`${adminWorkspace}/tutorials`).set(auth(admin)).send({ title: "Reports walkthrough", category: "Reports", videoUrl: "https://www.youtube.com/watch?v=abcdefghijk", published: false, description: "Recorded training video" }); expect(draft.status).toBe(201);
    expect((await request(app).get(`${workspace}/tutorials`).set(auth(owner))).body.data).toEqual([]);
    await request(app).patch(`${adminWorkspace}/tutorials/${draft.body.data.id}`).set(auth(admin)).send({ published: true });
    const videos = await request(app).get(`${workspace}/tutorials`).set(auth(tokens["Read Only Viewer"])); expect(videos.body.data).toHaveLength(1); expect(videos.body.data[0].videoUrl).toContain("youtube.com"); expect(videos.body.data[0]).not.toHaveProperty("createdBy");
    expect((await request(app).post(`${adminWorkspace}/tutorials`).set(auth(admin)).send({ title: "Unsafe link", category: "Fleet", videoUrl: "javascript:alert(1)" })).status).toBe(400);
  });
  it("records and exports only the current owner's published source statements without invented tax calculations", async () => {
    for (const category of ["invoice", "campaign", "commission", "gst-eco", "gst-tds"]) {
      const body = { ownerProfileId: String(profile._id), category, reference: `SOURCE-${category}`, periodFrom: istToday(), periodTo: date, invoiceDate: istToday(), bookedSeats: 12, cancelledSeats: 2, amountPaise: 123456, source: "Uploaded accounting source document", published: true };
      const created = await request(app).post(`${adminWorkspace}/statements`).set(auth(admin)).send(body); expect(created.status).toBe(201);
      const report = await request(app).get(`${workspace}/statements?category=${category}&from=${istToday()}&to=${date}`).set(auth(owner)); expect(report.status).toBe(200); expect(report.body.data.summary).toEqual({ bookedSeats: 12, cancelledSeats: 2, amountPaise: 123456 });
      expect((await request(app).get(`${workspace}/statements?category=${category}&from=${istToday()}&to=${date}`).set(auth(otherOwner))).body.data.entries).toEqual([]);
    }
    const csv = await request(app).get(`${workspace}/statements?category=gst-tds&from=${istToday()}&to=${date}&format=csv`).set(auth(owner)); expect(csv.status).toBe(200); expect(csv.text).toContain("1234.56"); expect(csv.text).toContain("SOURCE-gst-tds");
    const workbook = new ExcelJS.Workbook(); const xlsx = await request(app).get(`${workspace}/statements?category=invoice&from=${istToday()}&to=${date}&format=xlsx`).set(auth(owner)).buffer(true).parse((res, done) => { const chunks: Buffer[] = []; res.on("data", c => chunks.push(Buffer.from(c))); res.on("end", () => done(null, Buffer.concat(chunks))); });
    await workbook.xlsx.load(xlsx.body); expect(workbook.worksheets[0].getRow(2).getCell(1).value).toBe("SOURCE-invoice");
    const pdf = await request(app).get(`${workspace}/statements?category=commission&from=${istToday()}&to=${date}&format=pdf`).set(auth(owner)); expect(pdf.status).toBe(200); expect(pdf.headers["content-type"]).toContain("application/pdf");
    expect((await request(app).get(`${workspace}/statements?from=${date}&to=${istToday()}`).set(auth(owner))).status).toBe(400);
  });
  it("lets the owner request cache refresh, requires the correct operator, and applies it once", async () => {
    const summary = await request(app).get(`${workspace}/services?source=Pune&destination=Lonavala&via=true&from=${istToday()}&days=7`).set(auth(owner)); expect(summary.status).toBe(200); expect(summary.body.data.summary.totalServices).toBe(1); expect(summary.body.data.days).toHaveLength(7);
    const payload = { kind: "CACHE_REFRESH", operatorId: String(op._id), payload: { routeId: String(route._id), from: istToday(), days: 7 }, idempotencyKey: "cache-request-idempotent-0001" };
    const before = JSON.stringify(await M.Trip.findById(trip._id).lean()); const created = await request(app).post(`${workspace}/requests`).set(auth(owner)).send(payload); expect(created.status, JSON.stringify(created.body)).toBe(201);
    expect((await request(app).post(`${workspace}/requests`).set(auth(owner)).send(payload)).body.data.id).toBe(created.body.data.id); expect(await M.OwnerServiceCache.countDocuments()).toBe(0); expect(JSON.stringify(await M.Trip.findById(trip._id).lean())).toBe(before);
    expect((await request(app).post(`${workspace}/requests`).set(auth(owner)).send({ ...payload, payload: { ...payload.payload, days: 3 } })).status).toBe(409);
    expect((await request(app).post(`/api/v1/operator/owner-workspace/requests/${created.body.data.id}/review`).set(auth(otherOperator)).send({ decision: "Applied", reason: "Wrong operator" })).status).toBe(409);
    expect((await request(app).post(`/api/v1/operator/owner-workspace/requests/${created.body.data.id}/review`).set(auth(operator)).send({ decision: "Applied", reason: "Refresh approved" })).status).toBe(200);
    expect(await M.OwnerServiceCache.countDocuments({ ownerProfileId: profile._id })).toBe(1);
    expect((await request(app).post(`/api/v1/operator/owner-workspace/requests/${created.body.data.id}/review`).set(auth(operator)).send({ decision: "Applied", reason: "Repeated refresh" })).status).toBe(409);
  });
  it("applies owner driver requests through operator review, preserving seat inventory and checking conflicts", async () => {
    const before: any = await M.Trip.findById(trip._id).lean();
    const created = await request(app).post(`${workspace}/requests`).set(auth(owner)).send({ kind: "ASSIGNMENT", operatorId: String(op._id), idempotencyKey: "driver-assignment-request-0001", payload: { tripId: String(trip._id), vehicleId: String(car._id), driverId: String(driver._id), tripVersion: before.__v } }); expect(created.status).toBe(201);
    expect((await M.Trip.findById(trip._id))?.crewIds).toHaveLength(0);
    const applied = await request(app).post(`/api/v1/operator/owner-workspace/requests/${created.body.data.id}/review`).set(auth(operator)).send({ decision: "Applied", reason: "Verified driver and service" }); expect(applied.status, JSON.stringify(applied.body)).toBe(200);
    const after: any = await M.Trip.findById(trip._id).lean(); expect(after.crewIds).toHaveLength(1); expect(String(after.ownerDriverId)).toBe(String(driver._id)); expect(after.seats).toEqual(before.seats); expect(String(after.carId)).toBe(String(before.carId)); expect(after.ownerProfileId).toEqual(before.ownerProfileId);
    const view = await request(app).get(`${workspace}/assignments?date=${date}`).set(auth(owner)); expect(view.body.data.trips[0].driver.name).toBe(driver.fullName); expect(view.body.data.trips[0].location).toBeNull();
    expect((await request(app).post(`${workspace}/requests`).set(auth(otherOwner)).send({ kind: "ASSIGNMENT", operatorId: String(op._id), idempotencyKey: "cross-owner-assignment-0001", payload: { tripId: String(trip._id), vehicleId: String(car._id), driverId: String(driver._id), tripVersion: after.__v } })).status).toBe(409);
  });
  it("rejects stale/suspended requests and rolls back failed operator application", async () => {
    const row = await request(app).post(`${workspace}/requests`).set(auth(owner)).send({ kind: "CACHE_REFRESH", operatorId: String(op._id), idempotencyKey: "suspended-cache-request-0001", payload: { routeId: String(route._id), from: istToday(), days: 3 } });
    await M.OwnerOperatorConnection.updateOne({ ownerProfileId: profile._id, operatorId: op._id }, { $set: { status: "Suspended" } });
    const applied = await request(app).post(`/api/v1/operator/owner-workspace/requests/${row.body.data.id}/review`).set(auth(operator)).send({ decision: "Applied", reason: "Should fail suspended connection" }); expect(applied.status).toBe(409); expect((await M.OwnerOperationRequest.findById(row.body.data.id))?.status).toBe("Pending");
    const rejected = await request(app).post(`/api/v1/operator/owner-workspace/requests/${row.body.data.id}/review`).set(auth(operator)).send({ decision: "Rejected", reason: "Connection suspended" }); expect(rejected.status).toBe(200);
    await M.OwnerOperatorConnection.updateOne({ ownerProfileId: profile._id, operatorId: op._id }, { $set: { status: "Connected" } });
  });
  it("computes real fleet safety statuses, photos and panorama availability with owner isolation", async () => {
    await M.OwnerVehicleDocument.create({ ownerProfileId: profile._id, vehicleId: car._id, documentType: "Vehicle Insurance", documentNumber: "INS-001", expiryDate: addDaysIst(istToday(), -1), verificationStatus: "Verified" });
    await M.OwnerVehicleDocument.create({ ownerProfileId: profile._id, vehicleId: car._id, documentType: "Registration Certificate (RC)", documentNumber: "RC-001", expiryDate: addDaysIst(istToday(), 10), verificationStatus: "Verified" });
    const safety = await request(app).get(`${workspace}/safety?filter=Expired`).set(auth(owner)); expect(safety.status).toBe(200); expect(safety.body.data.summary.documentsExpired).toBe(1); expect(safety.body.data.summary.documentsExpiring).toBe(1); expect(safety.body.data.vehicles[0].missing).toContain("Fitness Certificate"); expect(safety.body.data.vehicles[0].panoramaUrl).toBe(car.panoramaUrl);
    expect((await request(app).get(`${workspace}/safety`).set(auth(otherOwner))).body.data.vehicles).toEqual([]);
    const exported = await request(app).get(`${workspace}/safety?format=csv`).set(auth(owner)); expect(exported.status).toBe(200); expect(exported.text).toContain(car.registration);
    await M.VehicleLatestLocation.create({ ownerProfileId: profile._id, vehicleId: car._id, deviceId: "test-device", latitude: 18.5, longitude: 73.8, deviceAt: new Date(Date.now() - 10 * 60000), receivedAt: new Date() });
    const assignments = await request(app).get(`${workspace}/assignments?date=${date}`).set(auth(owner)); expect(assignments.body.data.trips[0].location.live).toBe(false);
  });
  it("allows Call Center feedback responses but blocks viewer mutations and cross-owner access", async () => {
    const created = await request(app).post(`${adminWorkspace}/feedback`).set(auth(admin)).send({ ownerProfileId: String(profile._id), rating: 4, passengerName: "Passenger", message: "Comfortable vehicle", source: "Recorded passenger feedback" }); expect(created.status).toBe(201);
    const id = created.body.data.id; const response = { response: "Thank you for your feedback." };
    expect((await request(app).post(`${workspace}/feedback/${id}/response`).set(auth(tokens["Read Only Viewer"])).send(response)).status).toBe(403);
    expect((await request(app).post(`${workspace}/feedback/${id}/response`).set(auth(otherOwner)).send(response)).status).toBe(404);
    expect((await request(app).post(`${workspace}/feedback/${id}/response`).set(auth(tokens["Call Center"])).send(response)).status).toBe(200);
    expect((await request(app).get(`${workspace}/feedback`).set(auth(tokens["Call Center"]))).body.data[0].response).toBe(response.response);
  });
  it("approves photo updates for native buses without changing an unrelated car", async () => {
    const bus = await M.Bus.create({ operatorId: op._id, ownerProfileId: profile._id, registration: "MH12BPHOTO1", name: "Owner Bus", type: "AC Seater", capacity: 20, panoramaUrl: "https://example.test/old-panorama.jpg" });
    const path = `/api/v1/owner/vehicles/${bus._id}`;
    expect((await request(app).patch(path).set(auth(otherOwner)).send({ images: [] })).status).toBe(403);
    const update = await request(app).patch(path).set(auth(owner)).send({ images: ["https://example.test/bus.jpg"], panoramaUrl: null }); expect(update.status).toBe(200);
    const review = await request(app).post(`/api/v1/platform/owners/vehicle-submissions/${update.body.data.id}/review`).set(auth(admin)).send({ decision: "Approved", reviewReason: "Vehicle photos reviewed" }); expect(review.status, JSON.stringify(review.body)).toBe(409);
    expect((await M.Bus.findById(bus._id))?.images).toEqual(["https://example.test/bus.jpg"]); expect((await M.Bus.findById(bus._id))?.panoramaUrl).toBeNull();
    expect((await M.Car.findById(car._id))?.images).toEqual(["https://example.test/photo.jpg"]);
    expect((await request(app).patch(path).set(auth(owner)).send({ panoramaUrl: "javascript:alert(1)" })).status).toBe(400);
  });
});
