import { useEffect, useState } from "react";
export function DocumentScanReview({
  compact = false,
  files,
  scan,
  number,
  expiry,
  confirmed,
  onConfirm,
}: {
  compact?: boolean;
  files: File[];
  scan: any;
  number: string;
  expiry: string;
  confirmed: boolean;
  onConfirm: (checked: boolean) => void;
}) {
  const [urls, setUrls] = useState<string[]>([]);
  useEffect(() => {
    const items = files
      .filter(Boolean)
      .map((file) => URL.createObjectURL(file));
    setUrls(items);
    return () => items.forEach((url) => URL.revokeObjectURL(url));
  }, [files]);
  return (
    <section
      className={compact ? "op-review" : undefined}
      style={
        compact
          ? undefined
          : {
              padding: 18,
              border: "1px solid #dce1e8",
              borderRadius: 12,
              background: "white",
            }
      }
      aria-label="Document scan review"
    >
      {!compact && (
        <>
          <h4>Review document before continuing</h4>
          <p>
            {scan?.status ||
              "Upload a clear document, then check its number and expiry date."}
          </p>
        </>
      )}
      {urls.length > 0 && (
        <div style={{ display: "flex", gap: 16, flexWrap: "wrap" }}>
          {urls.map((url, index) => (
            <div key={url} style={{ flex: "1 1 250px" }}>
              {files.filter(Boolean)[index]?.type === "application/pdf" ? (
                <iframe
                  title={`Document preview ${index + 1}`}
                  src={url}
                  style={{ width: "100%", height: 330, border: 0 }}
                />
              ) : (
                <img
                  src={url}
                  alt={`Document preview ${index + 1}`}
                  style={{
                    maxWidth: "100%",
                    maxHeight: 330,
                    objectFit: "contain",
                  }}
                />
              )}
            </div>
          ))}
        </div>
      )}
      {compact ? (
        (number || expiry) && (
          <dl className="op-review-values">
            {number && (
              <div>
                <dt>Document number</dt>
                <dd>{number}</dd>
                {scan?.suggestedDocumentNumber &&
                  scan.suggestedDocumentNumber !== number && (
                    <small>Scanned {scan.suggestedDocumentNumber}</small>
                  )}
              </div>
            )}
            {expiry && (
              <div>
                <dt>Expiry date</dt>
                <dd>{expiry}</dd>
                {scan?.suggestedExpiryDate &&
                  scan.suggestedExpiryDate !== expiry && (
                    <small>Scanned {scan.suggestedExpiryDate}</small>
                  )}
              </div>
            )}
          </dl>
        )
      ) : (
        <dl>
          <dt>Scanned number</dt>
          <dd>
            {scan?.suggestedDocumentNumber || "Check required — enter manually"}
          </dd>
          <dt>Scanned expiry</dt>
          <dd>
            {scan?.suggestedExpiryDate || "Check required — enter manually"}
          </dd>
          <dt>Details to save</dt>
          <dd>
            {number || "Number missing"} · {expiry || "No expiry date"}
          </dd>
        </dl>
      )}
      <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <input
          type="checkbox"
          checked={confirmed}
          onChange={(event) => onConfirm(event.target.checked)}
        />
        I checked the original document and confirm these details.
      </label>
      {!compact && (
        <small>
          OCR reads text; it does not verify government records. Admin
          verification is separate.
        </small>
      )}
    </section>
  );
}
