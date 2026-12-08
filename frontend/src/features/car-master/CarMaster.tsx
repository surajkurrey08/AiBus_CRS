import { PageView as Overlay } from "../../components/ui/PageView";
import React, { useEffect, useState } from "react";
import { Car, Plus, RefreshCw, CheckCircle2, AlertTriangle, ShieldCheck } from "lucide-react";
import { api, authState } from "../../api/client";
import { AuthenticatedPhoto } from "../../../../integrations/owner-connections/AuthenticatedPhoto";
import { EmergencyWorkflowPanel } from "../../../../integrations/owner-emergency/EmergencyWorkflowPanel";
import { DataTable, MiniStats, Panel } from "../../components/index";
import { useWorkspace } from "../../context/WorkspaceContext";
import { AssignVehicleOwner } from "../vehicle-owner/AssignVehicleOwner";
import { VehicleDocumentStatusDrawer, compliancePillStyle } from "./VehicleDocumentStatusDrawer";
import type { OwnerConnection } from "../../../../integrations/owner-connections/types";
import "./car-master.css";

export interface CarRecord {
  id?: string;
  _id?: string;
  ownerId?: string | null;
  ownerConnectionId?: string;
  images?: string[];
  approvalStatus?: string;
  registrationNumber: string;
  make: string;
  model: string;
  year: number;
  vehicleCategory: "4-Passenger Sedan" | "7-Passenger MUV" | "Custom Car" | "Mini Bus" | "Bus";
  totalPhysicalSeats: number;
  bookablePassengerCapacity: number;
  color?: string;
  status: "Active" | "Inactive" | "Maintenance";
  createdAt?: string;
}

const photoToken = () => authState().accessToken;
const DEMO_CARS: CarRecord[] = [
  {
    _id: "car-001",
    registrationNumber: "DL-01-AB-1234",
    make: "Maruti Suzuki",
    model: "Dzire",
    year: 2023,
    vehicleCategory: "4-Passenger Sedan",
    totalPhysicalSeats: 5,
    bookablePassengerCapacity: 4,
    color: "Arctic White",
    status: "Active",
  },
  {
    _id: "car-002",
    registrationNumber: "MH-02-CD-5678",
    make: "Toyota",
    model: "Innova Crysta",
    year: 2024,
    vehicleCategory: "7-Passenger MUV",
    totalPhysicalSeats: 8,
    bookablePassengerCapacity: 7,
    color: "Silver Metallic",
    status: "Active",
  },
  {
    _id: "car-003",
    registrationNumber: "KA-03-EF-9012",
    make: "Hyundai",
    model: "Aura",
    year: 2023,
    vehicleCategory: "4-Passenger Sedan",
    totalPhysicalSeats: 5,
    bookablePassengerCapacity: 4,
    color: "Titan Grey",
    status: "Active",
  },
  {
    _id: "car-004",
    registrationNumber: "TS-09-GH-3456",
    make: "Maruti Suzuki",
    model: "Ertiga",
    year: 2024,
    vehicleCategory: "7-Passenger MUV",
    totalPhysicalSeats: 8,
    bookablePassengerCapacity: 7,
    color: "Magma Grey",
    status: "Active",
  },
];

export function CarMaster() {
  const ws = useWorkspace();
  const canWrite = ws.user.permissions.includes("fleet:write");
  const [ownerVehicle, setOwnerVehicle] = useState<CarRecord | null>(null);
  const [cars, setCars] = useState<CarRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search,setSearch]=useState("");
  const [statusFilter,setStatusFilter]=useState("ALL");
  const [filter, setFilter] = useState<"ALL" | "4-Passenger Sedan" | "7-Passenger MUV" | "Custom Car" | "Mini Bus" | "Bus">("ALL");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingCar, setEditingCar] = useState<CarRecord | null>(null);
  const [formData, setFormData] = useState({
    registrationNumber: "",
    make: "",
    model: "",
    year: new Date().getFullYear(),
    vehicleCategory: "4-Passenger Sedan" as "4-Passenger Sedan" | "7-Passenger MUV" | "Custom Car" | "Mini Bus" | "Bus" | "Tempo Traveller" | "Seater Bus" | "Sleeper Bus" | "6-Passenger SUV",
    fuelType: "Diesel" as "Petrol" | "Diesel" | "CNG" | "Electric" | "Hybrid" | "Other",
    operatingState: "",
    permitType: "Commercial",
    color: "",
    status: "Active" as "Active" | "Inactive" | "Maintenance",
  });
  const [ownerAssignMode, setOwnerAssignMode] = useState<"connected" | "existing" | "new">("connected");
  const [ownerDirectory, setOwnerDirectory] = useState<{ id: string; name: string; phone: string; email: string; referenceCode: string }[]>([]);
  const [selectedExistingOwnerId, setSelectedExistingOwnerId] = useState("");
  const [newOwnerForm, setNewOwnerForm] = useState({ name: "", mobile: "", email: "" });
  const [docDrawerVehicle, setDocDrawerVehicle] = useState<{ id: string; registration: string } | null>(null);
  const [connectedOwners, setConnectedOwners] = useState<OwnerConnection[]>([]);
  const [ownerConnectionId, setOwnerConnectionId] = useState("");
  const [photoFiles, setPhotoFiles] = useState<File[]>([]);
  const [photoPreviews, setPhotoPreviews] = useState<string[]>([]);
  const [creationKey, setCreationKey] = useState("");
  useEffect(() => { const urls = photoFiles.map(file => URL.createObjectURL(file)); setPhotoPreviews(urls); return () => urls.forEach(url => URL.revokeObjectURL(url)); }, [photoFiles]);
  const [formError, setFormError] = useState("");
  const [layouts, setLayouts] = useState<{ _id: string; name: string; vehicleType: string; seats: unknown[] }[]>([]);
  const [layoutId, setLayoutId] = useState("");
  const selectedLayout = layouts.find((layout) => layout._id === layoutId);
  const category = formData.vehicleCategory;
  const vehicleType = ["Bus", "Mini Bus", "Tempo Traveller", "Seater Bus", "Sleeper Bus"].includes(category) ? (category === "Mini Bus" ? "Mini Bus" : "Bus") : "Car";
  const custom = ["Custom Car", "Mini Bus", "Bus", "Tempo Traveller", "Seater Bus", "Sleeper Bus", "6-Passenger SUV"].includes(formData.vehicleCategory);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [complianceRows, setComplianceRows] = useState<any[]>([]);
  const [emergencyData, setEmergencyData] = useState<{ incidents: any[]; replacements: any[] }>({
    incidents: [],
    replacements: [],
  });

  const loadCars = async () => {
    setLoading(true);
    setError("");
    if (ws.demo) {
      setCars(DEMO_CARS);
      setLoading(false);
      return;
    }
    try {
      const [res, compRes, emgRes] = await Promise.all([
        api("/operator/cars?limit=100"),
        api("/operator/fleet/compliance-status").catch(() => ({ data: { vehicles: [] } })),
        api("/operator/emergency/incidents").catch(() => ({ data: { incidents: [], replacements: [] } })),
      ]);
      setCars(res.data || []);
      setComplianceRows(compRes?.data?.vehicles || []);
      setEmergencyData({
        incidents: emgRes?.data?.incidents || [],
        replacements: emgRes?.data?.replacements || [],
      });
    } catch (e: any) {
      // Fallback to demo cars if endpoint not yet deployed
      setCars([]);
      setError(e.message || "Failed to load cars from backend");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadCars();
  }, [ws.revision]);

  async function loadLayouts() {
    try {
      const first = await api<typeof layouts>("/operator/vehicle-layouts?limit=100");
      const remaining = await Promise.all(Array.from({ length: (first.meta?.pages ?? 1) - 1 }, (_, index) =>
        api<typeof layouts>(`/operator/vehicle-layouts?limit=100&page=${index + 2}`)));
      setLayouts([...first.data, ...remaining.flatMap(({ data }) => data)]);
    } catch (error) {
      setFormError((error as Error).message);
    }
  }

  const handleOpenAdd = () => {
    setEditingCar(null);
    setOwnerAssignMode("connected");
    setSelectedExistingOwnerId("");
    setNewOwnerForm({ name: "", mobile: "", email: "" });
    setOwnerConnectionId(""); setPhotoFiles([]); setCreationKey(crypto.randomUUID());
    if (!ws.demo) {
      void api<OwnerConnection[]>("/operator/owner-connections").then(result => setConnectedOwners(result.data.filter(owner => owner.status === "Connected" && owner.accessEnabled !== false && !owner.revokedAt && owner.connectionPermissions?.includes("vehicles:submit") && owner.connectionPermissions.includes("photos:manage")))).catch(e => setFormError(e.message));
      void api<any[]>("/operator/owner-directory").then(r => setOwnerDirectory(r.data || [])).catch(() => {});
    }
    setLayoutId("");
    if (!ws.demo) void loadLayouts();
    setFormData({
      registrationNumber: "",
      make: "",
      model: "",
      year: new Date().getFullYear(),
      vehicleCategory: "4-Passenger Sedan",
      fuelType: "Diesel",
      operatingState: "",
      permitType: "Commercial",
      color: "",
      status: "Active",
    });
    setFormError("");
    setDialogOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError("");

    // Validate registration & owner assignment
    if (!editingCar && !ws.demo) {
      if (ownerAssignMode === "connected") {
        if (!ownerConnectionId) { setFormError("Connect an owner in Owner API Plugin and select them for this vehicle, or switch to Existing / Register New Owner."); return; }
        if (!photoFiles.length) { setFormError("Add at least one vehicle photo."); return; }
      } else if (ownerAssignMode === "existing") {
        if (!selectedExistingOwnerId) { setFormError("Select an existing Vehicle Owner to assign this vehicle."); return; }
      } else if (ownerAssignMode === "new") {
        if (!newOwnerForm.name.trim() || !newOwnerForm.mobile.trim()) {
          setFormError("Owner Name and Mobile Number are required to register a new owner.");
          return;
        }
      }
    }
    const regPattern = /^[A-Z]{2}[ -]?[0-9]{1,2}[ -]?[A-Z]{1,3}[ -]?[0-9]{4}$/i;
    if (!regPattern.test(formData.registrationNumber.trim())) {
      setFormError("Enter a valid Indian vehicle registration (e.g. DL-01-AB-1234 or MH02CD5678).");
      return;
    }
    if (!formData.make.trim() || !formData.model.trim()) {
      setFormError("Make and Model are required.");
      return;
    }

    if (!editingCar && custom && !selectedLayout) {
      setFormError(`Select a saved ${vehicleType} layout.`);
      return;
    }
    const totalPhysicalSeats = selectedLayout?.seats.length ?? editingCar?.totalPhysicalSeats ?? (category === "4-Passenger Sedan" ? 5 : 8);
    const bookablePassengerCapacity = totalPhysicalSeats - 1;

    const payload: any = {
      ...formData,
      vehicleCategory: selectedLayout && vehicleType === "Car" &&
        bookablePassengerCapacity !== (category === "4-Passenger Sedan" ? 4 : 7) ? "Custom Car" as const : category,
      ...(selectedLayout ? { layoutTemplateId: selectedLayout._id } : {}),
      registrationNumber: formData.registrationNumber.trim().toUpperCase(),
      totalPhysicalSeats,
      bookablePassengerCapacity,
    };

    setSaving(true);
    try {
      if (ws.demo) {
        if (editingCar) {
          setCars((prev) =>
            prev.map((c) => (c._id === editingCar._id ? { ...c, ...payload } : c))
          );
          setNotice("Car updated in demo workspace");
        } else {
          setCars((prev) => [
            { _id: `car-${Date.now()}`, ...payload },
            ...prev,
          ]);
          setNotice("Car added to fleet");
        }
        setDialogOpen(false);
      } else {
        if (editingCar) {
          await api(`/operator/cars/${editingCar._id}`, {
            method: "PATCH",
            body: JSON.stringify(payload),
          });
          setNotice("Car updated successfully");
        } else if (ownerAssignMode === "connected") {
          const body = new FormData(); body.set("vehicle", JSON.stringify(payload)); body.set("creationKey", creationKey); photoFiles.forEach(file => body.append("images", file));
          await api(`/operator/owner-connections/${ownerConnectionId}/fleet-vehicles`, { method: "POST", body });
          setPhotoFiles([]);
          setNotice("Vehicle and photos saved under the selected owner. Ready to use.");
        } else {
          await api("/operator/cars", {
            method: "POST",
            body: JSON.stringify({
              ...payload,
              ownerAssignment:
                ownerAssignMode === "existing"
                  ? { mode: "existing", ownerProfileId: selectedExistingOwnerId }
                  : {
                      mode: "new",
                      ownerName: newOwnerForm.name.trim(),
                      ownerMobile: newOwnerForm.mobile.trim(),
                      ...(newOwnerForm.email.trim() ? { ownerEmail: newOwnerForm.email.trim() } : {}),
                    },
            }),
          });
          setNotice("Vehicle registered and assigned to Owner. Document verification case created (Documents Pending).");
        }
        setDialogOpen(false);
        loadCars();
      }
    } catch (err: any) {
      setFormError(err.message || "Failed to save car");
    } finally {
      setSaving(false);
    }
  };

  async function manageCar(car: CarRecord, remove = false) {
    const id = car._id || car.id;
    if (!id || saving) return;
    if (remove && !window.confirm("Permanently delete car " + car.registrationNumber + "?")) return;
    setSaving(true);
    setError("");
    const status = car.status === "Active" ? "Inactive" : "Active";
    try {
      if (ws.demo) setCars((rows) => remove ? rows.filter((item) => item !== car) : rows.map((item) => item === car ? { ...item, status } : item));
      else {
        await api("/operator/cars/" + id + (remove ? "" : "/status"), {
          method: remove ? "DELETE" : "PATCH",
          ...(remove ? {} : { body: JSON.stringify({ status }) }),
        });
        await loadCars();
      }
    } catch (error) {
      setError((error as Error).message);
    } finally { setSaving(false); }
  }

  const filteredCars = cars.filter(
    (c) => (filter === "ALL" || (c.vehicleCategory || (c as any).category) === filter) && (statusFilter === "ALL" || c.status === statusFilter) && [c.registrationNumber,(c as any).registration,c.make,c.model,(c as any).modelName,c.year].filter(Boolean).join(" ").toLowerCase().includes(search.trim().toLowerCase())
  );

  const activeCount = cars.filter((c) => c.status === "Active").length;
  const sedanCount = cars.filter((c) => (c.vehicleCategory || (c as any).category) === "4-Passenger Sedan").length;
  const muvCount = cars.filter((c) => (c.vehicleCategory || (c as any).category) === "7-Passenger MUV").length;

  return (
    <div className="car-master-page">
      <MiniStats
        items={[
          [String(cars.length), "Total Vehicles"],
          [String(activeCount), "Active Vehicles"],
          [String(sedanCount), "4-passenger sedans"],
          [String(muvCount), "7-passenger MUVs"],
        ]}
      />

      <Panel
        title="Vehicle Fleet"
        aside={
          <div className="fleet-header-actions">
            <button className="btn secondary" onClick={loadCars} disabled={loading}>
              <RefreshCw size={14} />
              {loading ? "Refreshing…" : "Refresh"}
            </button>
            {canWrite && (
              <button className="btn primary" onClick={handleOpenAdd}>
                <Plus size={15} />
                Add Vehicle
              </button>
            )}
          </div>
        }
      >
        <div className="fleet-category-filters" role="group" aria-label="Vehicle categories">
          {(["ALL", "4-Passenger Sedan", "7-Passenger MUV", "Custom Car", "Mini Bus", "Bus"] as const).map((cat) => (
            <button
              key={cat}
              className={`btn ${filter === cat ? "primary" : "secondary"}`}
              aria-pressed={filter === cat}
              onClick={() => setFilter(cat)}
            >
              {cat === "ALL" ? "All Vehicles" : cat}
            </button>
          ))}
        </div>

        <div className="fleet-search-toolbar"><label className="fleet-search-label">Search fleet<input type="search" aria-label="Search fleet" placeholder="Search registration, make or model" value={search} onChange={e=>setSearch(e.target.value)}/></label><label>Vehicle status<select aria-label="Filter vehicle status" value={statusFilter} onChange={e=>setStatusFilter(e.target.value)}><option value="ALL">All statuses</option><option value="Active">Active</option><option value="Inactive">Inactive</option><option value="Maintenance">Maintenance</option></select></label><span className="fleet-result-count" role="status">{filteredCars.length} of {cars.length} vehicles</span>{(search||statusFilter!=="ALL"||filter!=="ALL")&&<button type="button" className="text-btn" onClick={()=>{setSearch("");setStatusFilter("ALL");setFilter("ALL");}}>Clear filters</button>}</div>
        {error && <p className="error" role="alert">{error}</p>}
        {notice && (
          <div className="info-banner" style={{ marginBottom: "16px" }}>
            <CheckCircle2 size={18} />
            <div>
              <strong>{notice}</strong>
            </div>
          </div>
        )}

        <div className="table-responsive fleet-table-scroll">
          <table className="data-table fleet-table">
            <thead>
              <tr>
                <th>Registration</th>
                <th>Make & Model</th>
                <th>Vehicle type / Category</th>
                <th>Seating</th>
                <th>Document Compliance</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredCars.length === 0 ? (
                <tr>
                  <td colSpan={7} style={{ textAlign: "center", padding: "24px" }}>
                    No cars found matching category filter.
                  </td>
                </tr>
              ) : (
                filteredCars.map((car) => {
                  const vid = String(car._id || car.id || "");
                  const comp = complianceRows.find((r) => r.vehicleId === vid);
                  const pill = compliancePillStyle(comp?.overallDocumentStatus);
                  return (
                  <tr key={car._id || car.registrationNumber || (car as any).registration}>
                    <td>
                      <div className="car-registration-photo">{!car.images?.[0] && <span className="fleet-photo-placeholder"><Car size={22} aria-hidden="true" /></span>}{car.images?.[0] && <AuthenticatedPhoto src={car.images[0].startsWith("https://") ? car.images[0] : `/api/v1/operator/owner-connections/${car.ownerConnectionId}/fleet-vehicles/${car._id || car.id}/photos/${car.images[0]}`} alt={car.registrationNumber} token={photoToken} />}<strong>{car.registrationNumber || (car as any).registration}</strong></div>
                    </td>
                    <td>
                      <div className="fleet-model"><strong>{car.make} {car.model || (car as any).modelName}</strong><small>Model year {car.year || "-"}</small></div>
                    </td>
                    <td>
                      <strong>{car.vehicleCategory === "Bus" || car.vehicleCategory === "Mini Bus" ? car.vehicleCategory : "Car"}</strong><br />
                      <small>{car.vehicleCategory || (car as any).category}</small>
                    </td>
                    <td><div className="fleet-seating"><strong>{car.bookablePassengerCapacity} passenger seats</strong><small>{car.totalPhysicalSeats} (1 Driver + {car.bookablePassengerCapacity} Pax)</small></div></td>
                    <td>
                      {comp ? (
                        <div style={{ display: "grid", gap: 3 }}>
                          <span
                            style={{
                              display: "inline-block",
                              padding: "2px 8px",
                              borderRadius: 999,
                              fontSize: 11.5,
                              fontWeight: 600,
                              background: pill.bg,
                              color: pill.fg,
                              border: `1px solid ${pill.border}`,
                              width: "fit-content",
                            }}
                          >
                            {comp.overallDocumentStatus}
                          </span>
                          <small style={{ fontSize: 11 }}>
                            {comp.owner?.name ? `Owner: ${comp.owner.name}` : "Unassigned"} ·{" "}
                            {comp.availableForTrip ? "Trip Eligible" : "Scheduling Locked"}
                          </small>
                        </div>
                      ) : (
                        <small>—</small>
                      )}
                    </td>
                    <td>
                      <span
                        className={`status-pill ${car.status === "Active" ? "active" : "inactive"}`}
                      >
                        {car.status}
                      </span>
                    </td>
                    <td>
                      <div className="fleet-row-actions">
                        {!ws.demo && vid && (
                          <button
                            type="button"
                            className="btn secondary"
                            onClick={() =>
                              setDocDrawerVehicle({
                                id: vid,
                                registration: car.registrationNumber || (car as any).registration,
                              })
                            }
                          >
                            Document Status
                          </button>
                        )}
                        {canWrite && !ws.demo && ws.user.role === "operator_admin" && (car._id || car.id) && (
                          <button className="btn secondary" disabled={saving} onClick={() => setOwnerVehicle(car)}>
                            {car.ownerId ? "Change owner" : "Assign owner"}
                          </button>
                        )}
                        {canWrite && (
                          <button className="btn secondary" disabled={saving} onClick={() => void manageCar(car)}>
                            {car.status === "Active" ? "Deactivate" : "Activate"}
                          </button>
                        )}
                        {canWrite && ws.user.role === "operator_admin" && car.status === "Inactive" && (
                          <button className="btn danger" disabled={saving} onClick={() => void manageCar(car, true)}>Hard Delete</button>
                        )}
                      </div>
                    </td>
                  </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </Panel>

      {Boolean(complianceRows.length) && (
        <Panel title="Vehicle Readiness, Maintenance & Compliance Status">
          <div className="table-responsive">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Registration</th>
                  <th>Dispatch Ready</th>
                  <th>Maintenance</th>
                  <th>Safety Inspection</th>
                  <th>Document & Insurance Status</th>
                  <th>Assigned Driver</th>
                </tr>
              </thead>
              <tbody>
                {complianceRows.map((row) => (
                  <tr key={row.vehicleId}>
                    <td><strong>{row.registration}</strong></td>
                    <td>{row.availableForTrip ? "Available" : row.dispatchBlocked ? "Safety Hold" : row.vehicleStatus}</td>
                    <td>
                      {row.maintenanceStatus}
                      {row.upcomingServiceAlerts?.length > 0 && ` (${row.upcomingServiceAlerts.length} service alert)`}
                    </td>
                    <td>{row.safetyInspectionStatus}</td>
                    <td>
                      Valid: {row.documentCompliance?.validCount || 0} · Expiring: {row.documentCompliance?.expiringSoonCount || 0} · Expired: {row.documentCompliance?.expiredCount || 0} · Ins: {row.documentCompliance?.insuranceStatus}
                    </td>
                    <td>
                      {row.assignedDriver ? `${row.assignedDriver.name} (${row.assignedDriver.availabilityStatus})` : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      )}

      {(Boolean(emergencyData.incidents.length) || Boolean(emergencyData.replacements.length)) && (
        <Panel title="Emergency Incidents & Replacement Vehicle Coordination">
          <div className="table-responsive">
            <table className="data-table">
              <thead>
                <tr>
                  <th>SOS Ref</th>
                  <th>Vehicle</th>
                  <th>Issue</th>
                  <th>Severity</th>
                  <th>Status</th>
                  <th>Passengers</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {emergencyData.incidents.map((inc) => (
                  <tr key={inc.id}>
                    <td><strong>{inc.sosReference}</strong></td>
                    <td>{inc.vehicleRegistration}</td>
                    <td>{inc.incidentType}</td>
                    <td>{inc.severity}</td>
                    <td>{inc.status}</td>
                    <td>{inc.passengerCount || 0}</td>
                    <td>
                      {canWrite && inc.status === "Reported" && (
                        <button
                          type="button"
                          className="btn-secondary"
                          onClick={async () => {
                            await api(`/operator/emergency/incidents/${inc.id}/status`, {
                              method: "PATCH",
                              body: JSON.stringify({ status: "Acknowledged", notes: "Acknowledged by operator staff" }),
                            });
                            await loadCars();
                          }}
                        >
                          Acknowledge
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      )}

      <div className="fleet-utilities"><EmergencyWorkflowPanel request={api} base="/operator/emergency" canManage={canWrite} /></div>
      {docDrawerVehicle && (
        <VehicleDocumentStatusDrawer
          vehicleId={docDrawerVehicle.id}
          registration={docDrawerVehicle.registration}
          canWrite={canWrite}
          onClose={() => setDocDrawerVehicle(null)}
          onChanged={() => void loadCars()}
        />
      )}
      {ownerVehicle && (
        <AssignVehicleOwner
          vehicleId={(ownerVehicle._id || ownerVehicle.id)!}
          registration={ownerVehicle.registrationNumber}
          currentOwner={ownerVehicle.ownerId}
          onClose={() => setOwnerVehicle(null)}
          onSaved={(ownerId) => {
            const vehicleId = ownerVehicle._id || ownerVehicle.id;
            setCars((list) => list.map((car) => (car._id || car.id) === vehicleId ? { ...car, ownerId } : car));
            setOwnerVehicle(null);
          }}
        />
      )}
      {dialogOpen && (
        <Overlay
          title={editingCar ? "Edit Car" : "Add New Vehicle"}
          onClose={() => setDialogOpen(false)}
          className="car-editor-dialog vehicle-create-page"
        >
          <form onSubmit={handleSave} noValidate className="car-editor-form vehicle-create-form">
            <div className="car-editor-body">
              <p className="car-editor-intro">
                Add ownership, seating and registration details to keep your fleet records up to date.
              </p>
              {!editingCar && !ws.demo && <div className="car-owner-onboarding vehicle-form-section">
                <header className="vehicle-section-heading"><h3>Owner assignment</h3></header>
                <div className="vehicle-owner-modes" role="group" aria-label="Owner assignment method">
                  <label style={{ display: "flex", gap: 5, alignItems: "center" }}>
                    <input type="radio" name="owner-mode" checked={ownerAssignMode === "connected"} onChange={() => setOwnerAssignMode("connected")} />
                    Connected Owner (Owner API)
                  </label>
                  <label style={{ display: "flex", gap: 5, alignItems: "center" }}>
                    <input type="radio" name="owner-mode" checked={ownerAssignMode === "existing"} onChange={() => setOwnerAssignMode("existing")} />
                    Select Existing Owner
                  </label>
                  <label style={{ display: "flex", gap: 5, alignItems: "center" }}>
                    <input type="radio" name="owner-mode" checked={ownerAssignMode === "new"} onChange={() => setOwnerAssignMode("new")} />
                    Register New Owner
                  </label>
                </div>

                {ownerAssignMode === "connected" ? (
                  <>
                    <label>Assign connected owner<select value={ownerConnectionId} disabled={saving} onChange={e => setOwnerConnectionId(e.target.value)} required><option value="">Select an owner</option>{connectedOwners.map(owner => <option key={owner.id} value={owner.id}>{owner.owner?.name || "Owner"}{owner.owner?.companyName ? ` - ${owner.owner.companyName}` : ""}</option>)}</select></label>
                    {!connectedOwners.length && <p>Connect an owner under Owners → Owner API Plugin first, or choose Select Existing / Register New Owner.</p>}
                    <label>Vehicle photos (JPG, PNG or WebP, up to 8)<input type="file" accept="image/jpeg,image/png,image/webp" multiple disabled={saving} onChange={e => { const files = Array.from(e.target.files || []); if (files.length > 8 || files.some(file => file.size > 5 * 1024 * 1024)) { setFormError("Choose up to 8 photos, maximum 5 MB each."); e.target.value = ""; return; } setPhotoFiles(files); setFormError(""); }} /></label>
                    <div className="car-owner-photo-previews" aria-label="Selected vehicle photos">{photoPreviews.map((src, index) => <img key={src} src={src} alt={`Selected vehicle photo ${index + 1}`} />)}</div>
                    <p>The vehicle is linked to this owner immediately. No Admin approval is required.</p>
                  </>
                ) : ownerAssignMode === "existing" ? (
                  <label>
                    Select Existing Vehicle Owner *
                    <select value={selectedExistingOwnerId} disabled={saving} onChange={e => setSelectedExistingOwnerId(e.target.value)}>
                      <option value="">Select existing owner…</option>
                      {ownerDirectory.map(o => (
                        <option key={o.id} value={o.id}>{o.name} ({o.phone || o.email}) — {o.referenceCode}</option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <div className="car-editor-row">
                    <label>
                      Owner Name *
                      <input type="text" value={newOwnerForm.name} onChange={e => setNewOwnerForm({ ...newOwnerForm, name: e.target.value })} placeholder="Full name" />
                    </label>
                    <label>
                      Owner Mobile Number *
                      <input type="tel" value={newOwnerForm.mobile} onChange={e => setNewOwnerForm({ ...newOwnerForm, mobile: e.target.value })} placeholder="10-digit mobile" />
                    </label>
                    <label>
                      Owner Email (Optional)
                      <input type="email" value={newOwnerForm.email} onChange={e => setNewOwnerForm({ ...newOwnerForm, email: e.target.value })} placeholder="owner@example.com" />
                    </label>
                  </div>
                )}

                {ownerAssignMode !== "connected" && (
                  <div className="car-editor-row" style={{ marginTop: 8 }}>
                    <label>
                      Fuel Type
                      <select value={formData.fuelType} onChange={e => setFormData({ ...formData, fuelType: e.target.value as any })}>
                        <option value="Diesel">Diesel</option>
                        <option value="Petrol">Petrol</option>
                        <option value="CNG">CNG</option>
                        <option value="Electric">Electric</option>
                        <option value="Hybrid">Hybrid</option>
                        <option value="Other">Other</option>
                      </select>
                    </label>
                    <label>
                      Operating State (Optional)
                      <input type="text" value={formData.operatingState} onChange={e => setFormData({ ...formData, operatingState: e.target.value })} placeholder="e.g. Maharashtra, Chhattisgarh" />
                    </label>
                    <label>
                      Permit Type
                      <select value={formData.permitType} onChange={e => setFormData({ ...formData, permitType: e.target.value })}>
                        <option value="Commercial">Commercial Permit</option>
                        <option value="Tourist">Tourist Permit</option>
                        <option value="National">National Permit</option>
                        <option value="State">State Permit</option>
                      </select>
                    </label>
                  </div>
                )}
              </div>}
              <section className="vehicle-form-section"><header className="vehicle-section-heading"><h3>Vehicle configuration</h3></header>
              <fieldset className="vehicle-type-picker">
                <legend>Vehicle type</legend>
                {(["Car", "Mini Bus", "Bus"] as const).map((type) => (
                  <label key={type}>
                    <input type="radio" name="vehicle-type" checked={vehicleType === type} disabled={saving}
                      onChange={() => {
                        setFormData((data) => ({ ...data, vehicleCategory: type === "Car" ? "4-Passenger Sedan" : type }));
                        setLayoutId("");
                      }} />
                    {type}
                  </label>
                ))}
              </fieldset>
              {!editingCar && <label>
                Seat layout
                <select value={layoutId} required={custom} onChange={(event) => {
                  const next = layouts.find(layout => layout._id === event.target.value);
                  setLayoutId(event.target.value);
                  if (next && vehicleType === "Car") {
                    const passengers = next.seats.length - 1;
                    setFormData(data => ({ ...data, vehicleCategory: passengers === 4 ? "4-Passenger Sedan" : passengers === 7 ? "7-Passenger MUV" : "Custom Car" }));
                  }
                }}>
                  <option value="">{custom ? "Select a saved layout" : "Use standard car layout"}</option>
                  {layouts.filter((layout) => layout.vehicleType === vehicleType).map((layout) => (
                    <option value={layout._id} key={layout._id}>{layout.name} ({layout.seats.length - 1} passengers)</option>
                  ))}
                </select>
                {selectedLayout ? <small>{selectedLayout.seats.length - 1} passenger seats + 1 driver seat</small>
                  : !layouts.some((layout) => layout.vehicleType === vehicleType) &&
                    <small>Create a {vehicleType} template in Seat Layout Designer first.</small>}
              </label>}

              </section>
              {formError && (
                <div className="counter-alert error" role="alert">
                  <AlertTriangle size={16} />
                  <span>{formError}</span>
                </div>
              )}

              <section className="vehicle-form-section"><header className="vehicle-section-heading"><h3>Registration details</h3></header>
              <label>
                Vehicle Registration Number
                <input
                  type="text"
                  required
                  placeholder="e.g. DL-01-AB-1234"
                  value={formData.registrationNumber}
                  onChange={(e) => setFormData({ ...formData, registrationNumber: e.target.value.toUpperCase() })}
                />
              </label>

              <div className="car-editor-row">
                <label>
                  {vehicleType} Make
                  <input
                    type="text"
                    required
                    placeholder={vehicleType === "Car" ? "e.g. Maruti Suzuki, Toyota" : "e.g. Tata, Force"}
                    value={formData.make}
                    onChange={(e) => setFormData({ ...formData, make: e.target.value })}
                  />
                </label>
                <label>
                  {vehicleType} Model
                  <input
                    type="text"
                    required
                    placeholder={vehicleType === "Car" ? "e.g. Dzire, Innova Crysta" : vehicleType === "Mini Bus" ? "e.g. Traveller" : "e.g. Starbus"}
                    value={formData.model}
                    onChange={(e) => setFormData({ ...formData, model: e.target.value })}
                  />
                </label>
              </div>

              <div className="car-editor-row">
                {vehicleType === "Car" && !selectedLayout && <label>
                  Car Category
                  <select
                    value={formData.vehicleCategory}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        vehicleCategory: e.target.value as "4-Passenger Sedan" | "7-Passenger MUV" | "Custom Car" | "Mini Bus" | "Bus",
                      })
                    }
                  >
                    <option value="4-Passenger Sedan">4-Passenger Sedan</option>
                    <option value="7-Passenger MUV">7-Passenger MUV</option>
                    <option value="Custom Car">Car with custom capacity</option>
                  </select>
                </label>}
                <label>
                  Model Year
                  <input
                    type="number"
                    min="2010"
                    max="2030"
                    value={formData.year}
                    onChange={(e) => setFormData({ ...formData, year: Number(e.target.value) })}
                  />
                </label>
              </div>

              <div className="car-editor-row">
                <label>
                  Color (Optional)
                  <input
                    type="text"
                    placeholder="e.g. White, Silver"
                    value={formData.color}
                    onChange={(e) => setFormData({ ...formData, color: e.target.value })}
                  />
                </label>
                <label>
                  Status
                  <select
                    value={formData.status}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        status: e.target.value as "Active" | "Inactive" | "Maintenance",
                      })
                    }
                  >
                    <option value="Active">Active</option>
                    <option value="Inactive">Inactive</option>
                    <option value="Maintenance">Maintenance</option>
                  </select>
                </label>
              </div>


              <div className="car-editor-capacity">
                <ShieldCheck size={18} />
                <div>
                  <strong>Passenger capacity:</strong> Driver seat is always non-bookable.
                  {selectedLayout ? " Its seat positions come from the selected layout." : custom ? " Select a saved layout above." : formData.vehicleCategory === "4-Passenger Sedan"
                    ? " Exactly 4 passenger seats will be bookable."
                    : " Exactly 7 passenger seats will be bookable."}
                </div>
              </div>
              </section>
            </div>

            <div className="car-editor-footer">
              <button type="button" className="btn secondary" onClick={() => setDialogOpen(false)}>
                Cancel
              </button>
              <button type="submit" className="btn primary" disabled={saving}>
                {saving ? "Saving…" : "Save " + vehicleType}
              </button>
            </div>
          </form>
        </Overlay>
      )}
    </div>
  );
}
