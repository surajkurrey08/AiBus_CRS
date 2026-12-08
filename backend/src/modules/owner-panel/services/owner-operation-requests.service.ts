import { createHash } from "node:crypto";
import mongoose from "mongoose";
import * as M from "../../../models/index.js";
import { fail, type Principal } from "../../../utils/core.js";
import { lockTripCrew } from "../../../services/bus-master.service.js";
import { ownerTripMatch, type AuthorizedOwnerContext } from "../middleware/owner-context.middleware.js";
import { assertOwnerVehicleScheduling, operatorManager, requireUniqueIndex } from "./owner-connections.service.js";
import { buildOwnerContextByProfileId } from "./owner-admin.service.js";
import { addDaysIst, istToday } from "./owner-shared.service.js";

export async function submitOwnerOperation(ctx: AuthorizedOwnerContext, input: { operatorId: string; kind: "CACHE_REFRESH" | "ASSIGNMENT"; idempotencyKey: string; payload: any }, requestId?: string) {
  const permission = input.kind === "CACHE_REFRESH" ? "services:request" : "assignments:request";
  if (!ctx.ownerProfileId || !ctx.permissions.has(permission)) fail(403, "FORBIDDEN", "Operation request permission required");
  await requireUniqueIndex(M.OwnerOperationRequest, ["ownerProfileId", "idempotencyKey"]);
  const fingerprint = createHash("sha256").update(JSON.stringify({ kind: input.kind, operatorId: input.operatorId, payload: input.payload })).digest("hex");
  return mongoose.connection.transaction(async session => {
    const connection: any = await M.OwnerOperatorConnection.findOneAndUpdate({ ownerProfileId: ctx.ownerProfileId, operatorId: input.operatorId, status: "Connected" }, { $inc: { revision: 1 } }, { new: true, session });
    if (!connection) fail(409, "NOT_CONNECTED", "An accepted operator connection is required");
    const previous: any = await M.OwnerOperationRequest.findOne({ ownerProfileId: ctx.ownerProfileId, idempotencyKey: input.idempotencyKey }).session(session).lean();
    if (previous) { if (previous.payloadHash !== fingerprint) fail(409, "IDEMPOTENCY_CONFLICT", "Request key was already used for different details"); return { id: String(previous._id), status: previous.status }; }
    const labels: Record<string, string> = {};
    if (input.kind === "CACHE_REFRESH") {
      const route: any = await M.Route.findOne({ _id: input.payload.routeId, operatorId: input.operatorId, status: "Active" }).session(session).lean();
      if (!route) fail(404, "ROUTE_NOT_FOUND", "Select a route from the connected operator");
      labels.routeName = `${route.source} → ${route.destination}`;
    } else {
      const trip: any = await M.Trip.findOne({ $and: [ownerTripMatch(ctx), { _id: input.payload.tripId, operatorId: input.operatorId }] }).session(session).lean();
      if (!trip || String(trip.carId || trip.busId) !== input.payload.vehicleId) fail(404, "TRIP_NOT_FOUND", "Select an owned vehicle's scheduled service");
      if (trip.status !== "Scheduled" || trip.departureAt <= new Date()) fail(409, "TRIP_NOT_EDITABLE", "Driver assignment requires a future scheduled trip");
      if (trip.__v !== input.payload.tripVersion) fail(409, "TRIP_CHANGED", "Trip changed; refresh before requesting an assignment");
      const driver: any = await M.OwnerDriverProfile.findOne({ _id: input.payload.driverId, ownerProfileId: ctx.ownerProfileId, role: "Driver", employmentStatus: "Active" }).select("fullName").session(session).lean();
      if (!driver) fail(404, "DRIVER_NOT_FOUND", "Choose a driver from your fleet");
      const vehicle: any = await M.Car.findById(input.payload.vehicleId).select("registrationNumber registration").session(session).lean() || await M.Bus.findById(input.payload.vehicleId).select("registration").session(session).lean();
      labels.routeName = trip.routeName || "Scheduled service";
      labels.registration = vehicle?.registrationNumber || vehicle?.registration || input.payload.vehicleId;
      labels.driverName = driver.fullName;
    }
    const [row] = await M.OwnerOperationRequest.create([{ ...input, payload: { ...input.payload, ...labels }, payloadHash: fingerprint, ownerProfileId: ctx.ownerProfileId, requestedBy: ctx.userId }], { session });
    await M.Notification.create([{ operatorId: input.operatorId, title: input.kind === "CACHE_REFRESH" ? "Owner service refresh request" : "Owner driver assignment request", message: `${ctx.profile?.name || ctx.user.name} submitted a request. Open Owners → Service & Assignment Requests to review.` }], { session });
    await M.Audit.create([{ actorId: ctx.userId, operatorId: input.operatorId, action: "owner.operation.request", resource: "OwnerOperationRequest", resourceId: String(row._id), requestId, metadata: { kind: input.kind } }], { session });
    return { id: String(row._id), status: row.status };
  });
}

export async function listOperatorOwnerRequests(auth: Principal) {
  const operatorId = operatorManager(auth);
  const rows: any[] = await M.OwnerOperationRequest.find({ operatorId }).sort({ createdAt: -1 }).limit(100).lean();
  const owners: any[] = await M.OwnerProfile.find({ _id: { $in: rows.map(r => r.ownerProfileId) } }).select("name").lean();
  const names = new Map(owners.map(o => [String(o._id), o.name]));
  return rows.map(r => ({ id: String(r._id), ownerName: names.get(String(r.ownerProfileId)), kind: r.kind, payload: r.payload, status: r.status, createdAt: r.createdAt, reviewReason: r.reviewReason }));
}

export async function reviewOwnerOperation(auth: Principal, id: string, decision: "Applied" | "Rejected", reason: string, requestId?: string) {
  const operatorId = operatorManager(auth);
  return mongoose.connection.transaction(async session => {
    const row: any = await M.OwnerOperationRequest.findOneAndUpdate({ _id: id, operatorId, status: "Pending" }, { $set: { status: decision, reviewedBy: auth.userId, reviewedAt: new Date(), reviewReason: reason } }, { new: true, session });
    if (!row) fail(409, "REQUEST_UNAVAILABLE", "Request was already reviewed or belongs to another operator");
    if (decision === "Applied") {
      const connection = await M.OwnerOperatorConnection.findOneAndUpdate({ ownerProfileId: row.ownerProfileId, operatorId, status: "Connected" }, { $inc: { revision: 1 } }, { session });
      const owner = await M.OwnerProfile.findOneAndUpdate({ _id: row.ownerProfileId, status: "Active", verificationStatus: "Verified" }, { $inc: { connectionRevision: 1 } }, { session });
      if (!connection || !owner) fail(409, "CONNECTION_INACTIVE", "Owner connection is not active");
      const ctx = await buildOwnerContextByProfileId(String(row.ownerProfileId));
      if (row.kind === "CACHE_REFRESH") {
        if (!await M.Route.exists({ _id: row.payload.routeId, operatorId, status: "Active" }).session(session)) fail(409, "ROUTE_UNAVAILABLE", "Route is no longer active");
        const from = row.payload.from; const to = addDaysIst(from, row.payload.days - 1);
        const trips: any[] = await M.Trip.find({ $and: [ownerTripMatch(ctx), { operatorId, routeId: row.payload.routeId, journeyDate: { $gte: from, $lte: to }, status: { $ne: "Cancelled" } }] }).session(session).lean();
        const days = Array.from({ length: row.payload.days }, (_, i) => { const date = addDaysIst(from, i); return { date, services: trips.filter(t => t.journeyDate === date).length }; });
        await M.OwnerServiceCache.findOneAndUpdate({ ownerProfileId: row.ownerProfileId, operatorId, routeId: row.payload.routeId }, { $set: { from, to, days, refreshedAt: new Date(), refreshedBy: auth.userId, requestId: row._id } }, { upsert: true, new: true, session });
      } else {
        const trip: any = await M.Trip.findOne({ _id: row.payload.tripId, operatorId, status: "Scheduled", __v: row.payload.tripVersion }).session(session).lean();
        if (!trip || trip.departureAt <= new Date() || String(trip.carId || trip.busId) !== row.payload.vehicleId) fail(409, "TRIP_CHANGED", "Trip changed or departed. Request a fresh driver assignment.");
        const vehicleModel = trip.carId ? M.Car : M.Bus;
        const vehicle: any = await vehicleModel.findOneAndUpdate({ _id: row.payload.vehicleId, ownerProfileId: row.ownerProfileId, operatorId }, { $inc: { schedulingRevision: 1 } }, { session, new: true });
        if (!vehicle || vehicle.status !== "Active") fail(409, "VEHICLE_UNAVAILABLE", "Vehicle is not active for this owner and operator");
        await assertOwnerVehicleScheduling(vehicle, operatorId, session, { departureAt: trip.departureAt, arrivalAt: trip.arrivalAt || new Date(+trip.departureAt + 4 * 3600000) });
        const driver: any = await M.OwnerDriverProfile.findOneAndUpdate({ _id: row.payload.driverId, ownerProfileId: row.ownerProfileId, role: "Driver", employmentStatus: "Active", verificationStatus: "Verified", availabilityStatus: { $nin: ["Inactive", "On Leave"] } }, { $inc: { assignmentRevision: 1 } }, { session, new: true });
        if (!driver || !driver.licenceNumber || !driver.licenceExpiryDate || driver.licenceExpiryDate < trip.journeyDate) fail(409, "DRIVER_UNAVAILABLE", "Driver must be verified with a valid licence for this journey");
        if (await M.EmergencyReservation.exists({ activeDriverId: driver._id }).session(session)) fail(409, "DRIVER_RESERVED", "Driver is reserved for an emergency");
        const duties: any[] = await M.OwnerDriverAssignment.find({ ownerProfileId: row.ownerProfileId, status: { $in: ["Scheduled", "Active"] }, startDate: { $lte: trip.journeyDate }, $or: [{ endDate: null }, { endDate: { $gte: trip.journeyDate } }] }).session(session).lean();
        if (duties.some(d => String(d.driverId) === String(driver._id) && String(d.vehicleId) !== row.payload.vehicleId || String(d.vehicleId) === row.payload.vehicleId && String(d.driverId) !== String(driver._id))) fail(409, "DUTY_CONFLICT", "Resolve the existing driver/vehicle duty before applying this assignment");
        let crew: any = driver.crewMemberId ? await M.CrewMember.findOne({ _id: driver.crewMemberId, operatorId, role: "Driver" }).session(session) : null;
        if (!crew) [crew] = await M.CrewMember.create([{ operatorId, name: driver.fullName, role: "Driver", phone: driver.contactNumber, licenceNumber: driver.licenceNumber, licenceExpiry: driver.licenceExpiryDate, status: "Active" }], { session });
        else await M.CrewMember.updateOne({ _id: crew._id }, { $set: { name: driver.fullName, phone: driver.contactNumber, licenceNumber: driver.licenceNumber, licenceExpiry: driver.licenceExpiryDate, status: "Active" } }, { session });
        const otherCrew: any[] = await M.CrewMember.find({ _id: { $in: trip.crewIds || [] }, operatorId, role: { $ne: "Driver" } }).session(session).lean();
        const crewIds = [...otherCrew.map(c => String(c._id)), String(crew._id)];
        await lockTripCrew(auth, crewIds, String(trip._id), trip.departureAt, trip.arrivalAt || new Date(+trip.departureAt + 4 * 3600000), trip.journeyDate, session);
        await M.Trip.updateOne({ _id: trip._id, operatorId, __v: row.payload.tripVersion }, { $set: { crewIds, ownerDriverId: driver._id }, $inc: { __v: 1 } }, { session });
        await M.Outbox.create([{ operatorId, event: "trip.status.updated", resourceId: String(trip._id) }], { session });
        await M.OwnerDriverProfile.updateOne({ _id: driver._id }, { $set: { crewMemberId: crew._id } }, { session });
        if (!duties.some(d => String(d.driverId) === String(driver._id) && String(d.vehicleId) === row.payload.vehicleId)) await M.OwnerDriverAssignment.create([{ ownerProfileId: row.ownerProfileId, operatorId, vehicleId: vehicle._id, driverId: driver._id, tripId: trip._id, startDate: trip.journeyDate, endDate: trip.journeyDate, status: trip.journeyDate === istToday() ? "Active" : "Scheduled", createdBy: auth.userId }], { session });
      }
    }
    await M.OwnerNotification.create([{ ownerProfileId: row.ownerProfileId, operatorId, category: "assignment", title: `Operator ${decision.toLowerCase()} your request`, message: reason }], { session });
    await M.Audit.create([{ actorId: auth.userId, operatorId, action: "operator.owner.operation.review", resource: "OwnerOperationRequest", resourceId: id, requestId, metadata: { decision, reason } }], { session });
    return { id, status: decision };
  });
}
