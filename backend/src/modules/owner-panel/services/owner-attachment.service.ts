import { scanDocumentExpiry } from "./document-expiry-scan.service.js";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileTypeFromBuffer } from "file-type";
import mongoose from "mongoose";
import type { Config } from "../../../config/env.js";
import * as M from "../../../models/index.js";
import { fail } from "../../../utils/core.js";
import type { AuthorizedOwnerContext } from "../middleware/owner-context.middleware.js";

const ALLOWED_MIME = new Map<string, string>([
  ["application/pdf", "pdf"],
  ["image/jpeg", "jpg"],
  ["image/png", "png"],
]);

export function requireAuthorizedVehicle(
  ctx: AuthorizedOwnerContext,
  vehicleId: string,
) {
  if (!mongoose.isValidObjectId(vehicleId)) {
    fail(400, "INVALID_VEHICLE_ID", "Invalid vehicle id");
  }
  const ok = ctx.historicalVehicleIds.some((id) => String(id) === vehicleId);
  if (!ok) {
    fail(403, "VEHICLE_FORBIDDEN", "Vehicle is not authorized for this owner");
  }
}

export async function saveOwnerPrivateAttachment(
  config: Config,
  ctx: AuthorizedOwnerContext,
  file: { buffer: Buffer; originalname?: string; size?: number } | undefined,
  opts: { module: string; vehicleId?: string | null; requestId?: string },
) {
  if (!ctx.ownerProfileId) {
    fail(400, "PROFILE_REQUIRED", "Owner profile is required for uploads");
  }
  if (!file || !file.buffer?.length) {
    return fail(400, "FILE_REQUIRED", "Select a PDF, JPG, JPEG, or PNG file");
  }
  if (file.buffer.length > 8 * 1024 * 1024) {
    return fail(400, "FILE_TOO_LARGE", "Attachment must not exceed 8 MB");
  }
  if (opts.vehicleId) {
    requireAuthorizedVehicle(ctx, opts.vehicleId);
  }

  const detected = await fileTypeFromBuffer(file.buffer);
  const ext = detected ? ALLOWED_MIME.get(detected.mime) : undefined;
  if (!detected || !ext) {
    return fail(
      400,
      "INVALID_FILE_TYPE",
      "Only valid PDF, JPG, JPEG, and PNG files are allowed",
    );
  }

  const validFile = file;
  const validType = detected;
  const ownerFolder = String(ctx.ownerProfileId);
  const storageKey = `${randomUUID()}.${ext}`;
  const dir = join(config.UPLOAD_DIR, "owner-panel", ownerFolder);
  await mkdir(dir, { recursive: true });
  const diskPath = join(dir, storageKey);
  await writeFile(diskPath, validFile.buffer, { flag: "wx" });

  try {
    const scanReview = opts.module === "documents" ? await scanDocumentExpiry(config, file.buffer, validType.mime) : undefined;
    const doc: any = await M.OwnerPrivateAttachment.create({
      ownerProfileId: ctx.ownerProfileId,
      vehicleId: opts.vehicleId || null,
      module: opts.module,
      storageKey,
      originalName: (validFile.originalname || storageKey).slice(0, 160),
      mimeType: validType.mime,
      sizeBytes: validFile.buffer.length,
      uploadedBy: ctx.userId,
      scanReview,
    });

    await M.Audit.create({
      actorId: ctx.userId,
      action: "owner.attachment.upload",
      resource: "OwnerPrivateAttachment",
      resourceId: String(doc._id),
      requestId: opts.requestId,
      metadata: {
        ownerProfileId: ownerFolder,
        module: opts.module,
        mimeType: validType.mime,
      },
    });

    return {
      id: String(doc._id),
      originalName: doc.originalName,
      mimeType: doc.mimeType,
      sizeBytes: doc.sizeBytes,
      expiryScan: scanReview,
    };
  } catch (err) {
    await unlink(diskPath).catch(() => {});
    throw err;
  }
}

export async function readOwnerPrivateAttachment(
  config: Config,
  attachmentId: string,
  requester: {
    ownerProfileId?: string | null;
    isPlatformAdmin?: boolean;
    actorId: string;
    requestId?: string;
  },
) {
  if (!mongoose.isValidObjectId(attachmentId)) {
    fail(400, "INVALID_ID", "Invalid attachment id");
  }
  const att: any = await M.OwnerPrivateAttachment.findById(attachmentId).lean();
  if (!att) fail(404, "ATTACHMENT_NOT_FOUND", "Attachment not found");

  const ownerId = String(att.ownerProfileId);
  if (!requester.isPlatformAdmin && String(requester.ownerProfileId || "") !== ownerId) {
    fail(403, "FORBIDDEN", "You are not authorized to access this private document");
  }

  const diskPath = join(config.UPLOAD_DIR, "owner-panel", ownerId, att.storageKey);
  const buffer = await readFile(diskPath).catch(() =>
    fail(404, "FILE_MISSING", "Attachment file could not be read from vault"),
  );

  await M.Audit.create({
    actorId: requester.actorId,
    action: "owner.attachment.download",
    resource: "OwnerPrivateAttachment",
    resourceId: String(att._id),
    requestId: requester.requestId,
    metadata: { ownerProfileId: ownerId, module: att.module },
  });

  return {
    buffer,
    mimeType: att.mimeType,
    filename: att.originalName || att.storageKey,
  };
}
