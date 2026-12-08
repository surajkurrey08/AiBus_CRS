import nodemailer from "nodemailer";
import * as M from "../../../models/index.js";
import type { Config } from "../../../config/env.js";
import { fail } from "../../../utils/core.js";
import type { AuthorizedOwnerContext } from "../middleware/owner-context.middleware.js";
import { addDaysIst, istToday } from "./owner-shared.service.js";
import { reminderEventTypes } from "../models/owner-finance-compliance.model.js";
import { recomputeVerificationCase } from "./vehicle-doc-compliance.service.js";

function docEventType(documentType: string): (typeof reminderEventTypes)[number] {
  if (documentType === "Pollution Under Control Certificate (PUC)") return "PUC Expiry";
  if (documentType === "Fitness Certificate") return "Fitness Certificate Expiry";
  if (documentType === "Road Tax Receipt") return "Road Tax Due";
  if (documentType.includes("Permit")) return "Permit Expiry";
  if (documentType === "Vehicle Insurance") return "Insurance Expiry";
  return "Permit Expiry";
}

function daysBetweenIst(fromDate: string, toDate: string): number {
  const a = Date.parse(`${fromDate}T00:00:00Z`);
  const b = Date.parse(`${toDate}T00:00:00Z`);
  return Math.round((b - a) / 86_400_000);
}

export async function getReminderSettingsAndLogs(ctx: AuthorizedOwnerContext) {
  if (!ctx.ownerProfileId) {
    return {
      config: {
        leadDays: [30, 15, 7, 3, 1, 0],
        channels: { inApp: true, email: true, sms: false, whatsapp: false },
        timezone: "Asia/Kolkata",
        enabledEvents: [...reminderEventTypes],
        active: true,
      },
      logs: [],
    };
  }
  const [cfg, logs] = await Promise.all([
    M.OwnerReminderConfig.findOneAndUpdate(
      { ownerProfileId: ctx.ownerProfileId },
      { $setOnInsert: { ownerProfileId: ctx.ownerProfileId } },
      { upsert: true, new: true },
    ).lean(),
    M.OwnerReminderLog.find({ ownerProfileId: ctx.ownerProfileId })
      .sort({ createdAt: -1 })
      .limit(100)
      .lean(),
  ]);
  return {
    config: cfg,
    logs: (logs as any[]).map((l) => ({ ...l, id: String(l._id) })),
  };
}

export async function updateReminderSettings(
  ctx: AuthorizedOwnerContext,
  input: any,
) {
  if (!ctx.ownerProfileId) fail(400, "PROFILE_REQUIRED", "Owner profile required");
  const sortedDays = Array.from(new Set<number>(input.leadDays)).sort((a, b) => b - a);
  const doc = await M.OwnerReminderConfig.findOneAndUpdate(
    { ownerProfileId: ctx.ownerProfileId },
    { $set: { ...input, leadDays: sortedDays } },
    { upsert: true, new: true },
  ).lean();
  return doc;
}

async function deliverReminderChannel(
  owner: any,
  channel: "inApp" | "email" | "sms" | "whatsapp",
  title: string,
  message: string,
  category: "vehicle" | "system",
  config?: Config,
): Promise<{ status: "Delivered" | "Failed" | "Skipped"; errorMessage?: string }> {
  if (channel === "inApp") {
    await M.OwnerNotification.create({
      ownerProfileId: owner._id,
      category,
      title,
      message,
    });
    return { status: "Delivered" };
  }
  if (channel === "email") {
    if (!config?.SMTP_HOST || !owner.email) {
      return { status: "Skipped", errorMessage: "SMTP email transport is not configured" };
    }
    try {
      const transporter = nodemailer.createTransport({
        host: config.SMTP_HOST,
        port: config.SMTP_PORT || 587,
        auth:
          config.SMTP_USER && config.SMTP_PASSWORD
            ? { user: config.SMTP_USER, pass: config.SMTP_PASSWORD }
            : undefined,
      });
      await transporter.sendMail({
        from: config.MAIL_FROM || "no-reply@bookmybus.pro",
        to: owner.email,
        subject: title,
        text: message,
      });
      return { status: "Delivered" };
    } catch (err: any) {
      return {
        status: "Failed",
        errorMessage: err?.message || "SMTP delivery failed",
      };
    }
  }
  return {
    status: "Skipped",
    errorMessage: `${channel.toUpperCase()} provider integration is not configured`,
  };
}

export async function evaluateRemindersForOwner(
  owner: any,
  config?: Config,
): Promise<{ created: number; failed: number }> {
  const cfg: any = await M.OwnerReminderConfig.findOneAndUpdate(
    { ownerProfileId: owner._id },
    { $setOnInsert: { ownerProfileId: owner._id } },
    { upsert: true, new: true },
  ).lean();

  if (!cfg.active) return { created: 0, failed: 0 };

  const prefs = owner.preferences || {};
  const today = istToday();
  const leadSet = new Set<number>(cfg.leadDays || [30, 15, 7, 3, 1, 0]);
  const enabledSet = new Set<string>(cfg.enabledEvents || reminderEventTypes);

  const [docs, policies, drivers, schedules, tyres, batteries, challans, inspections] =
    await Promise.all([
      M.OwnerVehicleDocument.find({ ownerProfileId: owner._id, expiryDate: { $ne: null } }).lean(),
      M.VehicleInsurancePolicy.find({ ownerProfileId: owner._id, status: { $ne: "Superseded" } }).lean(),
      M.OwnerDriverProfile.find({ ownerProfileId: owner._id }).lean(),
      M.VehicleMaintenanceSchedule.find({ ownerProfileId: owner._id, active: true }).lean(),
      M.VehicleTyreRecord.find({ ownerProfileId: owner._id }).lean(),
      M.VehicleBatteryRecord.find({ ownerProfileId: owner._id, warrantyExpiryDate: { $ne: null } }).lean(),
      M.VehicleChallan.find({ ownerProfileId: owner._id, paymentStatus: "Unpaid", dueDate: { $ne: null } }).lean(),
      M.VehicleSafetyInspection.find({ ownerProfileId: owner._id, dispatchBlocked: true }).lean(),
    ]);

  interface Candidate {
    eventType: (typeof reminderEventTypes)[number];
    entityType: string;
    entityId: string;
    vehicleId: any;
    dueDate: string;
    offsetDays: number;
    title: string;
    message: string;
  }

  const candidates: Candidate[] = [];
  const maybeAddDate = (
    eventType: (typeof reminderEventTypes)[number],
    entityType: string,
    entityId: string,
    vehicleId: any,
    dueDate: string | null | undefined,
    label: string,
  ) => {
    if (!dueDate || !enabledSet.has(eventType)) return;
    const diff = daysBetweenIst(today, dueDate);
    if (!leadSet.has(diff)) return;
    candidates.push({
      eventType,
      entityType,
      entityId,
      vehicleId,
      dueDate,
      offsetDays: diff,
      title:
        diff === 0
          ? `${eventType} due today`
          : `${eventType} in ${diff} day${diff === 1 ? "" : "s"}`,
      message: `${label} is due on ${dueDate} (${diff === 0 ? "today" : `${diff} days remaining`}).`,
    });
  };

  for (const d of docs as any[]) {
    maybeAddDate(
      docEventType(d.documentType),
      "OwnerVehicleDocument",
      String(d._id),
      d.vehicleId,
      d.expiryDate,
      `${d.documentType}${d.documentNumber ? ` (${d.documentNumber})` : ""}`,
    );
  }
  for (const p of policies as any[]) {
    maybeAddDate(
      "Insurance Expiry",
      "VehicleInsurancePolicy",
      String(p._id),
      p.vehicleId,
      p.expiryDate,
      `Insurance policy ${p.policyNumber} (${p.insuranceCompany})`,
    );
  }
  for (const drv of drivers as any[]) {
    maybeAddDate(
      "Driving Licence Expiry",
      "OwnerDriverProfile",
      String(drv._id),
      drv.assignedVehicleId,
      drv.licenceExpiryDate,
      `Driver licence for ${drv.fullName}`,
    );
    maybeAddDate(
      "Driver Badge Expiry",
      "OwnerDriverProfile",
      `${drv._id}:badge`,
      drv.assignedVehicleId,
      drv.badgeExpiryDate,
      `Driver badge for ${drv.fullName}`,
    );
  }
  for (const sch of schedules as any[]) {
    maybeAddDate(
      "Upcoming Vehicle Service",
      "VehicleMaintenanceSchedule",
      String(sch._id),
      sch.vehicleId,
      sch.nextDueDate,
      `Scheduled service: ${sch.title}`,
    );
  }
  for (const t of tyres as any[]) {
    if (t.lastInspectionDate) {
      const nextTyreCheck = addDaysIst(t.lastInspectionDate, 90);
      maybeAddDate(
        "Tyre Inspection Due",
        "VehicleTyreRecord",
        String(t._id),
        t.vehicleId,
        nextTyreCheck,
        `Tyre inspection (${t.brand} ${t.installationPosition})`,
      );
    }
  }
  for (const b of batteries as any[]) {
    maybeAddDate(
      "Battery Warranty Expiry",
      "VehicleBatteryRecord",
      String(b._id),
      b.vehicleId,
      b.warrantyExpiryDate,
      `Battery warranty (${b.brand} ${b.serialNumber})`,
    );
  }
  for (const c of challans as any[]) {
    maybeAddDate(
      "Challan Payment Due",
      "VehicleChallan",
      String(c._id),
      c.vehicleId,
      c.dueDate,
      `Unpaid challan ${c.challanNumber}`,
    );
  }
  for (const ins of inspections as any[]) {
    if (enabledSet.has("Pending Safety Issues")) {
      candidates.push({
        eventType: "Pending Safety Issues",
        entityType: "VehicleSafetyInspection",
        entityId: String(ins._id),
        vehicleId: ins.vehicleId,
        dueDate: today,
        offsetDays: 0,
        title: "Unresolved critical safety inspection issue",
        message: `Vehicle safety inspection (${ins.inspectionDateIst}) flagged dispatch restriction: ${ins.defectsIdentified || "Action needed"}.`,
      });
    }
  }

  const activeChannels: ("inApp" | "email" | "sms" | "whatsapp")[] = [];
  if (cfg.channels?.inApp) activeChannels.push("inApp");
  if (cfg.channels?.email && prefs.emailNotifications !== false) activeChannels.push("email");
  if (cfg.channels?.sms) activeChannels.push("sms");
  if (cfg.channels?.whatsapp) activeChannels.push("whatsapp");

  let created = 0;
  let failed = 0;

  for (const c of candidates) {
    for (const ch of activeChannels) {
      const dedupeKey = `${owner._id}:${c.entityType}:${c.entityId}:${c.dueDate}:${c.offsetDays}:${ch}`;
      const exists = await M.OwnerReminderLog.exists({ dedupeKey });
      if (exists) continue;

      const delivery = await deliverReminderChannel(
        owner,
        ch,
        c.title,
        c.message,
        "vehicle",
        config,
      );
      if (delivery.status === "Failed") failed += 1;
      else created += 1;

      await M.OwnerReminderLog.create({
        ownerProfileId: owner._id,
        eventType: c.eventType,
        entityType: c.entityType,
        entityId: c.entityId,
        vehicleId: c.vehicleId || null,
        dueDate: c.dueDate,
        offsetDays: c.offsetDays,
        channel: ch,
        dedupeKey,
        deliveryStatus: delivery.status,
        attemptCount: 1,
        errorMessage: delivery.errorMessage,
        deliveredAt: delivery.status === "Delivered" ? new Date() : null,
        nextRetryAt:
          delivery.status === "Failed" ? new Date(Date.now() + 15 * 60_000) : null,
      });
    }
  }

  return { created, failed };
}

export async function runOwnerComplianceRemindersSweep(config?: Config) {
  await createAdminExpiryReminders();
  const owners: any[] = await M.OwnerProfile.find({
    status: "Active",
    verificationStatus: "Verified",
  }).lean();

  let totalCreated = 0;
  let totalFailed = 0;

  for (const owner of owners) {
    const res = await evaluateRemindersForOwner(owner, config);
    totalCreated += res.created;
    totalFailed += res.failed;
  }

  // Retry previously failed email deliveries that are due
  const dueRetries: any[] = await M.OwnerReminderLog.find({
    deliveryStatus: "Failed",
    attemptCount: { $lt: 3 },
    nextRetryAt: { $lte: new Date() },
  })
    .limit(20)
    .lean();

  for (const r of dueRetries) {
    const owner: any = await M.OwnerProfile.findById(r.ownerProfileId).lean();
    if (!owner) continue;
    const retry = await deliverReminderChannel(
      owner,
      r.channel,
      r.eventType,
      `${r.eventType} reminder (${r.dueDate})`,
      "vehicle",
      config,
    );
    await M.OwnerReminderLog.updateOne(
      { _id: r._id },
      {
        $inc: { attemptCount: 1 },
        $set: {
          deliveryStatus: retry.status,
          errorMessage: retry.errorMessage,
          deliveredAt: retry.status === "Delivered" ? new Date() : null,
          nextRetryAt:
            retry.status === "Failed" ? new Date(Date.now() + 30 * 60_000) : null,
        },
      },
    );
  }

  // Sync verification cases where documents recently expired and flag future scheduled trips for review
  const today = istToday();
  const expiredCaseVehicles = await M.OwnerVehicleDocument.distinct("vehicleId", {
    requiredForVehicle: true,
    expiryDate: { $lt: today, $ne: null },
  });
  for (const vId of expiredCaseVehicles as any[]) {
    const updatedCase: any = await recomputeVerificationCase(vId, undefined, {
      notifyOnStatusChange: true,
    });
    if (updatedCase && updatedCase.overallStatus === "Documents Expired") {
      const impactedTrips: any[] = await M.Trip.find({
        $or: [{ carId: vId }, { busId: vId }],
        status: "Scheduled",
        departureAt: { $gt: new Date() },
      })
        .select("_id operatorId tripNumber journeyDate")
        .lean();
      for (const trip of impactedTrips) {
        const key = `doc-expired:${vId}:${trip._id}`;
        const now = new Date();
        const opRes = await M.OperationalIssue.updateOne(
          { operatorId: trip.operatorId, key },
          {
            $set: { lastSeenAt: now },
            $setOnInsert: {
              operatorId: trip.operatorId,
              key,
              code: "VEHICLE_DOCUMENTS_EXPIRED",
              resourceId: String(trip._id),
              tripId: trip._id,
              category: "Inventory",
              status: "Open",
              firstSeenAt: now,
            },
          },
          { upsert: true },
        );
        if (opRes.upsertedCount) {
          await M.Notification.create({
            operatorId: trip.operatorId,
            title: `Expired documents impact scheduled trip ${trip.tripNumber || trip.journeyDate}`,
            message: `${updatedCase.vehicleRegistration} has expired compliance document(s). Review or reassign a compliant replacement vehicle; existing confirmed bookings remain untouched.`,
          });
        }
      }
    }
  }

  return { ownersChecked: owners.length, totalCreated, totalFailed };
}

async function createAdminExpiryReminders() {
 const today = istToday();
 const documents: any[] = await M.OwnerVehicleDocument.find({ expiryDate: { $gte: today, $lte: addDaysIst(today, 30) } }).lean();
 for (const doc of documents) {
 const days = Math.round((Date.parse(doc.expiryDate) - Date.parse(today)) / 86400000);
 if (![30,15,7,3,1,0].includes(days)) continue;
 const [owner,car,bus]: any[] = await Promise.all([M.OwnerProfile.findById(doc.ownerProfileId).select("name status").lean(),M.Car.findById(doc.vehicleId).select("registrationNumber").lean(),M.Bus.findById(doc.vehicleId).select("registration").lean()]);
 if (!owner || owner.status !== "Active") continue;
 await M.AdminDocumentExpiryReminder.updateOne({key:`${doc._id}:${doc.expiryDate}:${days}`},{$setOnInsert:{ownerProfileId:doc.ownerProfileId,vehicleId:doc.vehicleId,documentId:doc._id,ownerName:owner.name,registration:car?.registrationNumber || bus?.registration || "",documentType:doc.documentType,expiryDate:doc.expiryDate,daysRemaining:days}},{upsert:true});
 }
}
