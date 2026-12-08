import * as M from "../../../models/index.js";
import { atomicEmergency } from "./owner-workflow.service.js";
import { queueEmergencyNotification } from "./owner-notification-outbox.service.js";
export async function reliableEscalationSweep(ownerProfileId?: string) {
  const configs: any[] = await M.EmergencyEscalationConfig.find({
    active: true,
    ...(ownerProfileId ? { ownerProfileId } : {}),
  }).lean();
  let escalatedCount = 0;
  for (const cfg of configs) {
    const incidents: any[] = await M.EmergencyIncident.find({
      ownerProfileId: cfg.ownerProfileId,
      status: { $nin: ["Resolved", "Closed", "Cancelled"] },
      severity: { $in: cfg.severities || ["High", "Critical"] },
    }).lean();
    for (const inc of incidents) {
      const reasons: string[] = [];
      const age = (Date.now() - new Date(inc.reportedAt).getTime()) / 60000;
      if (inc.status === "Reported" && age >= cfg.acknowledgeWithinMinutes)
        reasons.push("Unacknowledged");
      if (
        cfg.unresolvedCriticalMinutes &&
        inc.severity === "Critical" &&
        age >= cfg.unresolvedCriticalMinutes
      )
        reasons.push("Unresolved critical incident");
      if (cfg.assistanceTimeoutMinutes) {
        const cutoff = new Date(
          Date.now() - cfg.assistanceTimeoutMinutes * 60000,
        );
        if (
          (await M.MechanicAssistance.exists({
            incidentId: inc._id,
            confirmedByProvider: false,
            status: { $nin: ["Cancelled", "Declined", "Completed"] },
            assignedAt: { $lte: cutoff },
          })) ||
          (await M.TowingRequest.exists({
            incidentId: inc._id,
            confirmedByProvider: false,
            status: { $nin: ["Cancelled", "Completed"] },
            assignedAt: { $lte: cutoff },
          }))
        )
          reasons.push("Assistance confirmation timeout");
      }
      if (
        cfg.replacementDelayMinutes &&
        (await M.ReplacementVehicleRequest.exists({
          incidentId: inc._id,
          transferStatus: { $in: ["Requested", "Reserved"] },
          createdAt: {
            $lte: new Date(Date.now() - cfg.replacementDelayMinutes * 60000),
          },
        }))
      )
        reasons.push("Replacement delayed");
      for (const reason of reasons) {
        try {
          await atomicEmergency(async () => {
            const inserted = await M.EmergencyEscalationEvent.updateOne(
              { incidentId: inc._id, reason },
              { $setOnInsert: { ownerProfileId: inc.ownerProfileId } },
              { upsert: true },
            );
            if (!inserted.upsertedCount) return;
            await M.EmergencyIncident.updateOne(
              { _id: inc._id },
              { $set: { escalatedAt: new Date() } },
            );
            await M.EmergencyActivityLog.create({
              ownerProfileId: inc.ownerProfileId,
              incidentId: inc._id,
              actorRole: "system",
              actorId: "escalation-job",
              action: "incident.escalated",
              notes: reason,
            });
            // Compatibility inbox record is persisted in the same transaction.
            if (cfg.channels?.inApp)
              await M.OwnerNotification.create({
                ownerProfileId: inc.ownerProfileId,
                operatorId: inc.operatorId || undefined,
                category: "vehicle",
                title: `ESCALATED: ${inc.sosReference}`,
                message: reason,
              });
            await queueEmergencyNotification(
              inc,
              `escalation:${inc._id}:${reason}`,
              `SOS escalation: ${inc.sosReference}`,
              reason,
              cfg.channels,
              cfg.escalateToAdmin,
            );
            escalatedCount++;
          });
        } catch (error: any) {
          if (error.code !== 11000) throw error;
        }
      }
    }
  }
  return { escalatedCount };
}
