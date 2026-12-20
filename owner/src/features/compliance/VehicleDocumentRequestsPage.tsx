import "../../../../integrations/owner-connections/document-workflow.css";
import { DocumentScanReview } from "../../../../integrations/owner-connections/DocumentScanReview";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import "./document-upload.css";
import { ownerPanelApi } from "../../api";

function caseBadgeTone(status: string) {
  if (["Documents Approved", "Valid"].includes(status)) return "success";
  if (
    [
      "Pending Verification",
      "Assistance Requested",
      "Documents Received",
      "Documents Expiring Soon",
      "Expiring Soon",
    ].includes(status)
  ) {
    return "warn";
  }
  if (status === "Not Applicable" || status === "Draft") return "neutral";
  return "danger";
}

function formatDateTime(value?: string | null) {
  if (!value) return "—";
  try {
    return new Date(value).toLocaleString("en-IN", {
      dateStyle: "medium",
      timeStyle: "short",
    });
  } catch {
    return String(value);
  }
}

export function VehicleDocumentRequestsPage() {
  const [reviewFiles, setReviewFiles] = useState<File[]>([]);
  const [reviewScan, setReviewScan] = useState<any>(null);
  const [reviewed, setReviewed] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [cases, setCases] = useState<any[]>([]);
  const [summary, setSummary] = useState<any>({});
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  // Active document upload/edit state
  const [editingDoc, setEditingDoc] = useState<any | null>(null);
  const [uploadProgress, setUploadProgress] = useState<number>(0);
  const [docForm, setDocForm] = useState({
    documentNumber: "",
    issuingAuthority: "",
    issueDate: "",
    expiryDate: "",
    attachmentId: "" as string | null,
    backAttachmentId: "" as string | null,
    notes: "",
    saveAsDraft: false,
  });

  // Assistance modal/panel state
  const [assistOpen, setAssistOpen] = useState(false);
  const [assistNotes, setAssistNotes] = useState("");
  const [assistPhone, setAssistPhone] = useState("");

  // Authenticated Preview modal
  const [preview, setPreview] = useState<{
    title: string;
    url: string;
    mimeType: string;
  } | null>(null);

  useEffect(() => {
    setReviewed(false);
  }, [
    docForm.documentNumber,
    docForm.expiryDate,
    docForm.issueDate,
    docForm.issuingAuthority,
    docForm.attachmentId,
    docForm.backAttachmentId,
  ]);
  async function loadAll(keepCaseId?: string) {
    setError("");
    setLoading(true);
    try {
      const res = await ownerPanelApi.documentRequests();
      const items = res.data?.items || [];
      setCases(items);
      setSummary(res.data?.summary || {});
      const targetId = keepCaseId || selectedId || items[0]?.id || null;
      if (targetId) {
        setSelectedId(targetId);
        const det = await ownerPanelApi.documentRequestDetail(targetId);
        setDetail(det.data);
      } else {
        setDetail(null);
      }
    } catch (e: any) {
      setError(e?.message || "Failed to load Vehicle Document Requests");
    } finally {
      setLoading(false);
    }
  }

  async function selectCase(caseId: string, assistance = false) {
    if (scanning || busy || loading) return;
    setLoading(true);
    setNotice("");
    setSelectedId(caseId);
    setEditingDoc(null);
    setAssistOpen(false);
    setError("");
    try {
      const det = await ownerPanelApi.documentRequestDetail(caseId);
      setDetail(det.data);
      setAssistOpen(assistance);
      if (!assistance) {
        const next = det.data.checklist?.find((doc: any) =>
          [
            "Missing",
            "Draft",
            "Correction Required",
            "Rejected",
            "Expired",
          ].includes(doc.effectiveState),
        );
        if (next) openEditorForDoc(next);
        else
          setNotice(
            "No uploads pending. Choose Replace in the checklist to update a file.",
          );
      }
    } catch (e: any) {
      setError(e?.message || "Failed to load verification case detail");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadAll();
  }, []);

  function openEditorForDoc(item: any) {
    if (scanning) return;
    setAssistOpen(false);
    setEditingDoc(item);
    setReviewFiles([]);
    setReviewScan(item.attachment?.scanReview || null);
    setReviewed(false);
    setUploadProgress(0);
    setDocForm({
      documentNumber: item.documentNumber || "",
      issuingAuthority: item.issuingAuthority || "",
      issueDate: item.issueDate || "",
      expiryDate: item.expiryDate || "",
      attachmentId: item.attachmentId || null,
      backAttachmentId: item.backAttachmentId || null,
      notes: item.notes || "",
      saveAsDraft: false,
    });
  }

  async function handleFileSelect(
    e: React.ChangeEvent<HTMLInputElement>,
    side: "front" | "back",
  ) {
    const file = e.target.files?.[0];
    if (!file || !detail?.vehicleId || scanning || busy) return;
    setScanning(true);
    setReviewed(false);
    setError("");
    setUploadProgress(25);
    try {
      const res = await ownerPanelApi.uploadAttachment(
        file,
        "documents",
        detail.vehicleId,
      );
      setUploadProgress(100);
      setDocForm((prev) =>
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
        setDocForm((previous) => ({
          ...previous,
          documentNumber:
            previous.documentNumber || scan.suggestedDocumentNumber,
        }));
      if (scan?.suggestedExpiryDate)
        setDocForm((prev) => ({
          ...prev,
          expiryDate: prev.expiryDate || scan.suggestedExpiryDate,
        }));
      setNotice(
        `Uploaded ${side} file. ${scan?.suggestedExpiryDate ? "Scan suggested expiry " + scan.suggestedExpiryDate + ". Check and confirm the date before saving." : scan?.status || "Enter expiry date manually."}`,
      );
    } catch (err: any) {
      setUploadProgress(0);
      setScanning(false);
      setError(
        err?.message ||
          "Upload failed (only PDF, JPG, JPEG, PNG up to 8MB allowed)",
      );
    }
  }

  async function saveChecklistDoc(e: React.FormEvent, asDraft: boolean) {
    e.preventDefault();
    if (!detail || !editingDoc) return;
    if (scanning || (!asDraft && !reviewed)) {
      setError("Review the document and confirm its details first.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const payload = {
        documentType: editingDoc.documentType,
        customTypeName: editingDoc.customTypeName || undefined,
        documentNumber: docForm.documentNumber || undefined,
        issuingAuthority: docForm.issuingAuthority || undefined,
        issueDate: docForm.issueDate || null,
        expiryDate: docForm.expiryDate || null,
        attachmentId: docForm.attachmentId || null,
        backAttachmentId: docForm.backAttachmentId || null,
        notes: docForm.notes || undefined,
        saveAsDraft: asDraft,
      };
      if (editingDoc.id) {
        await ownerPanelApi.updateChecklistDocument(
          detail.id,
          editingDoc.id,
          payload,
        );
      } else {
        await ownerPanelApi.uploadChecklistDocument(detail.id, payload);
      }
      setNotice(
        asDraft
          ? `${editingDoc.documentType} saved as draft.`
          : `${editingDoc.documentType} uploaded (Pending Verification).`,
      );
      const next = (detail.checklist || []).find(
        (item: any) =>
          item.documentType !== editingDoc.documentType &&
          !item.attachmentId &&
          item.effectiveState !== "Not Applicable",
      );
      await loadAll(detail.id);
      if (next && !asDraft) openEditorForDoc(next);
      else setEditingDoc(null);
    } catch (err: any) {
      setError(err?.message || "Failed to save document");
    } finally {
      setBusy(false);
    }
  }

  const assistanceDialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = assistanceDialog.current;
    if (!dialog) return;
    dialog.showModal();
    return () => dialog.close();
  }, [assistOpen]);

  function closeAssistance() {
    if (busy) return;
    setAssistOpen(false);
    setError("");
  }

  const editor = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = editor.current;
    if (!dialog) return;
    dialog.showModal();
    return () => dialog.close();
  }, [editingDoc]);

  function closeEditor() {
    if (busy || scanning) return;
    setEditingDoc(null);
    setReviewFiles([]);
    setNotice("");
    setError("");
  }

  const drafts = (detail?.checklist || []).filter(
    (doc: any) =>
      doc.id &&
      doc.effectiveState === "Draft" &&
      doc.attachmentId &&
      (!doc.requiresFrontAndBack || doc.backAttachmentId) &&
      (!doc.expiryRequired || doc.expiryDate),
  );
  async function submitAllUploaded() {
    if (!detail || !drafts.length) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await ownerPanelApi.submitDocumentRequest(detail.id, {
        documentIds: drafts.map((doc: any) => doc.id),
        remarks:
          "Owner submitted uploaded compliance documents for verification",
      });
      setNotice("Documents submitted to TripCRS Admin verification queue.");
      await loadAll(detail.id);
    } catch (err: any) {
      setError(err?.message || "Failed to submit documents for approval");
    } finally {
      setBusy(false);
    }
  }

  async function handleRequestAssistance(e: React.FormEvent) {
    e.preventDefault();
    if (!detail) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await ownerPanelApi.requestDocumentAssistance(detail.id, {
        channel: "WhatsApp",
        notes: assistNotes || undefined,
        senderPhone: assistPhone || undefined,
      });
      setNotice(
        `Admin WhatsApp assistance requested for ${detail.vehicleRegistration} (${detail.requestCode}).`,
      );
      setAssistOpen(false);
      await loadAll(detail.id);
    } catch (err: any) {
      setError(err?.message || "Failed to request Admin assistance");
    } finally {
      setBusy(false);
    }
  }

  async function handlePreview(attachmentId: string, title: string) {
    setError("");
    try {
      const res = await ownerPanelApi.previewAttachmentBlobUrl(attachmentId);
      setPreview({ title, url: res.url, mimeType: res.mimeType });
    } catch (err: any) {
      setError(err?.message || "Could not preview document attachment");
    }
  }

  return (
    <div style={{ display: "grid", gap: 16 }}>
      {!editingDoc && !assistOpen && notice && (
        <div className="op-alert success">{notice}</div>
      )}
      {!editingDoc && !assistOpen && error && (
        <div className="op-alert error">{error}</div>
      )}

      <div className="document-summary">
        <div>
          <span className="op-kpi-label">Vehicle Requests</span>
          <span>{summary.total || 0}</span>
        </div>
        <div>
          <span className="op-kpi-label">Pending / Action Needed</span>
          <span>{summary.pending || 0}</span>
        </div>
        <div>
          <span className="op-kpi-label">WhatsApp Assistance</span>
          <span>{summary.assistanceRequested || 0}</span>
        </div>
        <div>
          <span className="op-kpi-label">Compliance Approved</span>
          <span>{summary.approved || 0}</span>
        </div>
        <div>
          <span className="op-kpi-label">Rejected / Expired</span>
          <span>{summary.rejected || 0}</span>
        </div>
      </div>

      <div className="op-card">
        <div className="op-card-header">
          <div>
            <h2>Vehicle Document Requests</h2>
            <p
              style={{
                margin: "4px 0 0",
                fontSize: 12.5,
                color: "var(--op-muted)",
              }}
            >
              Vehicles assigned by operators require mandatory document
              verification before trip scheduling is unlocked. Upload directly
              or request TripCRS Admin WhatsApp assistance.
            </p>
          </div>
          <button
            type="button"
            className="op-btn"
            onClick={() => void loadAll(selectedId || undefined)}
            disabled={loading}
          >
            {loading ? "Refreshing..." : "Refresh"}
          </button>
        </div>

        <div className="op-table-wrap">
          <table className="op-table">
            <thead>
              <tr>
                <th>Request ID</th>
                <th>Vehicle Number</th>
                <th>Category</th>
                <th>Assigned Operator</th>
                <th>Request Date</th>
                <th>Document progress</th>
                <th>Overall Status</th>
                <th>Updated</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {cases.map((c) => {
                const counts = c.counts || {};
                const isSelected = c.id === detail?.id;
                return (
                  <tr
                    key={c.id}
                    style={
                      isSelected
                        ? { background: "rgba(185, 28, 28, 0.05)" }
                        : undefined
                    }
                  >
                    <td>
                      <strong>{c.requestCode}</strong>
                    </td>
                    <td>
                      <strong>{c.vehicleRegistration}</strong>
                    </td>
                    <td>{c.vehicleCategory}</td>
                    <td>{c.operator?.company || "Unassigned"}</td>
                    <td>{formatDateTime(c.createdAt)}</td>
                    <td style={{ fontSize: 12 }}>
                      <strong>
                        {counts.approved || 0} of {counts.required || 0}{" "}
                        approved
                      </strong>
                      <br />
                      {counts.missing || 0} missing ·{" "}
                      {counts.pendingApproval || 0} in review{" "}
                      {counts.rejected > 0 && (
                        <> · {counts.rejected} rejected</>
                      )}{" "}
                      {(counts.expiringSoon || counts.expired) > 0 && (
                        <>
                          {" "}
                          · {(counts.expiringSoon || 0) +
                            (counts.expired || 0)}{" "}
                          expiring or expired
                        </>
                      )}
                    </td>
                    <td>
                      <span
                        className={`op-badge ${caseBadgeTone(c.overallStatus)}`}
                      >
                        {c.overallStatus}
                      </span>
                    </td>
                    <td style={{ fontSize: 12 }}>
                      {formatDateTime(c.lastActivityAt)}
                    </td>
                    <td style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                      <button
                        type="button"
                        className="op-btn primary"
                        onClick={() => void selectCase(c.id)}
                      >
                        Upload Documents
                      </button>
                      <button
                        type="button"
                        className="op-btn"
                        onClick={() => void selectCase(c.id, true)}
                      >
                        Request Admin Assistance
                      </button>
                    </td>
                  </tr>
                );
              })}
              {!cases.length && !loading && (
                <tr>
                  <td colSpan={9} className="op-empty">
                    No vehicle document submission requests yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {detail && (
        <div className="op-card" style={{ display: "grid", gap: 16 }}>
          <div className="op-card-header" style={{ flexWrap: "wrap", gap: 10 }}>
            <div>
              <h3 style={{ margin: 0 }}>
                {detail.vehicleRegistration} — {detail.requestCode}
              </h3>
              <div
                style={{
                  fontSize: 12.5,
                  color: "var(--op-muted)",
                  marginTop: 4,
                }}
              >
                Owner Ref: <strong>{detail.ownerReferenceCode}</strong> ·
                Category: {detail.vehicleCategory} · Operator:{" "}
                {detail.operator?.company || "Not Assigned"} · Mode:{" "}
                <strong>
                  {detail.submissionMode?.replace(/_/g, " ").toLowerCase()}
                </strong>
                {detail.submittedAt &&
                  ` · Submitted: ${formatDateTime(detail.submittedAt)}`}
              </div>
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button
                type="button"
                className="op-btn"
                disabled={loading || busy || scanning}
                onClick={() => {
                  setError("");
                  setAssistOpen(true);
                }}
              >
                Request Admin Assistance
              </button>
              {drafts.length > 0 && !editingDoc && (
                <button
                  type="button"
                  className="op-btn primary"
                  disabled={busy || scanning}
                  onClick={() => void submitAllUploaded()}
                >
                  Send saved drafts for review ({drafts.length})
                </button>
              )}
            </div>
          </div>

          {assistOpen && (
            <dialog
              ref={assistanceDialog}
              className="op-upload-dialog op-assistance-dialog"
              aria-labelledby="assistance-title"
              onCancel={(event) => {
                event.preventDefault();
                closeAssistance();
              }}
            >
              <form
                className="document-editor"
                onSubmit={handleRequestAssistance}
              >
                <div className="op-upload-heading">
                  <div>
                    <small>
                      {detail.vehicleRegistration} ? {detail.requestCode}
                    </small>
                    <h2 id="assistance-title">Request Admin Assistance</h2>
                  </div>
                  <button
                    type="button"
                    className="op-btn"
                    disabled={busy}
                    onClick={closeAssistance}
                  >
                    Close
                  </button>
                </div>
                <div className="op-upload-body">
                  <p style={{ margin: 0 }}>
                    Send your documents through WhatsApp. The admin team will
                    add them to your checklist for verification.
                  </p>
                  <label className="op-field">
                    Your WhatsApp number (optional)
                    <input
                      type="tel"
                      autoComplete="tel"
                      value={assistPhone}
                      onChange={(e) => setAssistPhone(e.target.value)}
                    />
                  </label>
                  <label className="op-field">
                    Notes for admin (optional)
                    <textarea
                      rows={2}
                      value={assistNotes}
                      onChange={(e) => setAssistNotes(e.target.value)}
                    />
                  </label>
                  {detail.latestAssistance && (
                    <small>
                      Request status ? {detail.latestAssistance.status}
                    </small>
                  )}
                </div>
                <div className="op-upload-actions">
                  {error && (
                    <div className="op-alert error" role="alert">
                      {error}
                    </div>
                  )}
                  {detail.whatsapp?.whatsappUrl && (
                    <a
                      href={detail.whatsapp.whatsappUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="op-btn"
                    >
                      Open WhatsApp
                    </a>
                  )}
                  <button
                    type="submit"
                    className="op-btn primary"
                    disabled={busy}
                  >
                    {busy
                      ? "Saving..."
                      : detail.latestAssistance
                        ? "Update request"
                        : "Submit request"}
                  </button>
                </div>
              </form>
            </dialog>
          )}

          {editingDoc && (
            <dialog
              ref={editor}
              className="op-upload-dialog"
              aria-labelledby="upload-title"
              onCancel={(event) => {
                event.preventDefault();
                closeEditor();
              }}
            >
              <form
                key={editingDoc.id || editingDoc.documentType}
                className="document-editor"
                onSubmit={(e) => void saveChecklistDoc(e, false)}
              >
                <div className="op-upload-heading">
                  <div>
                    <small>
                      {detail.vehicleRegistration} · {detail.requestCode}
                    </small>
                    <h2 id="upload-title">
                      Upload / Update: {editingDoc.documentType}
                    </h2>
                  </div>
                  <button
                    type="button"
                    className="op-btn"
                    disabled={busy || scanning}
                    onClick={closeEditor}
                  >
                    Close
                  </button>
                </div>
                <div className="op-upload-body">
                  {notice && (
                    <div role="status" className="op-alert success">
                      {notice}
                    </div>
                  )}
                  {editingDoc.verificationInstructions && (
                    <div style={{ fontSize: 12.5, color: "var(--op-muted)" }}>
                      Instructions: {editingDoc.verificationInstructions}
                    </div>
                  )}
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns:
                        "repeat(auto-fit, minmax(min(100%, 280px), 1fr))",
                      gap: 10,
                    }}
                  >
                    <strong style={{ gridColumn: "1 / -1" }}>
                      1. Attach files · PDF, JPG or PNG, up to 8 MB each
                    </strong>
                    <label className="op-field">
                      {editingDoc.requiresFrontAndBack
                        ? "Front Side File (PDF/JPG/PNG)"
                        : "Document File (PDF/JPG/PNG)"}
                      <input
                        type="file"
                        disabled={busy || scanning}
                        accept=".pdf,.jpg,.jpeg,.png"
                        onChange={(e) => void handleFileSelect(e, "front")}
                      />
                    </label>
                    {editingDoc.requiresFrontAndBack && (
                      <label className="op-field">
                        Back Side File (PDF/JPG/PNG)
                        <input
                          type="file"
                          disabled={busy || scanning}
                          accept=".pdf,.jpg,.jpeg,.png"
                          onChange={(e) => void handleFileSelect(e, "back")}
                        />
                      </label>
                    )}

                    <strong style={{ gridColumn: "1 / -1" }}>
                      2. Check document details against the original
                    </strong>
                    <label className="op-field">
                      Document Number
                      <input
                        value={docForm.documentNumber}
                        onChange={(e) =>
                          setDocForm({
                            ...docForm,
                            documentNumber: e.target.value,
                          })
                        }
                      />
                    </label>
                    <label className="op-field">
                      Issuing Authority
                      <input
                        value={docForm.issuingAuthority}
                        onChange={(e) =>
                          setDocForm({
                            ...docForm,
                            issuingAuthority: e.target.value,
                          })
                        }
                      />
                    </label>
                    <label className="op-field">
                      Issue Date
                      <input
                        type="date"
                        value={docForm.issueDate}
                        onChange={(e) =>
                          setDocForm({ ...docForm, issueDate: e.target.value })
                        }
                      />
                    </label>
                    <label className="op-field">
                      Expiry Date{" "}
                      {editingDoc.expiryRequired ? "*" : "(Optional)"}
                      <input
                        type="date"
                        required={Boolean(
                          editingDoc.expiryRequired && !docForm.saveAsDraft,
                        )}
                        value={docForm.expiryDate}
                        onChange={(e) =>
                          setDocForm({ ...docForm, expiryDate: e.target.value })
                        }
                      />
                    </label>
                  </div>
                  <strong>3. Review and confirm</strong>
                  <DocumentScanReview
                    compact
                    files={reviewFiles}
                    scan={reviewScan}
                    number={docForm.documentNumber}
                    expiry={docForm.expiryDate}
                    confirmed={reviewed}
                    onConfirm={setReviewed}
                  />
                  {scanning && (
                    <div role="status">
                      Uploading and scanning... {uploadProgress}%
                    </div>
                  )}
                  <label className="op-field">
                    Remarks (optional)
                    <input
                      value={docForm.notes}
                      onChange={(e) =>
                        setDocForm({ ...docForm, notes: e.target.value })
                      }
                    />
                  </label>
                </div>
                <div className="op-upload-actions">
                  {error && (
                    <div className="op-alert error" role="alert">
                      {error}
                    </div>
                  )}
                  <button
                    type="button"
                    className="op-btn"
                    disabled={busy || scanning}
                    onClick={(e) => void saveChecklistDoc(e as any, true)}
                  >
                    Save as Draft
                  </button>
                  <button
                    type="submit"
                    className="op-btn primary"
                    disabled={busy || scanning}
                  >
                    Confirm & Next
                  </button>
                </div>
              </form>
            </dialog>
          )}

          <div>
            <h4 style={{ margin: "0 0 8px" }}>Document checklist</h4>
            <div className="op-table-wrap">
              <table className="op-table">
                <thead>
                  <tr>
                    <th>Document</th>
                    <th>Requirement</th>
                    <th>Document No.</th>
                    <th>Expiry</th>
                    <th>Source / Uploader</th>
                    <th>Status</th>
                    <th>Admin Remarks</th>
                    <th>Version</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {(detail.checklist || []).map((item: any) => (
                    <tr key={item.id}>
                      <td>
                        <strong>{item.documentType}</strong>
                        {item.requiresFrontAndBack && (
                          <div
                            style={{ fontSize: 11, color: "var(--op-muted)" }}
                          >
                            Front & Back required
                          </div>
                        )}
                      </td>
                      <td>
                        <span
                          className={`op-badge ${item.requiredForVehicle !== false ? "warn" : "neutral"}`}
                        >
                          {item.requiredForVehicle !== false
                            ? "Mandatory"
                            : "Optional"}
                        </span>
                      </td>
                      <td>
                        {item.documentNumber || "—"}
                        {item.attachment?.scanReview && (
                          <small style={{ display: "block" }}>
                            Scan:{" "}
                            {item.attachment.scanReview
                              .suggestedDocumentNumber ||
                              "Check number manually"}{" "}
                            /{" "}
                            {item.attachment.scanReview.suggestedExpiryDate ||
                              "Check expiry manually"}
                          </small>
                        )}
                      </td>
                      <td>
                        {item.expiryDate ||
                          (item.expiryRequired ? "Required" : "N/A")}
                      </td>
                      <td style={{ fontSize: 12 }}>
                        {item.uploadSource?.startsWith("ADMIN_ASSISTED")
                          ? `Uploaded by Admin (${item.uploadSource.replace("ADMIN_ASSISTED_", "")})`
                          : item.uploadedAt
                            ? "Owner Direct Upload"
                            : "—"}
                      </td>
                      <td>
                        <span
                          className={`op-badge ${caseBadgeTone(item.effectiveState)}`}
                        >
                          {item.effectiveState}
                        </span>
                      </td>
                      <td style={{ fontSize: 12, maxWidth: 220 }}>
                        {item.rejectionReason || item.correctionNotes || "—"}
                      </td>
                      <td>v{item.versionNumber || 1}</td>
                      <td style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                        <button
                          type="button"
                          className="op-btn"
                          disabled={loading || busy || scanning}
                          onClick={() => {
                            setNotice("");
                            setError("");
                            openEditorForDoc(item);
                          }}
                        >
                          {item.effectiveState === "Rejected" ||
                          item.effectiveState === "Correction Required"
                            ? "Re-upload"
                            : item.attachmentId || item.documentNumber
                              ? "Replace"
                              : "Upload"}
                        </button>
                        {item.attachmentId && (
                          <button
                            type="button"
                            className="op-btn"
                            onClick={() =>
                              void handlePreview(
                                item.attachmentId,
                                `${item.documentType} (${detail.vehicleRegistration})`,
                              )
                            }
                          >
                            Preview
                          </button>
                        )}
                        {item.backAttachmentId && (
                          <button
                            type="button"
                            className="op-btn"
                            onClick={() =>
                              void handlePreview(
                                item.backAttachmentId,
                                `${item.documentType} — Back Side`,
                              )
                            }
                          >
                            Preview Back
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {detail.timeline?.length > 0 && (
            <div>
              <h4 style={{ margin: "0 0 8px" }}>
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
                {detail.timeline.slice(0, 15).map((act: any) => (
                  <li key={act.id}>
                    <strong>{act.action}</strong> — {act.remarks} (
                    {act.actorName || act.actorRole} ·{" "}
                    {formatDateTime(act.createdAt)})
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
                className="op-btn"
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
    </div>
  );
}
