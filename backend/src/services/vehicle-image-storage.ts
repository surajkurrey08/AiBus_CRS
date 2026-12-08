import { createHash } from "node:crypto";
import { mkdir, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Config } from "../config/env.js";
import { fail } from "../utils/core.js";

export type StoredVehiclePhoto = {
  source: string;
  publicId?: string;
  assetId?: string;
  bytes: number;
  format: string;
  width?: number;
  height?: number;
  provider: "cloudinary" | "local";
};

function credentials(config: Config) {
  if (
    !config.CLOUDINARY_CLOUD_NAME ||
    !config.CLOUDINARY_API_KEY ||
    !config.CLOUDINARY_API_SECRET
  )
    fail(
      503,
      "IMAGE_STORAGE_NOT_CONFIGURED",
      "Configure Cloudinary credentials before uploading vehicle photos",
    );
  return {
    cloud: config.CLOUDINARY_CLOUD_NAME!,
    key: config.CLOUDINARY_API_KEY!,
    secret: config.CLOUDINARY_API_SECRET!,
  };
}

async function cloudRequest(
  config: Config,
  action: "upload" | "destroy",
  params: Record<string, string>,
  file?: Buffer,
) {
  const auth = credentials(config);
  params.timestamp = String(Math.floor(Date.now() / 1000));
  const signature = createHash("sha256")
    .update(
      Object.keys(params)
        .sort()
        .map((key) => `${key}=${params[key]}`)
        .join("&") + auth.secret,
    )
    .digest("hex");
  const body = new FormData();
  Object.entries(params).forEach(([key, value]) => body.set(key, value));
  body.set("api_key", auth.key);
  body.set("signature", signature);
  if (file) body.set("file", new Blob([new Uint8Array(file)]), "vehicle-photo");
  let response: Response;
  try {
    response = await fetch(
      `https://api.cloudinary.com/v1_1/${auth.cloud}/image/${action}`,
      { method: "POST", body, signal: AbortSignal.timeout(45000) },
    );
  } catch {
    return fail(
      502,
      "IMAGE_STORAGE_UNAVAILABLE",
      "Image storage could not be reached. Retry the upload.",
    );
  }
  if (!response.ok)
    fail(
      502,
      "IMAGE_STORAGE_UPLOAD_FAILED",
      "Cloudinary could not complete the image operation",
    );
  return response.json();
}

export async function storeVehiclePhoto(
  config: Config,
  operatorId: string,
  name: string,
  bytes: Buffer,
): Promise<StoredVehiclePhoto> {
  if (config.VEHICLE_IMAGE_STORAGE === "local") {
    const directory = join(config.UPLOAD_DIR, operatorId);
    await mkdir(directory, { recursive: true });
    await writeFile(join(directory, name), bytes, { flag: "wx" });
    return {
      source: name,
      provider: "local",
      bytes: bytes.length,
      format: name.split(".").pop()!,
    };
  }
  const publicId = `crs/vehicles/${operatorId}/${name.split(".")[0]}`;
  const result = await cloudRequest(
    config,
    "upload",
    {
      public_id: publicId,
      overwrite: "false",
      format: "webp",
      transformation: "c_limit,w_1920,h_1920,q_auto:good",
    },
    bytes,
  );
  if (
    result.public_id !== publicId ||
    typeof result.secure_url !== "string" ||
    !result.secure_url.startsWith(
      `https://res.cloudinary.com/${config.CLOUDINARY_CLOUD_NAME}/`,
    )
  )
    fail(
      502,
      "IMAGE_STORAGE_INVALID_RESPONSE",
      "Image storage returned an invalid response",
    );
  return {
    source: result.secure_url,
    publicId,
    assetId: result.asset_id,
    bytes: result.bytes,
    format: result.format,
    width: result.width,
    height: result.height,
    provider: "cloudinary",
  };
}

/** Only rollback uncommitted uploads; saved images have no automatic expiry. */
export async function discardVehiclePhoto(
  config: Config,
  operatorId: string,
  photo: StoredVehiclePhoto,
) {
  if (photo.provider === "cloudinary" && photo.publicId)
    await cloudRequest(config, "destroy", {
      public_id: photo.publicId,
      invalidate: "true",
    });
  else await unlink(join(config.UPLOAD_DIR, operatorId, photo.source));
}

/** Partner responses never expose local paths, storage IDs or documents. */
export function partnerVehiclePhotos(vehicle: unknown): string[] {
  const images = (vehicle as { images?: unknown } | null)?.images;
  return (Array.isArray(images) ? images : []).filter(
    (url): url is string =>
      typeof url === "string" &&
      /^https:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload\/[^?#]+\.(jpg|jpeg|png|webp|avif)$/i.test(
        url,
      ),
  );
}
