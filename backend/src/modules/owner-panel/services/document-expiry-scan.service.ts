import type { Config } from "../../../config/env.js";

export function expirySuggestion(text: string) {
  const numbers = new Set(
    [
      ...text.matchAll(
        /(?:policy|certificate|document|permit|registration)\s+(?:number|no\.?)\s*[:#-]?\s*([A-Z0-9][A-Z0-9/-]{3,39})/gi,
      ),
    ]
      .map((match) => match[1].toUpperCase())
      .filter((value) => /[0-9]/.test(value)),
  );
  const dates = new Set<string>();
  const pattern =
    /(?:expir(?:y|es|ation)(?:\s+date)?|valid\s*(?:up\s*to|until|till|to)|validity\s*(?:upto|up to|until|to))\s*[:.-]?\s*(\d{1,4})[/.-](\d{1,2})[/.-](\d{2,4})/gi;
  for (const match of text.matchAll(pattern)) {
    let [, a, b, c] = match;
    if (a.length !== 4) [a, c] = [c, a];
    if (a.length !== 4) continue; // Never guess a two-digit year.
    const iso = `${a}-${b.padStart(2, "0")}-${c.padStart(2, "0")}`;
    const date = new Date(`${iso}T00:00:00Z`);
    if (
      !Number.isNaN(date.getTime()) &&
      date.toISOString().slice(0, 10) === iso
    )
      dates.add(iso);
  }
  return {
    suggestedDocumentNumber: numbers.size === 1 ? [...numbers][0] : null,
    suggestedExpiryDate: dates.size === 1 ? [...dates][0] : null,
    requiresConfirmation: true,
    status:
      dates.size === 1
        ? "Suggested"
        : dates.size
          ? "Multiple dates; enter manually"
          : "No clear expiry date; enter manually",
  };
}

export async function scanDocumentExpiry(
  config: Config,
  bytes: Buffer,
  mime: string,
) {
  if (!config.DOCUMENT_OCR_API_KEY)
    return {
      suggestedDocumentNumber: null,
      suggestedExpiryDate: null,
      requiresConfirmation: true,
      status:
        "OCR not configured; enter document number and expiry date manually",
    };
  try {
    const pdf = mime === "application/pdf";
    const content = bytes.toString("base64");
    const request = pdf
      ? {
          inputConfig: { content, mimeType: mime },
          features: [{ type: "DOCUMENT_TEXT_DETECTION" }],
          pages: [1],
        }
      : { image: { content }, features: [{ type: "DOCUMENT_TEXT_DETECTION" }] };
    const response = await fetch(
      `https://vision.googleapis.com/v1/${pdf ? "files" : "images"}:annotate`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Goog-Api-Key": config.DOCUMENT_OCR_API_KEY,
        },
        body: JSON.stringify({ requests: [request] }),
        signal: AbortSignal.timeout(20000),
      },
    );
    if (!response.ok) throw Error("OCR failed");
    const body = await response.json();
    const item = pdf
      ? body.responses?.[0]?.responses?.[0]
      : body.responses?.[0];
    if (item?.error) throw Error("OCR failed");
    return expirySuggestion(item?.fullTextAnnotation?.text || "");
  } catch {
    return {
      suggestedExpiryDate: null,
      requiresConfirmation: true,
      status: "Scan unavailable; enter expiry date manually",
    };
  }
}
