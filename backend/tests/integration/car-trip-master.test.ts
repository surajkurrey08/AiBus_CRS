import { beforeAll, afterAll, beforeEach, describe, it, expect } from "vitest";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import mongoose from "mongoose";
import request from "supertest";
import { createApp } from "../../src/app.js";
import { readConfig } from "../../src/config/env.js";
import * as M from "../../src/models/index.js";
import { hashPassword } from "../../src/modules/auth/index.js";
import { createHold, createBooking, confirmDirectBooking } from "../../src/services/inventory.service.js";
import { rolePermissions, type Principal } from "../../src/utils/core.js";

let mongo: MongoMemoryReplSet;
const config = readConfig({
  NODE_ENV: "test",
  MONGODB_URI: "mongodb://127.0.0.1/car_trip_test",
  JWT_SECRET: "c".repeat(64),
  WEB_ORIGIN: "http://127.0.0.1:5173",
});
const limiter = { check: async () => true };
const app = createApp(config, limiter, async () => true);

describe("Operator Car Trip Master Scheduling Integration", () => {
  let operator: any;
  let token: string;
  let carSedan: any;
  let carMuv: any;
  let route: any;

  beforeAll(async () => {
    mongo = await MongoMemoryReplSet.create({
      replSet: { count: 1 },
      binary: { version: "7.0.14" },
    });
    await mongoose.connect(mongo.getUri("car_trip_test"));
    await Promise.all(Object.values(mongoose.models).map(model => model.init()));

    const passwordHash = await hashPassword("SecurePass123!");

    operator = await M.Operator.create({
      company: "Car CRS Travels",
      email: "ops@carcrs.test",
      status: "approved",
    });

    await M.User.create({
      operatorId: operator._id,
      name: "Ops Admin",
      email: "ops@carcrs.test",
      passwordHash,
      role: "operator_admin",
      active: true,
    });

    const login = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "ops@carcrs.test", password: "SecurePass123!" });
    token = login.body.data.accessToken;

    carSedan = await M.Car.create({
      operatorId: operator._id,
      registrationNumber: "CG-04-MG-2001",
      registration: "CG04MG2001",
      make: "Maruti",
      model: "Dzire",
      modelName: "Dzire",
      vehicleCategory: "4-Passenger Sedan",
      category: "4-Passenger Sedan",
      totalPhysicalSeats: 5,
      bookablePassengerCapacity: 4,
      status: "Active",
    });

    carMuv = await M.Car.create({
      operatorId: operator._id,
      registrationNumber: "MH-02-CD-5678",
      registration: "MH02CD5678",
      make: "Toyota",
      model: "Innova",
      modelName: "Innova",
      vehicleCategory: "7-Passenger MUV",
      category: "7-Passenger MUV",
      totalPhysicalSeats: 8,
      bookablePassengerCapacity: 7,
      status: "Active",
    });

    route = await M.Route.create({
      operatorId: operator._id,
      source: "Raipur",
      destination: "Bilaspur",
      boarding: [{ name: "Raipur Station", time: "08:00" }],
      dropping: [{ name: "Bilaspur Stand", time: "12:00" }],
      departure: "08:00",
      arrival: "12:00",
      durationMinutes: 240,
      status: "Active",
    });
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await mongo.stop();
  });

  it("detects via-city point times and persists editable timings across midnight", async()=>{
    const city:any=await M.City.create({operatorId:operator._id,name:"Intermediate",state:"MH",country:"India",key:"intermediate|mh|india",status:"Active"});
    const point:any=await M.AreaLocation.create({operatorId:operator._id,cityId:city._id,name:"Highway",usage:"Both",status:"Active"});
    const timedRoute:any=await M.Route.create({operatorId:operator._id,source:"Raipur",destination:"Bilaspur",durationMinutes:240,status:"Active",viaStops:[{city:"Intermediate",distanceKm:80,durationMinutes:120}],boarding:[{name:"Start"},{name:"Highway",locationId:point._id}],dropping:[{name:"End"}]});
    const input={carId:String(carSedan._id),routeId:String(timedRoute._id),journeyDate:"2034-12-10",departureAt:"2034-12-10T23:00:00+05:30",baseFarePaise:45000,stopTimeOverrides:{boarding:[0,150],dropping:[240]}};
    const created=await request(app).post("/api/v1/operator/trips").set("Authorization",`Bearer ${token}`).send(input);
    expect(created.status).toBe(201);
    expect(created.body.data.boarding[1].time).toBe("01:30");
    expect(created.body.data.boarding[1].scheduledAt).toBe("2034-12-10T20:00:00.000Z");
    expect(created.body.data.dropping[0].time).toBe("03:00");
    const invalid=await request(app).post("/api/v1/operator/trips").set("Authorization",`Bearer ${token}`).send({...input,journeyDate:"2034-12-12",departureAt:"2034-12-12T23:00:00+05:30",stopTimeOverrides:{boarding:[0,300],dropping:[240]}});
    expect(invalid.status).toBe(400);
  });

  it("requires Admin onboarding and owner confirmation instead of operator account creation or reassignment", async () => {
    const denied = await request(app).post("/api/v1/operator/vehicle-owners").set("Authorization", `Bearer ${token}`).send({ name: "Vehicle Owner", email: "owner@carcrs.test", password: "1234" });
    expect(denied.status).toBe(403);
    expect(denied.body.error.code).toBe("ADMIN_OWNER_CREATION_REQUIRED");
    const assign = await request(app).patch(`/api/v1/operator/cars/${carSedan._id}/owner`).set("Authorization", `Bearer ${token}`).send({ ownerId: null, expectedOwnerId: null });
    expect(assign.status).toBe(403);
    expect((await M.Car.findById(carSedan._id))?.ownerId).toBeFalsy();
  });

  it("persists amenities and reschedules an empty departure using its current version", async () => {
    const auth = `Bearer ${token}`;
    const payload = {
      carId: String(carSedan._id), routeId: String(route._id), journeyDate: "2031-12-02",
      departureAt: "2031-12-02T08:00:00+05:30", arrivalAt: "2031-12-02T12:00:00+05:30",
      baseFarePaise: 45000, amenities: ["AC", "USB charging"],
    };
    const created = await request(app).post("/api/v1/operator/trips").set("Authorization", auth).send(payload);
    expect(created.status).toBe(201);
    expect(created.body.data.amenities).toEqual(payload.amenities);
    expect(created.body.data.boarding[0].time).toBe("08:00");
    expect(created.body.data.dropping[0].time).toBe("12:00");
    const path = `/api/v1/operator/trips/${created.body.data._id}`;
    const updated = await request(app).patch(`${path}/amenities`).set("Authorization", auth)
      .send({ amenities: ["AC", "Wi-Fi"], expectedVersion: 0 });
    expect(updated.status).toBe(200);
    expect(updated.body.data).toEqual({ amenities: ["AC", "Wi-Fi"], version: 1 });
    const timing = { departureAt: "2031-12-02T09:00:00+05:30", arrivalAt: "2031-12-02T13:00:00+05:30" };
    expect((await request(app).patch(`${path}/schedule`).set("Authorization", auth)
      .send({ ...timing, expectedVersion: 0 })).status).toBe(409);
    const changed = await request(app).patch(`${path}/schedule`).set("Authorization", auth)
      .send({ ...timing, expectedVersion: 1 });
    expect(changed.status).toBe(200);
    const shifted:any=await M.Trip.findById(created.body.data._id).lean();
    expect(shifted.boarding[0].time).toBe("09:00");
    expect(shifted.dropping[0].time).toBe("13:00");
    expect(changed.body.data).toMatchObject({ departureAt: "2031-12-02T03:30:00.000Z", version: 2 });
    const saved = await request(app).get(path).set("Authorization", auth);
    expect(saved.body.data.amenities).toEqual(["AC", "Wi-Fi"]);
  });

  it("saves and schedules a 12-passenger mini bus using its own seat layout", async () => {
    const auth = `Bearer ${token}`;
    const vehicle = await request(app).post("/api/v1/operator/cars").set("Authorization", auth).send({
      registrationNumber: "CG04MB1200", make: "Force", model: "Traveller",
      vehicleCategory: "Mini Bus", totalPhysicalSeats: 13, bookablePassengerCapacity: 12,
    });
    expect(vehicle.status).toBe(201);
    const carId = vehicle.body.data._id;
    const payload = {
      carId, routeId: String(route._id), journeyDate: "2030-12-02",
      departureAt: "2030-12-02T08:00:00+05:30", arrivalAt: "2030-12-02T12:00:00+05:30",
      baseFarePaise: 45000,
    };
    expect((await request(app).post("/api/v1/operator/trips").set("Authorization", auth).send(payload)).body.error.code).toBe("LAYOUT_REQUIRED");
    const seats = [{ number: "D", row: 0, column: 3 }, ...Array.from({ length: 12 }, (_, index) => ({
      number: `CS-${index + 1}`, row: 1 + Math.floor(index / 4), column: index % 4,
    }))];
    const saved = await request(app).put(`/api/v1/operator/cars/${carId}/layout`).set("Authorization", auth).send({ seats });
    expect(saved.status).toBe(200);
    expect(saved.body.data.seatLayout).toEqual(seats);
    const template = await request(app).post("/api/v1/operator/vehicle-layouts").set("Authorization", auth)
      .send({ name: "Traveller 12", vehicleType: "Mini Bus", seats });
    expect(template.status).toBe(201);
    const fromTemplate = {
      registrationNumber: "CG04MB1201", make: "Force", model: "Traveller", layoutTemplateId: template.body.data._id,
      totalPhysicalSeats: 5, bookablePassengerCapacity: 4,
    };
    const mismatch = await request(app).post("/api/v1/operator/cars").set("Authorization", auth)
      .send({ ...fromTemplate, vehicleCategory: "Bus" });
    expect(mismatch.body.error.code).toBe("LAYOUT_TYPE_MISMATCH");
    const assigned = await request(app).post("/api/v1/operator/cars").set("Authorization", auth)
      .send({ ...fromTemplate, vehicleCategory: "Mini Bus" });
    expect(assigned.status).toBe(201);
    expect(assigned.body.data).toMatchObject({ seatLayout: seats, totalPhysicalSeats: 13, bookablePassengerCapacity: 12 });
    const templatePath = `/api/v1/operator/vehicle-layouts/${template.body.data._id}`;
    expect((await request(app).delete(templatePath).set("Authorization", auth)).status).toBe(200);
    const remaining = await request(app).get("/api/v1/operator/vehicle-layouts").set("Authorization", auth);
    expect(remaining.body.data.map((layout: { _id: string }) => layout._id)).not.toContain(template.body.data._id);
    expect(await M.Car.findById(assigned.body.data._id).lean()).toMatchObject({ seatLayout: seats });
    const trip = await request(app).post("/api/v1/operator/trips").set("Authorization", auth).send(payload);
    expect(trip.status).toBe(201);
    const stored = await M.Trip.findById(trip.body.data._id).lean();
    expect(stored).toMatchObject({ vehicleCategory: "Mini Bus", bookableCapacity: 12, totalPhysicalSeats: 13 });
    expect(stored?.seats).toHaveLength(13);
    expect(stored?.seats).toEqual(expect.arrayContaining([
      expect.objectContaining({ number: "D", state: "blocked", isBookable: false }),
      expect.objectContaining({ number: "CS-12", row: 3, column: 3, farePaise: 45000, state: "available" }),
    ]));
  });

  it("should successfully schedule a 4-Passenger Sedan car trip with 5 physical seats (1 driver + 4 pax)", async () => {
    const journeyDate = "2030-11-28";
    const departureAt = "2030-11-28T08:00:00+05:30";
    const estimatedArrivalAt = "2030-11-28T12:00:00+05:30";

    const res = await request(app)
      .post("/api/v1/operator/trips")
      .set("Authorization", `Bearer ${token}`)
      .send({
        carId: String(carSedan._id),
        routeId: String(route._id),
        journeyDate,
        departureAt,
        estimatedArrivalAt,
        tripType: "ONE_WAY",
        baseFareRupees: 500,
        status: "Scheduled",
      });

    expect(res.status).toBe(201);
    expect(res.body.data).toBeDefined();
    expect(res.body.data.carId).toBe(String(carSedan._id));
    expect(res.body.data.bookableCapacity).toBe(4);
    expect(res.body.data.totalPhysicalSeats).toBe(5);
    expect(res.body.data.status).toBe("Scheduled");

    // Verify seats snapshot: exactly 1 driver seat + 4 bookable seats
    const seats = res.body.data.seats;
    expect(seats).toHaveLength(5);

    const driverSeat = seats.find((s: any) => s.number === "D" || s.isDriver);
    expect(driverSeat).toBeDefined();
    expect(driverSeat.isDriver).toBe(true);
    expect(driverSeat.state).toBe("blocked");
    expect(driverSeat.farePaise).toBe(0);

    const frontPax = seats.find((s: any) => s.number === "FP");
    expect(frontPax).toBeDefined();
    expect(frontPax.isBookable).toBe(true);
    expect(frontPax.state).toBe("available");
    // Front passenger has 10% premium: 500 * 1.1 = 550 rupees = 55000 paise
    expect(frontPax.farePaise).toBe(55000);

    const midPax = seats.find((s: any) => s.number === "2M");
    expect(midPax).toBeDefined();
    // Middle seat has 10% discount: 500 * 0.9 = 450 rupees = 45000 paise
    expect(midPax.farePaise).toBe(45000);
  });

  it("should successfully schedule a 7-Passenger MUV car trip with 8 physical seats (1 driver + 7 pax)", async () => {
    const journeyDate = "2030-11-29";
    const departureAt = "2030-11-29T09:00:00+05:30";
    const estimatedArrivalAt = "2030-11-29T14:00:00+05:30";

    const res = await request(app)
      .post("/api/v1/operator/trips")
      .set("Authorization", `Bearer ${token}`)
      .send({
        carId: String(carMuv._id),
        routeId: String(route._id),
        journeyDate,
        departureAt,
        estimatedArrivalAt,
        tripType: "ROUND_TRIP",
        baseFareRupees: 800,
        status: "Draft",
      });

    expect(res.status).toBe(201);
    expect(res.body.data.bookableCapacity).toBe(7);
    expect(res.body.data.totalPhysicalSeats).toBe(8);
    expect(res.body.data.status).toBe("Draft");

    const seats = res.body.data.seats;
    expect(seats).toHaveLength(8);

    const tripId = res.body.data._id;

    // Test publishing Draft trip
    const pubRes = await request(app)
      .post(`/api/v1/operator/trips/${tripId}/publish`)
      .set("Authorization", `Bearer ${token}`);

    expect(pubRes.status).toBe(200);
    expect(pubRes.body.data.status).toBe("Scheduled");
    expect(pubRes.body.data.bookingOpen).toBe(true);

    // Test close sales
    const closeRes = await request(app)
      .post(`/api/v1/operator/trips/${tripId}/close-sales`)
      .set("Authorization", `Bearer ${token}`);

    expect(closeRes.status).toBe(200);
    expect(closeRes.body.data.bookingOpen).toBe(false);
  });

  it("rejects a missing owned route instead of inventing operational stop data", async () => {
 const count=await M.Route.countDocuments({operatorId:operator._id});
 const res=await request(app).post("/api/v1/operator/trips").set("Authorization", "Bearer "+token).send({carId:String(carSedan._id),routeName:"Durg → Jagdalpur",journeyDate:"2030-11-30",departureAt:"2030-11-30T10:00:00+05:30",estimatedArrivalAt:"2030-11-30T14:00:00+05:30",baseFareRupees:650});
 expect(res.status).toBe(404);expect(await M.Route.countDocuments({operatorId:operator._id})).toBe(count);
 });

  it("should reject scheduling overlapping trip for the same car", async () => {
    const journeyDate = "2030-11-28";
    const departureAt = "2030-11-28T09:00:00+05:30"; // overlaps with 08:00 - 12:00
    const estimatedArrivalAt = "2030-11-28T13:00:00+05:30";

    const res = await request(app)
      .post("/api/v1/operator/trips")
      .set("Authorization", `Bearer ${token}`)
      .send({
        carId: String(carSedan._id),
        routeId: String(route._id),
        journeyDate,
        departureAt,
        estimatedArrivalAt,
        tripType: "ONE_WAY",
        baseFareRupees: 500,
      });

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("CAR_SCHEDULE_CONFLICT");
  });

  it("should list operator car trips with availableSeatsCount populated", async () => {
    const res = await request(app)
      .get("/api/v1/operator/trips")
      .set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.data)).toBe(true);
    expect(res.body.data.length).toBeGreaterThan(0);

    const trip = res.body.data[0];
    expect(trip.availableSeatsCount).toBeDefined();
    expect(typeof trip.availableSeatsCount).toBe("number");
  });

  it("books a real scheduled car passenger seat once and refuses the driver seat", async () => {
    const trip:any=await M.Trip.findOne({carId:carSedan._id,status:"Scheduled"}).lean();
    const user=await M.User.findOne({operatorId:operator._id});
    const auth:Principal={operatorId:String(operator._id),userId:String(user!._id),role:"operator_admin",permissions:rolePermissions.operator_admin,sessionId:"isolated-car-booking"};
    await M.PricingPolicy.create({operatorId:operator._id,taxBasisPoints:0,chargePaise:0,chargesTaxable:false,operatorDiscountMaxPaise:0,requireAge:false,requireGender:false,requireMobile:false,gstEnabled:false,version:1});
    await expect(createHold(auth,String(trip._id),["D"])).rejects.toMatchObject({code:"SEAT_UNAVAILABLE"});
    const hold:any=await createHold(auth,String(trip._id),["FP"]);
    const booking:any=await createBooking(
      auth,
      {
        tripId: String(trip._id),
        holdId: hold.holdId,
        passengers: [{ seat: "FP", name: "Car test passenger" }],
      },
      "car-full-booking-test-key",
      "customer",
    );
    expect(booking.totalPaise).toBe(55000);expect(booking.status).toBe("Pending payment");
    const confirmed=await confirmDirectBooking(auth,String(booking._id));
    expect(confirmed.status).toBe("Confirmed");expect(confirmed.pnr).toBeTruthy();
    await expect(createHold(auth,String(trip._id),["FP"])).rejects.toMatchObject({code:"SEAT_UNAVAILABLE"});
    expect(await M.Ticket.countDocuments({bookingId:booking._id})).toBe(1);
    expect(await M.JournalEntry.countDocuments({bookingId:booking._id})).toBe(1);
  });

  it("creates a route with viaLabel and viaStops and saves segmentFares on trips", async () => {
    const routeRes = await request(app)
      .post("/api/v1/operator/routes")
      .set("Authorization", `Bearer ${token}`)
      .send({
        source: "Pune",
        destination: "Mumbai",
        departure: "08:00",
        arrival: "11:00",
        durationMinutes: 180,
        distanceKm: 150,
        viaLabel: "NH01",
        viaStops: [
          { city: "Lonavla", distanceKm: 50, durationMinutes: 70 },
          { city: "Thana", distanceKm: 120, durationMinutes: 120 },
        ],
        boarding: [{ name: "Pune Main Stand", time: "08:00" }],
        dropping: [{ name: "M Bus Stand", time: "11:00" }],
        status: "Active",
      });
    expect(routeRes.status).toBe(201);
    expect(routeRes.body.data.viaLabel).toBe("NH01");
    expect(routeRes.body.data.viaStops).toHaveLength(2);

    const trip: any = await M.Trip.findOne({ carId: carSedan._id, status: "Scheduled" }).lean();
    const fareRes = await request(app)
      .patch(`/api/v1/operator/trips/${trip._id}/seat-fares`)
      .set("Authorization", `Bearer ${token}`)
      .send({
        segmentFares: [
          { fromCity: "Pune", toCity: "Lonavla", distanceKm: 50, farePaise: 20000 },
          { fromCity: "Pune", toCity: "Mumbai", distanceKm: 150, farePaise: 50000 },
        ],
      });
    expect(fareRes.status).toBe(200);
    expect(fareRes.body.data.segmentFares).toHaveLength(2);

    const viaTripRes = await request(app)
      .post("/api/v1/operator/trips")
      .set("Authorization", `Bearer ${token}`)
      .send({
        carId: String(carSedan._id),
        routeId: routeRes.body.data._id,
        journeyDate: "2030-12-05",
        departureAt: "2030-12-05T08:00:00+05:30",
        estimatedArrivalAt: "2030-12-05T11:00:00+05:30",
        tripType: "ONE_WAY",
        baseFareRupees: 450,
        status: "Scheduled",
      });
    expect(viaTripRes.status).toBe(201);

    await request(app)
      .patch(`/api/v1/operator/trips/${viaTripRes.body.data._id}/seat-fares`)
      .set("Authorization", `Bearer ${token}`)
      .send({
        segmentFares: [
          { fromCity: "Pune", toCity: "Thana", distanceKm: 120, farePaise: 36000 },
          { fromCity: "Pune", toCity: "Mumbai", distanceKm: 150, farePaise: 45000 },
        ],
      });

    const matchSearch = await request(app)
      .get("/api/v1/operator/counter/trips?from=pune&to=thana&journeyDate=2030-12-05")
      .set("Authorization", `Bearer ${token}`);
    expect(matchSearch.status).toBe(200);
    expect(matchSearch.body.data).toHaveLength(1);
    expect(matchSearch.body.data[0].matchedSegment).toEqual({
      fromCity: "Pune",
      toCity: "Thana",
      farePaise: 36000,
    });
    expect(matchSearch.body.data[0].baseFarePaise).toBe(36000);

    const reverseSearch = await request(app)
      .get("/api/v1/operator/counter/trips?from=thana&to=pune&journeyDate=2030-12-05")
      .set("Authorization", `Bearer ${token}`);
    expect(reverseSearch.status).toBe(200);
    expect(reverseSearch.body.data).toHaveLength(0);

    const savedCities = await M.City.find({ operatorId: operator._id }).lean();
    const savedNames = savedCities.map((c: any) => c.name);
    expect(savedNames).toEqual(
      expect.arrayContaining(["Pune", "Lonavla", "Thana", "Mumbai"]),
    );

    const citiesRes = await request(app)
      .get("/api/v1/operator/counter/cities")
      .set("Authorization", `Bearer ${token}`);
    expect(citiesRes.status).toBe(200);
    expect(citiesRes.body.data.cities).toEqual(
      expect.arrayContaining(["Pune", "Lonavla", "Thana", "Mumbai"]),
    );
    expect(citiesRes.body.data.destinationsByOrigin.pune).toEqual(
      expect.arrayContaining(["Lonavla", "Thana", "Mumbai"]),
    );
  });

  it("keeps owner booking APIs view-only while operators and agents retain their own booking/cancellation flows", async () => {
    const profile = await M.OwnerProfile.create({ name: "Fleet Owner", email: "owner.counter@carcrs.test" });
    const fleetOwner = await M.FleetOwner.create({ operatorId: operator._id, ownerProfileId: profile._id, name: profile.name, email: profile.email });
    await M.User.create({ operatorId: operator._id, fleetOwnerId: fleetOwner._id, ownerProfileId: profile._id, name: profile.name, email: profile.email, role: "vehicle_owner", active: true, passwordHash: await hashPassword("1234") });
    await M.Car.updateOne({ _id: carMuv._id }, { $set: { ownerId: fleetOwner._id, ownerProfileId: profile._id } });
    const created = await request(app).post("/api/v1/operator/trips").set("Authorization", `Bearer ${token}`).send({ carId: String(carMuv._id), routeId: String(route._id), journeyDate: "2030-12-12", departureAt: "2030-12-12T09:00:00+05:30", estimatedArrivalAt: "2030-12-12T12:00:00+05:30", tripType: "ONE_WAY", baseFareRupees: 400, status: "Scheduled" });
    expect(created.status).toBe(201); const ownedTripId = created.body.data._id;
    const login = await request(app).post("/api/v1/auth/login").set("X-Aibus-Client", "owner").send({ email: profile.email, password: "1234" });
    expect(login.status).toBe(200); const ownerToken = login.body.data.accessToken;
    expect((await request(app).get("/api/v1/owner/trips?from=2030-12-12&to=2030-12-12").set("Authorization", `Bearer ${ownerToken}`)).status).toBe(200);
    expect((await request(app).get("/api/v1/owner/counter/trips").set("Authorization", `Bearer ${ownerToken}`)).status).toBe(403);
    expect((await request(app).post("/api/v1/owner/counter/bookings").set("Authorization", `Bearer ${ownerToken}`).send({})).status).toBe(403);

    // Operator books and cancels its own FP seat.
    const opHold = await request(app)
      .post(`/api/v1/operator/trips/${ownedTripId}/holds`)
      .set("Authorization", `Bearer ${token}`)
      .send({ seats: ["FP"] });
    expect(opHold.status).toBe(201);
    const opBooking = await request(app)
      .post("/api/v1/operator/bookings")
      .set("Authorization", `Bearer ${token}`)
      .set("Idempotency-Key", "op-rebook-after-cancel-01")
      .send({
        tripId: ownedTripId,
        holdId: opHold.body.data.holdId,
        passengers: [{ seat: "FP", name: "Operator Rebook", phone: "9876543211" }],
        contact: { phone: "9876543211" },
      });
    expect(opBooking.status).toBe(201);
    const opConfirm = await request(app)
      .post(`/api/v1/operator/bookings/${opBooking.body.data._id}/confirm-direct`)
      .set("Authorization", `Bearer ${token}`);
    expect(opConfirm.status).toBe(200);

    const opCancelRes = await request(app)
      .post(`/api/v1/operator/bookings/${opBooking.body.data._id}/cancel`)
      .set("Authorization", `Bearer ${token}`)
      .send({ reason: "Operator counter cancel" });
    expect(opCancelRes.status).toBe(200);
    expect(opCancelRes.body.data).toMatchObject({
      status: "Cancelled",
      releasedSeats: ["FP"],
    });

    const opSeatsAfterCancel = await request(app)
      .get(`/api/v1/operator/trips/${ownedTripId}/seats`)
      .set("Authorization", `Bearer ${token}`);
    expect(
      opSeatsAfterCancel.body.data.seats.find((s: { number: string }) => s.number === "FP")?.state,
    ).toBe("available");

    // Agent cancels own agency booking via /agent/bookings/:id/cancel -> seat 2L is freed for rebooking
    const agency = await M.SalesPartner.create({
      operatorId: operator._id,
      name: "Cancel Test Travels",
      kind: "Agent",
      commissionRate: 500,
    });
    const opUserHash = await M.User.findOne({ email: "ops@carcrs.test" }).select("+passwordHash").lean();
    await M.User.create({
      operatorId: operator._id,
      salesPartnerId: agency._id,
      role: "agent",
      name: "Agent Cancel User",
      email: "agent.cancel@carcrs.test",
      passwordHash: opUserHash!.passwordHash,
      active: true,
    });
    const agentLogin = await request(app)
      .post("/api/v1/auth/login")
      .set("X-Aibus-Client", "operator")
      .send({ email: "agent.cancel@carcrs.test", password: "SecurePass123!" });
    expect(agentLogin.status).toBe(200);
    const agentToken = agentLogin.body.data.accessToken;

    const agentHold = await request(app)
      .post(`/api/v1/agent/trips/${ownedTripId}/holds`)
      .set("Authorization", `Bearer ${agentToken}`)
      .send({ seats: ["2L"] });
    expect(agentHold.status).toBe(201);
    const agentBooking = await request(app)
      .post("/api/v1/agent/bookings")
      .set("Authorization", `Bearer ${agentToken}`)
      .set("Idempotency-Key", "agent-booking-cancel-0001")
      .send({
        tripId: ownedTripId,
        holdId: agentHold.body.data.holdId,
        passengers: [{ seat: "2L", name: "Agent Passenger", phone: "9876543212" }],
        contact: { phone: "9876543212" },
      });
    expect(agentBooking.status).toBe(201);
    await M.Booking.updateOne(
      { _id: agentBooking.body.data.id },
      { $set: { status: "Confirmed", paymentStatus: "Paid", pnr: "AI-AGENT-CANCEL-1" } },
    );
    await M.Trip.updateOne(
      { _id: ownedTripId },
      { $set: { "seats.$[seat].state": "booked" } },
      { arrayFilters: [{ "seat.number": "2L" }] },
    );

    const agentCancelRes = await request(app)
      .post(`/api/v1/agent/bookings/${agentBooking.body.data.id}/cancel`)
      .set("Authorization", `Bearer ${agentToken}`)
      .send({ reason: "Agent cancelled passenger ticket" });
    expect(agentCancelRes.status).toBe(200);
    expect(agentCancelRes.body.data).toMatchObject({
      status: "Cancelled",
      releasedSeats: ["2L"],
    });

    const reHoldAfterAgentCancel = await request(app)
      .post(`/api/v1/agent/trips/${ownedTripId}/holds`)
      .set("Authorization", `Bearer ${agentToken}`)
      .send({ seats: ["2L"] });
    expect(reHoldAfterAgentCancel.status).toBe(201);

    // Owner must NOT see or cancel Operator's own booking on the same vehicle
    const opOnlyHold = await request(app)
      .post(`/api/v1/operator/trips/${ownedTripId}/holds`)
      .set("Authorization", `Bearer ${token}`)
      .send({ seats: ["FP"] });
    expect(opOnlyHold.status).toBe(201);
    const opOnlyBooking = await request(app)
      .post("/api/v1/operator/bookings")
      .set("Authorization", `Bearer ${token}`)
      .set("Idempotency-Key", "op-only-owner-cannot-cancel-01")
      .send({
        tripId: ownedTripId,
        holdId: opOnlyHold.body.data.holdId,
        passengers: [{ seat: "FP", name: "Operator Only Pax", phone: "9876543219" }],
        contact: { phone: "9876543219" },
      });
    expect(opOnlyBooking.status).toBe(201);
    await request(app)
      .post(`/api/v1/operator/bookings/${opOnlyBooking.body.data._id}/confirm-direct`)
      .set("Authorization", `Bearer ${token}`);

    const ownerCancelOpAttempt = await request(app)
      .post(`/api/v1/owner/bookings/${opOnlyBooking.body.data._id}/cancel`)
      .set("Authorization", `Bearer ${ownerToken}`)
      .send({ reason: "Owner should not cancel operator booking" });
    expect(ownerCancelOpAttempt.status).toBe(403);

    const ownerTripBookingsRes = await request(app)
      .get(`/api/v1/owner/counter/trips/${ownedTripId}/bookings`)
      .set("Authorization", `Bearer ${ownerToken}`);
    expect(ownerTripBookingsRes.status).toBe(403);

    // Internal counter staff (booking_staff, displayed as Agent without agency) can confirm cash booking
    const somStaff = await M.User.create({
      operatorId: operator._id,
      role: "booking_staff",
      name: "Som Counter Agent",
      email: "som.staff@carcrs.test",
      commissionType: "Percent",
      commissionRate: 1000,
      passwordHash: opUserHash!.passwordHash,
      active: true,
    });
    const staffLogin = await request(app)
      .post("/api/v1/auth/login")
      .set("X-Aibus-Client", "operator")
      .send({ email: "som.staff@carcrs.test", password: "SecurePass123!" });
    expect(staffLogin.status).toBe(200);
    const staffToken = staffLogin.body.data.accessToken;
    const staffHold = await request(app)
      .post(`/api/v1/operator/trips/${ownedTripId}/holds`)
      .set("Authorization", `Bearer ${staffToken}`)
      .send({ seats: ["2M"] });
    expect(staffHold.status).toBe(201);
    const staffBooking = await request(app)
      .post("/api/v1/operator/bookings")
      .set("Authorization", `Bearer ${staffToken}`)
      .set("Idempotency-Key", "staff-cash-confirm-0001")
      .send({
        tripId: ownedTripId,
        holdId: staffHold.body.data.holdId,
        passengers: [{ seat: "2M", name: "Staff Passenger", phone: "9876543218" }],
        contact: { phone: "9876543218" },
      });
    expect(staffBooking.status).toBe(201);
    expect(staffBooking.body.data.source).toBe("agent");
    const staffConfirm = await request(app)
      .post(`/api/v1/operator/bookings/${staffBooking.body.data._id}/confirm-direct`)
      .set("Authorization", `Bearer ${staffToken}`);
    expect(staffConfirm.status).toBe(200);
    expect(staffConfirm.body.data.status).toBe("Confirmed");
    expect(staffConfirm.body.data.pnr).toBeTruthy();
    const staffSeats = await request(app)
      .get(`/api/v1/operator/trips/${ownedTripId}/seats`)
      .set("Authorization", `Bearer ${token}`);
    expect(staffSeats.body.data.seats.find((s: any) => s.number === "2M"))
      .toMatchObject({ bookedByChannel: "agent", bookedByName: "Travel Agent · Som Counter Agent" });
    // Older bookings were stored as operator source even though a staff agent created them.
    await M.Booking.updateOne({ _id: staffBooking.body.data._id }, { $set: { source: "operator" } });
    const legacyStaffSeats = await request(app)
      .get(`/api/v1/operator/trips/${ownedTripId}/seats`)
      .set("Authorization", `Bearer ${token}`);
    expect(legacyStaffSeats.body.data.seats.find((s: any) => s.number === "2M"))
      .toMatchObject({ bookedByChannel: "agent" });

    // Operator panel agent summary & staff booking-records show booking count and commission cut
    const summaryRes = await request(app)
      .get("/api/v1/operator/agents/summary")
      .set("Authorization", `Bearer ${token}`);
    expect(summaryRes.status).toBe(200);
    const somSummary = summaryRes.body.data.agents.find(
      (entry: { id: string }) => entry.id === String(somStaff._id),
    );
    expect(somSummary).toMatchObject({
      kind: "staff",
      confirmedBookings: 1,
      totalBookings: 1,
    });
    expect(somSummary.confirmedAmountPaise).toBeGreaterThan(0);
    expect(somSummary.commissionCutPaise).toBeGreaterThan(0);
    expect(somSummary.netPayablePaise).toBe(
      somSummary.confirmedAmountPaise - somSummary.commissionCutPaise,
    );

    const staffRecordsRes = await request(app)
      .get(`/api/v1/operator/staff/${somStaff._id}/booking-records?page=1`)
      .set("Authorization", `Bearer ${token}`);
    expect(staffRecordsRes.status).toBe(200);
    expect(staffRecordsRes.body.data.totals[0]).toMatchObject({
      commissionPaise: somSummary.commissionCutPaise,
      netPayablePaise: somSummary.netPayablePaise,
    });

    // Staff cannot query operator-wide agent summary
    const staffSummaryAttempt = await request(app)
      .get("/api/v1/operator/agents/summary")
      .set("Authorization", `Bearer ${staffToken}`);
    expect(staffSummaryAttempt.status).toBe(403);

    // Agent (booking_staff and external agent) can ONLY cancel own bookings, NOT operator/owner bookings
    const staffCounterBookings = await request(app)
      .get(`/api/v1/operator/counter/trips/${ownedTripId}/bookings`)
      .set("Authorization", `Bearer ${staffToken}`);
    expect(staffCounterBookings.status).toBe(200);
    expect(staffCounterBookings.body.data.bookings.map((b: { id: string }) => b.id)).toEqual([
      String(staffBooking.body.data._id),
    ]);

    const staffCancelOpAttempt = await request(app)
      .post(`/api/v1/operator/bookings/${opOnlyBooking.body.data._id}/cancel`)
      .set("Authorization", `Bearer ${staffToken}`)
      .send({ reason: "Agent should not cancel operator booking" });
    expect(staffCancelOpAttempt.status).toBe(404);

    const agentCancelOpAttempt = await request(app)
      .post(`/api/v1/agent/bookings/${opOnlyBooking.body.data._id}/cancel`)
      .set("Authorization", `Bearer ${agentToken}`)
      .send({ reason: "External agent should not cancel operator booking" });
    expect(agentCancelOpAttempt.status).toBe(404);

    const staffCancelOwnerAttempt = await request(app)
      .post(`/api/v1/operator/bookings/${opBooking.body.data._id}/cancel`)
      .set("Authorization", `Bearer ${staffToken}`)
      .send({ reason: "Agent should not cancel owner booking" });
    expect(staffCancelOwnerAttempt.status).toBe(404);

    const agentCancelOwnerAttempt = await request(app)
      .post(`/api/v1/agent/bookings/${opBooking.body.data._id}/cancel`)
      .set("Authorization", `Bearer ${agentToken}`)
      .send({ reason: "External agent should not cancel owner booking" });
    expect(agentCancelOwnerAttempt.status).toBe(404);

    // Booking staff CAN cancel their own confirmed booking
    const staffCancelOwn = await request(app)
      .post(`/api/v1/operator/bookings/${staffBooking.body.data._id}/cancel`)
      .set("Authorization", `Bearer ${staffToken}`)
      .send({ reason: "Agent cancelled own booking" });
    expect(staffCancelOwn.status).toBe(200);
    expect(staffCancelOwn.body.data).toMatchObject({
      status: "Cancelled",
      releasedSeats: ["2M"],
    });
  });
});
