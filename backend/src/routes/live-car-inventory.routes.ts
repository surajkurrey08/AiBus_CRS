import { Router } from "express";
import { z } from "zod";
import { rateLimit, type Limiter } from "../middleware/auth.middleware.js";
import { searchLivePartnerInventory } from "../services/live-partner-inventory.service.js";
import { asyncRoute, dateOnly, fail, ok } from "../utils/core.js";
import * as P from "../models/public-api.model.js";
import { hashToken } from "../services/auth.service.js";

const city = z.string().trim().min(1).max(100);
const querySchema = z
  .object({
    source: city,
    destination: city,
    journeyDate: dateOnly,
    page: z.coerce.number().int().min(1).max(10000).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
    vehicleType: z.enum(["all", "bus", "car"]).default("all"),
  })
  .strict();

function normalizeIp(value: string) {
  return value.startsWith("::ffff:") ? value.slice(7) : value;
}

function routerFor(limiter: Limiter, carOnly: boolean) {
  const router = Router();
  router.get(
    "/trips/search",
    rateLimit(limiter, "live-partner-inventory-ip", 240, 60),
    asyncRoute(async (req, res) => {
      res.set("Cache-Control", "no-store");
      const parsed = querySchema.parse(req.query);
      if (
        parsed.source.toLocaleLowerCase() ===
        parsed.destination.toLocaleLowerCase()
      )
        fail(
          400,
          "INVALID_ROUTE",
          "source and destination must be different cities",
        );
      const query = {
        source: parsed.source,
        destination: parsed.destination,
        journeyDate: parsed.journeyDate,
        page: parsed.page,
        limit: parsed.limit,
      };

      const authorization = req.get("Authorization") ?? "";
      if (!authorization)
        fail(
          401,
          "PRODUCTION_CREDENTIAL_REQUIRED",
          "Send the production credential in Authorization: Bearer <credential>.",
        );
      const match = /^Bearer (aicar_live_[a-f\d]{64})$/i.exec(authorization);
      if (!match)
        return fail(
          401,
          "PRODUCTION_CREDENTIAL_FORMAT",
          "Expected Authorization: Bearer aicar_live_<64 hexadecimal characters>. Copy the production credential issued in Admin → API Partners.",
        );

      const partner: any = await P.ApiPartner.findOne({
        onboardingStatus: "Approved",
        status: "Active",
        "productionAccess.status": "Enabled",
        "productionAccess.credentialHash": hashToken(match[1]),
      })
        .select(
          "+productionAccess.credentialHash productionAccess.operatorIds productionAccess.allowedIps requestsPerMinute",
        )
        .lean();
      if (!partner)
        fail(
          401,
          "PRODUCTION_ACCESS_UNAVAILABLE",
          "Credential is invalid, rotated, or revoked, or the partner is not approved and active with Production Access enabled. Check Admin → API Partners and use the latest issued credential.",
        );

      const partnerLimit = Number(partner.requestsPerMinute) || 120;
      if (
        !(await limiter.check(
          `live-partner-inventory:${partner._id}`,
          partnerLimit,
          60,
        ))
      )
        fail(
          429,
          "PRODUCTION_PARTNER_RATE_LIMIT",
          `This partner exceeded its configured limit of ${partnerLimit} requests per minute. Wait and retry, or ask Admin to review the partner request limit.`,
        );

      const allowedIps: string[] = partner.productionAccess?.allowedIps ?? [];
      if (allowedIps.length && !allowedIps.includes(normalizeIp(req.ip ?? "")))
        fail(
          403,
          "PRODUCTION_IP_NOT_ALLOWED",
          "The request reached the CRS from an IP that is not on this partner's Production Access allowlist. Add the partner backend's public outbound IP in Admin.",
        );

      const result = await searchLivePartnerInventory(
        (partner.productionAccess?.operatorIds ?? []).map(String),
        query,
        carOnly ? "car" : parsed.vehicleType,
      );
      ok(res, result.data, {
        page: query.page,
        limit: query.limit,
        total: result.total,
        ...(result.emptyReason ? { emptyReason: result.emptyReason } : {}),
      });
    }),
  );
  return router;
}

/** Current CRS inventory for a partner's reviewed operator allowlist. */
export function livePartnerInventoryRouter(limiter: Limiter) {
  return routerFor(limiter, false);
}

/** Backward-compatible car-only search endpoint. */
export function liveCarInventoryRouter(limiter: Limiter) {
  return routerFor(limiter, true);
}
