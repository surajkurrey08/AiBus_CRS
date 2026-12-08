import React, { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Clock, ShieldCheck } from "lucide-react";
import { api } from "../../api/client";
import { PageView as Overlay } from "../../components/ui/PageView";

export function compliancePillStyle(status?: string): {
  bg: string;
  fg: string;
  border: string;
} {
  if (!status || status === "Documents Pending" || status === "No Verification Case") {
    return { bg: "#f1f5f9", fg: "#475569", border: "#cbd5e1" };
  }
  if (["Documents Approved", "Documents Ready"].includes(status)) {
    return { bg: "#dcfce7", fg: "#166534", border: "#86efac" };
  }
  if (["Documents Rejected", "Documents Expired"].includes(status)) {
    return { bg: "#fee2e2", fg: "#991b1b", border: "#fca5a5" };
  }
  return { bg: "#ffedd5", fg: "#9a3412", border: "#fdba74" };
}

export function VehicleDocumentStatusDrawer({
  vehicleId,
  registration,
  canWrite,
  onClose,
  onChanged,
}: {
  vehicleId: string;
  registration: string;
  canWrite: boolean;
  onClose: () => void;
  onChanged?: () => void;
}) {
  const [data, setData] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notes, setNotes] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [viewTab, setViewTab] = useState<"checklist" | "history">("checklist");

  async function load() {
    setLoading(true);
    setError("");
    try {
      const res = await api<any>(`/operator/vehicles/${vehicleId}/document-status`);
      setData(res.data);
    } catch (e: any) {
      setError(e?.message || "Failed to load vehicle document compliance status");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, [vehicleId]);

  async function requestOwnerUpload() {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const res = await api<any>(`/operator/vehicles/${vehicleId}/request-documents`, {
        method: "POST",
        body: JSON.stringify({ notes: notes.trim() || undefined }),
      });
      setNotice(
        `Sent document submission request (${res.data?.requestCode || "DOC"}) to the assigned owner.`,
      );
      setNotes("");
      await load();
      onChanged?.();
    } catch (e: any) {
      setError(e?.message || "Could not notify owner");
    } finally {
      setBusy(false);
    }
  }

  async function requestAdminAssistance() {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api<any>(`/operator/vehicles/${vehicleId}/request-admin-assistance`, {
        method: "POST",
        body: JSON.stringify({
          channel: "WhatsApp",
          notes: notes.trim() || "Operator requested TripCRS Admin WhatsApp assistance",
        }),
      });
      setNotice("Forwarded case to TripCRS Admin WhatsApp Assistance Desk.");
      setNotes("");
      await load();
      onChanged?.();
    } catch (e: any) {
      setError(e?.message || "Could not request Admin assistance");
    } finally {
      setBusy(false);
    }
  }

  const pill = compliancePillStyle(data?.overallStatus);

  return (
    <Overlay
      title={`Document Status — ${registration}`}
      onClose={onClose}
      className="car-editor-dialog"
    >
      <div style={{ display: "grid", gap: 14, padding: 16 }}>
        {notice && (
          <div className="info-banner">
            <CheckCircle2 size={16} />
            <span>{notice}</span>
          </div>
        )}
        {error && (
          <div className="counter-alert error" role="alert">
            <AlertTriangle size={16} />
            <span>{error}</span>
          </div>
        )}

        {loading && !data ? (
          <p>Loading document verification status…</p>
        ) : (
          data && (
            <>
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  flexWrap: "wrap",
                  gap: 10,
                  padding: 12,
                  borderRadius: 10,
                  border: `1px solid ${pill.border}`,
                  background: pill.bg,
                  color: pill.fg,
                }}
              >
                <div>
                  <strong style={{ fontSize: 15 }}>{data.overallStatus}</strong>
                  <div style={{ fontSize: 12.5, marginTop: 2 }}>
                    Request ID: <strong>{data.requestCode || "Not Created"}</strong> · Owner:{" "}
                    <strong>{data.owner?.name || "Unassigned"}</strong>{" "}
                    {data.owner?.maskedPhone ? `(${data.owner.maskedPhone})` : ""}
                  </div>
                </div>
                <div style={{ textAlign: "right", fontSize: 12.5 }}>
                  <div>
                    Trip Scheduling:{" "}
                    <strong>{data.eligibleForScheduling ? "UNLOCKED" : "LOCKED"}</strong>
                  </div>
                  {data.counts && (
                    <div>
                      Approved: {data.counts.approved}/{data.counts.required} · Pending:{" "}
                      {data.counts.pendingApproval} · Rejected: {data.counts.rejected}
                    </div>
                  )}
                </div>
              </div>

              {!data.eligibleForScheduling && data.blockingReasons?.length > 0 && (
                <div className="counter-alert error">
                  <AlertTriangle size={16} />
                  <div>
                    <strong>Scheduling Blocked:</strong>{" "}
                    {data.blockingReasons.join(" | ")}
                  </div>
                </div>
              )}

              {canWrite && (
                <div
                  style={{
                    display: "grid",
                    gap: 8,
                    padding: 12,
                    border: "1px solid #e2e8f0",
                    borderRadius: 10,
                  }}
                >
                  <input
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Optional note for Owner or TripCRS Admin Desk..."
                  />
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    <button
                      type="button"
                      className="btn secondary"
                      disabled={busy || !data.owner}
                      onClick={() => void requestOwnerUpload()}
                    >
                      <Clock size={14} /> Request Owner to Upload
                    </button>
                    <button
                      type="button"
                      className="btn secondary"
                      disabled={busy}
                      onClick={() => void requestAdminAssistance()}
                    >
                      <ShieldCheck size={14} /> Request Admin Assistance (WhatsApp)
                    </button>
                    {data.whatsapp?.whatsappUrl && (
                      <a
                        href={data.whatsapp.whatsappUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="btn secondary"
                        style={{ textDecoration: "none" }}
                      >
                        Share WhatsApp Ref
                      </a>
                    )}
                  </div>
                </div>
              )}

              <div style={{ display: "flex", gap: 8 }}>
                <button
                  type="button"
                  className={`btn ${viewTab === "checklist" ? "primary" : "secondary"}`}
                  onClick={() => setViewTab("checklist")}
                >
                  Checklist Status ({data.checklistSummary?.length || 0})
                </button>
                <button
                  type="button"
                  className={`btn ${viewTab === "history" ? "primary" : "secondary"}`}
                  onClick={() => setViewTab("history")}
                >
                  Approval History ({data.approvalHistory?.length || 0})
                </button>
              </div>

              {viewTab === "checklist" ? (
                <div className="table-responsive">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Document</th>
                        <th>Requirement</th>
                        <th>Status</th>
                        <th>Expiry</th>
                        <th>Admin Remarks</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(data.checklistSummary || []).map((item: any) => (
                        <tr key={item.id}>
                          <td>{item.documentType}</td>
                          <td>{item.mandatory ? "Mandatory" : "Optional"}</td>
                          <td>{item.status}</td>
                          <td>{item.expiryDate || "—"}</td>
                          <td>{item.rejectionReason || "—"}</td>
                        </tr>
                      ))}
                      {!(data.checklistSummary || []).length && (
                        <tr>
                          <td colSpan={5}>
                            No document checklist items yet. Click "Request Owner to Upload" to initialize.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              ) : (
                <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12.5, display: "grid", gap: 4 }}>
                  {(data.approvalHistory || []).map((act: any, idx: number) => (
                    <li key={idx}>
                      <strong>{act.action}</strong> — {act.remarks} (
                      {act.actorName || act.actorRole} ·{" "}
                      {new Date(act.createdAt).toLocaleString("en-IN")})
                    </li>
                  ))}
                  {!(data.approvalHistory || []).length && (
                    <li>No verification events logged yet.</li>
                  )}
                </ul>
              )}
            </>
          )
        )}

        <div className="car-editor-footer">
          <button type="button" className="btn secondary" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </Overlay>
  );
}
