import { randomUUID } from "node:crypto";
import nodemailer from "nodemailer";
import * as M from "../../../models/index.js";
import type { Config } from "../../../config/env.js";
import { requireEmergencyIntegrityIndexes } from "./owner-emergency-integrity.service.js";

export async function queueEmergencyNotification(
  inc: any,
  eventKey: string,
  title: string,
  message: string,
  channels?: any,
  admin = false,
) {
  const settings: any = await M.EmergencyEscalationConfig.findOne({
    ownerProfileId: inc.ownerProfileId,
  }).lean();
  const prefs = channels ||
    settings?.channels || {
      inApp: true,
      email: true,
      sms: false,
      whatsapp: false,
      push: false,
    };
  const recipients = [
    "owner",
    ...(inc.operatorId ? ["operator"] : []),
    ...(admin ? ["admin"] : []),
  ];
  for (const recipientRole of recipients) {
    for (const channel of ["inApp", "email", "sms", "whatsapp", "push"]) {
      await M.EmergencyNotificationDelivery.updateOne(
        { eventKey, channel, recipientRole },
        {
          $setOnInsert: {
            ownerProfileId: inc.ownerProfileId,
            incidentId: inc._id,
            operatorId: inc.operatorId || undefined,
            title,
            message,
            maxAttempts: settings?.notificationMaxAttempts || 5,
            retryBaseMs: settings?.notificationRetryBaseMs || 30000,
            status: prefs[channel] ? "Queued" : "Skipped",
            failureReason: prefs[channel]
              ? undefined
              : "Channel disabled by policy",
          },
        },
        { upsert: true },
      );
    }
  }
}

export type NotificationSender = (
  delivery: any,
  config: Config,
) => Promise<{ messageId: string; delivered?: boolean }>;
const emailSender: NotificationSender = async (delivery, config) => {
  const recipient: any =
    delivery.recipientRole === "owner"
      ? await M.OwnerProfile.findById(delivery.ownerProfileId)
          .select("email status")
          .lean()
      : delivery.recipientRole === "operator"
        ? await M.Operator.findById(delivery.operatorId)
            .select("email status")
            .lean()
        : null;
  if (!recipient?.email || !["Active", "approved"].includes(recipient.status))
    throw new Error("Recipient unavailable or inactive");
  const transport = nodemailer.createTransport({
    host: config.SMTP_HOST,
    port: config.SMTP_PORT,
    auth: config.SMTP_USER
      ? { user: config.SMTP_USER, pass: config.SMTP_PASSWORD }
      : undefined,
    connectionTimeout: 10000,
    socketTimeout: 15000,
  });
  let sent;
  try {
    sent = await transport.sendMail({
      from: config.MAIL_FROM,
      to: recipient.email,
      subject: delivery.title,
      text: delivery.message,
      // Stable Message-ID aids provider-side deduplication after an uncertain SMTP response.
      messageId: `<crs-emergency-${delivery._id}@notifications.local>`,
    });
  } catch (error: any) {
    if (!error.responseCode && error.command !== "CONN")
      error.deliveryUncertain = true;
    throw error;
  }
  if (!sent.accepted?.length) throw new Error("SMTP did not accept recipient");
  return { messageId: sent.messageId };
};

export async function deliverEmergencyNotifications(
  config: Config,
  sender: NotificationSender = emailSender,
) {
  await requireEmergencyIntegrityIndexes();
  const now = new Date();
  // A crashed network sender has an uncertain external outcome: do not blindly resend.
  await M.EmergencyNotificationDelivery.updateMany(
    {
      status: "Processing",
      channel: { $ne: "inApp" },
      leaseUntil: { $lte: now },
    },
    {
      $set: {
        status: "Permanently Failed",
        failureReason:
          "Delivery outcome uncertain after worker interruption; provider reconciliation required",
      },
      $unset: { leaseToken: 1, leaseUntil: 1 },
      $push: {
        history: {
          at: now,
          status: "Permanently Failed",
          reason: "Expired sender lease",
        },
      },
    },
  );
  let processed = 0;
  for (let i = 0; i < 100; i++) {
    const token = randomUUID();
    const doc: any = await M.EmergencyNotificationDelivery.findOneAndUpdate(
      {
        $or: [
          {
            status: { $in: ["Pending", "Queued", "Retry Scheduled"] },
            nextAttemptAt: { $lte: now },
          },
          { status: "Processing", channel: "inApp", leaseUntil: { $lte: now } },
        ],
      },
      {
        $set: {
          status: "Processing",
          leaseToken: token,
          leaseUntil: new Date(Date.now() + 60000),
        },
        $inc: { attempts: 1 },
        $push: { history: { at: now, status: "Processing" } },
      },
      { new: true },
    ).lean();
    if (!doc) break;
    processed++;
    let status = "Sent",
      reason = "",
      providerMessageId: string | undefined;
    try {
      if (doc.channel === "inApp") providerMessageId = `inbox:${doc._id}`;
      else if (
        doc.channel !== "email" ||
        !config.SMTP_HOST ||
        !config.MAIL_FROM ||
        doc.recipientRole === "admin"
      ) {
        status = "Skipped";
        reason = "No configured delivery adapter or recipient for this channel";
      } else {
        const response = await sender(doc, config);
        providerMessageId = response.messageId;
        status = response.delivered ? "Delivered" : "Sent";
      }
    } catch (error: any) {
      status =
        error.deliveryUncertain || doc.attempts >= doc.maxAttempts
          ? "Permanently Failed"
          : "Retry Scheduled";
      reason = error.deliveryUncertain
        ? "Delivery outcome uncertain; reconcile provider before retry"
        : String(error.message || "Provider failed").slice(0, 200);
    }
    await M.EmergencyNotificationDelivery.updateOne(
      { _id: doc._id, leaseToken: token, status: "Processing" },
      {
        $set: {
          status,
          failureReason: reason,
          providerMessageId,
          ...(status === "Sent" || status === "Delivered"
            ? { sentAt: new Date() }
            : {}),
          ...(status === "Delivered" ? { deliveredAt: new Date() } : {}),
          nextAttemptAt: new Date(
            Date.now() + doc.retryBaseMs * 2 ** Math.min(doc.attempts - 1, 8),
          ),
        },
        $unset: { leaseToken: 1, leaseUntil: 1 },
        $push: { history: { $each: [...(["Retry Scheduled", "Permanently Failed"].includes(status) ? [{ at: new Date(), status: "Failed", reason }] : []), { at: new Date(), status, reason }] } },
      },
    );
  }
  return { processed };
}
