import { Router } from "express";
import mongoose from "mongoose";
import { z } from "zod";
import * as M from "../../../models/index.js";
import { asyncRoute, fail, ok } from "../../../utils/core.js";
import { id } from "../../../validators/common.schemas.js";
import { resolveOwnerContext } from "../middleware/owner-context.middleware.js";
import { ownerVehicleSubmissionSchema } from "../validators/owner-panel.schemas.js";
import * as C from "../services/owner-connections.service.js";
import * as P from "../services/owner-api-plugin.service.js";
import { reviewAdminVehicleSubmission } from "../services/owner-admin.service.js";
import {
  rateLimit,
  type Limiter,
} from "../../../middleware/auth.middleware.js";

const vehicles = z
  .array(id)
  .max(100)
  .refine(
    (ids) => new Set(ids).size === ids.length,
    "Choose each vehicle once",
  );

export function ownerConnectionsRouter() {
  const router = Router();
  router.use(
    asyncRoute(async (req, _res, next) => {
      const ctx = await resolveOwnerContext(req);
      if (!["GET", "HEAD"].includes(req.method) && ctx.user.ownerTeamRole)
        fail(
          403,
          "PRIMARY_OWNER_REQUIRED",
          "Only the primary owner can authorize connections or ownership",
        );
      next();
    }),
  );
  const permissions = z
    .array(z.enum(P.ownerPluginPermissions))
    .max(7)
    .refine(
      (p) => new Set(p).size === p.length && p.includes("vehicles:view"),
      "Choose vehicle viewing and unique permissions",
    );
  router.post(
    "/connections/invitation",
    asyncRoute(async (req, res) =>
      ok(
        res,
        await P.rotateOwnerInvitation(
          await resolveOwnerContext(req),
          req.requestId,
        ),
        undefined,
        201,
      ),
    ),
  );
  router.delete(
    "/connections/invitation",
    asyncRoute(async (req, res) =>
      ok(
        res,
        await P.deactivateOwnerInvitation(
          await resolveOwnerContext(req),
          req.requestId,
        ),
      ),
    ),
  );
  router.post(
    "/connections/:id/approval",
    asyncRoute(async (req, res) => {
      const input = z
        .object({
          decision: z.enum(["Approve", "Reject"]),
          expectedRevision: z.number().int().min(0),
          vehicleIds: vehicles.default([]),
          permissions: permissions.default(["vehicles:view"]),
        })
        .strict()
        .parse(req.body);
      ok(
        res,
        await P.decideOwnerPlugin(
          await resolveOwnerContext(req),
          id.parse(req.params.id),
          input,
          req.requestId,
        ),
      );
    }),
  );
  router.patch(
    "/connections/:id/access",
    asyncRoute(async (req, res) => {
      const input = z
        .object({
          expectedRevision: z.number().int().min(0),
          accessEnabled: z.boolean().optional(),
          permissions: permissions.optional(),
        })
        .strict()
        .refine(
          (p) => p.accessEnabled !== undefined || p.permissions !== undefined,
        )
        .parse(req.body);
      ok(
        res,
        await P.updateOwnerPlugin(
          await resolveOwnerContext(req),
          id.parse(req.params.id),
          input,
          req.requestId,
        ),
      );
    }),
  );
  router.post(
    "/connections/:id/revoke",
    asyncRoute(async (req, res) =>
      ok(
        res,
        await P.revokeOwnerPlugin(
          await resolveOwnerContext(req),
          id.parse(req.params.id),
          req.requestId,
        ),
      ),
    ),
  );
  router.get(
    "/connections",
    asyncRoute(async (req, res) => {
      const { search } = z
        .object({ search: z.string().trim().max(100).default("") })
        .parse(req.query);
      ok(
        res,
        await C.ownerConnectionOverview(await resolveOwnerContext(req), search),
      );
    }),
  );
  router.post(
    "/connections",
    asyncRoute(async (req, res) => {
      const input = z
        .object({
          operatorId: id,
          vehicleIds: vehicles.default([]),
          message: z.string().trim().max(500).default(""),
        })
        .strict()
        .parse(req.body);
      ok(
        res,
        await C.requestOwnerConnection(
          await resolveOwnerContext(req),
          input,
          req.requestId,
        ),
        undefined,
        201,
      );
    }),
  );
  router.post(
    "/connections/:id/link",
    asyncRoute(async (req, res) => {
      ok(
        res,
        await C.regenerateConnectionLink(
          await resolveOwnerContext(req),
          id.parse(req.params.id),
          req.requestId,
        ),
      );
    }),
  );
  router.post(
    "/connections/:id/vehicles",
    asyncRoute(async (req, res) => {
      const input = z
        .object({
          vehicleIds: vehicles.refine(
            (ids) => ids.length > 0,
            "Select at least one vehicle",
          ),
        })
        .strict()
        .parse(req.body);
      ok(
        res,
        await C.shareConnectionVehicles(
          await resolveOwnerContext(req),
          id.parse(req.params.id),
          input.vehicleIds,
          req.requestId,
        ),
      );
    }),
  );
  router.post(
    "/connections/:id/close",
    asyncRoute(async (req, res) => {
      ok(
        res,
        await C.closeConnection(
          await resolveOwnerContext(req),
          id.parse(req.params.id),
          req.requestId,
        ),
      );
    }),
  );
  router.post(
    "/connections/:id/vehicles/:vehicleId/release",
    asyncRoute(async (req, res) => {
      ok(
        res,
        await C.releaseConnectionVehicle(
          await resolveOwnerContext(req),
          id.parse(req.params.id),
          id.parse(req.params.vehicleId),
          req.requestId,
        ),
      );
    }),
  );
  router.post(
    "/vehicle-confirmations/:id",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const { confirmed } = z
        .object({ confirmed: z.boolean() })
        .strict()
        .parse(req.body);
      const submissionId = id.parse(req.params.id);
      const result = await mongoose.connection.transaction(async (session) => {
        const row: any = await M.OwnerVehicleSubmission.findOneAndUpdate(
          {
            _id: submissionId,
            ownerProfileId: ctx.ownerProfileId,
            ownershipConfirmation: confirmed ? { $in: ["Pending", "Confirmed"] } : "Pending",
            status: "Pending",
          },
          {
            $set: {
              ownershipConfirmation: confirmed ? "Confirmed" : "Rejected",
              ...(!confirmed
                ? {
                    status: "Rejected",
                    reviewReason: "Owner rejected vehicle ownership",
                  }
                : {}),
            },
          },
          { session, new: true },
        );
        if (!row)
          fail(
            409,
            "CONFIRMATION_UNAVAILABLE",
            "Vehicle confirmation is no longer pending",
          );
        await M.Notification.create(
          [
            {
              operatorId: row.operatorId,
              title: confirmed
                ? "Owner confirmed vehicle"
                : "Owner rejected vehicle",
              message: `${row.payload.registrationNumber}: ${confirmed ? "ownership confirmed" : "ownership not confirmed"}.`,
            },
          ],
          { session },
        );
        await M.Audit.create(
          [
            {
              actorId: ctx.userId,
              operatorId: row.operatorId,
              action: "owner.vehicle.ownership.confirm",
              resourceId: submissionId,
              requestId: req.requestId,
              metadata: { confirmed },
            },
          ],
          { session },
        );
        return { id: submissionId, confirmed };
      });
      if (confirmed) await reviewAdminVehicleSubmission(req.auth, submissionId, { decision: "Approved", reviewReason: "Owner confirmed ownership; saved without Admin approval" }, req.requestId, true);
      ok(res, result);
    }),
  );
  return router;
}

export function operatorOwnerConnectionsRouter(limiter?: Limiter) {
  const router = Router();
  if (limiter)
    router.use("/plugin", rateLimit(limiter, "owner-plugin", 30, 900));
  router.use((req, _res, next) => {
    C.operatorManager(req.auth);
    next();
  });
  const invitationInput = z
    .object({
      token: z.string().regex(/^[a-f0-9]{64}$/),
      message: z.string().trim().max(500).default(""),
    })
    .strict();
  router.get(
    "/:id/completion",
    asyncRoute(async (req, res) => {
      const connection: any = await M.OwnerOperatorConnection.findOne({
        _id: id.parse(req.params.id),
        operatorId: req.auth.operatorId,
        status: { $in: ["Connected", "Suspended", "Disconnecting"] },
      }).lean();
      if (
        !connection ||
        (connection.status === "Connected" &&
          connection.accessEnabled !== false &&
          !connection.revokedAt)
      )
        fail(
          409,
          "RESTRICTED_CONNECTION_REQUIRED",
          "Restricted connection required",
        );
      const assignments = await M.VehicleAssignment.find({
        connectionId: connection._id,
        status: "Active",
      })
        .select("vehicleId")
        .lean();
      const trips = await M.Trip.find({
        operatorId: req.auth.operatorId,
        $or: [
          { carId: { $in: assignments.map((a) => a.vehicleId) } },
          { busId: { $in: assignments.map((a) => a.vehicleId) } },
        ],
        status: { $in: ["Scheduled", "Boarding", "On Road", "Arrived"] },
      })
        .select("tripNumber routeName departureAt status")
        .sort({ departureAt: 1 })
        .limit(100)
        .lean();
      ok(res, trips);
    }),
  );
  router.post(
    "/:id/completion/trips/:tripId",
    asyncRoute(async (req, res) => {
      const { reason } = z
        .object({ reason: z.string().trim().min(10).max(500) })
        .strict()
        .parse(req.body);
      ok(
        res,
        await P.completeRestrictedOwnerTrip(
          req.auth,
          id.parse(req.params.id),
          id.parse(req.params.tripId),
          reason,
          req.requestId,
        ),
      );
    }),
  );
  router.post(
    "/plugin/preview",
    asyncRoute(async (req, res) => {
      const input = invitationInput.parse(req.body);
      ok(res, await P.previewOwnerInvitation(req.auth, input.token));
    }),
  );
  router.post(
    "/plugin/request",
    asyncRoute(async (req, res) => {
      const input = invitationInput.parse(req.body);
      ok(
        res,
        await P.requestOwnerPlugin(
          req.auth,
          input.token,
          input.message,
          req.requestId,
        ),
        undefined,
        201,
      );
    }),
  );
  router.get(
    "/",
    asyncRoute(async (req, res) => {
      ok(res, await C.operatorConnections(req.auth));
    }),
  );
  router.post(
    "/preview",
    asyncRoute(async (req, res) => {
      const { token } = z
        .object({ token: z.string().regex(/^[a-f0-9]{64}$/) })
        .strict()
        .parse(req.body);
      ok(res, await C.previewConnectionToken(req.auth, token));
    }),
  );
  router.post(
    "/:id/decision",
    asyncRoute(async (req, res) => {
      const { decision, expectedRevision } = z
        .object({
          decision: z.enum(["Connected", "Rejected"]),
          expectedRevision: z.number().int().min(0),
        })
        .strict()
        .parse(req.body);
      ok(
        res,
        await C.decideConnection(
          req.auth,
          id.parse(req.params.id),
          decision,
          expectedRevision,
          req.requestId,
        ),
      );
    }),
  );
  router.post(
    "/:id/vehicles",
    asyncRoute(async (req, res) => {
      const input = ownerVehicleSubmissionSchema.parse(req.body);
      if (input.action !== "CREATE" || input.vehicleId || input.operatorId)
        fail(
          400,
          "INVALID_SUBMISSION",
          "Submit a new vehicle for the connected owner",
        );
      const connectionId = id.parse(req.params.id);
      const result = await mongoose.connection.transaction(async (session) => {
        const connection: any =
          await M.OwnerOperatorConnection.findOneAndUpdate(
            {
              _id: connectionId,
              operatorId: req.auth.operatorId,
              status: "Connected",
            },
            { $inc: { revision: 1 } },
            { new: true, session },
          );
        if (!connection)
          fail(409, "NOT_CONNECTED", "An active owner connection is required");
        await P.assertPluginPermission(
          connectionId,
          req.auth.operatorId!,
          "vehicles:submit",
          session,
        );
        const profile = await M.OwnerProfile.exists({
          _id: connection.ownerProfileId,
          status: "Active",
          verificationStatus: "Verified",
        }).session(session);
        if (!profile)
          fail(409, "OWNER_INACTIVE", "Owner account is not active");
        const registration = C.normalizeRegistration(input.registrationNumber);
        if (
          (await M.Car.exists({ registration }).session(session)) ||
          (await M.Bus.exists({ registration }).session(session))
        )
          fail(
            409,
            "DUPLICATE_REGISTRATION",
            "Vehicle already exists; ask the owner to share its existing record",
          );
        const [submission] = await M.OwnerVehicleSubmission.create(
          [
            {
              ownerProfileId: connection.ownerProfileId,
              operatorId: req.auth.operatorId,
              action: "CREATE",
              payload: { ...input, registrationNumber: registration },
              status: "Pending",
              ownershipConfirmation: "Pending",
              submittedBy: req.auth.userId,
            },
          ],
          { session },
        );
        await M.OwnerNotification.create(
          [
            {
              ownerProfileId: connection.ownerProfileId,
              operatorId: req.auth.operatorId,
              category: "vehicle",
              title: "Confirm vehicle ownership",
              message: `Your connected operator submitted ${registration}. Open Operator Connections to confirm or reject ownership. No Admin approval is required.`,
            },
          ],
          { session },
        );
        await M.Audit.create(
          [
            {
              actorId: req.auth.userId,
              operatorId: req.auth.operatorId,
              action: "operator.owner.vehicle.submit",
              resourceId: String(submission._id),
              requestId: req.requestId,
            },
          ],
          { session },
        );
        return {
          id: String(submission._id),
          status: "Awaiting owner confirmation",
        };
      });
      ok(res, result, undefined, 201);
    }),
  );
  return router;
}
