import { afterEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { readConfig } from "../src/config/env.js";
import {
  storeVehiclePhoto,
  discardVehiclePhoto,
  partnerVehiclePhotos,
} from "../src/services/vehicle-image-storage.js";
const config = readConfig({
  NODE_ENV: "test",
  MONGODB_URI: "mongodb://localhost/test",
  JWT_SECRET: "x".repeat(64),
  CLOUDINARY_CLOUD_NAME: "test-cloud",
  CLOUDINARY_API_KEY: "test-key",
  CLOUDINARY_API_SECRET: "test-secret",
});
afterEach(() => vi.unstubAllGlobals());
describe("permanent Cloudinary vehicle photos", () => {
  it("uploads bytes with signed optimization parameters and saves CDN URL plus storage metadata", async () => {
    const upload = vi.fn(async (_url: string, options: RequestInit) => {
      const body = options.body as FormData;
      const params = ["format", "overwrite", "public_id", "timestamp", "transformation"]
        .map((key) => `${key}=${body.get(key)}`)
        .join("&");
      expect(body.get("signature")).toBe(
        createHash("sha256")
          .update(params + "test-secret")
          .digest("hex"),
      );
      expect(body.get("api_key")).toBe("test-key");
      expect(body.get("file")).toBeInstanceOf(Blob);
      expect(body.get("transformation")).toContain("w_1920");
      return new Response(
        JSON.stringify({
          public_id: body.get("public_id"),
          secure_url:
            "https://res.cloudinary.com/test-cloud/image/upload/v1/photo.webp",
          asset_id: "asset-1",
          bytes: 1024,
          format: "webp",
          width: 800,
          height: 600,
        }),
        { status: 200 },
      );
    });
    vi.stubGlobal("fetch", upload);
    const photo = await storeVehiclePhoto(
      config,
      "operator-1",
      "photo.jpg",
      Buffer.from("photo"),
    );
    expect(photo).toMatchObject({
      provider: "cloudinary",
      publicId: "crs/vehicles/operator-1/photo",
      assetId: "asset-1",
      bytes: 1024,
      format: "webp",
    });
    expect(photo.source).toMatch(/^https:\/\/res.cloudinary.com/);
    expect(upload).toHaveBeenCalledTimes(1); // A committed image is never auto-deleted.
  });
  it("fails clearly before upload if credentials are missing; never falls back to disk", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    await expect(
      storeVehiclePhoto(
        { ...config, CLOUDINARY_API_SECRET: undefined },
        "operator",
        "photo.png",
        Buffer.from("photo"),
      ),
    ).rejects.toMatchObject({ code: "IMAGE_STORAGE_NOT_CONFIGURED" });
    expect(fetch).not.toHaveBeenCalled();
  });
  it("rolls back uncommitted assets through a signed destroy request", async () => {
    const fetch = vi.fn(
      async () => new Response(JSON.stringify({ result: "ok" })),
    );
    vi.stubGlobal("fetch", fetch);
    await discardVehiclePhoto(config, "operator", {
      source: "https://res.cloudinary.com/test-cloud/image/upload/a.webp",
      provider: "cloudinary",
      publicId: "crs/vehicles/operator/a",
      bytes: 50,
      format: "webp",
    });
    expect(fetch.mock.calls[0][0]).toContain("/image/destroy");
  });
  it("does not expose provider errors, credentials, local files or private documents to partners", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("provider secret error", { status: 401 })),
    );
    await expect(
      storeVehiclePhoto(config, "op", "p.png", Buffer.from("photo")),
    ).rejects.toMatchObject({ code: "IMAGE_STORAGE_UPLOAD_FAILED" });
    expect(
      partnerVehiclePhotos({
        images: [
          "local.png",
          "/var/uploads/x",
          "https://private.example/rc.pdf",
          "https://res.cloudinary.com/test-cloud/image/upload/a.webp",
        ],
      }),
    ).toEqual(["https://res.cloudinary.com/test-cloud/image/upload/a.webp"]);
  });
});
