import mongoose from "mongoose";
import type { Server } from "socket.io";
import { provider, safeProviderRead } from "../integrations/providers.js";
import { Booking, Hold, Outbox, Trip } from "../models/index.js";
import { logger } from "../utils/core.js";
export async function reconcileExpiredHolds() {
  const now = new Date();
  const [trips, holds] = await Promise.all([
    Trip.find({
      inventoryOwner: "internal",
      seats: { $elemMatch: { state: "held", holdUntil: { $lte: now } } },
    })
      .select("_id operatorId")
      .limit(100)
      .lean(),
    // Reassignment may remove every expired seat from a trip. The expired hold
    // and its pending booking must still be processed in that case.
    Hold.find({
      expiresAt: { $lte: now },
      status: { $in: ["held", "consumed"] },
    })
      .select("tripId operatorId")
      .sort({ expiresAt: 1, _id: 1 })
      .limit(100)
      .lean(),
  ]);
  const candidates = new Map<string, { _id: unknown; operatorId: unknown }>(
    trips.map((trip) => [
      String(trip._id),
      { _id: trip._id, operatorId: trip.operatorId },
    ]),
  );
  for (const hold of holds)
    candidates.set(String(hold.tripId), {
      _id: hold.tripId,
      operatorId: hold.operatorId,
    });
  for (const trip of candidates.values())
    await mongoose.connection.transaction(async (session) => {
      const filter = {
        _id: trip._id,
        operatorId: trip.operatorId,
        inventoryOwner: "internal",
      };
      const expired = await Hold.find({
        operatorId: trip.operatorId,
        tripId: trip._id,
        expiresAt: { $lte: now },
        status: { $in: ["held", "consumed"] },
      })
        .session(session)
        .lean();
      for (const hold of expired) {
        await Booking.updateMany(
          {
            operatorId: trip.operatorId,
            tripId: trip._id,
            holdId: hold.holdId,
            status: "Pending payment",
            paymentStatus: "Pending",
          },
          { $set: { status: "Failed", paymentStatus: "Failed" } },
          { session },
        );
        await Hold.updateOne(
          { _id: hold._id, operatorId: trip.operatorId },
          { $set: { status: "expired" } },
          { session },
        );
      }
      await Trip.updateOne(
        filter,
        {
          $set: { "seats.$[seat].state": "available" },
          $unset: {
            "seats.$[seat].holdId": 1,
            "seats.$[seat].holdUserId": 1,
            "seats.$[seat].holdUntil": 1,
            "seats.$[seat].bookingId": 1,
          },
        },
        {
          session,
          arrayFilters: [
            { "seat.state": "held", "seat.holdUntil": { $lte: now } },
          ],
        },
      );
      await Outbox.create(
        [
          {
            operatorId: trip.operatorId,
            event: "seat.availability.changed",
            resourceId: String(trip._id),
          },
        ],
        { session },
      );
    });
  return candidates.size;
}
export async function reconcileExternalBookings() {
  if (!provider.capabilities.has("status"))
    return { available: false, checked: 0 };
  const rows = await Booking.find({
    providerId: provider.id,
    status: { $in: ["Pending payment", "Reconciliation required"] },
  })
    .limit(50)
    .lean();
  for (const row of rows) {
    try {
      const result = await safeProviderRead((signal) =>
        provider.getBookingStatus(String(row.externalId), signal),
      );
      /* No generic confirmation: provider-specific implementation must atomically validate payment and inventory. */ if (
        result.status === "confirmed"
      )
        logger.warn(
          { bookingId: String(row._id) },
          "Provider confirmation requires adapter-specific reconciliation",
        );
    } catch {
      logger.warn(
        { bookingId: String(row._id) },
        "Provider status reconciliation failed",
      );
    }
  }
  return { available: true, checked: rows.length };
}
export async function publishOutbox(io: Server) {
  const rows = await Outbox.find({ deliveredAt: null })
    .sort({ createdAt: 1 })
    .limit(100)
    .lean();
  for (const row of rows) {
    if (row.event === "operator.status.updated")
      io.in(`operator:${row.operatorId}`).disconnectSockets(true);
    else
      io.to(`operator:${row.operatorId}`).emit(String(row.event), {
        eventId: String(row._id),
        resourceId: row.resourceId,
      });
    if (/^booking\.(created|confirmed|updated|cancelled)$|^seat\.availability\.changed$/.test(String(row.event)) &&
        mongoose.isValidObjectId(row.resourceId)) {
      const bookingEvent = String(row.event).startsWith("booking.");
      const scope = { operatorId: row.operatorId };
      const booking = bookingEvent
        ? await Booking.findOne({ ...scope, _id: row.resourceId }).select("tripId agentId").lean()
        : null;
      const tripId = bookingEvent ? booking?.tripId : row.resourceId;
      if (tripId) {
        const trip = await Trip.findOne({ ...scope, _id: tripId }).select("fleetOwnerId").lean();
        if (trip?.fleetOwnerId)
          io.to(`owner:${row.operatorId}:${trip.fleetOwnerId}`).emit("booking.data.changed");
      }
      if (bookingEvent) io.to("platform:bookings").emit("booking.data.changed");
      if (booking?.agentId)
        io.to(`agent:${row.operatorId}:${booking.agentId}`).emit("booking.data.changed");
    }
    await Outbox.updateOne(
      { _id: row._id, operatorId: row.operatorId, deliveredAt: null },
      { $set: { deliveredAt: new Date() } },
    );
  }
  return rows.length;
}
