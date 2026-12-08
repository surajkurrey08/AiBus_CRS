import { useEffect, useState } from "react";
import { OwnerEmergencyWorkflows } from "./OwnerEmergencyWorkflows";
import { ownerPanelApi, ownerPhase3Api } from "../../api";
import { inr } from "../dashboard/OwnerDashboard";

type Section = "accidents" | "claims" | "providers" | "history";

const CLAIM_STATUSES = [
  "Draft",
  "Submitted",
  "Under Review",
  "Acknowledged",
  "Survey Pending",
  "Documents Required",
  "Approved",
  "Partially Approved",
  "Rejected",
  "Settled",
  "Closed",
];

export function AccidentsClaimsProvidersPage({
  defaultSection = "accidents",
}: {
  defaultSection?: Section;
}) {
  const [section, setSection] = useState<Section>(defaultSection);
  const [vehicles, setVehicles] = useState<any[]>([]);
  const [accidents, setAccidents] = useState<any[]>([]);
  const [claims, setClaims] = useState<any[]>([]);
  const [policies, setPolicies] = useState<any[]>([]);
  const [providers, setProviders] = useState<any[]>([]);
  const [historyIncidents, setHistoryIncidents] = useState<any[]>([]);
  const [escalation, setEscalation] = useState<any>(null);
  const [nearbyMeta, setNearbyMeta] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [permissions, setPermissions] = useState<string[]>([]);

  const [accForm, setAccForm] = useState({
    vehicleId: "",
    location: "",
    description: "",
    vehicleDamageDescription: "",
    emergencyServicesContacted: false,
    policeReportRef: "",
    repairEstimatePaise: 0,
    severity: "Critical",
  });
  const [claimForm, setClaimForm] = useState({
    vehicleId: "",
    policyId: "",
    claimReferenceNumber: "",
    claimType: "Accident Damage",
    submissionDate: new Date().toISOString().slice(0, 10),
    claimAmountPaise: 0,
    surveyorName: "",
  });
  const [provForm, setProvForm] = useState({
    businessName: "",
    category: "Mechanic",
    contactNumber: "",
    address: "",
    city: "",
    latitude: "",
    longitude: "",
  });
  const [nearbyQuery, setNearbyQuery] = useState({
    lat: "",
    lng: "",
    maxKm: 100,
  });

  useEffect(() => {
    setSection(defaultSection);
  }, [defaultSection]);

  async function load() {
    setError("");
    try {
      const access = (await ownerPanelApi.profile()).data?.permissions || [];
      setPermissions(access);
      const permitted = (permission: string, fetch: () => Promise<any>) =>
        access.includes(permission)
          ? fetch()
          : Promise.resolve({ data: { items: [] } });
      const [vRes, aRes, cRes, polRes, pRes, iRes, escRes] = await Promise.all([
        ownerPanelApi.vehicles({ limit: 100 }),
        permitted("emergency:view", () => ownerPhase3Api.accidents()),
        permitted("claims:manage", () => ownerPhase3Api.insuranceClaims()),
        permitted("documents:view", () => ownerPanelApi.insuranceList()),
        permitted(
          access.includes("providers:manage")
            ? "providers:manage"
            : "emergency:view",
          () => ownerPhase3Api.serviceProviders({}),
        ),
        permitted("emergency:view", () => ownerPhase3Api.incidents({})),
        permitted("emergency:view", () => ownerPhase3Api.escalationSettings()),
      ]);
      const vList = vRes.data?.vehicles || [];
      const polList = polRes.data?.items || polRes.data || [];
      setVehicles(vList);
      setAccidents(aRes.data?.items || []);
      setClaims(cRes.data?.items || []);
      setPolicies(Array.isArray(polList) ? polList : []);
      setProviders(pRes.data?.items || []);
      setNearbyMeta("");
      setHistoryIncidents(iRes.data?.items || []);
      setEscalation(escRes.data);
      if (!accForm.vehicleId && vList[0]?.id) {
        setAccForm((f) => ({ ...f, vehicleId: vList[0].id }));
        setClaimForm((f) => ({ ...f, vehicleId: vList[0].id }));
      }
      if (!claimForm.policyId && Array.isArray(polList) && polList[0]?.id) {
        setClaimForm((f) => ({
          ...f,
          policyId: polList[0].id || String(polList[0]._id || ""),
        }));
      }
    } catch (e: any) {
      setError(e?.message || "Failed to load Phase 3 records");
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function createAccident(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    try {
      await ownerPhase3Api.createAccident(accForm);
      setNotice(
        "Accident recorded and vehicle marked for Critical safety review.",
      );
      setAccForm((f) => ({ ...f, location: "", description: "" }));
      await load();
    } catch (err: any) {
      setError(err?.message || "Failed to record accident");
    }
  }

  async function createClaim(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    try {
      await ownerPhase3Api.createInsuranceClaim(claimForm);
      setNotice(
        "Insurance claim submitted (tracked separately from ticket revenue).",
      );
      setClaimForm((f) => ({ ...f, claimReferenceNumber: "" }));
      await load();
    } catch (err: any) {
      setError(err?.message || "Failed to submit claim");
    }
  }

  async function settleClaim(id: string) {
    const val = window.prompt("Enter settlement amount in INR:", "10000");
    if (val === null) return;
    await ownerPhase3Api.updateInsuranceClaim(id, {
      status: "Settled",
      settlementAmountPaise: Math.round(Number(val || 0) * 100),
      settlementDate: new Date().toISOString().slice(0, 10),
    });
    setNotice("Claim settled and recorded without distorting ticket revenue.");
    await load();
  }

  async function createProvider(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    try {
      if (!provForm.latitude || !provForm.longitude)
        throw new Error("Enter the provider's real coordinates.");
      await ownerPhase3Api.createServiceProvider({
        ...provForm,
        latitude: Number(provForm.latitude),
        longitude: Number(provForm.longitude),
      });
      setNotice("Service provider added to your directory.");
      setProvForm((f) => ({
        ...f,
        businessName: "",
        contactNumber: "",
        address: "",
      }));
      await load();
    } catch (err: any) {
      setError(err?.message || "Failed to add provider");
    }
  }

  async function searchNearby() {
    setError("");
    try {
      if (!nearbyQuery.lat || !nearbyQuery.lng)
        throw new Error("Enter coordinates for the nearby search.");
      const res = await ownerPhase3Api.nearbyProviders({
        ...nearbyQuery,
        lat: Number(nearbyQuery.lat),
        lng: Number(nearbyQuery.lng),
      });
      setProviders(res.data?.items || []);
      setNearbyMeta(
        res.data?.distanceNote || "Straight-line estimate (not road distance)",
      );
    } catch (err: any) {
      setError(err?.message || "Failed nearby search");
    }
  }

  async function saveEscalation(e: React.FormEvent) {
    e.preventDefault();
    if (!escalation) return;
    await ownerPhase3Api.updateEscalationSettings({
      acknowledgeWithinMinutes: Number(
        escalation.acknowledgeWithinMinutes || 15,
      ),
      escalateToAdmin: Boolean(escalation.escalateToAdmin),
      channels: escalation.channels || {
        inApp: true,
        email: true,
        sms: false,
        whatsapp: false,
      },
      active: Boolean(escalation.active),
    });
    setNotice("Escalation settings saved.");
  }

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <OwnerEmergencyWorkflows />
      <div className="op-tabs">
        {(
          [
            ["accidents", "Accident Management"],
            ["claims", "Insurance Claims"],
            ["providers", "Service Provider Directory"],
            ["history", "Emergency History & Escalation"],
          ] as const
        ).map(([k, lbl]) => (
          <button
            key={k}
            type="button"
            className={`op-tab ${section === k ? "active" : ""}`}
            onClick={() => setSection(k)}
          >
            {lbl}
          </button>
        ))}
      </div>

      {error && <div className="op-alert error">{error}</div>}
      {notice && <div className="op-alert success">{notice}</div>}

      {section === "accidents" && (
        <>
          <form
            onSubmit={createAccident}
            className="op-card"
            style={{ display: "grid", gap: 10 }}
          >
            <fieldset
              disabled={!permissions.includes("emergency:manage")}
              style={{ border: 0, padding: 0, display: "contents" }}
            >
              <h3 style={{ margin: 0 }}>
                Record Vehicle Accident & Safety Hold
              </h3>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))",
                  gap: 10,
                }}
              >
                <label className="op-field">
                  Vehicle *
                  <select
                    required
                    value={accForm.vehicleId}
                    onChange={(e) =>
                      setAccForm({ ...accForm, vehicleId: e.target.value })
                    }
                  >
                    <option value="">Select vehicle</option>
                    {vehicles.map((v: any) => (
                      <option key={v.id} value={v.id}>
                        {v.registrationNumber}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="op-field">
                  Accident Location *
                  <input
                    required
                    value={accForm.location}
                    onChange={(e) =>
                      setAccForm({ ...accForm, location: e.target.value })
                    }
                  />
                </label>
                <label className="op-field">
                  Police FIR / Ref
                  <input
                    value={accForm.policeReportRef}
                    onChange={(e) =>
                      setAccForm({
                        ...accForm,
                        policeReportRef: e.target.value,
                      })
                    }
                  />
                </label>
                <label className="op-field">
                  Repair Estimate (paise)
                  <input
                    type="number"
                    min={0}
                    value={accForm.repairEstimatePaise}
                    onChange={(e) =>
                      setAccForm({
                        ...accForm,
                        repairEstimatePaise: Number(e.target.value),
                      })
                    }
                  />
                </label>
              </div>
              <label className="op-field">
                Incident Narrative *
                <input
                  required
                  minLength={4}
                  value={accForm.description}
                  onChange={(e) =>
                    setAccForm({ ...accForm, description: e.target.value })
                  }
                />
              </label>
              <label
                style={{
                  display: "flex",
                  gap: 8,
                  alignItems: "center",
                  fontSize: 13,
                }}
              >
                <input
                  type="checkbox"
                  checked={accForm.emergencyServicesContacted}
                  onChange={(e) =>
                    setAccForm({
                      ...accForm,
                      emergencyServicesContacted: e.target.checked,
                    })
                  }
                />
                Police / Ambulance / Emergency Services (112/108) Contacted
              </label>
              <button
                type="submit"
                className="op-btn primary"
                style={{ justifySelf: "start" }}
              >
                Save Accident Record
              </button>
            </fieldset>
          </form>

          <div className="op-card op-table-wrap">
            <table className="op-table">
              <thead>
                <tr>
                  <th>Vehicle</th>
                  <th>Location</th>
                  <th>FIR / Ref</th>
                  <th>Emergency Services</th>
                  <th>Status</th>
                  <th>Est. Repair</th>
                </tr>
              </thead>
              <tbody>
                {accidents.map((a: any) => (
                  <tr key={a.id}>
                    <td>
                      <strong>{a.vehicleRegistration}</strong>
                    </td>
                    <td>{a.location}</td>
                    <td>{a.policeReportRef || "—"}</td>
                    <td>
                      {a.emergencyServicesContacted
                        ? "Contacted"
                        : "Not Logged"}
                    </td>
                    <td>{a.status}</td>
                    <td>{inr(a.repairEstimatePaise || 0)}</td>
                  </tr>
                ))}
                {!accidents.length && (
                  <tr>
                    <td colSpan={6} className="op-empty">
                      No accident records logged.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}

      {section === "claims" && (
        <>
          <form
            onSubmit={createClaim}
            className="op-card"
            style={{ display: "grid", gap: 10 }}
          >
            <fieldset
              disabled={!permissions.includes("claims:manage")}
              style={{ border: 0, padding: 0, display: "contents" }}
            >
              <h3 style={{ margin: 0 }}>Create Insurance Claim</h3>
              <div className="op-alert info" style={{ fontSize: 12.5 }}>
                Claims are tracked manually without automated insurer portal
                scraping. Settled recoveries are recorded separately from ticket
                revenue and operating expenses.
              </div>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))",
                  gap: 10,
                }}
              >
                <label className="op-field">
                  Vehicle *
                  <select
                    required
                    value={claimForm.vehicleId}
                    onChange={(e) =>
                      setClaimForm({ ...claimForm, vehicleId: e.target.value })
                    }
                  >
                    <option value="">Select vehicle</option>
                    {vehicles.map((v: any) => (
                      <option key={v.id} value={v.id}>
                        {v.registrationNumber}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="op-field">
                  Insurance Policy *
                  <select
                    required
                    value={claimForm.policyId}
                    onChange={(e) =>
                      setClaimForm({ ...claimForm, policyId: e.target.value })
                    }
                  >
                    <option value="">Select policy</option>
                    {policies.map((p: any) => (
                      <option key={p.id || p._id} value={p.id || p._id}>
                        {p.insuranceCompany} · {p.policyNumber}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="op-field">
                  Claim Ref # *
                  <input
                    required
                    value={claimForm.claimReferenceNumber}
                    onChange={(e) =>
                      setClaimForm({
                        ...claimForm,
                        claimReferenceNumber: e.target.value,
                      })
                    }
                    placeholder="CLM-2026-001"
                  />
                </label>
                <label className="op-field">
                  Claim Amount (paise) *
                  <input
                    type="number"
                    min={0}
                    value={claimForm.claimAmountPaise}
                    onChange={(e) =>
                      setClaimForm({
                        ...claimForm,
                        claimAmountPaise: Number(e.target.value),
                      })
                    }
                  />
                </label>
                <label className="op-field">
                  Surveyor Name
                  <input
                    value={claimForm.surveyorName}
                    onChange={(e) =>
                      setClaimForm({
                        ...claimForm,
                        surveyorName: e.target.value,
                      })
                    }
                  />
                </label>
              </div>
              <button
                type="submit"
                className="op-btn primary"
                style={{ justifySelf: "start" }}
              >
                Submit Insurance Claim
              </button>
            </fieldset>
          </form>

          <div className="op-card op-table-wrap">
            <table className="op-table">
              <thead>
                <tr>
                  <th>Ref #</th>
                  <th>Vehicle</th>
                  <th>Insurer</th>
                  <th>Status</th>
                  <th>Claimed</th>
                  <th>Settled</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {claims.map((c: any) => (
                  <tr key={c.id}>
                    <td>
                      <strong>{c.claimReferenceNumber}</strong>
                    </td>
                    <td>{c.vehicleRegistration}</td>
                    <td>{c.insuranceCompany}</td>
                    <td>
                      <select
                        disabled={!permissions.includes("claims:manage")}
                        value={c.status}
                        onChange={async (e) => {
                          await ownerPhase3Api.updateInsuranceClaim(c.id, {
                            status: e.target.value,
                          });
                          await load();
                        }}
                      >
                        {CLAIM_STATUSES.map((st) => (
                          <option key={st} value={st}>
                            {st}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>{inr(c.claimAmountPaise || 0)}</td>
                    <td>{inr(c.settlementAmountPaise || 0)}</td>
                    <td>
                      {c.status !== "Settled" && (
                        <button
                          className="op-btn"
                          onClick={() => void settleClaim(c.id)}
                        >
                          Record Settlement
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
                {!claims.length && (
                  <tr>
                    <td colSpan={7} className="op-empty">
                      No insurance claims created yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}

      {section === "providers" && (
        <>
          <form
            onSubmit={createProvider}
            className="op-card"
            style={{ display: "grid", gap: 10 }}
          >
            <fieldset
              disabled={!permissions.includes("providers:manage")}
              style={{ border: 0, padding: 0, display: "contents" }}
            >
              <h3 style={{ margin: 0 }}>
                Register Mechanic / Towing / Roadside Service Provider
              </h3>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))",
                  gap: 10,
                }}
              >
                <label className="op-field">
                  Business Name *
                  <input
                    required
                    value={provForm.businessName}
                    onChange={(e) =>
                      setProvForm({ ...provForm, businessName: e.target.value })
                    }
                  />
                </label>
                <label className="op-field">
                  Category
                  <select
                    value={provForm.category}
                    onChange={(e) =>
                      setProvForm({ ...provForm, category: e.target.value })
                    }
                  >
                    <option value="Mechanic">Mechanic</option>
                    <option value="Towing Service">Towing Service</option>
                    <option value="Authorized Service Centre">
                      Authorized Service Centre
                    </option>
                    <option value="Tyre Repair Shop">Tyre Repair Shop</option>
                    <option value="Battery Assistance">
                      Battery Assistance
                    </option>
                  </select>
                </label>
                <label className="op-field">
                  Phone *
                  <input
                    required
                    value={provForm.contactNumber}
                    onChange={(e) =>
                      setProvForm({
                        ...provForm,
                        contactNumber: e.target.value,
                      })
                    }
                  />
                </label>
                <label className="op-field">
                  City *
                  <input
                    required
                    value={provForm.city}
                    onChange={(e) =>
                      setProvForm({ ...provForm, city: e.target.value })
                    }
                  />
                </label>
                <label className="op-field">
                  Address *
                  <input
                    required
                    value={provForm.address}
                    onChange={(e) =>
                      setProvForm({ ...provForm, address: e.target.value })
                    }
                  />
                </label>
                <label className="op-field">
                  Lat
                  <input
                    type="number"
                    step="0.0001"
                    value={provForm.latitude}
                    onChange={(e) =>
                      setProvForm({ ...provForm, latitude: e.target.value })
                    }
                  />
                </label>
                <label className="op-field">
                  Lng
                  <input
                    type="number"
                    step="0.0001"
                    value={provForm.longitude}
                    onChange={(e) =>
                      setProvForm({ ...provForm, longitude: e.target.value })
                    }
                  />
                </label>
              </div>
              <button
                type="submit"
                className="op-btn primary"
                style={{ justifySelf: "start" }}
              >
                Add Service Provider
              </button>
            </fieldset>
          </form>

          <div className="op-card" style={{ display: "grid", gap: 10 }}>
            <div
              style={{
                display: "flex",
                gap: 8,
                alignItems: "end",
                flexWrap: "wrap",
              }}
            >
              <label className="op-field">
                Lat
                <input
                  type="number"
                  step="0.0001"
                  value={nearbyQuery.lat}
                  onChange={(e) =>
                    setNearbyQuery({ ...nearbyQuery, lat: e.target.value })
                  }
                />
              </label>
              <label className="op-field">
                Lng
                <input
                  type="number"
                  step="0.0001"
                  value={nearbyQuery.lng}
                  onChange={(e) =>
                    setNearbyQuery({ ...nearbyQuery, lng: e.target.value })
                  }
                />
              </label>
              <label className="op-field">
                Radius (km)
                <input
                  type="number"
                  value={nearbyQuery.maxKm}
                  onChange={(e) =>
                    setNearbyQuery({
                      ...nearbyQuery,
                      maxKm: Number(e.target.value),
                    })
                  }
                />
              </label>
              <button
                className="op-btn primary"
                onClick={() => void searchNearby()}
              >
                Find Nearby Providers
              </button>
              <button className="op-btn" onClick={() => void load()}>
                Show All
              </button>
              {nearbyMeta && (
                <span className="op-badge info">{nearbyMeta}</span>
              )}
            </div>
            <div className="op-table-wrap">
              <table className="op-table">
                <thead>
                  <tr>
                    <th>Business</th>
                    <th>Category</th>
                    <th>City</th>
                    <th>Phone</th>
                    <th>Verification</th>
                    <th>Distance</th>
                  </tr>
                </thead>
                <tbody>
                  {providers.map((p: any) => (
                    <tr key={p.id}>
                      <td>
                        <strong>{p.businessName}</strong>
                      </td>
                      <td>{p.category}</td>
                      <td>{p.city}</td>
                      <td>{p.contactNumber}</td>
                      <td>{p.verificationStatus}</td>
                      <td>
                        {p.straightLineDistanceKm !== undefined
                          ? `${p.straightLineDistanceKm} km (straight-line)`
                          : "—"}
                      </td>
                    </tr>
                  ))}
                  {!providers.length && (
                    <tr>
                      <td colSpan={6} className="op-empty">
                        No providers found.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {section === "history" && (
        <>
          {escalation && (
            <form
              onSubmit={saveEscalation}
              className="op-card"
              style={{ display: "grid", gap: 10 }}
            >
              <fieldset
                disabled={!permissions.includes("emergency:manage")}
                style={{ border: 0, padding: 0, display: "contents" }}
              >
                <div className="op-card-header">
                  <h3 style={{ margin: 0 }}>SOS Escalation Rules</h3>
                  <button
                    type="button"
                    className="op-btn"
                    onClick={async () => {
                      const r = await ownerPhase3Api.runEscalationSweep();
                      setNotice(
                        `Escalation check finished (${r.data?.escalatedCount || 0} escalated).`,
                      );
                    }}
                  >
                    Run Escalation Check Now
                  </button>
                </div>
                <div
                  style={{
                    display: "flex",
                    gap: 16,
                    flexWrap: "wrap",
                    alignItems: "center",
                  }}
                >
                  <label className="op-field">
                    Escalate After (minutes unacknowledged)
                    <input
                      type="number"
                      min={1}
                      value={escalation.acknowledgeWithinMinutes || 15}
                      onChange={(e) =>
                        setEscalation({
                          ...escalation,
                          acknowledgeWithinMinutes: Number(e.target.value),
                        })
                      }
                    />
                  </label>
                  <label
                    style={{ display: "flex", gap: 6, alignItems: "center" }}
                  >
                    <input
                      type="checkbox"
                      checked={Boolean(escalation.escalateToAdmin)}
                      onChange={(e) =>
                        setEscalation({
                          ...escalation,
                          escalateToAdmin: e.target.checked,
                        })
                      }
                    />
                    Escalate to Platform Admin
                  </label>
                  <button type="submit" className="op-btn primary">
                    Save Escalation Rules
                  </button>
                </div>
              </fieldset>
            </form>
          )}

          <div className="op-card op-table-wrap">
            <h3 style={{ margin: "0 0 10px" }}>
              Complete Emergency & Incident History
            </h3>
            <table className="op-table">
              <thead>
                <tr>
                  <th>Ref</th>
                  <th>Vehicle</th>
                  <th>Category</th>
                  <th>Severity</th>
                  <th>Status</th>
                  <th>Reported</th>
                </tr>
              </thead>
              <tbody>
                {historyIncidents.map((i: any) => (
                  <tr key={i.id}>
                    <td>
                      <strong>{i.sosReference}</strong>
                    </td>
                    <td>{i.vehicleRegistration}</td>
                    <td>{i.incidentType}</td>
                    <td>{i.severity}</td>
                    <td>{i.status}</td>
                    <td>{new Date(i.reportedAt).toLocaleString()}</td>
                  </tr>
                ))}
                {!historyIncidents.length && (
                  <tr>
                    <td colSpan={6} className="op-empty">
                      No incident history yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
