import { useEffect, useState } from "react";
import { ownerPanelApi, ownerPhase3Api } from "../../api";
import { inr } from "../dashboard/OwnerDashboard";

type SubTab = "breakdowns" | "mechanics" | "towing" | "replacements";

export function BreakdownsAssistancePage({
  defaultTab = "breakdowns",
}: {
  defaultTab?: SubTab;
}) {
  const [tab, setTab] = useState<SubTab>(defaultTab);
  const [vehicles, setVehicles] = useState<any[]>([]);
  const [incidents, setIncidents] = useState<any[]>([]);
  const [providers, setProviders] = useState<any[]>([]);
  const [breakdowns, setBreakdowns] = useState<any[]>([]);
  const [mechanics, setMechanics] = useState<any[]>([]);
  const [towing, setTowing] = useState<any[]>([]);
  const [replacements, setReplacements] = useState<any[]>([]);
  const [candidates, setCandidates] = useState<any>(null);
  const [selectedReplacementId, setSelectedReplacementId] =
    useState<string>("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [permissions, setPermissions] = useState<string[]>([]);

  const [bdForm, setBdForm] = useState({
    vehicleId: "",
    location: "",
    category: "Mechanical Breakdown",
    problemDescription: "",
    mobilityStatus: "Immobilized",
    passengerCount: 0,
    mechanicRequired: true,
    towingRequired: false,
    replacementRequired: false,
    repairCostPaise: 0,
  });
  const [mechForm, setMechForm] = useState({
    incidentId: "",
    providerId: "",
    mechanicName: "",
    mechanicPhone: "",
    diagnosis: "",
    labourPaise: 0,
    sparePartsPaise: 0,
  });
  const [towForm, setTowForm] = useState({
    incidentId: "",
    towingProviderName: "",
    towingPhone: "",
    pickupLocation: "",
    destinationGarage: "",
    estimatedPaise: 0,
  });
  const [repForm, setRepForm] = useState({
    incidentId: "",
    transferLocation: "",
    passengerCount: 10,
    requiredCapacity: 10,
    additionalCostPaise: 0,
  });

  useEffect(() => {
    setTab(defaultTab);
  }, [defaultTab]);

  async function load() {
    setError("");
    try {
      const access = (await ownerPanelApi.profile()).data?.permissions || [];
      setPermissions(access);
      const permitted = (permission: string, fetch: () => Promise<any>) =>
        access.includes(permission)
          ? fetch()
          : Promise.resolve({ data: { items: [], transfers: [] } });
      const [vRes, iRes, pRes, bRes, mRes, tRes, rRes] = await Promise.all([
        ownerPanelApi.vehicles({ limit: 100 }),
        permitted("emergency:view", () => ownerPhase3Api.incidents({})),
        permitted("emergency:view", () => ownerPhase3Api.serviceProviders({})),
        permitted("emergency:view", () => ownerPhase3Api.breakdowns()),
        permitted("emergency:view", () => ownerPhase3Api.mechanics()),
        permitted("emergency:view", () => ownerPhase3Api.towing()),
        permitted("replacements:manage", () => ownerPhase3Api.replacements()),
      ]);
      const vList = vRes.data?.vehicles || [];
      const iList = iRes.data?.items || [];
      setVehicles(vList);
      setIncidents(iList);
      setProviders(pRes.data?.items || []);
      setBreakdowns(bRes.data?.items || []);
      setMechanics(mRes.data?.items || []);
      setTowing(tRes.data?.items || []);
      setReplacements(rRes.data?.items || []);
      if (!bdForm.vehicleId && vList[0]?.id)
        setBdForm((f) => ({ ...f, vehicleId: vList[0].id }));
      if (!mechForm.incidentId && iList[0]?.id) {
        const firstInc = iList[0].id;
        setMechForm((f) => ({ ...f, incidentId: firstInc }));
        setTowForm((f) => ({ ...f, incidentId: firstInc }));
        setRepForm((f) => ({ ...f, incidentId: firstInc }));
      }
    } catch (e: any) {
      setError(e?.message || "Failed to load roadside assistance data");
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function submitBreakdown(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    try {
      await ownerPhase3Api.createBreakdown(bdForm);
      setNotice("Breakdown report created and linked to active incident.");
      setBdForm((f) => ({ ...f, location: "", problemDescription: "" }));
      await load();
    } catch (err: any) {
      setError(err?.message || "Failed to create breakdown");
    }
  }

  async function resolveBreakdown(id: string) {
    const costStr = window.prompt(
      "Enter final repair cost (INR, 0 if none):",
      "0",
    );
    if (costStr === null) return;
    const costPaise = Math.round(Number(costStr || 0) * 100);
    await ownerPhase3Api.updateBreakdown(id, {
      resolutionStatus: "Resolved",
      repairCostPaise: costPaise,
      repairDetails: "Resolved from breakdown management",
    });
    setNotice(
      "Breakdown marked Resolved and synced to Maintenance/Expenses ledger.",
    );
    await load();
  }

  async function submitMechanic(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    try {
      await ownerPhase3Api.createMechanic({
        ...mechForm,
        providerId: mechForm.providerId || null,
      });
      setNotice("Mechanic assignment created as Awaiting Confirmation.");
      await load();
    } catch (err: any) {
      setError(err?.message || "Failed to assign mechanic");
    }
  }

  async function advanceMechanic(
    id: string,
    status: string,
    confirmedByProvider = true,
  ) {
    setError("");
    try {
      await ownerPhase3Api.updateMechanic(id, { status, confirmedByProvider });
      setNotice(`Mechanic job updated to ${status}.`);
      await load();
    } catch (err: any) {
      setError(err?.message || "Failed to update mechanic job");
    }
  }

  async function submitTowing(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    try {
      await ownerPhase3Api.createTowing(towForm);
      setNotice(
        "Towing request created (Requested — await provider confirmation).",
      );
      await load();
    } catch (err: any) {
      setError(err?.message || "Failed to create towing request");
    }
  }

  async function submitReplacement(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    try {
      const res = await ownerPhase3Api.createReplacement(repForm);
      setNotice(
        "Replacement request created. Check eligible candidates below.",
      );
      await loadCandidates(res.data.id);
      await load();
    } catch (err: any) {
      setError(err?.message || "Failed to create replacement request");
    }
  }

  async function loadCandidates(repId: string) {
    setSelectedReplacementId(repId);
    const res = await ownerPhase3Api.replacementCandidates(repId);
    setCandidates(res.data);
  }

  async function approveReplacement(repId: string, vehicleId: string) {
    setError("");
    try {
      await ownerPhase3Api.approveReplacement(repId, {
        replacementVehicleId: vehicleId,
        ownerApproved: true,
        operatorApproved: true,
      });
      setNotice(
        "Replacement vehicle approved and passenger transfer recorded without duplicating PNRs.",
      );
      setCandidates(null);
      await load();
    } catch (err: any) {
      setError(err?.message || "Failed to approve replacement");
    }
  }

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <div className="op-tabs">
        {(
          [
            ["breakdowns", "Vehicle Breakdowns"],
            ["mechanics", "Mechanic Assistance"],
            ["towing", "Towing Assistance"],
            ["replacements", "Replacement & Transfers"],
          ] as const
        ).map(([k, lbl]) => (
          <button
            key={k}
            type="button"
            className={`op-tab ${tab === k ? "active" : ""}`}
            onClick={() => setTab(k)}
          >
            {lbl}
          </button>
        ))}
      </div>

      {error && <div className="op-alert error">{error}</div>}
      {notice && <div className="op-alert success">{notice}</div>}

      {tab === "breakdowns" && (
        <>
          <form
            onSubmit={submitBreakdown}
            className="op-card"
            style={{ display: "grid", gap: 10 }}
          >
            <fieldset
              disabled={!permissions.includes("emergency:manage")}
              style={{ border: 0, padding: 0, display: "contents" }}
            >
              <h3 style={{ margin: 0 }}>Report Vehicle Breakdown</h3>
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
                    value={bdForm.vehicleId}
                    onChange={(e) =>
                      setBdForm({ ...bdForm, vehicleId: e.target.value })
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
                  Location *
                  <input
                    required
                    value={bdForm.location}
                    onChange={(e) =>
                      setBdForm({ ...bdForm, location: e.target.value })
                    }
                    placeholder="Pune Bypass KM 24"
                  />
                </label>
                <label className="op-field">
                  Mobility Status
                  <select
                    value={bdForm.mobilityStatus}
                    onChange={(e) =>
                      setBdForm({ ...bdForm, mobilityStatus: e.target.value })
                    }
                  >
                    <option value="Driveable">Driveable</option>
                    <option value="Immobilized">Immobilized</option>
                    <option value="Towing Required">Towing Required</option>
                  </select>
                </label>
                <label className="op-field">
                  Passengers Onboard
                  <input
                    type="number"
                    min={0}
                    value={bdForm.passengerCount}
                    onChange={(e) =>
                      setBdForm({
                        ...bdForm,
                        passengerCount: Number(e.target.value),
                      })
                    }
                  />
                </label>
              </div>
              <label className="op-field">
                Problem Description *
                <input
                  required
                  minLength={4}
                  value={bdForm.problemDescription}
                  onChange={(e) =>
                    setBdForm({ ...bdForm, problemDescription: e.target.value })
                  }
                />
              </label>
              <button
                type="submit"
                className="op-btn primary"
                style={{ justifySelf: "start" }}
              >
                Save Breakdown Report
              </button>
            </fieldset>
          </form>

          <div className="op-card op-table-wrap">
            <table className="op-table">
              <thead>
                <tr>
                  <th>Vehicle</th>
                  <th>Location</th>
                  <th>Mobility</th>
                  <th>Problem</th>
                  <th>Status</th>
                  <th>Cost</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {breakdowns.map((b: any) => (
                  <tr key={b.id}>
                    <td>
                      <strong>{b.vehicleRegistration}</strong>
                    </td>
                    <td>{b.location}</td>
                    <td>{b.mobilityStatus}</td>
                    <td>{b.problemDescription}</td>
                    <td>
                      <span
                        className={`op-badge ${b.resolutionStatus === "Resolved" ? "success" : "warn"}`}
                      >
                        {b.resolutionStatus}
                      </span>
                    </td>
                    <td>{inr(b.repairCostPaise || 0)}</td>
                    <td>
                      {["Open", "In Progress"].includes(b.resolutionStatus) && (
                        <button
                          disabled={!permissions.includes("emergency:manage")}
                          className="op-btn"
                          onClick={() => void resolveBreakdown(b.id)}
                        >
                          Mark Resolved
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
                {!breakdowns.length && (
                  <tr>
                    <td colSpan={7} className="op-empty">
                      No breakdown records yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}

      {tab === "mechanics" && (
        <>
          <form
            onSubmit={submitMechanic}
            className="op-card"
            style={{ display: "grid", gap: 10 }}
          >
            <fieldset
              disabled={!permissions.includes("emergency:manage")}
              style={{ border: 0, padding: 0, display: "contents" }}
            >
              <h3 style={{ margin: 0 }}>
                Assign Mechanic / Roadside Technician
              </h3>
              <div className="op-alert info" style={{ fontSize: 12.5 }}>
                Dispatch assignments start in{" "}
                <strong>Awaiting Confirmation</strong> and cannot jump directly
                to Accepted/Completed without explicit provider confirmation.
              </div>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))",
                  gap: 10,
                }}
              >
                <label className="op-field">
                  Incident *
                  <select
                    required
                    value={mechForm.incidentId}
                    onChange={(e) =>
                      setMechForm({ ...mechForm, incidentId: e.target.value })
                    }
                  >
                    <option value="">Select incident</option>
                    {incidents.map((i: any) => (
                      <option key={i.id} value={i.id}>
                        {i.sosReference} · {i.vehicleRegistration}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="op-field">
                  Directory Provider (optional)
                  <select
                    value={mechForm.providerId}
                    onChange={(e) => {
                      const p = providers.find(
                        (x: any) => x.id === e.target.value,
                      );
                      setMechForm({
                        ...mechForm,
                        providerId: e.target.value,
                        mechanicName: p
                          ? p.businessName
                          : mechForm.mechanicName,
                        mechanicPhone: p
                          ? p.contactNumber
                          : mechForm.mechanicPhone,
                      });
                    }}
                  >
                    <option value="">Manual entry</option>
                    {providers.map((p: any) => (
                      <option key={p.id} value={p.id}>
                        {p.businessName} ({p.city})
                      </option>
                    ))}
                  </select>
                </label>
                <label className="op-field">
                  Mechanic Name *
                  <input
                    required
                    value={mechForm.mechanicName}
                    onChange={(e) =>
                      setMechForm({ ...mechForm, mechanicName: e.target.value })
                    }
                  />
                </label>
                <label className="op-field">
                  Phone
                  <input
                    value={mechForm.mechanicPhone}
                    onChange={(e) =>
                      setMechForm({
                        ...mechForm,
                        mechanicPhone: e.target.value,
                      })
                    }
                  />
                </label>
                <label className="op-field">
                  Est. Labour (paise)
                  <input
                    type="number"
                    min={0}
                    value={mechForm.labourPaise}
                    onChange={(e) =>
                      setMechForm({
                        ...mechForm,
                        labourPaise: Number(e.target.value),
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
                Request Mechanic
              </button>
            </fieldset>
          </form>

          <div className="op-card op-table-wrap">
            <table className="op-table">
              <thead>
                <tr>
                  <th>Vehicle</th>
                  <th>Mechanic</th>
                  <th>Confirmed</th>
                  <th>Status</th>
                  <th>Final Cost</th>
                  <th>Workflow</th>
                </tr>
              </thead>
              <tbody>
                {mechanics.map((m: any) => (
                  <tr key={m.id}>
                    <td>{m.vehicleRegistration}</td>
                    <td>
                      {m.mechanicName} ({m.mechanicPhone || "—"})
                    </td>
                    <td>{m.confirmedByProvider ? "Yes" : "Pending"}</td>
                    <td>{m.status}</td>
                    <td>{inr(m.finalCostPaise || 0)}</td>
                    <td style={{ display: "flex", gap: 6 }}>
                      {!m.confirmedByProvider && (
                        <button
                          disabled={!permissions.includes("emergency:manage")}
                          className="op-btn"
                          onClick={() =>
                            void advanceMechanic(m.id, "Accepted", true)
                          }
                        >
                          Confirm & Accept
                        </button>
                      )}
                      {m.confirmedByProvider && m.status !== "Completed" && (
                        <button
                          disabled={!permissions.includes("emergency:manage")}
                          className="op-btn primary"
                          onClick={() =>
                            void advanceMechanic(m.id, "Completed", true)
                          }
                        >
                          Mark Completed
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
                {!mechanics.length && (
                  <tr>
                    <td colSpan={6} className="op-empty">
                      No mechanic assignments yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}

      {tab === "towing" && (
        <>
          <form
            onSubmit={submitTowing}
            className="op-card"
            style={{ display: "grid", gap: 10 }}
          >
            <fieldset
              disabled={!permissions.includes("emergency:manage")}
              style={{ border: 0, padding: 0, display: "contents" }}
            >
              <h3 style={{ margin: 0 }}>Request Towing / Recovery Truck</h3>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))",
                  gap: 10,
                }}
              >
                <label className="op-field">
                  Incident *
                  <select
                    required
                    value={towForm.incidentId}
                    onChange={(e) =>
                      setTowForm({ ...towForm, incidentId: e.target.value })
                    }
                  >
                    <option value="">Select incident</option>
                    {incidents.map((i: any) => (
                      <option key={i.id} value={i.id}>
                        {i.sosReference} · {i.vehicleRegistration}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="op-field">
                  Towing Provider *
                  <input
                    required
                    value={towForm.towingProviderName}
                    onChange={(e) =>
                      setTowForm({
                        ...towForm,
                        towingProviderName: e.target.value,
                      })
                    }
                  />
                </label>
                <label className="op-field">
                  Pickup Location *
                  <input
                    required
                    value={towForm.pickupLocation}
                    onChange={(e) =>
                      setTowForm({ ...towForm, pickupLocation: e.target.value })
                    }
                  />
                </label>
                <label className="op-field">
                  Destination Garage *
                  <input
                    required
                    value={towForm.destinationGarage}
                    onChange={(e) =>
                      setTowForm({
                        ...towForm,
                        destinationGarage: e.target.value,
                      })
                    }
                  />
                </label>
                <label className="op-field">
                  Estimated Cost (paise)
                  <input
                    type="number"
                    min={0}
                    value={towForm.estimatedPaise}
                    onChange={(e) =>
                      setTowForm({
                        ...towForm,
                        estimatedPaise: Number(e.target.value),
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
                Create Towing Request
              </button>
            </fieldset>
          </form>

          <div className="op-card op-table-wrap">
            <table className="op-table">
              <thead>
                <tr>
                  <th>Vehicle</th>
                  <th>Provider</th>
                  <th>Route</th>
                  <th>Status</th>
                  <th>Cost</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {towing.map((t: any) => (
                  <tr key={t.id}>
                    <td>{t.vehicleRegistration}</td>
                    <td>{t.towingProviderName}</td>
                    <td>
                      {t.pickupLocation} → {t.destinationGarage}
                    </td>
                    <td>{t.status}</td>
                    <td>{inr(t.finalPaise || t.estimatedPaise || 0)}</td>
                    <td>
                      {t.status !== "Completed" && (
                        <button
                          className="op-btn"
                          disabled={!permissions.includes("emergency:manage")}
                          onClick={async () => {
                            const amount = window.prompt(
                              "Confirm actual towing cost in INR (including 0 for no charge):",
                              "",
                            );
                            if (amount === null || amount.trim() === "") return;
                            const finalPaise = Math.round(Number(amount) * 100);
                            if (
                              !Number.isSafeInteger(finalPaise) ||
                              finalPaise < 0
                            ) {
                              setError("Enter a valid actual towing cost.");
                              return;
                            }
                            if (
                              !window.confirm(
                                "Confirm the provider completed towing and this is the actual cost?",
                              )
                            )
                              return;
                            await ownerPhase3Api.updateTowing(t.id, {
                              status: "Completed",
                              confirmedByProvider: true,
                              finalPaise,
                            });
                            setNotice("Towing completed and expense synced.");
                            await load();
                          }}
                        >
                          Mark Completed
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
                {!towing.length && (
                  <tr>
                    <td colSpan={6} className="op-empty">
                      No towing requests yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}

      {tab === "replacements" && (
        <>
          <form
            onSubmit={submitReplacement}
            className="op-card"
            style={{ display: "grid", gap: 10 }}
          >
            <fieldset
              disabled={!permissions.includes("replacements:manage")}
              style={{ border: 0, padding: 0, display: "contents" }}
            >
              <h3 style={{ margin: 0 }}>
                Request Replacement Vehicle & Coordinate Passenger Transfer
              </h3>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))",
                  gap: 10,
                }}
              >
                <label className="op-field">
                  Incident *
                  <select
                    required
                    value={repForm.incidentId}
                    onChange={(e) =>
                      setRepForm({ ...repForm, incidentId: e.target.value })
                    }
                  >
                    <option value="">Select incident</option>
                    {incidents.map((i: any) => (
                      <option key={i.id} value={i.id}>
                        {i.sosReference} · {i.vehicleRegistration}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="op-field">
                  Transfer Point *
                  <input
                    required
                    value={repForm.transferLocation}
                    onChange={(e) =>
                      setRepForm({
                        ...repForm,
                        transferLocation: e.target.value,
                      })
                    }
                    placeholder="Expressway Layby"
                  />
                </label>
                <label className="op-field">
                  Passengers
                  <input
                    type="number"
                    min={0}
                    value={repForm.passengerCount}
                    onChange={(e) =>
                      setRepForm({
                        ...repForm,
                        passengerCount: Number(e.target.value),
                      })
                    }
                  />
                </label>
                <label className="op-field">
                  Min Required Capacity
                  <input
                    type="number"
                    min={1}
                    value={repForm.requiredCapacity}
                    onChange={(e) =>
                      setRepForm({
                        ...repForm,
                        requiredCapacity: Number(e.target.value),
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
                Create Replacement Request
              </button>
            </fieldset>
          </form>

          {candidates && (
            <div
              className="op-card"
              style={{ borderLeft: "4px solid #175cd3" }}
            >
              <div className="op-card-header">
                <h3 style={{ margin: 0 }}>
                  Eligible Replacement Candidates (Capacity ≥{" "}
                  {candidates.requiredCapacity})
                </h3>
                <button className="op-btn" onClick={() => setCandidates(null)}>
                  Close
                </button>
              </div>
              <div className="op-table-wrap" style={{ marginTop: 8 }}>
                <table className="op-table">
                  <thead>
                    <tr>
                      <th>Vehicle</th>
                      <th>Category</th>
                      <th>Capacity</th>
                      <th>Eligibility</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(candidates.candidates || []).map((c: any) => (
                      <tr key={c.vehicleId}>
                        <td>
                          <strong>{c.registration}</strong>
                        </td>
                        <td>{c.category}</td>
                        <td>{c.capacity}</td>
                        <td>
                          {c.eligible ? (
                            <span className="op-badge success">Eligible</span>
                          ) : (
                            <span className="op-badge danger">
                              {(c.reasons || []).join(", ")}
                            </span>
                          )}
                        </td>
                        <td>
                          {c.eligible && (
                            <button
                              disabled={
                                !permissions.includes("replacements:manage")
                              }
                              className="op-btn primary"
                              onClick={() =>
                                void approveReplacement(
                                  selectedReplacementId,
                                  c.vehicleId,
                                )
                              }
                            >
                              Approve & Assign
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

          <div className="op-card op-table-wrap">
            <table className="op-table">
              <thead>
                <tr>
                  <th>Original Vehicle</th>
                  <th>Transfer Location</th>
                  <th>Passengers</th>
                  <th>Replacement</th>
                  <th>Approval</th>
                  <th>Transfer Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {replacements.map((r: any) => (
                  <tr key={r.id}>
                    <td>{r.originalVehicleRegistration}</td>
                    <td>{r.transferLocation}</td>
                    <td>
                      {r.passengerCount} (Need {r.requiredCapacity})
                    </td>
                    <td>{r.replacementVehicleRegistration || "Unassigned"}</td>
                    <td>{r.approvalStatus}</td>
                    <td>{r.transferStatus}</td>
                    <td>
                      {r.approvalStatus !== "Approved" && (
                        <button
                          className="op-btn"
                          onClick={() => void loadCandidates(r.id)}
                        >
                          Find Candidates
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
                {!replacements.length && (
                  <tr>
                    <td colSpan={7} className="op-empty">
                      No replacement vehicle requests yet.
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
