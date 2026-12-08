import { InlineRouteCity } from "./InlineRouteCity";
import { useState } from "react";
import { api } from "../../../api/client";
import { PageView } from "../../../components/ui/PageView";
import { areaFields } from "../areaConfig";
export function LocationBatchForm({
  cities: suppliedCities,
  pois,
  onClose,
  onSaved,
}: {
  cities: Record<string, any>[];
  pois: Record<string, any>[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [cityId, setCityId] = useState("");
  const [addedCities, setAddedCities] = useState<Record<string, any>[]>([]);
  const cities = [...suppliedCities, ...addedCities];
  const [customOpen, setCustomOpen] = useState(false);
  const [customName, setCustomName] = useState("");
  const matchingCity = cities.find(
    (c) => c.name.trim().toLowerCase() === customName.trim().toLowerCase(),
  );
  const fresh = () =>
    ({ name: "", usage: "Both", status: "Active" }) as Record<string, string>;
  const [rows, setRows] = useState([fresh()]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <PageView
      title="Create pickup & drop points"
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy) return;
          if (customOpen) {
            setError("Save or select the custom city before saving points.");
            return;
          }
          const names = rows.map((r) =>
            r.name.trim().replace(/\s+/g, " ").toLowerCase(),
          );
          if (new Set(names).size !== names.length) {
            setError("Each location in this batch must have a different name.");
            return;
          }
          if (
            rows.some(
              (r) =>
                Boolean(r.latitude?.trim()) !== Boolean(r.longitude?.trim()),
            )
          ) {
            setError(
              "Enter both latitude and longitude for each point, or leave both blank.",
            );
            return;
          }
          setBusy(true);
          setError("");
          let saved = 0;
          try {
            for (const row of rows) {
              const body = Object.fromEntries(
                areaFields.locations
                  .filter(
                    (f) =>
                      f.key !== "cityId" && (!f.optional || row[f.key]?.trim()),
                  )
                  .map((f) => [
                    f.key,
                    f.type === "number"
                      ? Number(row[f.key])
                      : (row[f.key] || "").trim(),
                  ]),
              );
              await api("/operator/area-master/locations", {
                method: "POST",
                body: JSON.stringify({ ...body, cityId }),
              });
              saved++;
            }
            onSaved();
          } catch (err) {
            setRows(rows.slice(saved));
            setError(
              saved +
                " points saved. Remaining points were kept for retry. " +
                (err as Error).message,
            );
          } finally {
            setBusy(false);
          }
        }}
      >
        <fieldset disabled={busy} style={{ border: 0, padding: 20 }}>
          <label>
            City
            <select
              aria-label="City"
              required
              value={cityId}
              onChange={(e) => {
                setCityId(e.target.value);
                setCustomOpen(false);
                setCustomName("");
                setRows(rows.map((r) => ({ ...r, landmarkId: "" })));
              }}
            >
              <option value="">Select city</option>
              {cities
                .filter((c) => c.status === "Active")
                .map((c) => (
                  <option key={c._id} value={c._id}>
                    {c.name} - {c.state}
                  </option>
                ))}
            </select>
          </label>
          <button
            type="button"
            className="btn secondary"
            style={{ marginTop: 8 }}
            onClick={() => setCustomOpen(!customOpen)}
          >
            {customOpen ? "Cancel custom city" : "+ Add custom city"}
          </button>
          {customOpen && (
            <section style={{ marginTop: 12 }}>
              <label>
                Custom city name
                <input
                  aria-label="Custom city name"
                  value={customName}
                  onChange={(e) => setCustomName(e.target.value)}
                />
              </label>
              {customName.trim() &&
                (matchingCity ? (
                  <div>
                    <p>This city already exists in City Master.</p>
                    {matchingCity.status === "Active" ? (
                      <button
                        type="button"
                        className="btn"
                        onClick={() => {
                          setCityId(matchingCity._id || matchingCity.id);
                          setRows((previous) =>
                            previous.map((r) => ({ ...r, landmarkId: "" })),
                          );
                          setCustomOpen(false);
                          setCustomName("");
                          setError("");
                        }}
                      >
                        Use existing city
                      </button>
                    ) : (
                      <p>Activate this city in City Master before using it.</p>
                    )}
                  </div>
                ) : (
                  <InlineRouteCity
                    key={customName.trim().toLowerCase()}
                    name={customName.trim()}
                    busy={busy}
                    onBusy={setBusy}
                    onSaved={(city) => {
                      setAddedCities((previous) => [...previous, city]);
                      setCityId(city._id || city.id);
                      setRows((previous) =>
                        previous.map((r) => ({ ...r, landmarkId: "" })),
                      );
                      setCustomOpen(false);
                      setCustomName("");
                      setError("");
                    }}
                  />
                ))}
            </section>
          )}
          {rows.map((row, index) => (
            <section
              key={index}
              style={{
                border: "1px solid #dce1e8",
                borderRadius: 10,
                padding: 16,
                marginTop: 16,
              }}
            >
              <strong>Point {index + 1}</strong>
              <div className="form-grid">
                {areaFields.locations
                  .filter((f) => f.key !== "cityId")
                  .map((f) => {
                    const options =
                      f.key === "landmarkId"
                        ? pois
                            .filter(
                              (p) =>
                                p.cityId === cityId && p.status === "Active",
                            )
                            .map((p) => ({ value: p._id, label: p.name }))
                        : f.options?.map((o) => ({ value: o, label: o }));
                    return (
                      <label key={f.key}>
                        {f.label}
                        {options ? (
                          <select
                            aria-label={f.label + " " + (index + 1)}
                            required={!f.optional}
                            value={row[f.key] || ""}
                            onChange={(e) =>
                              setRows(
                                rows.map((r, i) =>
                                  i === index
                                    ? { ...r, [f.key]: e.target.value }
                                    : r,
                                ),
                              )
                            }
                          >
                            <option value="">
                              {f.optional ? "Not assigned" : "Select"}
                            </option>
                            {options.map((o) => (
                              <option key={o.value} value={o.value}>
                                {o.label}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <input
                            aria-label={f.label + " " + (index + 1)}
                            required={!f.optional}
                            type={f.type || "text"}
                            step={f.type === "number" ? "any" : undefined}
                            min={
                              f.key === "latitude"
                                ? -90
                                : f.key === "longitude"
                                  ? -180
                                  : undefined
                            }
                            max={
                              f.key === "latitude"
                                ? 90
                                : f.key === "longitude"
                                  ? 180
                                  : undefined
                            }
                            value={row[f.key] || ""}
                            onChange={(e) =>
                              setRows(
                                rows.map((r, i) =>
                                  i === index
                                    ? { ...r, [f.key]: e.target.value }
                                    : r,
                                ),
                              )
                            }
                          />
                        )}
                      </label>
                    );
                  })}
              </div>
              {rows.length > 1 && (
                <button
                  type="button"
                  className="btn"
                  onClick={() => setRows(rows.filter((_, i) => i !== index))}
                >
                  Remove point {index + 1}
                </button>
              )}
            </section>
          ))}
          <button
            type="button"
            className="btn"
            style={{ marginTop: 12 }}
            disabled={rows.length >= 40}
            onClick={() => setRows([...rows, fresh()])}
          >
            + Add another point
          </button>
        </fieldset>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        <div className="dialog-foot">
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={onClose}
          >
            Cancel
          </button>
          <button className="btn primary" disabled={busy}>
            {busy ? "Saving..." : "Save all points"}
          </button>
        </div>
      </form>
    </PageView>
  );
}
