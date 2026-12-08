import { Router } from "express";
import mongoose from "mongoose";
import multer from "multer";
import { fileTypeFromBuffer } from "file-type";
import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { storeVehiclePhoto, discardVehiclePhoto, type StoredVehiclePhoto } from "../../../services/vehicle-image-storage.js";
import { join } from "node:path";
import { z } from "zod";
import type { Config } from "../../../config/env.js";
import * as M from "../../../models/index.js";
import { asyncRoute, fail, id, ok, runTransaction } from "../../../utils/core.js";
import { carInput } from "../../../validators/operator.schemas.js";
import { assertPluginPermission } from "../services/owner-api-plugin.service.js";
import {
  eligibleParties,
  normalizeRegistration,
  operatorManager,
  reserveRegistration,
} from "../services/owner-connections.service.js";
import { resolveOwnerContext } from "../middleware/owner-context.middleware.js";

const imageName = z.string().regex(/^[a-f\d-]{36}\.(jpg|png|webp)$/);
export function operatorOwnerFleetRouter(config: Config) {
  const router = Router();
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
      files: 8,
      fileSize: 5 * 1024 * 1024,
      fields: 2,
      fieldSize: 10000,
    },
  });
  router.post(
    "/:id/fleet-vehicles",
    (req, _res, next) => {
      operatorManager(req.auth);
      next();
    },
    upload.array("images", 8),
    asyncRoute(async (req, res) => {
      const operatorId = operatorManager(req.auth),
        connectionId = id.parse(req.params.id);
      const key = z.string().uuid().parse(req.body.creationKey);
      let raw: unknown;
      try {
        raw = JSON.parse(req.body.vehicle);
      } catch {
        fail(400, "INVALID_VEHICLE", "Vehicle payload must be JSON");
      }
      const input = carInput.strict().parse(raw);
      const files = (req.files || []) as Express.Multer.File[];
      if (!files.length)
        fail(400, "IMAGE_REQUIRED", "Add at least one vehicle photo");
      const validated: { name: string; bytes: Buffer }[] = [];
      for (const file of files) {
        const type = await fileTypeFromBuffer(file.buffer);
        if (
          !type ||
          !["image/jpeg", "image/png", "image/webp"].includes(type.mime)
        )
          fail(400, "INVALID_IMAGE", "Choose JPG, PNG or WebP photos");
        validated.push({
          name: `${randomUUID()}.${type!.ext}`,
          bytes: file.buffer,
        });
      }
      const digest = createHash("sha256").update(JSON.stringify(input));
      files.forEach((file) => digest.update(file.buffer));
      const payloadHash = digest.digest("hex");
      // Validate access before writing any files; repeat under the creation transaction.
      await assertPluginPermission(connectionId, operatorId, "vehicles:submit");
      if (files.length)
        await assertPluginPermission(connectionId, operatorId, "photos:manage");
      const existing: any = await M.Car.findOne({
        operatorId,
        ownerConnectionId: connectionId,
        ownerCreationKey: key,
      }).lean();
      if (existing) {
        if (existing.ownerCreationHash !== payloadHash)
          fail(
            409,
            "CREATION_KEY_REUSED",
            "Creation key belongs to different vehicle data",
          );
        return ok(res, existing);
      }
      const written: StoredVehiclePhoto[] = [];
      let committed = false;
      try {
        for (const photo of validated) {
          written.push(await storeVehiclePhoto(config, operatorId, photo.name, photo.bytes));
        }
        const created = await runTransaction(
          async (session) => {
            const connection = await assertPluginPermission(
              connectionId,
              operatorId,
              "vehicles:submit",
              session,
            );
            if (files.length)
              await assertPluginPermission(
                connectionId,
                operatorId,
                "photos:manage",
                session,
              );
            const profile: any = await eligibleParties(connection, session);
            const previous: any = await M.Car.findOne({
              operatorId,
              ownerConnectionId: connectionId,
              ownerCreationKey: key,
            })
              .session(session ?? null)
              .lean();
            if (previous) {
              if (previous.ownerCreationHash !== payloadHash)
                fail(
                  409,
                  "CREATION_KEY_REUSED",
                  "Creation key belongs to different vehicle data",
                );
              return { car: previous, replay: true };
            }
            const fleet: any = await M.FleetOwner.findOne({
              operatorId,
              ownerProfileId: profile._id,
              status: "Active",
            })
              .session(session ?? null)
              .lean();
            if (!fleet)
              fail(
                409,
                "OWNER_CONNECTION_SETUP_REQUIRED",
                "Reconnect the verified owner before adding a vehicle",
              );
            const registration = normalizeRegistration(
              input.registrationNumber || input.registration || "",
            );
            if (!registration)
              fail(
                400,
                "REGISTRATION_REQUIRED",
                "Vehicle registration is required",
              );
            let seats = [
              { number: "D", row: 0, column: 3 },
              ...Array.from(
                { length: input.bookablePassengerCapacity },
                (_, n) => ({
                  number: `CS-${n + 1}`,
                  row: Math.floor(n / 3),
                  column: n % 3,
                }),
              ),
            ];
            if (input.layoutTemplateId) {
              const layout: any = await M.VehicleLayout.findOne({
                _id: input.layoutTemplateId,
                operatorId,
              })
                .session(session ?? null)
                .lean();
              if (!layout)
                fail(
                  404,
                  "LAYOUT_NOT_FOUND",
                  "Select your operator's saved layout",
                );
              const expected = ["Mini Bus", "Bus"].includes(
                input.vehicleCategory,
              )
                ? input.vehicleCategory
                : "Car";
              if (layout.vehicleType !== expected)
                fail(
                  400,
                  "LAYOUT_TYPE_MISMATCH",
                  "Layout must match vehicle type",
                );
              seats = layout.seats.map(({ number, row, column }: any) => ({
                number,
                row,
                column,
              }));
            } else if (
              ["Custom Car", "Mini Bus", "Bus"].includes(input.vehicleCategory)
            )
              fail(400, "LAYOUT_REQUIRED", "Select a saved vehicle layout");
            if (
              seats.length !== input.totalPhysicalSeats ||
              input.totalPhysicalSeats !== input.bookablePassengerCapacity + 1
            )
              fail(
                400,
                "INVALID_CAPACITY",
                "Seat capacity must match the saved layout and include one driver seat",
              );
            const vehicleId = new mongoose.Types.ObjectId();
            await reserveRegistration(registration, vehicleId, "Car", session);
            const { layoutTemplateId: _layout, ...vehicle } = input;
            const [car] = await M.Car.create(
              [
                {
                  ...vehicle,
                  _id: vehicleId,
                  operatorId,
                  ownerId: fleet._id,
                  ownerProfileId: profile._id,
                  ownerConnectionId: connection._id,
                  registrationNumber: registration,
                  registration,
                  model: input.model || input.modelName || "Vehicle",
                  images: written.map((photo) => photo.source),
                  imageAssets: written,
                  seatLayout: seats,
                  approvalStatus: "Approved",
                  ownerCreationKey: key,
                  ownerCreationHash: payloadHash,
                },
              ],
              { session },
            );
            await M.VehicleAssignment.create(
              [
                {
                  ownerProfileId: profile._id,
                  operatorId,
                  fleetOwnerId: fleet._id,
                  vehicleId,
                  vehicleKind: "Car",
                  vehicleRegistration: registration,
                  connectionId: connection._id,
                  assignedBy: req.auth.userId,
                  startDate: new Date(),
                  status: "Active",
                  notes:
                    "Created by owner-authorized operator; Admin verification pending",
                },
              ],
              { session },
            );
            await M.OwnerOperatorConnection.updateOne(
              { _id: connection._id },
              { $addToSet: { vehicleIds: vehicleId } },
              { session },
            );
            await M.OwnerVehicleSubmission.create(
              [
                {
                  ownerProfileId: profile._id,
                  operatorId,
                  vehicleId,
                  action: "UPDATE",
                  payload: {
                    registrationNumber: registration,
                    vehicleName: `${input.make} ${input.model || input.modelName}`,
                    status: input.status,
                  },
                  ownershipConfirmation: "NotRequired",
                  submittedBy: req.auth.userId,
                  status: "Approved",
                  reviewedAt: new Date(),
                  reviewReason: "Saved automatically; Admin approval is not required",
                },
              ],
              { session },
            );
            await M.OwnerNotification.create(
              [
                {
                  ownerProfileId: profile._id,
                  operatorId,
                  category: "vehicle",
                  title: "Vehicle added to your fleet",
                  message: `${registration} was added by your authorized operator with ${validated.length} photos and is ready to use.`,
                },
              ],
              { session },
            );
            await M.Audit.create(
              [
                {
                  actorId: req.auth.userId,
                  operatorId,
                  action: "operator.owner.vehicle.create",
                  resourceId: String(vehicleId),
                  requestId: req.requestId,
                  metadata: {
                    ownerProfileId: String(profile._id),
                    connectionId,
                    photoCount: validated.length,
                  },
                },
              ],
              { session },
            );
            return { car, replay: false };
          },
        );
        committed = true;
        if (created.replay)
          await Promise.all(
            written.map((photo) => discardVehiclePhoto(config, operatorId, photo).catch(() => {})),
          );
        ok(res, created.car, undefined, created.replay ? 200 : 201);
      } catch (error) {
        if (!committed) await Promise.all(written.map((photo) => discardVehiclePhoto(config, operatorId, photo).catch(() => {})));
        throw error;
      }
    }),
  );
  router.get(
    "/:id/fleet-vehicles/:vehicleId/photos/:name",
    asyncRoute(async (req, res) => {
      const operatorId = operatorManager(req.auth),
        connectionId = id.parse(req.params.id),
        vehicleId = id.parse(req.params.vehicleId);
      await assertPluginPermission(connectionId, operatorId, "vehicles:view");
      const car: any = await M.Car.findOne({
        _id: vehicleId,
        ownerConnectionId: connectionId,
        operatorId,
      })
        .select("images")
        .lean();
      const name = imageName.parse(req.params.name);
      if (!car || !car.images?.includes(name))
        fail(404, "NOT_FOUND", "Photo not found");
      res
        .set("Cache-Control", "private, no-store")
        .type(name.split(".").pop()!)
        .send(await readFile(join(config.UPLOAD_DIR, operatorId, name)));
    }),
  );
  return router;
}

export function ownerFleetPhotosRouter(config: Config) {
  const router = Router();
  router.get(
    "/vehicles/:id/photos/:name",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const vehicleId = id.parse(req.params.id),
        name = imageName.parse(req.params.name);
      if (!ctx.ownerProfileId)
        fail(
          409,
          "OWNER_MIGRATION_REQUIRED",
          "Owner account setup is required",
        );
      if (!ctx.permissions.has("vehicles:view"))
        fail(403, "FORBIDDEN", "Vehicle access required");
      const car: any = await M.Car.findOne({
        _id: vehicleId,
        ownerProfileId: ctx.ownerProfileId,
      })
        .select("images operatorId")
        .lean();
      if (!car || !car.operatorId || !car.images?.includes(name))
        fail(404, "NOT_FOUND", "Photo not found");
      res
        .set("Cache-Control", "private, no-store")
        .type(name.split(".").pop()!)
        .send(
          await readFile(join(config.UPLOAD_DIR, String(car.operatorId), name)),
        );
    }),
  );
  return router;
}
