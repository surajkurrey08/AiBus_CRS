import mongoose from "mongoose";
import { createHash } from "node:crypto";
import * as M from "../models/index.js";
import { ApiPartner } from "../models/public-api.model.js";
import { fail, type Principal } from "../utils/core.js";
import { paise, postJournalInTransaction } from "./ledger.service.js";
import { platformAudit, verifyPlatformAction } from "./platform-admin.service.js";
import { platformPermit } from "./platform-read.service.js";

export async function recordPartnerSettlementReceipt(
  auth: Principal,
  partnerId: string,
  input: { bookingId: string; amountPaise: number; bankReference: string; password: string; reason: string },
) {
  platformPermit(auth, "platform:partners:write");
  await verifyPlatformAction(auth, input.password);
  const amount = paise(input.amountPaise);
  if (!amount) return fail(400, "INVALID_MONEY", "Receipt amount must be positive.");
  const reference = createHash("sha256").update(JSON.stringify([partnerId, input.bankReference])).digest("hex");
  const idempotencyKey = "partner-receipt:" + reference;

  return mongoose.connection.transaction(async (session) => {
    const booking = await M.Booking.findOne({
      _id: input.bookingId, userId: partnerId, source: "external", fundingMethod: "partner_postpaid",
    }).select("operatorId").session(session).lean();
    if (!booking) return fail(404, "BOOKING_NOT_FOUND", "Postpaid booking not found for this partner.");
    const operatorId = String(booking.operatorId);
    const receivable = { ownerType: "ApiPartner" as const, ownerId: partnerId, code: "partner-credit-receivable" };
    const prior = await M.JournalEntry.findOne({ kind: "Settlement receipt", sourceEventId: reference }).session(session).lean();
    if (prior && (String(prior.operatorId) !== operatorId || String(prior.bookingId) !== input.bookingId))
      return fail(409, "RECEIPT_REFERENCE_USED", "This bank reference is already allocated to another booking.");
    if (!prior) {
      const account = await M.LedgerAccount.findOne({ operatorId, ...receivable, currency: "INR" }).session(session).lean();
      if (!account) return fail(409, "PARTNER_RECEIVABLE_MISSING", "This booking has no posted partner receivable.");
      const journals = await M.JournalEntry.find({ operatorId, bookingId: booking._id, "lines.accountId": account._id })
        .select("lines").session(session)
        .lean<{ lines: { accountId: mongoose.Types.ObjectId; debitPaise: number; creditPaise: number }[] }[]>();
      let due = 0n;
      for (const journal of journals)
        for (const line of journal.lines)
          if (String(line.accountId) === String(account._id))
            due += paise(line.debitPaise) - paise(line.creditPaise);
      if (amount > due) return fail(409, "RECEIPT_EXCEEDS_BOOKING_BALANCE", "Receipt exceeds this booking's outstanding balance.");
      const updated = await ApiPartner.updateOne({
        _id: partnerId,
        "productionAccess.postpaidOutstandingPaise": { $gte: input.amountPaise },
      }, { $inc: { "productionAccess.postpaidOutstandingPaise": -input.amountPaise } }, { session });
      if (!updated.matchedCount)
        return fail(409, "PARTNER_BALANCE_CONFLICT", "Partner outstanding balance cannot absorb this receipt.");
    }
    const journal = await postJournalInTransaction({
      operatorId, idempotencyKey, kind: "Settlement receipt", currency: "INR",
      bookingId: input.bookingId, sourceEventId: reference, reason: input.reason, actorId: auth.userId,
      lines: [
        { account: { ownerType: "Platform", ownerId: "aibus", code: "partner-bank-clearing" }, debitPaise: input.amountPaise, creditPaise: 0 },
        { account: receivable, debitPaise: 0, creditPaise: input.amountPaise },
      ],
    }, session);
    if (!prior)
      await platformAudit(auth, "partner.settlement_receipt.record", String(journal._id), input.reason, session, operatorId, {
        partnerId, bookingId: input.bookingId, bankReference: input.bankReference, amountPaise: input.amountPaise,
      });
    return { journalId: String(journal._id), bookingId: input.bookingId, amountPaise: input.amountPaise };
  });
}
