import { randomBytes } from "node:crypto";
import * as M from "../models/index.js";
import * as P from "../models/public-api.model.js";
import { fail, type Principal } from "../utils/core.js";
import {
  platformAudit,
  verifyPlatformAction,
} from "./platform-admin.service.js";
import { platformPermit } from "./platform-read.service.js";
import { hashToken } from "./auth.service.js";

export async function configurePartnerProductionAccess(
  auth: Principal,
  partnerId: string,
  input: {
    status: "Disabled" | "Enabled" | "Suspended";
    operatorIds: string[];
    allowedIps: string[];
    postpaidCreditLimitPaise?: number;
    postpaidBookingEnabled?: boolean;
    postpaidCancellationEnabled?: boolean;
    password: string;
    reason: string;
  },
) {
  platformPermit(auth, "platform:partners:write");
  await verifyPlatformAction(auth, input.password);
  const writeSettings = Object.fromEntries(
    (["postpaidBookingEnabled", "postpaidCancellationEnabled"] as const)
      .filter((key) => input[key] !== undefined)
      .map((key) => [key, input[key]]),
  );
  const partner: any = await P.ApiPartner.findById(partnerId);
  if (!partner) fail(404, "NOT_FOUND", "Partner not found");
  if (partner.onboardingStatus !== "Approved" || partner.status !== "Active")
    fail(
      409,
      "PARTNER_NOT_APPROVED",
      "Approve the partner before changing production access",
    );
  if (input.status === "Enabled" && !input.operatorIds.length)
    fail(
      400,
      "PRODUCTION_OPERATOR_SCOPE_EMPTY",
      "Select at least one approved operator before enabling production access.",
    );

  const operators =
    input.status === "Enabled" && input.operatorIds.length
      ? await M.Operator.countDocuments({
          _id: { $in: input.operatorIds },
          status: "approved",
          salesBlocked: { $ne: true },
        })
      : 0;
  if (
    input.status === "Enabled" &&
    operators !== new Set(input.operatorIds).size
  )
    fail(
      400,
      "INVALID_OPERATOR",
      "Production access can be enabled only for unique operators that are approved and open for sales. Refresh the operator list and remove suspended or sales-blocked operators.",
    );

  // Legacy records may have a different immutable environment value. Updating
  // only these paths avoids revalidating/backfilling that unrelated field and
  // preserves an existing credential when access settings change.
  const updated: any = await P.ApiPartner.findOneAndUpdate(
    {
      _id: partner._id,
      revision: partner.revision,
      status: "Active",
      onboardingStatus: "Approved",
    },
    {
      $set: {
        ...Object.fromEntries(Object.entries(writeSettings).map(([key, value]) => ["productionAccess." + key, value])),
        "productionAccess.status": input.status,
        "productionAccess.operatorIds": [...new Set(input.operatorIds)],
        "productionAccess.allowedIps": [...new Set(input.allowedIps)],
        ...(input.postpaidCreditLimitPaise === undefined
          ? {}
          : { "productionAccess.postpaidCreditLimitPaise": input.postpaidCreditLimitPaise }),
        "productionAccess.updatedAt": new Date(),
        ...(input.status === "Enabled"
          ? {
              "productionAccess.enabledAt": new Date(),
              "productionAccess.enabledBy": auth.userId,
            }
          : {}),
      },
      ...(input.status === "Disabled"
        ? {
            $unset: {
              "productionAccess.credentialHash": 1,
              "productionAccess.credentialIssuedAt": 1,
            },
          }
        : {}),
      $inc: { revision: 1 },
    },
    { new: true, runValidators: true },
  );
  if (!updated)
    fail(
      409,
      "VERSION_CONFLICT",
      "Partner access changed. Refresh and try again",
    );
  await platformAudit(
    auth,
    "partner.production_access.update",
    String(partner._id),
    input.reason,
    undefined,
    undefined,
    {
      partnerId: String(partner._id),
      status: input.status,
      operatorCount: new Set(input.operatorIds).size,
      ipLockEnabled: input.allowedIps.length > 0,
      credentialRevoked: input.status === "Disabled",
      ...writeSettings,
      ...(input.postpaidCreditLimitPaise === undefined
        ? {}
        : { postpaidCreditLimitPaise: input.postpaidCreditLimitPaise }),
    },
  );
  return updated.productionAccess;
}

export async function issuePartnerProductionCredential(
  auth: Principal,
  partnerId: string,
  input: { password: string; reason: string },
) {
  platformPermit(auth, "platform:partners:write");
  await verifyPlatformAction(auth, input.password);
  const secret = "aicar_live_" + randomBytes(32).toString("hex");
  const partner: any = await P.ApiPartner.findById(partnerId).select(
    "+productionAccess.credentialHash",
  );
  if (!partner) fail(404, "NOT_FOUND", "Partner not found");
  if (partner.status !== "Active" || partner.onboardingStatus !== "Approved")
    fail(
      409,
      "PARTNER_NOT_APPROVED",
      "Approve and activate this API partner before issuing a production credential.",
    );
  if (partner.productionAccess?.status !== "Enabled")
    fail(
      409,
      "PRODUCTION_ACCESS_DISABLED",
      "Enable Production Access in Admin before issuing a credential.",
    );
  if (!partner.productionAccess?.operatorIds?.length)
    fail(
      409,
      "PRODUCTION_OPERATOR_SCOPE_EMPTY",
      "Select at least one approved operator in Production Access before issuing a credential.",
    );
  const updated = await P.ApiPartner.updateOne(
    {
      _id: partner._id,
      revision: partner.revision,
      status: "Active",
      onboardingStatus: "Approved",
      "productionAccess.status": "Enabled",
    },
    {
      $set: {
        "productionAccess.credentialHash": hashToken(secret),
        "productionAccess.credentialIssuedAt": new Date(),
        "productionAccess.updatedAt": new Date(),
      },
      $inc: { revision: 1 },
    },
    { runValidators: true },
  );
  if (!updated.matchedCount)
    fail(
      409,
      "VERSION_CONFLICT",
      "Partner access changed. Refresh and try again",
    );
  await platformAudit(
    auth,
    "partner.production_credential.rotate",
    String(partner._id),
    input.reason,
    undefined,
    undefined,
    { partnerId: String(partner._id) },
  );
  return { credential: secret, environment: "Production" };
}
