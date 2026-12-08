import { useEffect, useState } from "react";
import { Eye, EyeOff, Users, Network, ShieldCheck, ArrowRight } from "lucide-react";
import "./admin-owners.css";
import { AdminOwnerWorkspaceContent } from "./AdminOwnerWorkspaceContent";
import { AdminOwnerConnections } from "./AdminOwnerConnections";
import { api, type Identity } from "../../api/client";
import { EmergencyWorkflowPanel } from "../../../../integrations/owner-emergency/EmergencyWorkflowPanel";
import { canPlatform } from "../platform/PlatformWorkspace";

const ALL_OWNER_PERMISSIONS = [
  { key: "bookings:view", label: "View Bookings" },
  { key: "refunds:view", label: "View Refunds" },
  { key: "vehicles:submit", label: "Submit New Vehicles" },
  { key: "vehicles:edit", label: "Edit Vehicle Profile" },
  { key: "finance:view", label: "View Revenue & Finance" },
  { key: "settlements:view", label: "View Settlements" },
  { key: "reports:export", label: "Export Reports" },
  { key: "maintenance:view", label: "View Maintenance" },
  { key: "maintenance:manage", label: "Manage Maintenance" },
  { key: "documents:view", label: "View Compliance Documents" },
  { key: "documents:manage", label: "Manage Compliance Documents" },
  { key: "drivers:manage", label: "Manage Drivers & Staff" },
  { key: "fuel:manage", label: "Manage Fuel Logs" },
  { key: "inspections:manage", label: "Manage Safety Inspections" },
  { key: "expenses:manage", label: "Manage Vehicle Expenses" },
  { key: "tracking:view", label: "View Live Fleet Tracking" },
  { key: "tracking:manage", label: "Manage GPS Devices" },
  { key: "emergency:view", label: "View Emergency Incidents" },
  { key: "emergency:manage", label: "Manage Breakdowns & SOS" },
  { key: "providers:manage", label: "Manage Service Providers" },
  { key: "replacements:manage", label: "Coordinate Replacements" },
  { key: "claims:manage", label: "Manage Insurance Claims" },
] as const;

const inr = (paise = 0) =>
  `₹${(Math.round(Number(paise || 0)) / 100).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

export function AdminOwnersPanel({ user }: { user: Identity }) {
  const canWrite = canPlatform(user, "platform:operators:write");
  const canVerify = canPlatform(user, "platform:verification:write");

  const [tab, setTab] = useState<"owners" | "submissions" | "emergency">("owners");
  const [emergencyData, setEmergencyData] = useState<any | null>(null);
  const [provForm, setProvForm] = useState({
    businessName: "",
    category: "Towing Service",
    contactNumber: "",
    address: "",
    city: "",
    latitude: "",
    longitude: "",
  });
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [verificationFilter, setVerificationFilter] = useState("");
  const [ownersData, setOwnersData] = useState<{
    pendingVehicleSubmissionsCount: number;
    items: any[];
    total: number;
  }>({ pendingVehicleSubmissionsCount: 0, items: [], total: 0 });
  const [submissions, setSubmissions] = useState<any[]>([]);
  const [operators, setOperators] = useState<any[]>([]);
  const [platformCars, setPlatformCars] = useState<any[]>([]);

  const [selectedOwnerId, setSelectedOwnerId] = useState<string | null>(null);
  const [ownerDetail, setOwnerDetail] = useState<any | null>(null);
  const [detailTab, setDetailTab] = useState<
    "overview" | "assignments" | "agreements" | "finance" | "fleet" | "settlements" | "audit"
  >("overview");
  const [ownerBookingsRev, setOwnerBookingsRev] = useState<any | null>(null);
  const [ownerFleetData, setOwnerFleetData] = useState<any | null>(null);
  const [ownerExpensesData, setOwnerExpensesData] = useState<any | null>(null);

  const [showCreate, setShowCreate] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Forms
  const [showOwnerPassword, setShowOwnerPassword] = useState(false);
  const [createForm, setCreateForm] = useState({
    name: "",
    email: "",
    password: "",
    phone: "",
    companyName: "",
    city: "",
    state: "",
    operatorId: "",
    verificationStatus: "Verified",
    status: "Active",
    reason: "Initial independent vehicle owner onboarding",
  });

  const [permDraft, setPermDraft] = useState<string[]>([]);
  const [assignForm, setAssignForm] = useState({
    vehicleId: "",
    vehicleKind: "Car",
    operatorId: "",
    notes: "",
    reason: "Admin vehicle assignment update",
  });
  const [agreementForm, setAgreementForm] = useState({
    operatorId: "",
    vehicleId: "",
    modelType: "REVENUE_SHARE",
    ownerShareBps: 8000,
    operatorCommissionBps: 0,
    platformFeeBps: 500,
    taxRateBps: 0,
    fixedRentalPaise: 0,
    perTripPaise: 0,
    reason: "Standard commercial agreement",
  });
  const [settlementForm, setSettlementForm] = useState({
    operatorId: "",
    periodFrom: new Date().toISOString().slice(0, 8) + "01",
    periodTo: new Date().toISOString().slice(0, 10),
    paidPaise: 0,
    paymentMethod: "BANK_TRANSFER",
    transactionReference: "",
    status: "Paid",
    reason: "Periodic owner settlement",
  });

  async function loadOwners() {
    setError(null);
    try {
      const qs = new URLSearchParams({
        ...(search.trim() ? { search: search.trim() } : {}),
        ...(statusFilter ? { status: statusFilter } : {}),
        ...(verificationFilter ? { verificationStatus: verificationFilter } : {}),
      });
      const [ownersRes, opsRes, subRes, carsRes, emgRes] = await Promise.all([
        api<any>(`/platform/owners?${qs}`),
        api<any[]>("/platform/operators?limit=100"),
        api<any[]>("/platform/owners/vehicle-submissions?status=All"),
        api<any[]>("/platform/cars?limit=100").catch(() => ({ data: [] })),
        api<any>("/platform/owners/emergency/overview").catch(() => ({ data: null })),
      ]);
      setOwnersData(ownersRes.data);
      setOperators(opsRes.data || []);
      setSubmissions(subRes.data || []);
      setPlatformCars(carsRes.data || []);
      setEmergencyData(emgRes.data || null);
    } catch (e: any) {
      setError(e?.message || "Failed to load vehicle owners");
    }
  }

  async function loadOwnerDetail(ownerId: string) {
    setSelectedOwnerId(ownerId);
    setError(null);
    try {
      const [detailRes, revRes, fleetRes, expRes] = await Promise.all([
        api<any>(`/platform/owners/${ownerId}`),
        api<any>(`/platform/owners/${ownerId}/bookings-revenue`).catch(() => ({
          data: null,
        })),
        api<any>(`/platform/owners/${ownerId}/fleet-compliance`).catch(() => ({
          data: null,
        })),
        api<any>(`/platform/owners/${ownerId}/expenses`).catch(() => ({
          data: null,
        })),
      ]);
      setOwnerDetail(detailRes.data);
      setPermDraft(detailRes.data?.profile?.permissions || []);
      setOwnerBookingsRev(revRes.data);
      setOwnerFleetData(fleetRes.data);
      setOwnerExpensesData(expRes.data);
      if (!assignForm.operatorId && operators[0]?.id) {
        setAssignForm((f) => ({ ...f, operatorId: operators[0].id }));
      }
      if (!agreementForm.operatorId && operators[0]?.id) {
        setAgreementForm((f) => ({ ...f, operatorId: operators[0].id }));
      }
      if (!settlementForm.operatorId && operators[0]?.id) {
        setSettlementForm((f) => ({ ...f, operatorId: operators[0].id }));
      }
    } catch (e: any) {
      setError(e?.message || "Failed to load owner profile");
    }
  }

  useEffect(() => {
    void loadOwners();
  }, [statusFilter, verificationFilter]);

  async function handleCreateOwner(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await api("/platform/owners", {
        method: "POST",
        body: JSON.stringify({
          ...Object.fromEntries(Object.entries(createForm).filter(([key]) => key !== "operatorId")),
        }),
      });
      setNotice("Vehicle owner account created.");
      setShowCreate(false);
      setCreateForm({
        name: "",
        email: "",
        password: "",
        phone: "",
        companyName: "",
        city: "",
        state: "",
        operatorId: "",
        verificationStatus: "Verified",
        status: "Active",
        reason: "Initial independent vehicle owner onboarding",
      });
      await loadOwners();
    } catch (err: any) {
      setError(err?.message || "Could not create owner");
    } finally {
      setBusy(false);
    }
  }

  async function handleUpdateOwner(patch: Record<string, unknown>) {
    if (!selectedOwnerId) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api<any>(`/platform/owners/${selectedOwnerId}`, {
        method: "PATCH",
        body: JSON.stringify(patch),
      });
      setOwnerDetail(res.data);
      setPermDraft(res.data?.profile?.permissions || []);
      setNotice("Owner settings updated.");
      await loadOwners();
    } catch (e: any) {
      setError(e?.message || "Failed to update owner");
    } finally {
      setBusy(false);
    }
  }


  return (
    <section className="platform-section admin-owners">
      <header className="admin-owners-intro">
        <div><span className="admin-owners-eyebrow">FLEET PARTNERS</span><h2>Owners, connected.</h2><p>Manage owner accounts, vehicle records and operator connections.</p></div>
        <span className="admin-owners-intro-icon"><Users size={30} aria-hidden="true" /></span>
      </header>
      <div className="admin-owner-flow" aria-label="Owner onboarding flow">
        <span><Users size={18} aria-hidden="true" /> Create accounts</span><ArrowRight size={16} aria-hidden="true" />
        <span><Network size={18} aria-hidden="true" /> Owner approves operator</span><ArrowRight size={16} aria-hidden="true" />
        <span><ShieldCheck size={18} aria-hidden="true" /> View fleet & documents</span>
      </div>
      <div className="platform-kpis">
        <div>
          <span>Total Owners</span>
          <strong>{ownersData.total}</strong>
        </div>
        <div>
          <span>Pending Vehicle Requests</span>
          <strong>{ownersData.pendingVehicleSubmissionsCount}</strong>
        </div>
        <div>
          <span>Active Owners (Page)</span>
          <strong>
            {ownersData.items.filter((i) => i.status === "Active").length}
          </strong>
        </div>
        <div>
          <span>Outstanding Payouts (Page)</span>
          <strong>
            {inr(
              ownersData.items.reduce(
                (acc, i) => acc + Number(i.pendingSettlementPaise || 0),
                0,
              ),
            )}
          </strong>
        </div>
      </div>

      {notice && (
        <div
          style={{
            padding: "10px 14px",
            borderRadius: 8,
            background: "#ecfdf5",
            color: "#065f46",
            border: "1px solid #a7f3d0",
          }}
        >
          {notice}
        </div>
      )}
      {error && (
        <div
          role="alert"
          style={{
            padding: "10px 14px",
            borderRadius: 8,
            background: "#fef2f2",
            color: "#991b1b",
            border: "1px solid #fecaca",
          }}
        >
          {error}
        </div>
      )}

      <div className="admin-owner-toolbar">
        <button
          className={`btn ${tab === "owners" ? "primary" : ""}`}
          onClick={() => setTab("owners")}
        >
          Vehicle Owners ({ownersData.total})
        </button>
        <button
          className={`btn ${tab === "submissions" ? "primary" : ""}`}
          onClick={() => setTab("submissions")}
        >
          Vehicle activity ({submissions.length})
        </button>
        <button
          className={`btn ${tab === "emergency" ? "primary" : ""}`}
          onClick={() => setTab("emergency")}
        >
          Platform Emergency Monitor ({emergencyData?.summary?.activeIncidentsCount || 0})
        </button>
        {canWrite && (
          <button
            className="btn primary"
            style={{ marginLeft: "auto" }}
            onClick={() => setShowCreate((v) => !v)}
          >
            {showCreate ? "Close Form" : "+ Create Owner Account"}
          </button>
        )}
      </div>

      {showCreate && (
        <form
          onSubmit={handleCreateOwner}
          className="panel admin-owner-create"
          style={{ padding: 18, display: "grid", gap: 12 }}
        >
          <h3 style={{ margin: 0 }}>Create Independent Vehicle Owner</h3>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))",
              gap: 12,
            }}
          >
            <label>
              Full Name *
              <input
                required
                value={createForm.name}
                onChange={(e) => setCreateForm({ ...createForm, name: e.target.value })}
              />
            </label>
            <label>
              Login Email *
              <input
                type="email"
                required
                value={createForm.email}
                onChange={(e) => setCreateForm({ ...createForm, email: e.target.value })}
              />
            </label>
            <label>
              Password *
              <div style={{ position: "relative" }}><input
                style={{ paddingRight: 44, width: "100%" }}
                type={showOwnerPassword ? "text" : "password"}
                autoComplete="new-password"
                required
                minLength={4}
                value={createForm.password}
                onChange={(e) => setCreateForm({ ...createForm, password: e.target.value })}
              /><button type="button" aria-label={showOwnerPassword ? "Hide owner password" : "Show owner password"} aria-pressed={showOwnerPassword} onClick={() => setShowOwnerPassword(v => !v)} style={{ position: "absolute", right: 8, top: "50%", transform: "translateY(-50%)", background: "transparent", border: 0, cursor: "pointer" }}>{showOwnerPassword ? <EyeOff size={18} /> : <Eye size={18} />}</button></div>
              <small>At least 4 characters; numbers, letters, or a mix.</small>
            </label>
            <label>
              Phone
              <input
                value={createForm.phone}
                onChange={(e) => setCreateForm({ ...createForm, phone: e.target.value })}
              />
            </label>
            <label>
              Company / Fleet Name
              <input
                value={createForm.companyName}
                onChange={(e) =>
                  setCreateForm({ ...createForm, companyName: e.target.value })
                }
              />
            </label>
            <label>
              Verification
              <select
                value={createForm.verificationStatus}
                onChange={(e) =>
                  setCreateForm({ ...createForm, verificationStatus: e.target.value })
                }
              >
                <option value="Verified">Verified</option>
                <option value="Pending">Pending</option>
                <option value="Rejected">Rejected</option>
              </select>
            </label>
            <label>
              Audit Reason *
              <input
                required
                minLength={3}
                value={createForm.reason}
                onChange={(e) => setCreateForm({ ...createForm, reason: e.target.value })}
              />
            </label>
          </div>
          <div>
            <button className="btn primary" disabled={busy}>
              {busy ? "Creating..." : "Create Owner Account"}
            </button>
          </div>
        </form>
      )}

      {tab === "emergency" ? (
        <div className="panel" style={{ padding: 18, display: "grid", gap: 16 }}>
          <EmergencyWorkflowPanel request={api} base="/platform/owners/emergency" canManage={canWrite} canInspect={canVerify} canApprove={canVerify} />
          <div style={{ display: "flex", gap: 16, flexWrap: "wrap" }}>
            <div><strong>Active Incidents:</strong> {emergencyData?.summary?.activeIncidentsCount || 0}</div>
            <div><strong>Critical SOS:</strong> {emergencyData?.summary?.criticalSosCount || 0}</div>
            <div><strong>Open Breakdowns:</strong> {emergencyData?.summary?.openBreakdownsCount || 0}</div>
            <div><strong>Pending Replacements:</strong> {emergencyData?.summary?.pendingReplacementsCount || 0}</div>
            <div><strong>Insurance Claims:</strong> {emergencyData?.summary?.claimsCount || 0}</div>
          </div>

          {canWrite && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await api("/platform/owners/emergency/providers", {
                  method: "POST",
                  body: JSON.stringify({ ...provForm, latitude: Number(provForm.latitude), longitude: Number(provForm.longitude) }),
                });
                setNotice("Platform-verified emergency service provider added.");
                setProvForm((f) => ({ ...f, businessName: "", contactNumber: "", address: "", city: "" }));
                await loadOwners();
              }}
              style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 10 }}
            >
              <input required placeholder="Verified Provider Name *" value={provForm.businessName} onChange={(e) => setProvForm({ ...provForm, businessName: e.target.value })} />
              <select value={provForm.category} onChange={(e) => setProvForm({ ...provForm, category: e.target.value })}>
                <option value="Towing Service">Towing Service</option>
                <option value="Mechanic">Mechanic</option>
                <option value="Authorized Service Centre">Authorized Service Centre</option>
                <option value="Ambulance Contact">Ambulance Contact</option>
              </select>
              <input required placeholder="Phone *" value={provForm.contactNumber} onChange={(e) => setProvForm({ ...provForm, contactNumber: e.target.value })} />
              <input required placeholder="City *" value={provForm.city} onChange={(e) => setProvForm({ ...provForm, city: e.target.value })} />
              <input required placeholder="Address *" value={provForm.address} onChange={(e) => setProvForm({ ...provForm, address: e.target.value })} />
              <input required aria-label="Provider latitude" type="number" min="-90" max="90" step="any" value={provForm.latitude} onChange={(e) => setProvForm({ ...provForm, latitude: e.target.value })} />
              <input required aria-label="Provider longitude" type="number" min="-180" max="180" step="any" value={provForm.longitude} onChange={(e) => setProvForm({ ...provForm, longitude: e.target.value })} />
              <button type="submit" className="btn primary">Add Verified Provider</button>
            </form>
          )}

          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>SOS Ref</th><th>Type</th><th>Severity</th><th>Status</th><th>Reported</th></tr>
              </thead>
              <tbody>
                {(emergencyData?.incidents || []).slice(0, 25).map((i: any) => (
                  <tr key={i.id}>
                    <td><strong>{i.sosReference}</strong></td>
                    <td>{i.incidentType}</td>
                    <td>{i.severity}</td>
                    <td>{i.status}</td>
                    <td>{new Date(i.reportedAt).toLocaleString()}</td>
                  </tr>
                ))}
                {!(emergencyData?.incidents || []).length && (
                  <tr><td colSpan={5} style={{ textAlign: "center", padding: 18 }}>No platform emergency incidents logged.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : tab === "submissions" ? (
        <div className="panel">
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Submitted</th>
                  <th>Owner</th>
                  <th>Action</th>
                  <th>Registration</th>
                  <th>Category / Capacity</th>
                  <th>Status</th>
                  <th>Details</th>
                </tr>
              </thead>
              <tbody>
                {submissions.map((s) => (
                  <tr key={s.id}>
                    <td>{new Date(s.createdAt).toLocaleDateString()}</td>
                    <td>
                      <strong>{s.ownerName}</strong>
                      <div style={{ fontSize: 12, color: "var(--muted)" }}>
                        {s.ownerEmail}
                      </div>
                    </td>
                    <td>{s.action}</td>
                    <td>{s.payload?.registrationNumber || s.vehicleId || "—"}</td>
                    <td>
                      {s.payload?.vehicleCategory || "—"} (
                      {s.payload?.seatingCapacity || "—"} seats)
                    </td>
                    <td>{s.status}{s.ownershipConfirmation === "Pending" && <div>Awaiting owner confirmation</div>}</td>
                    <td>
                      {s.reviewReason || (s.ownershipConfirmation === "Pending" ? "Awaiting owner confirmation" : "Vehicle record")}
                    </td>
                  </tr>
                ))}
                {!submissions.length && (
                  <tr>
                    <td colSpan={7} style={{ textAlign: "center", padding: 24 }}>
                      No vehicle submissions yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="panel">
          <div className="platform-filters-v5">
            <label>
              Search
              <div className="platform-search-control">
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Name, email, company..."
                />
                <button className="btn" onClick={() => void loadOwners()}>
                  Go
                </button>
              </div>
            </label>
            <label>
              Status
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
              >
                <option value="">All</option>
                <option value="Active">Active</option>
                <option value="Inactive">Inactive</option>
                <option value="Suspended">Suspended</option>
              </select>
            </label>
            <label>
              Verification
              <select
                value={verificationFilter}
                onChange={(e) => setVerificationFilter(e.target.value)}
              >
                <option value="">All</option>
                <option value="Verified">Verified</option>
                <option value="Pending">Pending</option>
                <option value="Rejected">Rejected</option>
              </select>
            </label>
          </div>

          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Owner</th>
                  <th>Verification</th>
                  <th>Status</th>
                  <th>Vehicles</th>
                  <th>Operators</th>
                  <th>Paid / Pending</th>
                  <th>Manage</th>
                </tr>
              </thead>
              <tbody>
                {ownersData.items.map((o) => (
                  <tr key={o.id}>
                    <td>
                      <strong>{o.name}</strong>
                      <div style={{ fontSize: 12, color: "var(--muted)" }}>
                        {o.email} {o.companyName ? `· ${o.companyName}` : ""}
                      </div>
                    </td>
                    <td><span className={`admin-owner-badge ${o.verificationStatus === "Verified" ? "positive" : "neutral"}`}>{o.verificationStatus}</span></td>
                    <td><span className={`admin-owner-badge ${o.status === "Active" ? "positive" : "neutral"}`}>{o.status}</span></td>
                    <td>{o.activeVehiclesCount}</td>
                    <td>{o.activeOperatorsCount}</td>
                    <td>
                      {inr(o.settledPaidPaise)} / {inr(o.pendingSettlementPaise)}
                    </td>
                    <td>
                      <button
                        className="btn"
                        onClick={() => void loadOwnerDetail(o.id)}
                      >
                        Manage
                      </button>
                    </td>
                  </tr>
                ))}
                {!ownersData.items.length && (
                  <tr>
                    <td colSpan={7} style={{ textAlign: "center", padding: 24 }}>
                      No vehicle owner accounts found.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <AdminOwnerWorkspaceContent ownerId={selectedOwnerId} canWrite={canWrite} />
      {ownerDetail && selectedOwnerId && <AdminOwnerConnections ownerId={selectedOwnerId} canWrite={canWrite} />}
      {ownerDetail && (
        <div className="panel" style={{ padding: 18, display: "grid", gap: 14 }}>
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              flexWrap: "wrap",
              gap: 10,
            }}
          >
            <div>
              <h3 style={{ margin: 0 }}>{ownerDetail.profile.name}</h3>
              <span style={{ fontSize: 13, color: "var(--muted)" }}>
                {ownerDetail.profile.email} · Verification:{" "}
                {ownerDetail.profile.verificationStatus} · Status:{" "}
                {ownerDetail.profile.status}
              </span>
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {canWrite && ownerDetail.profile.status !== "Active" && (
                <button
                  className="btn primary"
                  disabled={busy}
                  onClick={() =>
                    handleUpdateOwner({
                      status: "Active",
                      verificationStatus: "Verified",
                      reason: "Admin activated owner",
                    })
                  }
                >
                  Activate & Verify
                </button>
              )}
              {canWrite && ownerDetail.profile.status === "Active" && (
                <button
                  className="btn"
                  disabled={busy}
                  onClick={() =>
                    handleUpdateOwner({
                      status: "Inactive",
                      reason: "Admin deactivated owner",
                    })
                  }
                >
                  Deactivate
                </button>
              )}
              <button
                className="btn"
                onClick={() => {
                  setSelectedOwnerId(null);
                  setOwnerDetail(null);
                }}
              >
                Close
              </button>
            </div>
          </div>

          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {(
              [
                ["overview", "Permissions & Profile"],
                ["assignments", "Vehicles & Operators"],
                ["agreements", "Commercial Agreements"],
                ["finance", "Bookings & Revenue"],
                ["fleet", "Fleet, Compliance & Docs"],
                ["settlements", "Settlements"],
                ["audit", "Audit Logs"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                className={`btn ${detailTab === key ? "primary" : ""}`}
                onClick={() => setDetailTab(key)}
              >
                {label}
              </button>
            ))}
          </div>

          {detailTab === "overview" && (
            <div style={{ display: "grid", gap: 12 }}>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))",
                  gap: 8,
                }}
              >
                {ALL_OWNER_PERMISSIONS.map((perm) => {
                  const checked = permDraft.includes(perm.key);
                  return (
                    <label
                      key={perm.key}
                      style={{
                        display: "flex",
                        gap: 8,
                        alignItems: "center",
                        padding: 8,
                        border: "1px solid var(--border)",
                        borderRadius: 6,
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={!canWrite}
                        onChange={() =>
                          setPermDraft((prev) =>
                            checked
                              ? prev.filter((p) => p !== perm.key)
                              : [...prev, perm.key],
                          )
                        }
                      />
                      <span>{perm.label}</span>
                    </label>
                  );
                })}
              </div>
              {canWrite && (
                <div>
                  <button
                    className="btn primary"
                    disabled={busy}
                    onClick={() =>
                      handleUpdateOwner({
                        permissions: permDraft,
                        reason: "Admin updated owner permissions",
                      })
                    }
                  >
                    Save Permissions
                  </button>
                </div>
              )}
            </div>
          )}

          {detailTab === "assignments" && (
            <div style={{ display: "grid", gap: 14 }}>
              {canWrite && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setBusy(true);
                    setError(null);
                    try {
                      await api(
                        `/platform/owners/${selectedOwnerId}/assignments`,
                        {
                          method: "POST",
                          body: JSON.stringify(assignForm),
                        },
                      );
                      setNotice("Vehicle assignment recorded.");
                      await loadOwnerDetail(selectedOwnerId!);
                      await loadOwners();
                    } catch (err: any) {
                      setError(err?.message || "Assignment failed");
                    } finally {
                      setBusy(false);
                    }
                  }}
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
                    gap: 10,
                    alignItems: "end",
                  }}
                >
                  <label>
                    Vehicle *
                    <select
                      required
                      value={assignForm.vehicleId}
                      onChange={(e) =>
                        setAssignForm({ ...assignForm, vehicleId: e.target.value })
                      }
                    >
                      <option value="">Select vehicle...</option>
                      {platformCars.map((c: any) => (
                        <option key={c.id || c._id} value={c.id || c._id}>
                          {c.registrationNumber || c.registration} ({c.make}{" "}
                          {c.model})
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Operator *
                    <select
                      required
                      value={assignForm.operatorId}
                      onChange={(e) =>
                        setAssignForm({ ...assignForm, operatorId: e.target.value })
                      }
                    >
                      <option value="">Select operator...</option>
                      {operators.map((op: any) => (
                        <option key={op.id || op._id} value={op.id || op._id}>
                          {op.company}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Reason *
                    <input
                      required
                      value={assignForm.reason}
                      onChange={(e) =>
                        setAssignForm({ ...assignForm, reason: e.target.value })
                      }
                    />
                  </label>
                  <button className="btn primary" disabled={busy}>
                    Assign Vehicle
                  </button>
                </form>
              )}

              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Vehicle</th>
                      <th>Operator</th>
                      <th>Start Date</th>
                      <th>End Date</th>
                      <th>Status</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ownerDetail.assignments.map((a: any) => (
                      <tr key={a.id}>
                        <td>
                          {a.vehicleRegistration} ({a.vehicleKind})
                        </td>
                        <td>{a.operatorName}</td>
                        <td>{new Date(a.startDate).toLocaleDateString()}</td>
                        <td>
                          {a.endDate
                            ? new Date(a.endDate).toLocaleDateString()
                            : "Active"}
                        </td>
                        <td>{a.status}</td>
                        <td>
                          {a.status === "Active" && canWrite && (
                            <button
                              className="btn"
                              disabled={busy}
                              onClick={async () => {
                                await api(
                                  `/platform/owners/assignments/${a.id}/end`,
                                  {
                                    method: "POST",
                                    body: JSON.stringify({
                                      reason: "Ended by admin",
                                    }),
                                  },
                                );
                                await loadOwnerDetail(selectedOwnerId!);
                              }}
                            >
                              End
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {detailTab === "agreements" && (
            <div style={{ display: "grid", gap: 14 }}>
              {canWrite && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setBusy(true);
                    try {
                      await api(`/platform/owners/${selectedOwnerId}/agreements`, {
                        method: "POST",
                        body: JSON.stringify({
                          ...agreementForm,
                          vehicleId: agreementForm.vehicleId || null,
                        }),
                      });
                      setNotice("Commercial agreement saved.");
                      await loadOwnerDetail(selectedOwnerId!);
                    } catch (err: any) {
                      setError(err?.message || "Failed to save agreement");
                    } finally {
                      setBusy(false);
                    }
                  }}
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))",
                    gap: 10,
                    alignItems: "end",
                  }}
                >
                  <label>
                    Operator *
                    <select
                      required
                      value={agreementForm.operatorId}
                      onChange={(e) =>
                        setAgreementForm({
                          ...agreementForm,
                          operatorId: e.target.value,
                        })
                      }
                    >
                      <option value="">Select operator...</option>
                      {operators.map((op) => (
                        <option key={op.id || op._id} value={op.id || op._id}>
                          {op.company}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Model
                    <select
                      value={agreementForm.modelType}
                      onChange={(e) =>
                        setAgreementForm({
                          ...agreementForm,
                          modelType: e.target.value,
                        })
                      }
                    >
                      <option value="REVENUE_SHARE">Revenue Share</option>
                      <option value="COMMISSION">Operator Commission</option>
                      <option value="FIXED_RENTAL">Fixed Rental</option>
                      <option value="PER_TRIP">Per Trip Fee</option>
                    </select>
                  </label>
                  <label>
                    Owner Share (bps, 8000 = 80%)
                    <input
                      type="number"
                      min={0}
                      max={10000}
                      value={agreementForm.ownerShareBps}
                      onChange={(e) =>
                        setAgreementForm({
                          ...agreementForm,
                          ownerShareBps: Number(e.target.value),
                        })
                      }
                    />
                  </label>
                  <label>
                    Platform Fee (bps)
                    <input
                      type="number"
                      min={0}
                      max={10000}
                      value={agreementForm.platformFeeBps}
                      onChange={(e) =>
                        setAgreementForm({
                          ...agreementForm,
                          platformFeeBps: Number(e.target.value),
                        })
                      }
                    />
                  </label>
                  <label>
                    Per Trip / Rental (Paise)
                    <input
                      type="number"
                      min={0}
                      value={
                        agreementForm.modelType === "PER_TRIP"
                          ? agreementForm.perTripPaise
                          : agreementForm.fixedRentalPaise
                      }
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        setAgreementForm((f) =>
                          f.modelType === "PER_TRIP"
                            ? { ...f, perTripPaise: val }
                            : { ...f, fixedRentalPaise: val },
                        );
                      }}
                    />
                  </label>
                  <button className="btn primary" disabled={busy}>
                    Save Agreement
                  </button>
                </form>
              )}

              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Operator</th>
                      <th>Model</th>
                      <th>Owner Share</th>
                      <th>Operator Comm.</th>
                      <th>Platform Fee</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ownerDetail.agreements.map((a: any) => (
                      <tr key={a.id}>
                        <td>{a.operatorName}</td>
                        <td>{a.modelType}</td>
                        <td>{(a.ownerShareBps / 100).toFixed(2)}%</td>
                        <td>{(a.operatorCommissionBps / 100).toFixed(2)}%</td>
                        <td>{(a.platformFeeBps / 100).toFixed(2)}%</td>
                        <td>{a.status}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {detailTab === "finance" && (
            <div style={{ display: "grid", gap: 12 }}>
              {ownerBookingsRev ? (
                <>
                  <div className="platform-kpis">
                    <div>
                      <span>Gross Ticket Revenue</span>
                      <strong>
                        {inr(ownerBookingsRev.revenue.summary.grossTicketRevenuePaise)}
                      </strong>
                    </div>
                    <div>
                      <span>Owner Net Payable</span>
                      <strong>
                        {inr(ownerBookingsRev.revenue.summary.netOwnerPayablePaise)}
                      </strong>
                    </div>
                    <div>
                      <span>Paid Settlements</span>
                      <strong>
                        {inr(ownerBookingsRev.revenue.summary.settledPaidPaise)}
                      </strong>
                    </div>
                    <div>
                      <span>Pending Settlements</span>
                      <strong>
                        {inr(ownerBookingsRev.revenue.summary.pendingSettlementPaise)}
                      </strong>
                    </div>
                  </div>
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>PNR</th>
                          <th>Date</th>
                          <th>Vehicle</th>
                          <th>Operator</th>
                          <th>Source</th>
                          <th>Status</th>
                          <th>Amount</th>
                        </tr>
                      </thead>
                      <tbody>
                        {ownerBookingsRev.bookings.bookings.slice(0, 15).map((b: any) => (
                          <tr key={b.id}>
                            <td>{b.pnr}</td>
                            <td>{b.journeyDateIst}</td>
                            <td>{b.vehicleNumber}</td>
                            <td>{b.operatorName}</td>
                            <td>{b.bookingSource.label}</td>
                            <td>{b.bookingStatus}</td>
                            <td>{inr(b.ticketAmountPaise)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              ) : (
                <p>No bookings or revenue data available for this owner yet.</p>
              )}
            </div>
          )}

          {detailTab === "fleet" && (
            <div style={{ display: "grid", gap: 16 }}>
              {ownerFleetData ? (
                <>
                  <div className="platform-kpis">
                    <div>
                      <span>Fleet / Active</span>
                      <strong>
                        {ownerFleetData.fleetOverview?.kpis?.totalFleetVehicles || 0} /{" "}
                        {ownerFleetData.fleetOverview?.kpis?.activeVehicles || 0}
                      </strong>
                    </div>
                    <div>
                      <span>Maintenance / Docs Expiring</span>
                      <strong>
                        {ownerFleetData.fleetOverview?.kpis?.underMaintenanceVehicles || 0} /{" "}
                        {ownerFleetData.fleetOverview?.kpis?.documentsExpiringSoon || 0}
                      </strong>
                    </div>
                    <div>
                      <span>Operating Expenses (Recorded)</span>
                      <strong>
                        {ownerExpensesData?.summary
                          ? inr(ownerExpensesData.summary.totalPaise)
                          : "Restricted"}
                      </strong>
                    </div>
                  </div>

                  <h4>Owner vehicles ({ownerDetail.vehicles?.length || 0})</h4>
                  <div className="table-wrap"><table><thead><tr><th>Registration</th><th>Vehicle</th><th>Category</th><th>Passenger seats</th><th>Operator</th><th>Status</th></tr></thead><tbody>
                    {(ownerDetail.vehicles || []).map((vehicle: any) => <tr key={vehicle.id}><td>{vehicle.registrationNumber}</td><td>{vehicle.vehicleName}</td><td>{vehicle.category}</td><td>{vehicle.seatingCapacity}</td><td>{vehicle.operatorName}</td><td>{vehicle.status}</td></tr>)}
                    {!ownerDetail.vehicles?.length && <tr><td colSpan={6}>No vehicles linked to this owner yet.</td></tr>}
                  </tbody></table></div>
                  <h4>Vehicle documents</h4>
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr><th>Vehicle</th><th>Type</th><th>Number</th><th>Expiry</th><th>Status</th><th>Action</th></tr>
                      </thead>
                      <tbody>
                        {(ownerFleetData.documents || []).map((d: any) => (
                          <tr key={d.id}>
                            <td>{ownerDetail.vehicles?.find((vehicle: any) => vehicle.id === String(d.vehicleId))?.registrationNumber || "Owner document"}</td>
                            <td>{d.documentType}</td>
                            <td>{d.documentNumber || "—"}</td>
                            <td>{d.expiryDate || "—"}</td>
                            <td>{d.verificationStatus} ({d.computedStatus})</td>
                            <td>
                              {canVerify && (
                                <div style={{ display: "flex", gap: 6 }}>
                                  <button
                                    className="btn primary"
                                    onClick={async () => {
                                      await api(`/platform/owners/documents/${d.id}/verify`, {
                                        method: "POST",
                                        body: JSON.stringify({ decision: "Verified", reason: "Verified document inspection" }),
                                      });
                                      await loadOwnerDetail(selectedOwnerId!);
                                    }}
                                  >
                                    Verify
                                  </button>
                                  <button
                                    className="btn"
                                    onClick={async () => {
                                      await api(`/platform/owners/documents/${d.id}/verify`, {
                                        method: "POST",
                                        body: JSON.stringify({ decision: "Rejected", reason: "Unclear or invalid document" }),
                                      });
                                      await loadOwnerDetail(selectedOwnerId!);
                                    }}
                                  >
                                    Reject
                                  </button>
                                </div>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <h4>Driver Verification</h4>
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr><th>Name</th><th>Role</th><th>Licence # / Expiry</th><th>Status</th><th>Action</th></tr>
                      </thead>
                      <tbody>
                        {(ownerFleetData.drivers || []).map((drv: any) => (
                          <tr key={drv.id}>
                            <td>{drv.fullName}</td>
                            <td>{drv.role}</td>
                            <td>{drv.licenceNumber || "—"} ({drv.licenceExpiryDate || "—"})</td>
                            <td>{drv.verificationStatus}</td>
                            <td>
                              {canVerify && (
                                <div style={{ display: "flex", gap: 6 }}>
                                  <button
                                    className="btn primary"
                                    onClick={async () => {
                                      await api(`/platform/owners/drivers/${drv.id}/verify`, {
                                        method: "POST",
                                        body: JSON.stringify({ decision: "Verified", reason: "Driver licence verified" }),
                                      });
                                      await loadOwnerDetail(selectedOwnerId!);
                                    }}
                                  >
                                    Verify
                                  </button>
                                  <button
                                    className="btn"
                                    onClick={async () => {
                                      await api(`/platform/owners/drivers/${drv.id}/verify`, {
                                        method: "POST",
                                        body: JSON.stringify({ decision: "Rejected", reason: "Licence verification failed" }),
                                      });
                                      await loadOwnerDetail(selectedOwnerId!);
                                    }}
                                  >
                                    Reject
                                  </button>
                                </div>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <h4>Recent Safety Inspections & Maintenance ({(ownerFleetData.safetyInspections || []).length} / {(ownerFleetData.maintenance || []).length})</h4>
                </>
              ) : (
                <p>No fleet or compliance records available yet.</p>
              )}
            </div>
          )}

          {detailTab === "settlements" && (
            <div style={{ display: "grid", gap: 14 }}>
              {canWrite && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setBusy(true);
                    try {
                      await api(`/platform/owners/${selectedOwnerId}/settlements`, {
                        method: "POST",
                        body: JSON.stringify(settlementForm),
                      });
                      setNotice("Settlement created.");
                      await loadOwnerDetail(selectedOwnerId!);
                      await loadOwners();
                    } catch (err: any) {
                      setError(err?.message || "Failed to create settlement");
                    } finally {
                      setBusy(false);
                    }
                  }}
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
                    gap: 10,
                    alignItems: "end",
                  }}
                >
                  <label>
                    Operator *
                    <select
                      required
                      value={settlementForm.operatorId}
                      onChange={(e) =>
                        setSettlementForm({
                          ...settlementForm,
                          operatorId: e.target.value,
                        })
                      }
                    >
                      <option value="">Select operator...</option>
                      {operators.map((op) => (
                        <option key={op.id || op._id} value={op.id || op._id}>
                          {op.company}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    From
                    <input
                      type="date"
                      value={settlementForm.periodFrom}
                      onChange={(e) =>
                        setSettlementForm({
                          ...settlementForm,
                          periodFrom: e.target.value,
                        })
                      }
                    />
                  </label>
                  <label>
                    To
                    <input
                      type="date"
                      value={settlementForm.periodTo}
                      onChange={(e) =>
                        setSettlementForm({
                          ...settlementForm,
                          periodTo: e.target.value,
                        })
                      }
                    />
                  </label>
                  <label>
                    Paid Amount (Paise)
                    <input
                      type="number"
                      min={0}
                      value={settlementForm.paidPaise}
                      onChange={(e) =>
                        setSettlementForm({
                          ...settlementForm,
                          paidPaise: Number(e.target.value),
                        })
                      }
                    />
                  </label>
                  <label>
                    Method
                    <select
                      value={settlementForm.paymentMethod}
                      onChange={(e) =>
                        setSettlementForm({
                          ...settlementForm,
                          paymentMethod: e.target.value,
                        })
                      }
                    >
                      <option value="BANK_TRANSFER">Bank Transfer</option>
                      <option value="UPI">UPI</option>
                      <option value="CHEQUE">Cheque</option>
                      <option value="CASH">Cash</option>
                    </select>
                  </label>
                  <label>
                    Reference
                    <input
                      value={settlementForm.transactionReference}
                      onChange={(e) =>
                        setSettlementForm({
                          ...settlementForm,
                          transactionReference: e.target.value,
                        })
                      }
                    />
                  </label>
                  <button className="btn primary" disabled={busy}>
                    Generate Settlement
                  </button>
                </form>
              )}

              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Statement #</th>
                      <th>Operator</th>
                      <th>Period</th>
                      <th>Net Payable</th>
                      <th>Paid</th>
                      <th>Outstanding</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ownerDetail.settlements.map((s: any) => (
                      <tr key={s.id}>
                        <td>{s.settlementNumber}</td>
                        <td>{s.operatorName}</td>
                        <td>
                          {s.periodFrom} to {s.periodTo}
                        </td>
                        <td>{inr(s.netPayablePaise)}</td>
                        <td>{inr(s.paidPaise)}</td>
                        <td>{inr(s.outstandingPaise)}</td>
                        <td>{s.status}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {detailTab === "audit" && (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Timestamp</th>
                    <th>Action</th>
                    <th>Details</th>
                  </tr>
                </thead>
                <tbody>
                  {ownerDetail.auditLogs.map((l: any) => (
                    <tr key={l.id}>
                      <td>{new Date(l.createdAt).toLocaleString()}</td>
                      <td>{l.action}</td>
                      <td style={{ fontSize: 12 }}>{JSON.stringify(l.metadata)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
