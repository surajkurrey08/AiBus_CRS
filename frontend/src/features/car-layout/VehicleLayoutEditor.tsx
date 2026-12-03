import { useEffect, useState } from "react";
import { api } from "../../api/client";
import { Panel } from "../../components/index";
import { CarBlueprint } from "../../components/seats/CarBlueprint";
import { MiniBusCabin } from "../../components/seats/MiniBusCabin";
import { useWorkspace } from "../../context/WorkspaceContext";
import type { CarRecord } from "../car-master/CarMaster";
import {
  buildCustomVehicleSeats,
  presetsForVehicleType,
  VEHICLE_LAYOUT_PRESETS,
  type LayoutSeatPosition,
  type VehicleLayoutPreset,
} from "./vehicleLayoutPresets";
import "./vehicle-layout.css";

type LayoutSeat = LayoutSeatPosition;
type Vehicle = CarRecord & { seatLayout?: LayoutSeat[] };
type SavedLayout = { _id: string; name: string; vehicleType: string; createdAt: string; seats: LayoutSeat[] };
const savedDate = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "medium", timeZone: "Asia/Kolkata" });
const DEFAULT_PRESET = VEHICLE_LAYOUT_PRESETS[0];

export function VehicleLayoutEditor() {
  const ws = useWorkspace();
  const canWrite = ws.user.permissions.includes("fleet:write");
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [templateName, setTemplateName] = useState("");
  const [templateType, setTemplateType] = useState("Car");
  const [presetId, setPresetId] = useState<string>(DEFAULT_PRESET.id);
  const [templateCapacity, setTemplateCapacity] = useState(DEFAULT_PRESET.passengerCapacity);
  const [vehicleId, setVehicleId] = useState("");
  const [seats, setSeats] = useState<LayoutSeat[]>(() => DEFAULT_PRESET.seats.map((seat) => ({ ...seat })));
  const [columns, setColumns] = useState(DEFAULT_PRESET.columns);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [templates, setTemplates] = useState<SavedLayout[]>([]);
  const [savedOpen, setSavedOpen] = useState(false);
  const [templateError, setTemplateError] = useState("");
  const [templatesLoading, setTemplatesLoading] = useState(!ws.demo);
  const [deleteTarget, setDeleteTarget] = useState<SavedLayout | null>(null);
  const [deleting, setDeleting] = useState(false);
  const vehicle = vehicles.find((item) => (item._id || item.id) === vehicleId);
  const category = vehicle?.vehicleCategory;
  const vehicleType = vehicle ? (category === "Bus" || category === "Mini Bus" ? category : "Car") : templateType;
  const isCar = vehicleType === "Car";
  const availablePresets = presetsForVehicleType(vehicleType);
  const activePreset = availablePresets.find((item) => item.id === presetId);
  const passengerSeatsCount = seats.filter((seat) => seat.number !== "D").length;
  const minPreviewRow = seats.length ? Math.min(...seats.map((seat) => seat.row)) : 0;
  const previewColumns = Math.max(isCar ? 3 : 1, ...seats.map((seat) => seat.column + 1));
  const previewRows = Math.max(1, ...seats.map((seat) => seat.row - minPreviewRow + 1));
  const isMuvCar = isCar && (previewRows > 2 || passengerSeatsCount >= 6);

  useEffect(() => {
    const controller = new AbortController();
    if (ws.demo) {
      setLoading(false);
      return;
    }
    api<Vehicle[]>("/operator/cars?limit=100", { signal: controller.signal })
      .then(({ data }) => { if (!controller.signal.aborted) setVehicles(data); })
      .catch((reason: Error) => { if (!controller.signal.aborted) setError(reason.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [ws.demo]);

  useEffect(() => {
    if (ws.demo) return;
    const controller = new AbortController();
    async function loadTemplates() {
      try {
        const options = { signal: controller.signal };
        const first = await api<SavedLayout[]>("/operator/vehicle-layouts?limit=100", options);
        const remaining = await Promise.all(Array.from({ length: (first.meta?.pages ?? 1) - 1 }, (_, index) =>
          api<SavedLayout[]>(`/operator/vehicle-layouts?limit=100&page=${index + 2}`, options)));
        if (!controller.signal.aborted) setTemplates([...first.data, ...remaining.flatMap(({ data }) => data)]);
      } catch (reason) {
        if (!controller.signal.aborted) setTemplateError((reason as Error).message);
      } finally {
        if (!controller.signal.aborted) setTemplatesLoading(false);
      }
    }
    void loadTemplates();
    return () => controller.abort();
  }, [ws.demo]);

  async function deleteTemplate() {
    if (!deleteTarget || deleting || !canWrite) return;
    setDeleting(true);
    setTemplateError("");
    try {
      await api(`/operator/vehicle-layouts/${deleteTarget._id}`, { method: "DELETE" });
      setTemplates((items) => items.filter((item) => item._id !== deleteTarget._id));
      setDeleteTarget(null);
    } catch (reason) {
      setTemplateError((reason as Error).message);
    } finally {
      setDeleting(false);
    }
  }

  function applyPreset(preset: VehicleLayoutPreset) {
    setPresetId(preset.id);
    setTemplateCapacity(preset.passengerCapacity);
    setColumns(preset.columns);
    setSeats(preset.seats.map((seat) => ({ ...seat })));
    setNotice("");
    setError("");
  }

  function generate(capacity: number, nextType = vehicleType, nextColumns = columns) {
    setSeats(buildCustomVehicleSeats(capacity, nextType, nextColumns));
    setNotice("");
    setError("");
  }

  async function save(asTemplate = !vehicle) {
    if (saving || !canWrite || (asTemplate && (templatesLoading || !templateName.trim()))) return;
    setNotice("");
    setError("");
    if (seats.filter((seat) => seat.number === "D").length !== 1) {
      setError("Layout must include exactly one locked Driver seat (D).");
      return;
    }
    if (new Set(seats.map((seat) => seat.number)).size !== seats.length) {
      setError("Each seat must have a unique seat number.");
      return;
    }
    if (new Set(seats.map((seat) => seat.row + ":" + seat.column)).size !== seats.length) {
      setError("Two seats share a position. Give each seat its own row and column.");
      return;
    }
    setSaving(true);
    try {
      if (asTemplate) {
        const { data } = await api<SavedLayout>("/operator/vehicle-layouts", { method: "POST", body: JSON.stringify({ name: templateName, vehicleType, seats }) });
        setTemplates((items) => [data, ...items]);
        setSavedOpen(true);
        setTemplateName("");
        setNotice("Template saved. You can select it in Add Vehicle.");
        return;
      }
      const { data } = await api<Vehicle>("/operator/cars/" + vehicleId + "/layout", {
        method: "PUT", body: JSON.stringify({ seats }),
      });
      setVehicles((items) => items.map((item) => item === vehicle ? data : item));
      setNotice("Layout saved. New trips will use these seat positions.");
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return <>
  <Panel title="Seat Layout Designer">
    <div className="vehicle-layout-editor vehicle-layout-workspace">
      <div className="vehicle-layout-setup">
      <label>Layout destination
        <select value={vehicleId} disabled={saving || loading} onChange={(event) => {
          const id = event.target.value;
          setVehicleId(id);
          const selected = vehicles.find((item) => (item._id || item.id) === id);
          if (selected) {
            const targetType = selected.vehicleCategory === "Bus" || selected.vehicleCategory === "Mini Bus" ? selected.vehicleCategory : "Car";
            const saved = selected.seatLayout ?? [];
            if (saved.length > 0) {
              setPresetId("custom");
              setColumns(Math.max(targetType === "Car" ? 3 : 4, ...saved.map((seat) => seat.column + 1)));
              setSeats(saved);
            } else {
              const matchingPreset = presetsForVehicleType(targetType).find(
                (item) => item.passengerCapacity === selected.bookablePassengerCapacity,
              );
              if (matchingPreset) {
                applyPreset(matchingPreset);
              } else {
                setPresetId("custom");
                setSeats([]);
              }
            }
          } else {
            const firstPreset = presetsForVehicleType(templateType)[0];
            if (firstPreset) applyPreset(firstPreset);
            else {
              setPresetId("custom");
              generate(templateCapacity, templateType, columns);
            }
          }
          setNotice("");
          setError("");
        }}>
          <option value="">{loading ? "Loading vehicles..." : "Create a reusable template"}</option>
          {vehicles.map((item) => <option key={item._id || item.id} value={item._id || item.id}>
            {item.registrationNumber} · {item.vehicleCategory} · {item.bookablePassengerCapacity} passengers
          </option>)}
        </select>
      </label>
      {error && <p role="alert" className="error">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {canWrite && <div className="vehicle-layout-controls">
        <label>Template name<input value={templateName} maxLength={80} placeholder={activePreset ? `e.g. ${activePreset.label}` : "e.g. Custom Coach"} disabled={saving} onChange={(event) => setTemplateName(event.target.value)} /></label>
        {!vehicle && <label>Vehicle type<select value={templateType} disabled={saving} onChange={(event) => {
          const nextType = event.target.value;
          setTemplateType(nextType);
          const nextPresets = presetsForVehicleType(nextType);
          if (nextPresets.length > 0) {
            applyPreset(nextPresets[0]);
          } else {
            setPresetId("custom");
            const defaultCols = nextType === "Bus" ? 4 : 3;
            setColumns(defaultCols);
            generate(templateCapacity, nextType, defaultCols);
          }
        }}>
          {["Car", "Mini Bus", "Bus"].map((type) => <option key={type}>{type}</option>)}
        </select></label>}
        <label>Layout preset
          <select
            aria-label="Layout preset"
            value={presetId}
            disabled={saving}
            onChange={(event) => {
              const choice = event.target.value;
              if (choice === "custom") {
                setPresetId("custom");
                if (!seats.length) {
                  generate(vehicle?.bookablePassengerCapacity ?? templateCapacity);
                }
                return;
              }
              const chosen = availablePresets.find((item) => item.id === choice);
              if (chosen) applyPreset(chosen);
            }}
          >
            {availablePresets.map((item) => {
              const mismatch = !!vehicle && item.passengerCapacity !== vehicle.bookablePassengerCapacity;
              return (
                <option key={item.id} value={item.id} disabled={mismatch}>
                  {item.label}{mismatch ? ` (${item.passengerCapacity} pax needed)` : ""}
                </option>
              );
            })}
            <option value="custom">Custom layout</option>
          </select>
        </label>
        {!vehicle && <label>Passenger capacity
          <input
            type="number"
            min={1}
            max={100}
            value={presetId === "custom" ? templateCapacity : passengerSeatsCount}
            disabled={saving}
            onChange={(event) => {
              const nextCap = Number(event.target.value);
              setPresetId("custom");
              setTemplateCapacity(nextCap);
              if (Number.isInteger(nextCap) && nextCap >= 1 && nextCap <= 100) {
                generate(nextCap, vehicleType, columns);
              } else {
                setSeats([]);
              }
            }}
          />
        </label>}
      </div>}
      {(vehicle || canWrite) && <>
        <p className="vehicle-layout-summary-note">
          {seats.length > 0
            ? `${passengerSeatsCount} passenger ${passengerSeatsCount === 1 ? "seat" : "seats"} + 1 locked driver seat (D).`
            : vehicle
              ? `${vehicle.bookablePassengerCapacity} passenger seats and one locked driver seat.`
              : "Choose a preset or generate a custom layout."}
        </p>
        {canWrite && <div className="vehicle-layout-controls">
          {(presetId === "custom" || !isCar) && <label>Seats per row
            <select value={columns} disabled={saving} onChange={(event) => {
              const nextCols = Number(event.target.value);
              setPresetId("custom");
              setColumns(nextCols);
              generate(vehicle?.bookablePassengerCapacity ?? templateCapacity, vehicleType, nextCols);
            }}>
              {[1, 2, 3, 4, 5, 6].map((count) => <option key={count}>{count}</option>)}
            </select>
          </label>}
          <button
            type="button"
            className="btn secondary"
            disabled={saving || (!vehicle && (!Number.isInteger(templateCapacity) || templateCapacity < 1 || templateCapacity > 100))}
            onClick={() => {
              if (activePreset) {
                applyPreset(activePreset);
              } else {
                generate(vehicle?.bookablePassengerCapacity ?? templateCapacity);
              }
            }}
          >
            {activePreset ? "Reset preset" : "Generate layout"}
          </button>
          <button type="button" className="btn primary" disabled={saving || !seats.length || (!vehicle && (templatesLoading || !templateName.trim()))} onClick={() => void save()}>{vehicle ? "Save layout" : "Save template"}</button>
          {vehicle && <button type="button" className="btn secondary" disabled={saving || templatesLoading || !seats.length || !templateName.trim()} onClick={() => void save(true)}>Save as template</button>}
        </div>}
      </>}
      </div>
        {seats.length > 0 ? <section className="vehicle-layout-preview-pane" aria-label="Layout preview panel">
        {vehicleType === "Mini Bus" ? <div className="mini-bus-designer-preview">
          <MiniBusCabin columns={previewColumns}>
            {seats.map((seat) => <span key={seat.number} className={`mini-bus-preview-seat${seat.number === "D" ? " driver-position" : ""}`}
              style={{ gridRow: seat.row - minPreviewRow + 1, gridColumn: seat.column + 1 }}>
              {seat.number === "D" ? "Driver" : seat.number.replace(/^CS-/, "")}
            </span>)}
          </MiniBusCabin>
        </div> : isCar ? <div className={`vehicle-layout-preview-car${isMuvCar ? " is-muv" : ""}`} role="group" aria-label="Seat layout preview">
          <CarBlueprint isMuv={isMuvCar} />
          <div className="vehicle-layout-preview" style={{ gridTemplateColumns: `repeat(${previewColumns}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${previewRows}, minmax(26px, 1fr))` }}>
          {[...seats].sort((a, b) => a.row - b.row || a.column - b.column).map((seat) => (
            <span key={seat.number} className={seat.number === "D" ? "driver-position" : ""}
              style={{ gridRow: seat.row - minPreviewRow + 1, gridColumn: seat.column + 1 }}>
              {seat.number === "D" ? "Driver" : seat.number.slice(3)}
            </span>
          ))}
          </div>
        </div> : <div className="bus-designer-preview" role="group" aria-label="Seat layout preview">
          <div className="bus-cabin-windshield">Front of bus</div>
          <div className="vehicle-layout-preview" style={{ gridTemplateColumns: `repeat(${previewColumns}, minmax(0, 1fr))` }}>
          {[...seats].sort((a, b) => a.row - b.row || a.column - b.column).map((seat) => (
            <span key={seat.number} className={seat.number === "D" ? "driver-position" : ""}
              style={{ gridRow: seat.row - minPreviewRow + 1, gridColumn: seat.column + 1 }}>
              {seat.number === "D" ? "Driver" : seat.number.slice(3)}
            </span>
          ))}
          </div>
        </div>}
        </section> : <section className="vehicle-layout-preview-pane vehicle-layout-preview-empty" aria-label="Layout preview panel">
          <strong>Layout preview</strong>
          <span>{canWrite ? "Select a preset, generate a custom layout, or choose a vehicle." : "Select a vehicle with a saved seat layout."}</span>
        </section>}
        {seats.length > 0 && <div className="vehicle-layout-seats">
          {seats.map((seat, index) => <div key={seat.number}>
            <strong>{seat.number === "D" ? "Driver · locked (non-bookable)" : seat.number.replace(/^CS-/, "Seat ")}</strong>
            {(["row", "column"] as const).map((field) => <label key={field}>{field === "row" ? "Row" : "Column"}
              <input type="number" min={1} max={field === "row" ? 101 : 6} value={seat[field] + 1}
                disabled={!canWrite || saving} onChange={(event) => {
                  const position = event.target.valueAsNumber;
                  if (Number.isInteger(position) && position >= 1 && position <= (field === "row" ? 101 : 6)) {
                    setSeats((items) => items.map((item, i) => i === index ? { ...item, [field]: position - 1 } : item));
                  }
                }} />
            </label>)}
          </div>)}
        </div>}
    </div>
  </Panel>
  <details className="saved-layouts-panel" open={savedOpen} onToggle={(event) => setSavedOpen((event.currentTarget as HTMLDetailsElement).open)}>
    <summary>Saved seat layouts ({templates.length})</summary>
    <div className="vehicle-layout-editor">
      {templateError && <p role="alert" className="error">{templateError}</p>}
      {templatesLoading && <p role="status">Loading saved layouts…</p>}
      {!templatesLoading && !templateError && templates.length === 0 && <p>No saved layouts yet.</p>}
      {templates.map((item) => <div className="saved-layout-row" key={item._id}>
        <div><strong>{item.name}</strong><small>{item.vehicleType} · {item.seats.length - 1} passengers · {savedDate.format(new Date(item.createdAt))} IST · {item._id.slice(-6)}</small></div>
        {canWrite && <button type="button" className="btn secondary" disabled={deleting || templatesLoading} onClick={() => setDeleteTarget(item)}>Delete</button>}
      </div>)}
      {deleteTarget && <div className="saved-layout-confirm" role="group" aria-label="Confirm template deletion">
        <p>Delete <strong>{deleteTarget.name}</strong> ({deleteTarget._id.slice(-6)}) from Add Vehicle? Vehicles already using this layout keep their seats.</p>
        <button type="button" className="btn secondary" disabled={deleting} onClick={() => setDeleteTarget(null)}>Cancel</button>
        <button type="button" className="btn primary" disabled={deleting} onClick={() => void deleteTemplate()}>{deleting ? "Deleting…" : "Delete template"}</button>
      </div>}
    </div>
  </details>
  </>;
}
