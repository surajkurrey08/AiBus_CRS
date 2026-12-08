import * as M from "../../../models/index.js";
import { fail } from "../../../utils/core.js";
export async function requireEmergencyIntegrityIndexes() {
  const requirements = [
    [M.EmergencyOperation, ["ownerProfileId", "kind", "key"]],
    [M.EmergencyReservation, ["activeVehicleId"]],
    [M.EmergencyReservation, ["activeDriverId"]],
    [M.EmergencyPassengerAllocation, ["incidentId", "passengerKey"]],
    [M.EmergencyPassengerAllocation, ["reservationId", "activeSeatKey"]],
    [M.EmergencyNotificationDelivery, ["eventKey", "channel", "recipientRole"]],
    [M.AccidentSafetyClearance, ["incidentId"]],
    [M.EmergencyEscalationEvent, ["incidentId", "reason"]],
  ] as const;
  for (const [model, keys] of requirements) {
    const indexes = await model.collection.indexes().catch(() => []);
    const partialField = keys.find((key) => ["activeVehicleId", "activeDriverId", "activeSeatKey"].includes(key));
    if (
      !indexes.some(
        (index: any) =>
          index.unique &&
          !index.sparse &&
          Object.keys(index.key).length === keys.length &&
          keys.every((key) => index.key[key] === 1) &&
          (partialField ? Object.keys(index.partialFilterExpression || {}).length === 1 && index.partialFilterExpression?.[partialField]?.$type === (partialField === "activeSeatKey" ? "string" : "objectId") : !index.partialFilterExpression),
      )
    )
      return fail(
        503,
        "EMERGENCY_INDEX_REQUIRED",
        "Provision emergency integrity indexes before enabling Phase 3 workflows",
      );
  }
}
