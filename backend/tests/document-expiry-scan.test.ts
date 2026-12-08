import { afterEach, expect, it, vi } from "vitest";
import {
  expirySuggestion,
  scanDocumentExpiry,
} from "../src/modules/owner-panel/services/document-expiry-scan.service.js";
import { readConfig } from "../src/config/env.js";
afterEach(() => vi.unstubAllGlobals());
it("suggests only one clearly labelled document number", () => {
  expect(
    expirySuggestion("Policy No: ABC-12345\nExpiry: 31/12/2027")
      .suggestedDocumentNumber,
  ).toBe("ABC-12345");
  expect(expirySuggestion("ABC-12345").suggestedDocumentNumber).toBeNull();
  expect(
    expirySuggestion("Policy No: ABC-12345 Certificate number: XYZ-98765")
      .suggestedDocumentNumber,
  ).toBeNull();
});
it("extracts labelled expiry without confusing issue dates", () => {
  expect(
    expirySuggestion("Issue date: 01/01/2025\nValid up to: 31/12/2027")
      .suggestedExpiryDate,
  ).toBe("2027-12-31");
  expect(expirySuggestion("Expiry date: 2028-02-29").suggestedExpiryDate).toBe(
    "2028-02-29",
  );
});
it("requires manual entry for ambiguous, invalid or unlabelled dates", () => {
  for (const text of [
    "Issue Date: 01/01/2027",
    "Expiry: 31/02/2027",
    "Expiry: 01/02/27",
    "Expiry: 01/01/2027 Valid until: 01/01/2028",
  ])
    expect(expirySuggestion(text).suggestedExpiryDate).toBeNull();
});
it("keeps upload usable without OCR credentials and marks confirmation required", async () => {
  const config = readConfig({
    MONGODB_URI: "mongodb://localhost/test",
    JWT_SECRET: "x".repeat(64),
  });
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  expect(
    await scanDocumentExpiry(config, Buffer.from("test"), "image/png"),
  ).toMatchObject({ requiresConfirmation: true, suggestedExpiryDate: null });
  expect(fetch).not.toHaveBeenCalled();
});
it("returns only a suggestion and safely falls back if provider fails", async () => {
  const config = readConfig({
    MONGODB_URI: "mongodb://localhost/test",
    JWT_SECRET: "x".repeat(64),
    DOCUMENT_OCR_API_KEY: "test-key",
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            responses: [{ fullTextAnnotation: { text: "Expiry: 31/12/2027" } }],
          }),
        ),
    ),
  );
  expect(
    await scanDocumentExpiry(config, Buffer.from("test"), "image/png"),
  ).toMatchObject({
    suggestedExpiryDate: "2027-12-31",
    requiresConfirmation: true,
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => {
      throw Error("provider failed");
    }),
  );
  expect(
    (await scanDocumentExpiry(config, Buffer.from("test"), "image/png"))
      .suggestedExpiryDate,
  ).toBeNull();
});
