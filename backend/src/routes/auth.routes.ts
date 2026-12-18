import { strongPassword, phoneNumber } from "../validators/account-input.schemas.js";
import { Router, type Request } from "express";
import mongoose from "mongoose";
import { randomBytes } from "node:crypto";
import nodemailer from "nodemailer";
import { z } from "zod";
import { isProductionLike, type Config } from "../config/env.js";
import { identityFor } from "../services/agent.service.js";
import {
  authenticate,
  rateLimit,
  type Limiter,
} from "../middleware/auth.middleware.js";
import { Audit, Operator, Reset, Session, User } from "../models/index.js";
import {
  checkPassword,
  clearRefresh,
  hashPassword,
  hashToken,
  sessionResponse,
  setRefresh,
  signAccess,
} from "../services/auth.service.js";
import { AppError, asyncRoute, fail, ok, text } from "../utils/core.js";

const authClient = (req: Request) =>
  req.get("X-Aibus-Client") === "owner-mobile" ? "owner-mobile" :
  req.get("X-Aibus-Client") === "owner" ? "owner" :
  req.get("X-Aibus-Client") === "partner" ? "partner" :
  req.get("X-Aibus-Client") === "agent"
    ? "agent"
    : req.get("X-Aibus-Client") === "admin"
      ? "admin"
      : "operator";
const ownerClient = (req: Request) => ["owner", "owner-mobile"].includes(authClient(req));
const mobileRefreshToken = z.object({
  refreshToken: z.string().regex(/^[A-Za-z0-9_-]{64}$/),
}).strict();

function readRefreshToken(req: Request) {
  if (authClient(req) === "owner-mobile") {
    const input = mobileRefreshToken.safeParse(req.body);
    return input.success ? input.data.refreshToken : undefined;
  }
  return req.cookies?.[refreshCookieName(req)];
}
const refreshCookieName = (req: Request) =>
  authClient(req) === "owner" ? "aibus_owner_refresh" :
  authClient(req) === "partner" ? "aibus_partner_refresh" :
  authClient(req) === "agent"
    ? "aibus_agent_refresh"
    : authClient(req) === "admin"
      ? "aibus_admin_refresh"
      : "aibus_refresh";
async function clientIdentity(req: Request, user: any) {
  const identity = await identityFor(user);
  if (ownerClient(req) !== (identity.role === "vehicle_owner"))
    fail(403, "OWNER_PORTAL_REQUIRED", "Use the correct workspace for this account");
  if ((authClient(req) === "partner") !== (identity.role === "partner")) fail(403, "PARTNER_PORTAL_REQUIRED", "Use the correct organization portal");
  if (authClient(req) === "agent" && identity.role !== "agent")
    fail(403, "AGENT_REQUIRED", "Sign in with an operator-owned agency login");
  if (authClient(req) === "admin" && identity.role !== "super_admin")
    fail(
      403,
      "ADMIN_REQUIRED",
      "Sign in with a platform administrator account",
    );
  return identity;
}

export const credentials = z
  .object({
    email: z
      .string()
      .email()
      .max(254)
      .transform((v) => v.toLowerCase()),
    password: z.string().min(1).max(128),
  })
  .strict();

export { strongPassword };

export function authRouter(config: Config, limiter: Limiter) {
  const router = Router();
  router.use(rateLimit(limiter, "auth", 100, 900));
  router.post(
    "/register",
    rateLimit(limiter, "register", 5, 3600),
    asyncRoute(async (req, res) => {
      if (["agent", "partner"].includes(authClient(req)))
        fail(
          403,
          "AGENT_PROVISIONING_REQUIRED",
          "Agency logins must be provisioned by the owning operator",
        );
      const input = credentials
        .extend({
          password: strongPassword,
          name: text,
          company: text,
          phone: phoneNumber,
          address: text,
        })
        .parse(req.body);
      const passwordHash = await hashPassword(input.password);
      await mongoose.connection.transaction(async (session) => {
        const [operator] = await Operator.create(
          [
            {
              company: input.company,
              email: input.email,
              phone: input.phone,
              address: input.address,
            },
          ],
          { session },
        );
        await User.create(
          [
            {
              operatorId: operator._id,
              name: input.name,
              email: input.email,
              passwordHash,
              role: "operator_admin",
            },
          ],
          { session },
        );
        await Audit.create(
          [
            {
              operatorId: operator._id,
              action: "operator.register",
              requestId: req.requestId,
            },
          ],
          { session },
        );
      });
      ok(
        res,
        {
          status: "pending",
          message: "Registration submitted for platform approval",
        },
        undefined,
        201,
      );
    }),
  );
  router.post(
    "/login",
    rateLimit(limiter, "login", 10, 900),
    asyncRoute(async (req, res) => {
      const input = (ownerClient(req) ? credentials.extend({ email: z.string().trim().min(3).max(254).transform(v => v.toLowerCase()) }) : credentials).parse(req.body);
      const loginFilter = ownerClient(req) && !input.email.includes("@") ? { ownerLoginId: input.email, role: "vehicle_owner" } : { email: input.email };
      const user = await User.findOne({ ...loginFilter, active: true })
        .select("+passwordHash")
        .lean();
      const fallback =
        "scrypt:00000000000000000000000000000000:" + "0".repeat(128);
      const valid = await checkPassword(
        input.password,
        (user?.passwordHash as string) || fallback,
      );
      if (!user || !valid)
        fail(401, "INVALID_CREDENTIALS", "Invalid email or password");
      if (
        user!.role !== "super_admin" &&
        user!.role !== "partner" &&
        !(user!.role === "vehicle_owner" && !user!.operatorId) &&
        !(await Operator.exists({ _id: user!.operatorId, status: "approved" }))
      )
        fail(
          403,
          "OPERATOR_NOT_APPROVED",
          "Your operator account is pending approval or suspended",
        );
      await clientIdentity(req, user!);
      await Audit.create({
        operatorId: user!.operatorId,
        actorId: user!._id,
        action: "auth.login",
        requestId: req.requestId,
      });
      if (req.get("X-Aibus-Client") === "admin" && user!.role !== "super_admin")
        fail(
          403,
          "ADMIN_REQUIRED",
          "Sign in with a platform administrator account",
        );
      await sessionResponse(
        user!,
        res,
        config,
        undefined,
        refreshCookieName(req),
        authClient(req) === "owner-mobile",
      );
    }),
  );
  router.post(
    "/refresh",
    asyncRoute(async (req, res) => {
      const client = authClient(req);
      const isMobile = client === "owner-mobile";
      const token = readRefreshToken(req);
      if (typeof token !== "string" || token.length > 128)
        fail(401, "UNAUTHENTICATED", "Refresh session is missing");
      const tokenHash = hashToken(token);
      const old = await Session.findOne({ refreshHash: tokenHash }).lean();
      if (!old) fail(401, "UNAUTHENTICATED", "Refresh session is invalid");
      if (
        (old!.client && old!.client !== client) ||
        ((client === "agent" || isMobile) && old!.client !== client)
      )
        fail(
          401,
          "SESSION_CLIENT_MISMATCH",
          "This session belongs to a different dashboard. Sign in again.",
        );
      if (old!.revokedAt) {
        await Session.updateMany(
          { family: old!.family, revokedAt: null },
          { $set: { revokedAt: new Date() } },
        );
        if (!isMobile) clearRefresh(res, config, refreshCookieName(req));
        fail(
          401,
          "TOKEN_REUSE",
          "Session token reuse detected. Sign in again.",
        );
      }
      if (new Date(old!.expiresAt as Date) <= new Date())
        fail(401, "SESSION_EXPIRED", "Session expired");
      const user = await User.findOne({
        _id: old!.userId,
        active: true,
      }).lean();
      if (!user) fail(401, "SESSION_REVOKED", "Session ended");
      if (
        user!.role !== "super_admin" &&
        user!.role !== "partner" &&
        !(user!.role === "vehicle_owner" && !user!.operatorId) &&
        !(await Operator.exists({ _id: user!.operatorId, status: "approved" }))
      )
        fail(403, "OPERATOR_NOT_APPROVED", "Operator is not approved");
      const fresh = randomBytes(48).toString("base64url");
      const identity = await clientIdentity(req, user!);
      let newId = "";
      try {
        await mongoose.connection.transaction(async (session) => {
          const consumed = await Session.findOneAndUpdate(
            { _id: old!._id, revokedAt: null },
            { $set: { revokedAt: new Date() } },
            { session, new: true },
          );
          if (!consumed)
            fail(401, "TOKEN_REUSE", "Refresh token was already used");
          const [next] = await Session.create(
            [
              {
                userId: user!._id,
                family: old!.family,
                client: authClient(req),
                refreshHash: hashToken(fresh),
                expiresAt: new Date(Date.now() + 7 * 86400000),
              },
            ],
            { session },
          );
          newId = String(next._id);
        });
      } catch (error) {
        if (error instanceof AppError && error.code === "TOKEN_REUSE") {
          await Session.updateMany(
            { family: old!.family, revokedAt: null },
            { $set: { revokedAt: new Date() } },
          );
          if (!isMobile) clearRefresh(res, config, refreshCookieName(req));
        }
        throw error;
      }
      if (!isMobile) setRefresh(res, fresh, config, refreshCookieName(req));
      res.set("Cache-Control", "no-store");
      ok(res, {
        accessToken: signAccess(String(user!._id), newId, config),
        ...(isMobile ? { refreshToken: fresh } : {}),
        expiresIn: 600,
        user: {
          id: String(user!._id),
          name: user!.name,
          email: user!.email,
          ...identity,
          operatorId: user!.operatorId ? String(user!.operatorId) : null,
        },
      });
    }),
  );
  router.post(
    "/logout",
    asyncRoute(async (req, res) => {
      const client = authClient(req);
      const token = readRefreshToken(req);
      if (typeof token === "string") {
        const session = await Session.findOne({
          refreshHash: hashToken(token),
        }).lean();
        if (
          session &&
            (!session.client || session.client === client) &&
            (!["agent", "owner-mobile"].includes(client) || session.client === client)
        )
          await Session.updateMany(
            { family: session.family, revokedAt: null },
            { $set: { revokedAt: new Date() } },
          );
      }
      if (client !== "owner-mobile") clearRefresh(res, config, refreshCookieName(req));
      ok(res, { loggedOut: true });
    }),
  );
  router.post(
    "/forgot-password",
    rateLimit(limiter, "reset", 5, 3600),
    asyncRoute(async (req, res) => {
      const { email } = z
        .object({
          email: z
            .string()
            .email()
            .transform((v) => v.toLowerCase()),
        })
        .strict()
        .parse(req.body);
      if (!config.SMTP_HOST)
        fail(
          503,
          "EMAIL_UNAVAILABLE",
          "Password reset email is not configured. Contact your administrator.",
        );
      const user = await User.findOne({ email, active: true }).lean();
      if (user) {
        try { await clientIdentity(req, user); } catch {
          ok(res, { message: "If the account exists, a reset link has been sent" });
          return;
        }
        const token = randomBytes(48).toString("base64url");
        await Reset.create({
          userId: user._id,
          tokenHash: hashToken(token),
          expiresAt: new Date(Date.now() + 30 * 60000),
        });
        const transport = nodemailer.createTransport({
          host: config.SMTP_HOST,
          port: config.SMTP_PORT,
          secure: config.SMTP_PORT === 465,
          auth: config.SMTP_USER
            ? { user: config.SMTP_USER, pass: config.SMTP_PASSWORD }
            : undefined,
        });
        await transport.sendMail({
          from: config.MAIL_FROM,
          to: email,
          subject: "Reset your Aibus password",
          text: `Reset your password: ${authClient(req) === "partner" ? (config.PARTNER_WEB_ORIGIN || (!isProductionLike(config.NODE_ENV) ? "http://127.0.0.1:5176" : config.WEB_ORIGIN)) : config.WEB_ORIGIN}/?reset=${token}\nThis link expires in 30 minutes.`,
        });
      }
      ok(res, { message: "If the account exists, a reset link has been sent" });
    }),
  );
  router.post(
    "/reset-password",
    asyncRoute(async (req, res) => {
      const input = z
        .object({
          token: z.string().min(32).max(128),
          password: strongPassword,
        })
        .strict()
        .parse(req.body);
      const passwordHash = await hashPassword(input.password);
      await mongoose.connection.transaction(async (session) => {
        const reset = await Reset.findOneAndUpdate(
          {
            tokenHash: hashToken(input.token),
            usedAt: null,
            expiresAt: { $gt: new Date() },
          },
          { $set: { usedAt: new Date() } },
          { new: true, session },
        );
        if (!reset)
          fail(400, "RESET_INVALID", "Reset link has expired or was used");
        await User.updateOne(
          { _id: reset!.userId },
          { $set: { passwordHash } },
          { session },
        );
        await Reset.updateMany(
          { userId: reset!.userId, usedAt: null },
          { $set: { usedAt: new Date() } },
          { session },
        );
        await Session.updateMany(
          { userId: reset!.userId, revokedAt: null },
          { $set: { revokedAt: new Date() } },
          { session },
        );
      });
      clearRefresh(res, config, refreshCookieName(req));
      ok(res, { message: "Password changed. Sign in with your new password." });
    }),
  );
  router.get(
    "/me",
    authenticate(config),
    asyncRoute(async (req, res) => {
      const user = await User.findById(req.auth.userId).lean();
      ok(res, {
        id: req.auth.userId,
        name: user!.name,
        email: user!.email,
        ...req.auth,
      });
    }),
  );
  return router;
}
