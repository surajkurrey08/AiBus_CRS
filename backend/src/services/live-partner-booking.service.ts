import { createHash } from "node:crypto";
import { z } from "zod";
import { ApiPartner } from "../models/public-api.model.js";
import { Booking } from "../models/index.js";
import { fail, type Principal } from "../utils/core.js";
import { applyVerifiedPayment, createBooking, passengerInput } from "./inventory.service.js";
import { contactInput } from "./pricing.service.js";

export const liveBookingInput = z.object({
  tripId: z.string().regex(/^[a-f0-9]{24}$/i),
  holdId: z.string().min(1).max(128),
  quoteId: z.string().regex(/^[a-f0-9]{24}$/i),
  checkoutReference: z.string().trim().min(1).max(128),
  passengers: z.array(passengerInput).min(1).max(6),
  contact: contactInput.optional(),
}).strict();

/** Confirmation for an authenticated partner. Authority for funding is the CRS credit line. */
export async function confirmLivePartnerBooking(
  auth: Principal,
  credentialHash: string,
  input: z.infer<typeof liveBookingInput>,
) {
  const operatorId = auth.operatorId;
  if (!operatorId) return fail(403, "OPERATOR_REQUIRED", "An allowed operator is required");
  const key = createHash("sha256")
    .update(JSON.stringify(["live-postpaid", auth.userId, input.checkoutReference]))
    .digest("hex");
  const { checkoutReference: _checkoutReference, ...bookingInput } = input;
  return createBooking(auth, bookingInput, key, "external", async (booking, session) => {
    const amount = booking.totalPaise;
    if (!Number.isSafeInteger(amount) || amount <= 0)
      fail(409, "INVALID_POSTPAID_TOTAL", "A positive CRS booking total is required");

    // Updating the partner row serializes credit consumption across its operators.
    const reserved = await ApiPartner.updateOne(
      {
        _id: auth.userId,
        status: "Active",
        onboardingStatus: "Approved",
        "productionAccess.status": "Enabled",
        "productionAccess.credentialHash": credentialHash,
        "productionAccess.operatorIds": operatorId,
        "productionAccess.postpaidBookingEnabled": true,
        $expr: {
          $lte: [
            { $add: [{ $ifNull: ["$productionAccess.postpaidOutstandingPaise", 0] }, amount] },
            "$productionAccess.postpaidCreditLimitPaise",
          ],
        },
      },
      { $inc: { "productionAccess.postpaidOutstandingPaise": amount } },
      { session },
    );
    if (!reserved.matchedCount)
      fail(409, "POSTPAID_BOOKING_UNAVAILABLE", "Check production booking permission, operator access and available credit.");

    await applyVerifiedPayment(
      {
        verified: true,
        providerId: "partner-postpaid",
        eventId: key,
        externalId: key,
        operatorId,
        bookingId: booking.id,
        amountPaise: amount,
        currency: "INR",
        status: "captured",
      },
      0,
      {
        session,
        debitAccount: { ownerType: "ApiPartner", ownerId: auth.userId, code: "partner-credit-receivable" },
      },
    );
    await Booking.updateOne(
      { _id: booking.id, operatorId, userId: auth.userId },
      { $set: { fundingMethod: "partner_postpaid" } },
      { session, runValidators: true },
    );
  });
}
