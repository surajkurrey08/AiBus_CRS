import { useEffect, useState } from "react";
import { ownerPanelApi } from "../../api";
import { inr } from "../dashboard/OwnerDashboard";
import { VehicleDocumentRequestsPage } from "./VehicleDocumentRequestsPage";

const DOC_TYPES = [
  "Registration Certificate (RC)",
  "Vehicle Insurance",
  "Pollution Under Control Certificate (PUC)",
  "Fitness Certificate",
  "Commercial Vehicle Permit",
  "Tourist Permit",
  "National Permit",
  "State Permit",
  "Road Tax Receipt",
  "Vehicle Purchase Documents",
  "FASTag Documents",
  "GPS Installation Certificate",
  "Vehicle Loan Documents",
  "Other Custom Documents",
];

const INSURANCE_TYPES = [
  "Third-party",
  "Comprehensive",
  "Own Damage",
  "Commercial Vehicle Insurance",
  "Other Configurable Coverage",
];

function docTone(status: string) {
  if (status === "Valid" || status === "Active") return "success";
  if (["Expiring Soon", "Pending Verification"].includes(status)) return "warn";
  if (status === "Not Applicable" || status === "Superseded") return "neutral";
  return "danger";
}

export function ComplianceDocumentsPage() {
  const [vehicles, setVehicles] = useState<any[]>([]);
  const [vehicleId, setVehicleId] = useState("");
  const [docs, setDocs] = useState<any[]>([]);
  const [summary, setSummary] = useState<any>({});
  const [showAdd, setShowAdd] = useState(false);
  const [renewDoc, setRenewDoc] = useState<any | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const [form, setForm] = useState({
    vehicleId: "",
    documentType: DOC_TYPES[0],
    documentNumber: "",
    issuingAuthority: "",
    issueDate: "",
    expiryDate: "",
    attachmentId: "",
    notApplicable: false,
    notes: "",
  });

  async function load() {
    setError("");
    try {
      const [vRes, dRes] = await Promise.all([
        ownerPanelApi.vehicles({ limit: 100 }),
        ownerPanelApi.documents(vehicleId || undefined),
      ]);
      const vList = vRes.data?.vehicles || [];
      setVehicles(vList);
      if (!form.vehicleId && vList[0]?.id) {
        setForm((f) => ({ ...f, vehicleId: vList[0].id }));
      }
      setDocs(dRes.data?.items || []);
      setSummary(dRes.data?.summary || {});
    } catch (e: any) {
      setError(e?.message || "Failed to load compliance documents");
    }
  }

  useEffect(() => {
    void load();
  }, [vehicleId]);

  async function handleFileUpload(
    e: React.ChangeEvent<HTMLInputElement>,
    targetVehicleId: string,
    onDone: (id: string) => void,
  ) {
    const file = e.target.files?.[0];
    if (!file || !targetVehicleId) return;
    try {
      const res = await ownerPanelApi.uploadAttachment(file, "documents", targetVehicleId);
      onDone(res.data.id);
      setNotice(`Uploaded file securely: ${res.data.originalName}`);
    } catch (err: any) {
      setError(err?.message || "Upload failed (only PDF, JPG, PNG allowed)");
    }
  }

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <VehicleDocumentRequestsPage />

      {notice && <div className="op-alert success">{notice}</div>}
      {error && <div className="op-alert error">{error}</div>}

      <div className="op-kpi-grid">
        <div className="op-kpi-card"><span className="op-kpi-label">Valid Documents</span><span className="op-kpi-val">{summary.valid || 0}</span></div>
        <div className="op-kpi-card"><span className="op-kpi-label">Expiring Soon (30d)</span><span className="op-kpi-val">{summary.expiringSoon || 0}</span></div>
        <div className="op-kpi-card"><span className="op-kpi-label">Expired Documents</span><span className="op-kpi-val">{summary.expired || 0}</span></div>
        <div className="op-kpi-card"><span className="op-kpi-label">Missing Documents</span><span className="op-kpi-val">{summary.missing || 0}</span></div>
        <div className="op-kpi-card"><span className="op-kpi-label">Pending Verification</span><span className="op-kpi-val">{summary.pending || 0}</span></div>
      </div>

      <div className="op-card">
        <div className="op-card-header">
          <h2>RTO & Vehicle Documents</h2>
          <div style={{ display: "flex", gap: 8 }}>
            <select
              value={vehicleId}
              onChange={(e) => setVehicleId(e.target.value)}
              style={{ minHeight: 36, borderRadius: 8, border: "1px solid var(--op-border)", padding: "0 10px" }}
            >
              <option value="">All Vehicles</option>
              {vehicles.map((v) => <option key={v.id} value={v.id}>{v.registrationNumber}</option>)}
            </select>
            <button className="op-btn primary" onClick={() => setShowAdd((v) => !v)}>
              {showAdd ? "Cancel" : "+ Add Vehicle Document"}
            </button>
          </div>
        </div>
        <div style={{ fontSize: 12.5, color: "var(--op-muted)" }}>
          Documents are stored privately and require Admin verification (no fake government verification claims). Renewing preserves full version history.
        </div>
      </div>

      {showAdd && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              await ownerPanelApi.createDocument(form.vehicleId, {
                documentType: form.documentType,
                documentNumber: form.documentNumber || undefined,
                issuingAuthority: form.issuingAuthority || undefined,
                issueDate: form.issueDate || null,
                expiryDate: form.expiryDate || null,
                attachmentId: form.attachmentId || null,
                notApplicable: form.notApplicable,
                notes: form.notes || undefined,
              });
              setNotice("Document uploaded and queued for Admin review.");
              setShowAdd(false);
              await load();
            } catch (err: any) {
              setError(err?.message || "Failed to save document");
            }
          }}
          className="op-card"
          style={{ display: "grid", gap: 12 }}
        >
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: 10 }}>
            <label className="op-field">
              Vehicle *
              <select required value={form.vehicleId} onChange={(e) => setForm({ ...form, vehicleId: e.target.value })}>
                {vehicles.map((v) => <option key={v.id} value={v.id}>{v.registrationNumber}</option>)}
              </select>
            </label>
            <label className="op-field">
              Document Type *
              <select value={form.documentType} onChange={(e) => setForm({ ...form, documentType: e.target.value })}>
                {DOC_TYPES.map((d) => <option key={d} value={d}>{d}</option>)}
              </select>
            </label>
            <label className="op-field">
              Document Number
              <input value={form.documentNumber} onChange={(e) => setForm({ ...form, documentNumber: e.target.value })} />
            </label>
            <label className="op-field">
              Issuing Authority
              <input value={form.issuingAuthority} onChange={(e) => setForm({ ...form, issuingAuthority: e.target.value })} />
            </label>
            <label className="op-field">
              Issue Date
              <input type="date" value={form.issueDate} onChange={(e) => setForm({ ...form, issueDate: e.target.value })} />
            </label>
            <label className="op-field">
              Expiry Date
              <input type="date" value={form.expiryDate} onChange={(e) => setForm({ ...form, expiryDate: e.target.value })} />
            </label>
            <label className="op-field">
              Private Attachment (PDF/JPG/PNG)
              <input
                type="file"
                accept=".pdf,.jpg,.jpeg,.png"
                onChange={(e) => void handleFileUpload(e, form.vehicleId, (id) => setForm((f) => ({ ...f, attachmentId: id })))}
              />
            </label>
          </div>
          <label style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <input type="checkbox" checked={form.notApplicable} onChange={(e) => setForm({ ...form, notApplicable: e.target.checked })} />
            Mark as Not Applicable for this vehicle category / permit
          </label>
          <div><button className="op-btn primary">Save Document</button></div>
        </form>
      )}

      {renewDoc && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              await ownerPanelApi.renewDocument(renewDoc.id, {
                documentNumber: renewDoc.documentNumber,
                issueDate: renewDoc.issueDate || null,
                expiryDate: renewDoc.expiryDate || null,
                attachmentId: renewDoc.attachmentId || null,
              });
              setNotice(`Document renewed (version ${renewDoc.versionNumber + 1}). Previous version preserved.`);
              setRenewDoc(null);
              await load();
            } catch (err: any) {
              setError(err?.message || "Renewal failed");
            }
          }}
          className="op-card"
          style={{ display: "grid", gap: 10 }}
        >
          <div className="op-card-header">
            <h3>Renew Document: {renewDoc.documentType} ({renewDoc.vehicleRegistration})</h3>
            <button type="button" className="op-btn" onClick={() => setRenewDoc(null)}>Cancel</button>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 10 }}>
            <label className="op-field">
              New Document Number
              <input value={renewDoc.documentNumber || ""} onChange={(e) => setRenewDoc({ ...renewDoc, documentNumber: e.target.value })} />
            </label>
            <label className="op-field">
              New Issue Date
              <input type="date" value={renewDoc.issueDate || ""} onChange={(e) => setRenewDoc({ ...renewDoc, issueDate: e.target.value })} />
            </label>
            <label className="op-field">
              New Expiry Date
              <input type="date" value={renewDoc.expiryDate || ""} onChange={(e) => setRenewDoc({ ...renewDoc, expiryDate: e.target.value })} />
            </label>
            <label className="op-field">
              New Attachment (PDF/JPG/PNG)
              <input
                type="file"
                accept=".pdf,.jpg,.jpeg,.png"
                onChange={(e) => void handleFileUpload(e, renewDoc.vehicleId, (id) => setRenewDoc((d: any) => ({ ...d, attachmentId: id })))}
              />
            </label>
          </div>
          <div><button className="op-btn primary">Confirm Renewal</button></div>
        </form>
      )}

      <div className="op-card">
        <div className="op-table-wrap">
          <table className="op-table">
            <thead>
              <tr>
                <th>Vehicle</th>
                <th>Document Type</th>
                <th>Number / Authority</th>
                <th>Issue / Expiry</th>
                <th>Status</th>
                <th>Versions</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {docs.map((d) => (
                <tr key={d.id}>
                  <td><strong>{d.vehicleRegistration}</strong></td>
                  <td>{d.documentType}</td>
                  <td>
                    {d.documentNumber || "—"}
                    <div style={{ fontSize: 11.5, color: "var(--op-muted)" }}>{d.issuingAuthority || ""}</div>
                  </td>
                  <td>{d.issueDate || "—"} → {d.expiryDate || "No expiry"}</td>
                  <td><span className={`op-badge ${docTone(d.computedStatus)}`}>{d.computedStatus}</span></td>
                  <td>v{d.versionNumber} ({(d.versions || []).length} archived)</td>
                  <td>
                    <div style={{ display: "flex", gap: 6 }}>
                      {d.attachmentId && (
                        <button className="op-btn" onClick={() => void ownerPanelApi.downloadAttachment(d.attachmentId)}>
                          Download
                        </button>
                      )}
                      <button
                        className="op-btn primary"
                        onClick={() => setRenewDoc({ ...d, issueDate: "", expiryDate: "" })}
                      >
                        Renew
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {!docs.length && <tr><td colSpan={7} className="op-empty">No vehicle documents recorded yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export function InsurancePage() {
  const [vehicles, setVehicles] = useState<any[]>([]);
  const [policies, setPolicies] = useState<any[]>([]);
  const [showAdd, setShowAdd] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const [form, setForm] = useState({
    vehicleId: "",
    insuranceCompany: "",
    policyNumber: "",
    insuranceType: "Comprehensive",
    startDate: new Date().toISOString().slice(0, 10),
    expiryDate: "",
    premiumPaise: 0,
    idvPaise: 0,
    agentName: "",
    agentContact: "",
    policyAttachmentId: "",
    paidBy: "Owner",
  });

  async function load() {
    setError("");
    try {
      const [vRes, iRes] = await Promise.all([
        ownerPanelApi.vehicles({ limit: 100 }),
        ownerPanelApi.insuranceList(),
      ]);
      const vList = vRes.data?.vehicles || [];
      setVehicles(vList);
      if (!form.vehicleId && vList[0]?.id) setForm((f) => ({ ...f, vehicleId: vList[0].id }));
      setPolicies(iRes.data?.items || []);
    } catch (e: any) {
      setError(e?.message || "Failed to load insurance policies");
    }
  }

  useEffect(() => {
    void load();
  }, []);

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <VehicleDocumentRequestsPage />

      {notice && <div className="op-alert success">{notice}</div>}
      {error && <div className="op-alert error">{error}</div>}

      <div className="op-card">
        <div className="op-card-header">
          <h2>Vehicle Insurance Management ({policies.length})</h2>
          <button className="op-btn primary" onClick={() => setShowAdd((v) => !v)}>
            {showAdd ? "Cancel" : "+ Add Insurance Policy"}
          </button>
        </div>
      </div>

      {showAdd && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              await ownerPanelApi.createInsurance({
                ...form,
                policyAttachmentId: form.policyAttachmentId || null,
              });
              setNotice("Insurance policy saved and added to operating expenses.");
              setShowAdd(false);
              await load();
            } catch (err: any) {
              setError(err?.message || "Failed to save policy");
            }
          }}
          className="op-card"
          style={{ display: "grid", gap: 10 }}
        >
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(185px, 1fr))", gap: 10 }}>
            <label className="op-field">
              Vehicle *
              <select required value={form.vehicleId} onChange={(e) => setForm({ ...form, vehicleId: e.target.value })}>
                {vehicles.map((v) => <option key={v.id} value={v.id}>{v.registrationNumber}</option>)}
              </select>
            </label>
            <label className="op-field">
              Insurance Company *
              <input required value={form.insuranceCompany} onChange={(e) => setForm({ ...form, insuranceCompany: e.target.value })} />
            </label>
            <label className="op-field">
              Policy Number *
              <input required value={form.policyNumber} onChange={(e) => setForm({ ...form, policyNumber: e.target.value })} />
            </label>
            <label className="op-field">
              Coverage Type
              <select value={form.insuranceType} onChange={(e) => setForm({ ...form, insuranceType: e.target.value })}>
                {INSURANCE_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
            </label>
            <label className="op-field">
              Start Date *
              <input type="date" required value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} />
            </label>
            <label className="op-field">
              Expiry Date *
              <input type="date" required value={form.expiryDate} onChange={(e) => setForm({ ...form, expiryDate: e.target.value })} />
            </label>
            <label className="op-field">
              Premium (Paise) *
              <input type="number" min={0} required value={form.premiumPaise} onChange={(e) => setForm({ ...form, premiumPaise: Number(e.target.value) })} />
            </label>
            <label className="op-field">
              IDV (Paise)
              <input type="number" min={0} value={form.idvPaise} onChange={(e) => setForm({ ...form, idvPaise: Number(e.target.value) })} />
            </label>
            <label className="op-field">
              Policy Document (PDF/Image)
              <input
                type="file"
                accept=".pdf,.jpg,.jpeg,.png"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (!f || !form.vehicleId) return;
                  const res = await ownerPanelApi.uploadAttachment(f, "insurance", form.vehicleId);
                  setForm((cur) => ({ ...cur, policyAttachmentId: res.data.id }));
                }}
              />
            </label>
          </div>
          <div><button className="op-btn primary">Save Policy</button></div>
        </form>
      )}

      <div className="op-card">
        <div className="op-table-wrap">
          <table className="op-table">
            <thead>
              <tr>
                <th>Vehicle</th>
                <th>Company & Policy #</th>
                <th>Coverage</th>
                <th>Period</th>
                <th>Premium / IDV</th>
                <th>Status</th>
                <th>Document</th>
              </tr>
            </thead>
            <tbody>
              {policies.map((p) => (
                <tr key={p.id}>
                  <td><strong>{p.vehicleRegistration}</strong></td>
                  <td>{p.insuranceCompany}<div style={{ fontSize: 11.5, color: "var(--op-muted)" }}>{p.policyNumber}</div></td>
                  <td>{p.insuranceType}</td>
                  <td>{p.startDate} → {p.expiryDate}</td>
                  <td>{inr(p.premiumPaise)} / IDV {inr(p.idvPaise)}</td>
                  <td><span className={`op-badge ${docTone(p.computedStatus)}`}>{p.computedStatus}</span></td>
                  <td>
                    {p.policyAttachmentId ? (
                      <button className="op-btn" onClick={() => void ownerPanelApi.downloadAttachment(p.policyAttachmentId)}>
                        Download
                      </button>
                    ) : "—"}
                  </td>
                </tr>
              ))}
              {!policies.length && <tr><td colSpan={7} className="op-empty">No insurance policies recorded yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
