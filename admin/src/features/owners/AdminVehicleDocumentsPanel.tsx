import "../../../../integrations/owner-connections/document-workflow.css";
import { DocumentScanReview } from "../../../../integrations/owner-connections/DocumentScanReview";
import { useEffect, useRef, useState } from "react";
import {
  api,
  fetchPlatformAttachmentBlobUrl,
  type Identity,
} from "../../api/client";
import { canPlatform } from "../platform/PlatformWorkspace";

const QUEUE_TABS = [
  { id: "all", label: "All Requests" },
  { id: "documents_pending", label: "Documents Pending" },
  { id: "assistance_requested", label: "Assistance Requested" },
  { id: "assigned_to_me", label: "Assigned to Me" },
  { id: "documents_received", label: "Documents Received" },
  { id: "pending_verification", label: "Pending Verification" },
  { id: "correction_required", label: "Correction Required" },
  { id: "approved", label: "Approved" },
  { id: "rejected", label: "Rejected" },
  { id: "expiring_soon", label: "Expiring Soon" },
  { id: "expired", label: "Expired" },
] as const;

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
  "Owner Identity or Ownership Proof",
  "Other Custom Documents",
];

function badgeTone(status: string) {
  if (["Documents Approved", "Valid", "Approved"].includes(status))
    return "badge-green";
  if (
    [
      "Pending Verification",
      "Assistance Requested",
      "Documents Received",
      "Expiring Soon",
      "Documents Expiring Soon",
    ].includes(status)
  ) {
    return "badge-amber";
  }
  if (status === "Not Applicable") return "badge-slate";
  return "badge-red";
}

function fmtTime(val?: string | null) {
  if (!val) return "—";
  try {
    return new Date(val).toLocaleString("en-IN", {
      dateStyle: "medium",
      timeStyle: "short",
    });
  } catch {
    return String(val);
  }
}

function ReviewFile({ id, side }: { id: string; side: string }) {
  const [file, setFile] = useState<{ url: string; mimeType: string } | null>(
    null,
  );
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    let url = "";
    async function load() {
      try {
        const result = await fetchPlatformAttachmentBlobUrl(id);
        if (!active) {
          URL.revokeObjectURL(result.url);
          return;
        }
        url = result.url;
        setFile(result);
      } catch {
        if (active) setFailed(true);
      }
    }
    void load();
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [id]);
  return (
    <div>
      <strong>{side}</strong>
      {failed ? (
        <p role="alert">
          Preview unavailable. Close and reopen the review to retry.
        </p>
      ) : !file ? (
        <p>Loading preview...</p>
      ) : file.mimeType.includes("pdf") ? (
        <iframe
          title={side}
          src={file.url}
          style={{ width: "100%", height: "52vh", border: 0 }}
        />
      ) : (
        <img
          src={file.url}
          alt={side}
          style={{
            display: "block",
            width: "100%",
            maxHeight: "52vh",
            objectFit: "contain",
          }}
        />
      )}
    </div>
  );
}

export function AdminVehicleDocumentsPanel({ user }: { user: Identity }) {
  const canAssist =
    canPlatform(user, "platform:documents:assist") ||
    canPlatform(user, "platform:operators:write");
  const canVerify =
    canPlatform(user, "platform:documents:verify") ||
    canPlatform(user, "platform:verification:write");
  const canConfig = canPlatform(user, "platform:settings:write");

  const [reviewFiles, setReviewFiles] = useState<File[]>([]);
  const [reviewScan, setReviewScan] = useState<any>(null);
  const [reviewed, setReviewed] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [tab, setTab] = useState<string>("all");
  const [search, setSearch] = useState("");
  const [submissionMode, setSubmissionMode] = useState("");
  const [data, setData] = useState<any>({
    items: [],
    kpis: {},
    workflowSettings: {},
  });
  const [team, setTeam] = useState<any[]>([]);
  const [selectedCase, setSelectedCase] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // WhatsApp Assistance Receipt Form
  const [assistForm, setAssistForm] = useState({
    status: "Documents Received",
    senderPhone: "",
    receivedReferenceNumber: "",
    notes: "",
  });

  // Upload on Behalf Form
  const [uploadTargetDoc, setUploadTargetDoc] = useState<any | null>(null);
  const [uploadForm, setUploadForm] = useState({
    documentType: DOC_TYPES[0],
    documentNumber: "",
    issuingAuthority: "",
    issueDate: "",
    expiryDate: "",
    attachmentId: "" as string | null,
    backAttachmentId: "" as string | null,
    uploadSource: "ADMIN_ASSISTED_WHATSAPP",
    notes: "",
    saveAsDraft: false,
  });

  // Verify Decision Form
  const [verifyTarget, setVerifyTarget] = useState<{
    doc: any;
    decision:
      "" | "Approved" | "Rejected" | "Correction Required" | "Not Applicable";
  } | null>(null);
  const [verifyReason, setVerifyReason] = useState("");

  // Rules & Settings Drawer
  const [showConfig, setShowConfig] = useState(false);
  const [rules, setRules] = useState<any[]>([]);
  const [wfForm, setWfForm] = useState({
    officialWhatsAppNumber: "",
    whatsappDisplayName: "TripCRS Admin Desk",
    enforceMakerChecker: true,
    expiringWarningDays: 30,
  });
  const [newRule, setNewRule] = useState({
    code: "",
    documentType: DOC_TYPES[0],
    mandatory: true,
    applicableCategories: "ALL",
    applicableStates: "ALL",
    applicablePermitTypes: "ALL",
    expiryRequired: true,
    requiresFrontAndBack: false,
    allowMultipleAttachments: false,
    verificationInstructions: "",
  });

  // Preview Modal
  const [preview, setPreview] = useState<{
    title: string;
    url: string;
    mimeType: string;
  } | null>(null);

  const [expiryReminders, setExpiryReminders] = useState<any[]>([]);

  useEffect(() => {
    setReviewed(false);
  }, [
    uploadForm.documentNumber,
    uploadForm.expiryDate,
    uploadForm.issueDate,
    uploadForm.issuingAuthority,
    uploadForm.attachmentId,
    uploadForm.backAttachmentId,
  ]);
  async function loadQueue(keepCaseId?: string) {
    setError(null);
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        tab,
        ...(search.trim() ? { search: search.trim() } : {}),
        ...(submissionMode ? { submissionMode } : {}),
        limit: "50",
      });
      const [queueRes, teamRes] = await Promise.all([
        api<any>(`/platform/vehicle-document-requests?${qs}`),
        api<any[]>("/platform/vehicle-document-requests/team-members").catch(
          () => ({ data: [] }),
        ),
      ]);
      setData(queueRes.data);
      const reminders = await api<any[]>(
        "/platform/vehicle-document-requests/expiry-reminders",
      );
      setExpiryReminders(Array.isArray(reminders.data) ? reminders.data : []);
      setTeam(teamRes.data || []);
      if (keepCaseId) {
        const det = await api<any>(
          `/platform/vehicle-document-requests/${keepCaseId}`,
        );
        setSelectedCase(det.data);
        return det.data;
      }
    } catch (e: any) {
      setError(e?.message || "Failed to load vehicle document requests");
    } finally {
      setLoading(false);
    }
  }

  async function openCaseDetail(caseId: string) {
    if (scanning || busy) return;
    setError(null);
    try {
      const det = await api<any>(
        `/platform/vehicle-document-requests/${caseId}`,
      );
      setSelectedCase(det.data);
      setReviewed(false);
      setReviewFiles([]);
      setReviewScan(null);
      setUploadTargetDoc(null);
      setVerifyTarget(null);
    } catch (e: any) {
      setError(e?.message || "Failed to load case details");
    }
  }

  async function loadConfig() {
    try {
      const res = await api<any>(
        "/platform/vehicle-document-requests/requirements",
      );
      setRules(res.data?.requirements || []);
      if (res.data?.workflowSettings) {
        setWfForm({
          officialWhatsAppNumber:
            res.data.workflowSettings.officialWhatsAppNumber || "",
          whatsappDisplayName:
            res.data.workflowSettings.whatsappDisplayName ||
            "TripCRS Admin Desk",
          enforceMakerChecker:
            res.data.workflowSettings.enforceMakerChecker !== false,
          expiringWarningDays:
            Number(res.data.workflowSettings.expiringWarningDays) || 30,
        });
      }
    } catch (e: any) {
      setError(e?.message || "Failed to load document configuration");
    }
  }

  useEffect(() => {
    void loadQueue();
  }, [tab, submissionMode]);

  async function handleAssignCase(assigneeId: string | null) {
    if (!selectedCase) return;
    setBusy(true);
    setError(null);
    try {
      await api(
        `/platform/vehicle-document-requests/${selectedCase.id}/assign`,
        {
          method: "POST",
          body: JSON.stringify({ assignedAdminUserId: assigneeId }),
        },
      );
      setNotice(assigneeId ? "Case assigned." : "Case unassigned.");
      await loadQueue(selectedCase.id);
    } catch (e: any) {
      setError(e?.message || "Assignment failed");
    } finally {
      setBusy(false);
    }
  }

  async function handleUpdateAssistance(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedCase) return;
    setBusy(true);
    setError(null);
    try {
      await api(
        `/platform/vehicle-document-requests/${selectedCase.id}/assistance-status`,
        {
          method: "POST",
          body: JSON.stringify({
            status: assistForm.status,
            senderPhone: assistForm.senderPhone || undefined,
            receivedReferenceNumber:
              assistForm.receivedReferenceNumber || undefined,
            notes: assistForm.notes || undefined,
          }),
        },
      );
      setNotice(`Assistance updated: ${assistForm.status}`);
      await loadQueue(selectedCase.id);
    } catch (e: any) {
      setError(e?.message || "Failed to update WhatsApp assistance status");
    } finally {
      setBusy(false);
    }
  }

  async function handleAdminFileUpload(
    e: React.ChangeEvent<HTMLInputElement>,
    side: "front" | "back",
  ) {
    const file = e.target.files?.[0];
    if (!file || !selectedCase || scanning || busy) return;
    setScanning(true);
    setReviewed(false);
    setError(null);
    const fd = new FormData();
    fd.append("file", file);
    try {
      const res = await api<any>(
        `/platform/vehicle-document-requests/${selectedCase.id}/attachments`,
        { method: "POST", body: fd },
      );
      setUploadForm((prev) =>
        side === "front"
          ? { ...prev, attachmentId: res.data.id }
          : { ...prev, backAttachmentId: res.data.id },
      );
      const scan = (res.data as any).expiryScan;
      setReviewScan((previous: any) =>
        side === "front"
          ? scan
          : {
              ...scan,
              suggestedDocumentNumber:
                previous?.suggestedDocumentNumber ||
                scan?.suggestedDocumentNumber,
              suggestedExpiryDate:
                previous?.suggestedExpiryDate || scan?.suggestedExpiryDate,
            },
      );
      setReviewFiles((previous) => {
        const files = [...previous];
        files[side === "front" ? 0 : 1] = file;
        return files;
      });
      setReviewed(false);
      setScanning(false);
      if (scan?.suggestedDocumentNumber)
        setUploadForm((previous) => ({
          ...previous,
          documentNumber:
            previous.documentNumber || scan.suggestedDocumentNumber,
        }));
      if (scan?.suggestedExpiryDate)
        setUploadForm((prev) => ({
          ...prev,
          expiryDate: prev.expiryDate || scan.suggestedExpiryDate,
        }));
      setNotice(
        `Uploaded ${side} file. ${scan?.suggestedExpiryDate ? "Scan suggested expiry " + scan.suggestedExpiryDate + ". Check and confirm the date before saving." : scan?.status || "Enter expiry date manually."}`,
      );
    } catch (err: any) {
      setScanning(false);
      setError(
        err?.message ||
          "Attachment upload failed (only PDF, JPG, PNG up to 8MB)",
      );
    }
  }

  async function handleUploadOnBehalfSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedCase) return;
    if (scanning || !reviewed) {
      setError("Review the document and confirm its details first.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api(
        `/platform/vehicle-document-requests/${selectedCase.id}/upload-on-behalf`,
        {
          method: "POST",
          body: JSON.stringify({
            documentId: uploadTargetDoc?.id || undefined,
            documentType: uploadForm.documentType,
            documentNumber: uploadForm.documentNumber || undefined,
            issuingAuthority: uploadForm.issuingAuthority || undefined,
            issueDate: uploadForm.issueDate || null,
            expiryDate: uploadForm.expiryDate || null,
            attachmentId: uploadForm.attachmentId || null,
            backAttachmentId: uploadForm.backAttachmentId || null,
            uploadSource: uploadForm.uploadSource,
            notes: uploadForm.notes || undefined,
            saveAsDraft: uploadForm.saveAsDraft,
          }),
        },
      );
      setNotice(`${uploadForm.documentType} sent for verification.`);
      const next = (selectedCase.checklist || []).find(
        (item: any) =>
          item.documentType !== uploadForm.documentType &&
          !item.attachmentId &&
          item.effectiveState !== "Not Applicable",
      );
      setReviewFiles([]);
      setReviewScan(null);
      setReviewed(false);
      setUploadTargetDoc(next || null);
      if (next)
        setUploadForm((prev) => ({
          ...prev,
          documentType: next.documentType,
          documentNumber: next.documentNumber || "",
          expiryDate: next.expiryDate || "",
          issueDate: next.issueDate || "",
          issuingAuthority: next.issuingAuthority || "",
          attachmentId: next.attachmentId || null,
          backAttachmentId: next.backAttachmentId || null,
          notes: "",
        }));
      await loadQueue(selectedCase.id);
    } catch (err: any) {
      setError(err?.message || "On-behalf upload failed");
    } finally {
      setBusy(false);
    }
  }

  const reviewPanel = useRef<HTMLFormElement>(null);
  const reviewDoc = verifyTarget?.doc;
  useEffect(() => {
    if (reviewDoc) reviewPanel.current?.scrollIntoView?.({ block: "start" });
  }, [reviewDoc]);
  function needsOtherReviewer(doc: any) {
    return Boolean(
      selectedCase?.workflowSettings?.enforceMakerChecker &&
      doc?.uploadedByUserId &&
      String(doc.uploadedByUserId) === String(user.id || user.userId),
    );
  }
  const reasonRequired =
    verifyTarget?.decision === "Rejected" ||
    verifyTarget?.decision === "Correction Required";
  async function handleVerifyDecision(e: React.FormEvent) {
    e.preventDefault();
    if (
      !verifyTarget?.decision ||
      !selectedCase ||
      busy ||
      (reasonRequired && !verifyReason.trim()) ||
      (verifyTarget.decision === "Approved" && needsOtherReviewer(reviewDoc))
    )
      return;
    setBusy(true);
    setError(null);
    try {
      await api(
        `/platform/vehicle-document-requests/documents/${verifyTarget.doc.id}/verify`,
        {
          method: "POST",
          body: JSON.stringify({
            decision: verifyTarget.decision,
            reason: verifyReason.trim() || undefined,
          }),
        },
      );
      setNotice(
        `${verifyTarget.doc.documentType} marked ${verifyTarget.decision}.`,
      );
      setVerifyTarget(null);
      setVerifyReason("");
      const refreshed = await loadQueue(selectedCase.id);
      const next = refreshed?.checklist?.find(
        (item: any) =>
          item.id !== reviewDoc.id &&
          item.effectiveState === "Pending Verification" &&
          !needsOtherReviewer(item),
      );
      if (next) setVerifyTarget({ doc: next, decision: "" });
    } catch (err: any) {
      setError(err?.message || "Verification action failed");
    } finally {
      setBusy(false);
    }
  }

  async function openPreview(attachmentId: string, title: string) {
    setError(null);
    try {
      const res = await fetchPlatformAttachmentBlobUrl(attachmentId);
      setPreview({ title, url: res.url, mimeType: res.mimeType });
    } catch (err: any) {
      setError(err?.message || "Unable to open attachment preview");
    }
  }

  const editor = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (uploadTargetDoc) editor.current?.scrollIntoView?.({ block: "start" });
  }, [uploadTargetDoc]);

  const kpis = data.kpis || {};

  return (
    <section className="platform-section" style={{ display: "grid", gap: 16 }}>
      {notice && <div className="platform-notice">{notice}</div>}
      {error && (
        <div className="platform-error" role="alert">
          {error}
        </div>
      )}

      {expiryReminders.length > 0 && (
        <details className="panel">
          <summary style={{ padding: 14, cursor: "pointer", fontWeight: 600 }}>
            Document expiry reminders ({expiryReminders.length})
          </summary>
          <div className="panel-body">
            <p>Contact owners to renew these documents.</p>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Owner</th>
                    <th>Vehicle</th>
                    <th>Document</th>
                    <th>Expiry date</th>
                  </tr>
                </thead>
                <tbody>
                  {expiryReminders.map((r) => (
                    <tr key={r.key}>
                      <td>{r.ownerName}</td>
                      <td>{r.registration}</td>
                      <td>{r.documentType}</td>
                      <td>{r.expiryDate}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </details>
      )}
      <div className="document-summary">
        <div>
          <span>Total Vehicle Requests</span>
          <strong>{kpis.totalVehicleRequests || 0}</strong>
        </div>
        <div>
          <span>Documents Pending</span>
          <strong>{kpis.documentsPending || 0}</strong>
        </div>
        <div>
          <span>Assistance Requested</span>
          <strong>{kpis.assistanceRequested || 0}</strong>
        </div>
        <div>
          <span>WhatsApp Docs Received</span>
          <strong>{kpis.whatsappDocsReceived || 0}</strong>
        </div>
        <div>
          <span>Pending Verification</span>
          <strong>{kpis.pendingVerification || 0}</strong>
        </div>
        <div>
          <span>Correction Required</span>
          <strong>{kpis.correctionRequired || 0}</strong>
        </div>
        <div>
          <span>Approved Vehicles</span>
          <strong>{kpis.approvedVehicles || 0}</strong>
        </div>
        <div>
          <span>Rejected Vehicles</span>
          <strong>{kpis.rejectedVehicles || 0}</strong>
        </div>
        <div>
          <span>Expiring / Expired</span>
          <strong>{kpis.expiringOrExpiredVehicles || 0}</strong>
        </div>
      </div>

      {/* Controls & 11 Tabs */}
      <div className="platform-card" style={{ display: "grid", gap: 12 }}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: 10,
          }}
        >
          <div
            style={{
              display: "flex",
              gap: 8,
              flexWrap: "wrap",
              flex: "1 1 520px",
            }}
          >
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search Reg No, DOC-ID, Owner Name, Mobile, Operator..."
              style={{ flex: "2 1 250px", minWidth: 0 }}
            />
            <select
              style={{ flex: "1 1 160px" }}
              value={submissionMode}
              onChange={(e) => setSubmissionMode(e.target.value)}
            >
              <option value="">All Modes</option>
              <option value="NOT_STARTED">Not Started</option>
              <option value="OWNER_DIRECT">Owner Direct</option>
              <option value="ADMIN_ASSISTED">Admin Assisted (WhatsApp)</option>
            </select>
            <button
              type="button"
              className="btn"
              onClick={() => void loadQueue()}
            >
              Search / Refresh
            </button>
          </div>
          {canConfig && (
            <button
              type="button"
              className="btn"
              style={{ alignSelf: "center" }}
              onClick={() => {
                const next = !showConfig;
                setShowConfig(next);
                if (next) void loadConfig();
              }}
            >
              {showConfig
                ? "Close Document Rules & Settings"
                : "Document Rules & WhatsApp Settings"}
            </button>
          )}
        </div>

        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {QUEUE_TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              className={`btn ${tab === t.id ? "primary" : ""}`}
              onClick={() => setTab(t.id)}
            >
              {t.label}
              {t.id === "assigned_to_me" && kpis.assignedToMe
                ? ` (${kpis.assignedToMe})`
                : ""}
            </button>
          ))}
        </div>
      </div>

      {/* Configurable Checklist Matrix & Workflow Settings */}
      {showConfig && (
        <div className="platform-card" style={{ display: "grid", gap: 16 }}>
          <h3 style={{ margin: 0 }}>
            Document Workflow Governance & Official WhatsApp Settings
          </h3>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await api(
                  "/platform/vehicle-document-requests/workflow-settings",
                  {
                    method: "PATCH",
                    body: JSON.stringify(wfForm),
                  },
                );
                setNotice("Document workflow & WhatsApp settings saved.");
                await loadConfig();
              } catch (err: any) {
                setError(err?.message || "Failed to save workflow settings");
              }
            }}
            style={{
              display: "flex",
              gap: 12,
              flexWrap: "wrap",
              alignItems: "end",
            }}
          >
            <label>
              Official Admin WhatsApp Number
              <input
                value={wfForm.officialWhatsAppNumber}
                onChange={(e) =>
                  setWfForm({
                    ...wfForm,
                    officialWhatsAppNumber: e.target.value,
                  })
                }
                placeholder="+91 98765 43210"
              />
            </label>
            <label>
              Desk Display Label
              <input
                value={wfForm.whatsappDisplayName}
                onChange={(e) =>
                  setWfForm({ ...wfForm, whatsappDisplayName: e.target.value })
                }
              />
            </label>
            <label>
              Expiring Alert Window (Days)
              <input
                type="number"
                min={1}
                max={90}
                value={wfForm.expiringWarningDays}
                onChange={(e) =>
                  setWfForm({
                    ...wfForm,
                    expiringWarningDays: Number(e.target.value),
                  })
                }
              />
            </label>
            <label style={{ display: "flex", gap: 6, alignItems: "center" }}>
              <input
                type="checkbox"
                checked={wfForm.enforceMakerChecker}
                onChange={(e) =>
                  setWfForm({
                    ...wfForm,
                    enforceMakerChecker: e.target.checked,
                  })
                }
              />
              Enforce Uploader != Verifier (Maker-Checker)
            </label>
            <button type="submit" className="btn primary">
              Save Policy
            </button>
          </form>

          <div>
            <h4 style={{ margin: "8px 0" }}>
              Configurable Vehicle Document Requirements
            </h4>
            <div style={{ overflowX: "auto" }}>
              <table className="platform-table">
                <thead>
                  <tr>
                    <th>Code</th>
                    <th>Document Type</th>
                    <th>Mandatory</th>
                    <th>Categories</th>
                    <th>States / Permits</th>
                    <th>Expiry / Front-Back</th>
                    <th>Toggle</th>
                  </tr>
                </thead>
                <tbody>
                  {rules.map((r) => (
                    <tr key={r.id}>
                      <td>
                        <code>{r.code}</code>
                      </td>
                      <td>{r.documentType}</td>
                      <td>{r.mandatory ? "Mandatory" : "Optional"}</td>
                      <td>{(r.applicableCategories || []).join(", ")}</td>
                      <td>
                        {(r.applicableStates || []).join(", ")} /{" "}
                        {(r.applicablePermitTypes || []).join(", ")}
                      </td>
                      <td>
                        {r.expiryRequired ? "Expiry Req" : "No Expiry"} ·{" "}
                        {r.requiresFrontAndBack ? "Front+Back" : "Single"}
                      </td>
                      <td>
                        <button
                          type="button"
                          className="btn"
                          onClick={async () => {
                            await api(
                              "/platform/vehicle-document-requests/requirements",
                              {
                                method: "POST",
                                body: JSON.stringify({
                                  code: r.code,
                                  documentType: r.documentType,
                                  mandatory: !r.mandatory,
                                  applicableCategories: r.applicableCategories,
                                  applicableStates: r.applicableStates,
                                  applicablePermitTypes:
                                    r.applicablePermitTypes,
                                  expiryRequired: r.expiryRequired,
                                  requiresFrontAndBack: r.requiresFrontAndBack,
                                  allowMultipleAttachments:
                                    r.allowMultipleAttachments,
                                  verificationInstructions:
                                    r.verificationInstructions,
                                  displayOrder: r.displayOrder,
                                  active: r.active,
                                }),
                              },
                            );
                            await loadConfig();
                          }}
                        >
                          Switch to {r.mandatory ? "Optional" : "Mandatory"}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  await api(
                    "/platform/vehicle-document-requests/requirements",
                    {
                      method: "POST",
                      body: JSON.stringify({
                        ...newRule,
                        applicableCategories: newRule.applicableCategories
                          .split(",")
                          .map((s) => s.trim())
                          .filter(Boolean),
                        applicableStates: newRule.applicableStates
                          .split(",")
                          .map((s) => s.trim())
                          .filter(Boolean),
                        applicablePermitTypes: newRule.applicablePermitTypes
                          .split(",")
                          .map((s) => s.trim())
                          .filter(Boolean),
                      }),
                    },
                  );
                  setNotice(`Saved requirement rule ${newRule.code}`);
                  await loadConfig();
                } catch (err: any) {
                  setError(err?.message || "Failed to save rule");
                }
              }}
              style={{
                display: "flex",
                gap: 8,
                flexWrap: "wrap",
                marginTop: 12,
                alignItems: "end",
              }}
            >
              <label>
                Code
                <input
                  required
                  value={newRule.code}
                  onChange={(e) =>
                    setNewRule({ ...newRule, code: e.target.value })
                  }
                  placeholder="speed_governor"
                />
              </label>
              <label>
                Document Type
                <select
                  value={newRule.documentType}
                  onChange={(e) =>
                    setNewRule({ ...newRule, documentType: e.target.value })
                  }
                >
                  {DOC_TYPES.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Categories
                <input
                  value={newRule.applicableCategories}
                  onChange={(e) =>
                    setNewRule({
                      ...newRule,
                      applicableCategories: e.target.value,
                    })
                  }
                />
              </label>
              <label>
                Permits
                <input
                  value={newRule.applicablePermitTypes}
                  onChange={(e) =>
                    setNewRule({
                      ...newRule,
                      applicablePermitTypes: e.target.value,
                    })
                  }
                />
              </label>
              <button type="submit" className="btn primary">
                Add / Update Rule
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Queue Table */}
      <div className="platform-card" style={{ overflowX: "auto" }}>
        <table className="platform-table">
          <thead>
            <tr>
              <th>Request ID</th>
              <th>Vehicle</th>
              <th>Owner</th>
              <th>Operator</th>
              <th>Mode</th>
              <th>Approved / Required</th>
              <th>Assigned To</th>
              <th>Status</th>
              <th>Updated</th>
              <th>Inspect</th>
            </tr>
          </thead>
          <tbody>
            {(data.items || []).map((item: any) => (
              <tr key={item.id}>
                <td>
                  <strong>{item.requestCode}</strong>
                </td>
                <td>
                  <strong>{item.vehicleRegistration}</strong>
                  <div style={{ fontSize: 12, opacity: 0.75 }}>
                    {item.vehicleCategory}
                  </div>
                </td>
                <td>
                  {item.ownerName}
                  <div style={{ fontSize: 12, opacity: 0.75 }}>
                    {item.ownerPhone || item.ownerReferenceCode}
                  </div>
                </td>
                <td>{item.operatorName}</td>
                <td>{item.submissionMode?.replace(/_/g, " ").toLowerCase()}</td>
                <td>
                  {item.counts?.approved || 0} / {item.counts?.required || 0}
                  {item.counts?.pendingApproval > 0 &&
                    ` (${item.counts.pendingApproval} pending review)`}
                </td>
                <td>{item.assignedAdminName || "Unassigned"}</td>
                <td>
                  <span className={badgeTone(item.overallStatus)}>
                    {item.overallStatus}
                  </span>
                </td>
                <td style={{ fontSize: 12 }}>{fmtTime(item.lastActivityAt)}</td>
                <td>
                  <button
                    type="button"
                    className="btn primary"
                    onClick={() => void openCaseDetail(item.id)}
                  >
                    Review Case
                  </button>
                </td>
              </tr>
            ))}
            {!(data.items || []).length && !loading && (
              <tr>
                <td colSpan={10}>
                  No vehicle document cases match this filter.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Selected Case Verification & Assistance Workbench */}
      {selectedCase && (
        <div className="platform-card" style={{ display: "grid", gap: 16 }}>
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              flexWrap: "wrap",
              gap: 10,
            }}
          >
            <div>
              <h3 style={{ margin: 0 }}>
                {selectedCase.vehicleRegistration} · {selectedCase.requestCode}{" "}
                ({selectedCase.overallStatus})
              </h3>
              <div style={{ fontSize: 13, opacity: 0.8, marginTop: 4 }}>
                Owner: <strong>{selectedCase.owner?.name}</strong> (
                {selectedCase.owner?.phone || selectedCase.owner?.email} · Ref{" "}
                {selectedCase.ownerReferenceCode}) · Operator:{" "}
                <strong>
                  {selectedCase.operator?.company || "Unassigned"}
                </strong>
              </div>
            </div>
            <div
              style={{
                display: "flex",
                gap: 8,
                flexWrap: "wrap",
                alignItems: "center",
              }}
            >
              <select
                value={selectedCase.assignedAdminUserId || ""}
                onChange={(e) => void handleAssignCase(e.target.value || null)}
                disabled={busy || scanning}
              >
                <option value="">Unassigned</option>
                {team.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} ({m.platformProfile})
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="btn"
                disabled={busy || scanning}
                onClick={() =>
                  void handleAssignCase(user.id || user.userId || null)
                }
              >
                Assign to Me
              </button>
            </div>
          </div>

          {/* Admin WhatsApp Assistance Controls */}
          {canAssist && (
            <div
              style={{
                border: "1px solid #86efac",
                background: "#f0fdf4",
                borderRadius: 10,
                padding: 14,
                display: "grid",
                gap: 10,
              }}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  flexWrap: "wrap",
                  gap: 8,
                }}
              >
                <strong>
                  Admin WhatsApp Assistance Desk (
                  {selectedCase.latestAssistance?.status || "No Active Request"}
                  )
                </strong>
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    setReviewFiles([]);
                    setReviewScan(null);
                    setReviewed(false);
                    setVerifyTarget(null);
                    setUploadTargetDoc({});
                    setUploadForm({
                      documentNumber: "",
                      issuingAuthority: "",
                      issueDate: "",
                      expiryDate: "",
                      attachmentId: null,
                      backAttachmentId: null,
                      notes: "",
                      saveAsDraft: false,
                      documentType: DOC_TYPES[0],
                      uploadSource: "ADMIN_ASSISTED_WHATSAPP",
                    });
                  }}
                >
                  + Upload Document on Behalf of Owner
                </button>
              </div>
              <form
                onSubmit={(e) => void handleUpdateAssistance(e)}
                style={{
                  display: "flex",
                  gap: 8,
                  flexWrap: "wrap",
                  alignItems: "end",
                }}
              >
                <label>
                  Assistance Status
                  <select
                    value={assistForm.status}
                    onChange={(e) =>
                      setAssistForm({ ...assistForm, status: e.target.value })
                    }
                  >
                    <option value="In Progress">In Progress</option>
                    <option value="Documents Received">
                      Documents Received on WhatsApp
                    </option>
                    <option value="Uploaded by Admin">Uploaded by Admin</option>
                    <option value="Sent for Verification">
                      Sent for Verification
                    </option>
                    <option value="Completed">Completed</option>
                  </select>
                </label>
                <label>
                  Sender WhatsApp No
                  <input
                    value={assistForm.senderPhone}
                    onChange={(e) =>
                      setAssistForm({
                        ...assistForm,
                        senderPhone: e.target.value,
                      })
                    }
                    placeholder={selectedCase.owner?.phone || "+91..."}
                  />
                </label>
                <label>
                  WhatsApp Ref / Receipt Note
                  <input
                    value={assistForm.notes}
                    onChange={(e) =>
                      setAssistForm({ ...assistForm, notes: e.target.value })
                    }
                    placeholder="Received RC & Insurance via WhatsApp"
                  />
                </label>
                <button
                  type="submit"
                  className="btn primary"
                  disabled={busy || scanning}
                >
                  Update Assistance Status
                </button>
              </form>
            </div>
          )}

          {/* Admin Upload-on-Behalf Form */}
          {canAssist && uploadTargetDoc && (
            <form
              ref={editor}
              key={uploadForm.documentType}
              className="document-editor"
              onSubmit={(e) => void handleUploadOnBehalfSubmit(e)}
              style={{
                scrollMarginTop: 90,
                border: "1px solid #d8e1ed",
                background: "#f8fafc",
                borderRadius: 10,
                padding: 14,
                display: "grid",
                gap: 10,
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <strong>
                  Upload for {selectedCase.vehicleRegistration} ·{" "}
                  {uploadForm.documentType}
                </strong>
                <button
                  type="button"
                  className="btn"
                  disabled={busy || scanning}
                  onClick={() => setUploadTargetDoc(null)}
                >
                  Cancel
                </button>
              </div>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))",
                  gap: 10,
                }}
              >
                <label>
                  Document Type
                  <select
                    value={uploadForm.documentType}
                    disabled={
                      Boolean(uploadTargetDoc?.documentType) || busy || scanning
                    }
                    onChange={(e) => {
                      setReviewFiles([]);
                      setReviewScan(null);
                      setReviewed(false);
                      setUploadTargetDoc({});
                      setUploadForm({
                        ...uploadForm,
                        documentType: e.target.value,
                        issueDate: "",
                        issuingAuthority: "",
                        notes: "",
                        documentNumber: "",
                        expiryDate: "",
                        attachmentId: null,
                        backAttachmentId: null,
                      });
                    }}
                  >
                    {DOC_TYPES.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Upload Source
                  <select
                    value={uploadForm.uploadSource}
                    onChange={(e) =>
                      setUploadForm({
                        ...uploadForm,
                        uploadSource: e.target.value,
                      })
                    }
                  >
                    <option value="ADMIN_ASSISTED_WHATSAPP">
                      WhatsApp Assisted
                    </option>
                    <option value="ADMIN_ASSISTED_EMAIL">Email Assisted</option>
                    <option value="ADMIN_ASSISTED_OFFLINE">
                      Offline / Desk Assisted
                    </option>
                  </select>
                </label>
              </div>
              <div className="document-fields">
                <strong style={{ gridColumn: "1 / -1" }}>
                  1. Attach files · PDF, JPG or PNG, up to 8 MB each
                </strong>
                <label>
                  Front / Primary File (PDF/JPG/PNG)
                  <input
                    type="file"
                    disabled={busy || scanning}
                    accept=".pdf,.jpg,.jpeg,.png"
                    onChange={(e) => void handleAdminFileUpload(e, "front")}
                  />
                </label>
                <label>
                  {uploadTargetDoc.requiresFrontAndBack
                    ? "Back file (required)"
                    : "Back file (if applicable)"}
                  <input
                    type="file"
                    disabled={busy || scanning}
                    accept=".pdf,.jpg,.jpeg,.png"
                    onChange={(e) => void handleAdminFileUpload(e, "back")}
                  />
                </label>

                <strong style={{ gridColumn: "1 / -1" }}>
                  2. Check document details against the original
                </strong>
                <label>
                  Document Number
                  <input
                    value={uploadForm.documentNumber}
                    onChange={(e) => {
                      setReviewed(false);
                      setUploadForm({
                        ...uploadForm,
                        documentNumber: e.target.value,
                      });
                    }}
                  />
                </label>
                <label>
                  Issuing Authority
                  <input
                    value={uploadForm.issuingAuthority}
                    onChange={(e) =>
                      setUploadForm({
                        ...uploadForm,
                        issuingAuthority: e.target.value,
                      })
                    }
                  />
                </label>
                <label>
                  Issue Date
                  <input
                    type="date"
                    value={uploadForm.issueDate}
                    onChange={(e) =>
                      setUploadForm({
                        ...uploadForm,
                        issueDate: e.target.value,
                      })
                    }
                  />
                </label>
                <label>
                  Expiry Date
                  <input
                    type="date"
                    aria-describedby="expiry-confirm-note"
                    value={uploadForm.expiryDate}
                    onChange={(e) =>
                      setUploadForm({
                        ...uploadForm,
                        expiryDate: e.target.value,
                      })
                    }
                  />
                  <small id="expiry-confirm-note">
                    For PDFs, only the first page is scanned.
                  </small>
                </label>
              </div>
              <label>
                Notes
                <input
                  value={uploadForm.notes}
                  onChange={(e) =>
                    setUploadForm({ ...uploadForm, notes: e.target.value })
                  }
                />
              </label>
              <p style={{ margin: 0 }}>
                Confirm &amp; Next sends this document for verification and
                opens the next missing document.
              </p>
              <strong>3. Review and send for verification</strong>
              <DocumentScanReview
                files={reviewFiles}
                scan={reviewScan}
                number={uploadForm.documentNumber}
                expiry={uploadForm.expiryDate}
                confirmed={reviewed}
                onConfirm={setReviewed}
              />
              <div>
                <button
                  type="submit"
                  className="btn primary"
                  disabled={busy || scanning}
                >
                  Confirm & Next
                </button>
              </div>
            </form>
          )}

          {/* Verify Decision Prompt */}
          {canVerify && verifyTarget && (
            <form
              ref={reviewPanel}
              onSubmit={handleVerifyDecision}
              style={{
                scrollMarginTop: 90,
                padding: 18,
                background: "#f7f9fc",
                border: "1px solid #dae3ee",
                borderRadius: 12,
                display: "grid",
                gap: 14,
              }}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  gap: 8,
                  alignItems: "center",
                }}
              >
                <h3 style={{ margin: 0 }}>
                  {selectedCase.vehicleRegistration} / {reviewDoc.documentType}
                </h3>
                <button
                  type="button"
                  className="btn"
                  disabled={busy}
                  onClick={() => setVerifyTarget(null)}
                >
                  Close review
                </button>
              </div>
              {notice && <div role="status">{notice}</div>}
              <div style={{ display: "flex", gap: 24, flexWrap: "wrap" }}>
                <span>
                  Document number{" "}
                  <strong>{reviewDoc.documentNumber || "Missing"}</strong>
                </span>
                <span>
                  Expiry{" "}
                  <strong>
                    {reviewDoc.expiryDate?.slice(0, 10) || "Not provided"}
                  </strong>
                </span>
                <span>
                  Uploaded by{" "}
                  <strong>{reviewDoc.uploadedByName || "Unknown"}</strong>
                </span>
              </div>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns:
                    "repeat(auto-fit,minmax(min(320px,100%),1fr))",
                  gap: 12,
                }}
              >
                {reviewDoc.attachmentId ? (
                  <ReviewFile
                    key={"front" + reviewDoc.attachmentId}
                    id={reviewDoc.attachmentId}
                    side="Front"
                  />
                ) : (
                  <p>No front file attached.</p>
                )}
                {reviewDoc.backAttachmentId ? (
                  <ReviewFile
                    key={"back" + reviewDoc.backAttachmentId}
                    id={reviewDoc.backAttachmentId}
                    side="Back"
                  />
                ) : (
                  reviewDoc.requiresFrontAndBack && <p>Back file missing.</p>
                )}
              </div>
              <strong>
                Check the files, document number and expiry date. Choose a
                decision.
              </strong>
              {needsOtherReviewer(reviewDoc) && (
                <div>Another officer must approve your upload.</div>
              )}
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                {(
                  [
                    "Approved",
                    "Correction Required",
                    "Rejected",
                    "Not Applicable",
                  ] as const
                ).map((decision) => {
                  if (
                    decision === "Not Applicable" &&
                    reviewDoc.requiredForVehicle === false
                  )
                    return null;
                  const color =
                    decision === "Approved"
                      ? "#087347"
                      : decision === "Rejected"
                        ? "#b71928"
                        : decision === "Correction Required"
                          ? "#914600"
                          : "#44546a";
                  const active = verifyTarget.decision === decision;
                  return (
                    <button
                      type="button"
                      key={decision}
                      className="btn"
                      aria-pressed={active}
                      disabled={
                        busy ||
                        (decision === "Approved" &&
                          needsOtherReviewer(reviewDoc))
                      }
                      style={{
                        borderColor: color,
                        color: active ? "white" : color,
                        background: active ? color : "white",
                      }}
                      onClick={() => {
                        setVerifyTarget({ doc: reviewDoc, decision });
                        setVerifyReason("");
                      }}
                    >
                      {
                        {
                          Approved: "Approve",
                          "Correction Required": "Request correction",
                          Rejected: "Reject",
                          "Not Applicable": "Mark N/A",
                        }[decision]
                      }
                    </button>
                  );
                })}
              </div>
              {verifyTarget.decision && (
                <>
                  <label>
                    {reasonRequired
                      ? "Reason (required)"
                      : "Remarks (optional)"}
                    <textarea
                      rows={2}
                      style={{ display: "block", width: "100%" }}
                      required={reasonRequired}
                      value={verifyReason}
                      onChange={(e) => setVerifyReason(e.target.value)}
                      placeholder={
                        reasonRequired
                          ? "Explain what the owner needs to fix."
                          : "Add a review note"
                      }
                    />
                  </label>
                  <div>
                    <button
                      className="btn primary"
                      disabled={
                        busy ||
                        scanning ||
                        (reasonRequired && !verifyReason.trim())
                      }
                      type="submit"
                    >
                      Confirm {verifyTarget.decision}
                    </button>
                  </div>
                </>
              )}
              {error && <div role="alert">{error}</div>}
            </form>
          )}

          {/* Checklist Table */}
          <div style={{ overflowX: "auto" }}>
            <table className="platform-table">
              <thead>
                <tr>
                  <th>Document Type</th>
                  <th>Req</th>
                  <th>Doc No / Authority</th>
                  <th>Expiry</th>
                  <th>Source & Uploader</th>
                  <th>Status</th>
                  <th>Files</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {(selectedCase.checklist || []).map((doc: any) => {
                  return (
                    <tr key={doc.id}>
                      <td>
                        <strong>{doc.documentType}</strong>
                        {doc.rejectionReason && (
                          <div style={{ fontSize: 12, color: "#b91c1c" }}>
                            Note: {doc.rejectionReason}
                          </div>
                        )}
                      </td>
                      <td>
                        {doc.requiredForVehicle !== false
                          ? "Mandatory"
                          : "Optional"}
                      </td>
                      <td>
                        {doc.documentNumber || "—"}
                        {doc.attachment?.scanReview && (
                          <small style={{ display: "block" }}>
                            Scan:{" "}
                            {doc.attachment.scanReview
                              .suggestedDocumentNumber ||
                              "Check number manually"}{" "}
                            /{" "}
                            {doc.attachment.scanReview.suggestedExpiryDate ||
                              "Check expiry manually"}
                          </small>
                        )}
                        {doc.issuingAuthority && ` (${doc.issuingAuthority})`}
                      </td>
                      <td>{doc.expiryDate || "—"}</td>
                      <td style={{ fontSize: 12 }}>
                        <div>
                          {doc.uploadSource?.replace(/_/g, " ").toLowerCase() ||
                            "—"}
                        </div>
                        <div>{doc.uploadedByName || ""}</div>
                      </td>
                      <td>
                        <span className={badgeTone(doc.effectiveState)}>
                          {doc.effectiveState}
                        </span>
                      </td>
                      <td style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                        {doc.attachmentId && (
                          <button
                            type="button"
                            className="btn"
                            onClick={() =>
                              void openPreview(
                                doc.attachmentId,
                                `${doc.documentType} (Front)`,
                              )
                            }
                          >
                            View Front
                          </button>
                        )}
                        {doc.backAttachmentId && (
                          <button
                            type="button"
                            className="btn"
                            onClick={() =>
                              void openPreview(
                                doc.backAttachmentId,
                                `${doc.documentType} (Back)`,
                              )
                            }
                          >
                            View Back
                          </button>
                        )}
                      </td>
                      <td style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                        {canAssist && (
                          <button
                            type="button"
                            className="btn"
                            onClick={() => {
                              if (scanning || busy) return;
                              setReviewFiles([]);
                              setReviewScan(doc.attachment?.scanReview || null);
                              setReviewed(false);
                              setVerifyTarget(null);
                              setUploadTargetDoc(doc);
                              setUploadForm({
                                documentType: doc.documentType,
                                documentNumber: doc.documentNumber || "",
                                issuingAuthority: doc.issuingAuthority || "",
                                issueDate: doc.issueDate || "",
                                expiryDate: doc.expiryDate || "",
                                attachmentId: doc.attachmentId || null,
                                backAttachmentId: doc.backAttachmentId || null,
                                uploadSource: "ADMIN_ASSISTED_WHATSAPP",
                                notes: doc.notes || "",
                                saveAsDraft: false,
                              });
                            }}
                          >
                            Upload On Behalf
                          </button>
                        )}
                        {canVerify && (
                          <button
                            className="btn primary"
                            type="button"
                            disabled={busy || scanning}
                            onClick={() => {
                              setVerifyReason("");
                              setNotice("");
                              setError(null);
                              setVerifyTarget({ doc, decision: "" });
                            }}
                          >
                            Review document
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {selectedCase.timeline?.length > 0 && (
            <div>
              <h4 style={{ margin: "0 0 6px" }}>
                Verification & Audit Timeline
              </h4>
              <ul
                style={{
                  margin: 0,
                  paddingLeft: 18,
                  fontSize: 12.5,
                  display: "grid",
                  gap: 4,
                }}
              >
                {selectedCase.timeline.slice(0, 20).map((act: any) => (
                  <li key={act.id}>
                    <strong>{act.action}</strong> — {act.remarks} (
                    {act.actorName || act.actorRole} · {fmtTime(act.createdAt)})
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {preview && (
        <div
          role="dialog"
          aria-modal="true"
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(15, 23, 42, 0.72)",
            zIndex: 9999,
            display: "grid",
            placeItems: "center",
            padding: 20,
          }}
        >
          <div
            style={{
              background: "#fff",
              borderRadius: 12,
              maxWidth: 820,
              width: "100%",
              maxHeight: "90vh",
              display: "grid",
              gridTemplateRows: "auto 1fr",
              overflow: "hidden",
            }}
          >
            <div
              style={{
                padding: "12px 16px",
                borderBottom: "1px solid #e2e8f0",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <strong>{preview.title}</strong>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  URL.revokeObjectURL(preview.url);
                  setPreview(null);
                }}
              >
                Close Preview
              </button>
            </div>
            <div style={{ padding: 16, overflow: "auto", textAlign: "center" }}>
              {preview.mimeType.includes("pdf") ? (
                <iframe
                  title={preview.title}
                  src={preview.url}
                  style={{ width: "100%", height: "70vh", border: 0 }}
                />
              ) : (
                <img
                  src={preview.url}
                  alt={preview.title}
                  style={{
                    maxWidth: "100%",
                    maxHeight: "70vh",
                    objectFit: "contain",
                  }}
                />
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
