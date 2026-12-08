import { useEffect, useRef, useState } from "react";

type Props = {
  request: (path: string, options?: RequestInit) => Promise<any>;
  base: string;
  canManage: boolean;
  canInspect?: boolean;
  canApprove?: boolean;
  vehicleId?: string;
};
export function EmergencyWorkflowPanel({
  request,
  base,
  canManage,
  canInspect = false,
  canApprove = false,
  vehicleId,
}: Props) {
  const [data, setData] = useState<any>({
    reservations: [],
    allocations: [],
    clearances: [],
    operations: [],
    notifications: [],
    passengers: [],
  });
  const [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false);
  const [opened, setOpened] = useState(false);
  const [selection, setSelection] = useState<Record<string, boolean>>({});
  const [evidence, setEvidence] = useState({
    inspectionId: "",
    repairId: "",
    documents: "",
    findings: "",
    notes: "",
  });
  const pending = useRef<Record<string, string>>({});
  async function load() {
    setBusy(true);
    setError("");
    try {
      const response = await request(`${base}/workflows`);
      setData(response.data);
    } catch (err: any) {
      setError(
        err.message || "Could not load workflows. Retry when connected.",
      );
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    if (opened) void load();
  }, [opened, base]);
  async function mutate(path: string, payload: any, confirmation: string) {
    if (!window.confirm(confirmation)) return;
    const identity = `${path}:${JSON.stringify(payload)}`;
    pending.current[identity] ||= crypto.randomUUID();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await request(`${base}/workflows/${path}`, {
        method: "POST",
        body: JSON.stringify({
          ...payload,
          ...(path.startsWith("replacements/") || path.startsWith("clearances/")
            ? { idempotencyKey: pending.current[identity] }
            : {}),
        }),
      });
      delete pending.current[identity];
      setSelection({});
      setNotice("Saved. Refresh shows the persisted workflow state.");
      await load();
    } catch (err: any) {
      setError(
        `${err.message || "Operation failed"}. Retry the same action to recover an uncertain response.`,
      );
    } finally {
      setBusy(false);
    }
  }
  const visible = (rows: any[]) =>
    (rows || []).filter((r) => !vehicleId || String(r.vehicleId) === vehicleId);
  return (
    <section
      style={{
        background: "white",
        border: "1px solid #d0d5dd",
        borderRadius: 8,
        padding: 16,
        marginTop: 12,
      }}
      aria-label="Emergency workflow recovery"
    >
      <button
        type="button"
        onClick={() => setOpened(!opened)}
        aria-expanded={opened}
      >
        Emergency transfers, safety clearance and delivery history
      </button>
      {opened && (
        <div style={{ display: "grid", gap: 14, marginTop: 12 }}>
          <button type="button" disabled={busy} onClick={() => void load()}>
            {busy ? "Loading…" : "Refresh persisted workflows"}
          </button>
          {error && <p role="alert">{error}</p>}
          {notice && <p role="status">{notice}</p>}
          <div>
            <h3>Passenger transfers and reservations</h3>
            <p>
              Original bookings and payments stay intact. Confirm physical
              boarding and safe arrival; no ticket payment is collected here.
            </p>
            {visible(data.reservations).map((r: any) => {
              const allocations = (data.allocations || []).filter(
                (a: any) =>
                  a.reservationId === r._id && a.status !== "Cancelled",
              );
              const passengers = (data.passengers || []).filter(
                (p: any) => p.tripId === r.tripId,
              );
              const selected = allocations
                .filter((a: any) => selection[a._id])
                .map((a: any) => a._id);
              return (
                <article
                  key={r._id}
                  style={{ borderTop: "1px solid #ddd", padding: 10 }}
                >
                  <strong>
                    Reservation {r._id}: {r.status}
                  </strong>
                  <p>
                    Vehicle {r.vehicleId} · Capacity {r.capacity} · Expires{" "}
                    {new Date(r.expiresAt).toLocaleString()}
                  </p>
                  <p>
                    {r.releaseReason ||
                      "Vehicle remains committed until safe release or confirmed arrival."}
                  </p>
                  {passengers.map((p: any, i: number) => (
                    <label
                      key={`${p.bookingId}:${p.passengerIndex}`}
                      style={{ display: "block" }}
                    >
                      <input
                        type="checkbox"
                        checked={
                          !!selection[
                            `${r._id}:${p.bookingId}:${p.passengerIndex}`
                          ]
                        }
                        onChange={(e) =>
                          setSelection({
                            ...selection,
                            [`${r._id}:${p.bookingId}:${p.passengerIndex}`]:
                              e.target.checked,
                          })
                        }
                      />
                      {p.reference} · original seat {p.seat} · passenger{" "}
                      {p.passengerIndex + 1} · proposed replacement seat {i + 1}
                    </label>
                  ))}
                  {allocations.map((a: any) => (
                    <label key={a._id} style={{ display: "block" }}>
                      <input
                        type="checkbox"
                        checked={!!selection[a._id]}
                        onChange={(e) =>
                          setSelection({
                            ...selection,
                            [a._id]: e.target.checked,
                          })
                        }
                      />
                      Passenger {a.passengerKey} · replacement seat {a.seat} ·{" "}
                      {a.status}
                    </label>
                  ))}
                  <p>
                    {
                      allocations.filter(
                        (a: any) =>
                          a.status === "Transferred" ||
                          a.status === "Journey Resumed",
                      ).length
                    }{" "}
                    boarded;{" "}
                    {
                      allocations.filter(
                        (a: any) =>
                          a.status === "Allocated" ||
                          a.status === "Transferring",
                      ).length
                    }{" "}
                    awaiting;{" "}
                    {
                      allocations.filter(
                        (a: any) => a.status === "Alternative Arrangement",
                      ).length
                    }{" "}
                    require alternatives.
                  </p>
                  <p>
                    {
                      passengers.filter(
                        (p: any) =>
                          !(data.allocations || []).some(
                            (a: any) =>
                              a.passengerKey ===
                                `${p.bookingId}:${p.passengerIndex}` &&
                              a.status !== "Cancelled",
                          ),
                      ).length
                    }{" "}
                    original passengers have no allocation yet. Additional
                    replacement vehicles can be requested for these passengers.
                  </p>
                    {canManage && <button disabled={busy} onClick={() => void mutate(`replacements/${r.replacementRequestId}`, { action: "alternative", notes: "Selected original passengers require alternative arrangements", passengers: passengers.filter((p:any) => selection[`${r._id}:${p.bookingId}:${p.passengerIndex}`]).map((p:any) => ({ bookingId:p.bookingId, passengerIndex:p.passengerIndex, seat:"1" })) }, "Record selected passengers as still requiring alternative arrangements?")}>Selected original passengers need alternatives</button>}
                    {canManage &&
                    !["Released", "Cancelled", "Expired"].includes(
                      r.status,
                    ) && (
                      <div
                        style={{ display: "flex", gap: 6, flexWrap: "wrap" }}
                      >
                        <button
                          disabled={busy}
                          onClick={() =>
                            void mutate(
                              `replacements/${r.replacementRequestId}`,
                              {
                                action: "allocate",
                                notes:
                                  "Coordinator confirmed selected passenger allocation",
                                passengers: passengers
                                  .map((p: any, i: number) => ({
                                    ...p,
                                    proposedSeat: String(i + 1),
                                  }))
                                  .filter(
                                    (p: any) =>
                                      selection[
                                        `${r._id}:${p.bookingId}:${p.passengerIndex}`
                                      ],
                                  )
                                  .map((p: any) => ({
                                    bookingId: p.bookingId,
                                    passengerIndex: p.passengerIndex,
                                    seat: p.proposedSeat,
                                  })),
                              },
                              "Confirm these passengers and replacement seats?",
                            )
                          }
                        >
                          Confirm allocation
                        </button>
                        {[
                          ["start", "Start transfer"],
                          ["record", "Record selected boarding"],
                          ["alternative", "Selected need alternatives"],
                          ["complete", "Complete transfer"],
                          ["journey", "Record journey continuation"],
                          ["arrived", "Confirm safe arrival"],
                          ["release", "Release reservation"],
                          ["cancel", "Cancel arrangement"],
                          ["fail", "Record failed arrangement"],
                          ["reject", "Reject arrangement"],
                        ].map(([action, label]) => (
                          <button
                            key={action}
                            disabled={busy}
                            onClick={() =>
                              void mutate(
                                `replacements/${r.replacementRequestId}`,
                                {
                                  action,
                                  notes: `Coordinator confirmed: ${label}`,
                                  ...(["record", "alternative"].includes(action)
                                    ? { allocationIds: selected }
                                    : {}),
                                },
                                `${label}? Confirm the actual passenger and vehicle state.`,
                              )
                            }
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    )}
                  <details>
                    <summary>Reservation history</summary>
                    <pre style={{ whiteSpace: "pre-wrap" }}>
                      {JSON.stringify(r.history, null, 2)}
                    </pre>
                  </details>
                </article>
              );
            })}
          {(data.allocations || []).filter((a:any) => a.status === "Alternative Arrangement" || a.status === "Alternative Completed").map((a:any) => <article key={a._id}><p>Passenger {a.passengerKey}: {a.status}</p>{canManage && a.status === "Alternative Arrangement" && <button disabled={busy} onClick={() => void mutate(`replacements/${a.replacementRequestId}`, {action:"alternative-complete",allocationIds:[a._id],notes:"Coordinator confirmed actual alternative transport and passenger assistance"}, "Confirm alternative transport and assistance were actually arranged for this passenger?")}>Confirm alternative arrangement completed</button>}</article>)}
          {!visible(data.reservations).length && (
              <p>No replacement reservations recorded.</p>
            )}
          </div>
          <div>
            <h3>Audited vehicle safety clearance</h3>
            {(canInspect || canApprove) && (
              <fieldset>
                <legend>Inspection and repair evidence</legend>
                {[
                  ["inspectionId", "Inspection reference", "inspections"],
                  ["repairId", "Repair reference", "repairs"],
                  ["documents", "Supporting document", "documents"],
                ].map(([key, label, collection]) => (
                  <label key={key} style={{ display: "block" }}>
                    {label}
                    <select
                      value={(evidence as any)[key]}
                      onChange={(e) =>
                        setEvidence({ ...evidence, [key]: e.target.value })
                      }
                    >
                      <option value="">Select saved evidence</option>
                      {(data[collection] || []).map((record: any) => (
                        <option key={record._id} value={record._id}>
                          {record.originalName ||
                            `${record.inspectionDateIst || record.serviceDate} · ${record.inspectorName || record.category} · ${record.overallResult || record.status}`}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
                <label>
                  Inspection findings
                  <input
                    value={evidence.findings}
                    onChange={(e) =>
                      setEvidence({ ...evidence, findings: e.target.value })
                    }
                  />
                </label>
                <label>
                  Clearance notes
                  <input
                    value={evidence.notes}
                    onChange={(e) =>
                      setEvidence({ ...evidence, notes: e.target.value })
                    }
                  />
                </label>
                <p>
                  Use the vehicle's Phase 2 inspection, completed maintenance,
                  and private attachment references. Approval is restricted to
                  platform safety authorities.
                </p>
              </fieldset>
            )}
            {visible(data.clearances).map((c: any) => (
              <article
                key={c._id}
                style={{ borderTop: "1px solid #ddd", padding: 10 }}
              >
                <strong>
                  {c.vehicleId}: {c.status}
                </strong>
                <p>{c.reason}</p>
                {(canInspect || canApprove) && (
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    {[
                      "Inspection Pending",
                      "Inspection In Progress",
                      "Repairs Required",
                      "Reinspection Required",
                      "Awaiting Approval",
                      ...(canApprove
                        ? ["Cleared for Service", "Clearance Rejected"]
                        : []),
                    ].map((status) => (
                      <button
                        key={status}
                        disabled={busy}
                        onClick={() =>
                          void mutate(
                            `clearances/${c._id}`,
                            {
                              status,
                              notes:
                                evidence.notes ||
                                "Coordinator requested safety workflow transition",
                              ...(evidence.inspectionId
                                ? { inspectionId: evidence.inspectionId }
                                : {}),
                              ...(evidence.repairId
                                ? { repairId: evidence.repairId }
                                : {}),
                              ...(evidence.documents
                                ? {
                                    documents: evidence.documents
                                      .split(",")
                                      .map((v) => v.trim())
                                      .filter(Boolean),
                                  }
                                : {}),
                              ...(evidence.findings
                                ? { findings: evidence.findings }
                                : {}),
                            },
                            `Move safety clearance to ${status}?`,
                          )
                        }
                      >
                        {status}
                      </button>
                    ))}
                  </div>
                )}
                <details>
                  <summary>Safety audit history</summary>
                  <pre style={{ whiteSpace: "pre-wrap" }}>
                    {JSON.stringify(c.history, null, 2)}
                  </pre>
                </details>
              </article>
            ))}
          </div>
          <div>
            <h3>Interrupted operations</h3>
            {(data.operations || []).map((o: any) => (
              <article key={o._id}>
                <strong>
                  {o.kind}: {o.state}
                </strong>
                <p>
                  {o.checkpoint} · {o.attempts} attempts · {o.lastError}
                </p>
                {canManage &&
                  ["Manual Intervention", "Retry Scheduled"].includes(
                    o.state,
                  ) && (
                    <button
                      disabled={busy}
                      onClick={() =>
                        void mutate(
                          `operations/${o._id}/retry`,
                          {},
                          "Queue this stored operation for an authorized recovery attempt?",
                        )
                      }
                    >
                      Retry operation
                    </button>
                  )}
              </article>
            ))}
          </div>
          <div>
            <h3>Notification delivery history</h3>
            <p>
              Sent means accepted or persisted. Delivered requires receipt
              evidence. Notifications do not confirm emergency dispatch.
            </p>
            {(data.notifications || []).map((n: any) => (
              <article key={n._id}>
                <strong>{n.title}</strong>
                <p>
                  {n.channel}: {n.status} · {n.attempts} attempts ·{" "}
                  {n.failureReason}
                </p>
                {n.channel === "inApp" && n.status === "Sent" && (
                  <button
                    disabled={busy}
                    onClick={() =>
                      void mutate(
                        `notifications/${n._id}/ack`,
                        {},
                        "Acknowledge receipt of this in-app notification?",
                      )
                    }
                  >
                    Acknowledge receipt
                  </button>
                )}
                {canManage &&
                  [
                    "Failed",
                    "Retry Scheduled",
                    "Skipped",
                    "Permanently Failed",
                  ].includes(n.status) && (
                    <button
                      disabled={busy}
                      onClick={() =>
                        void mutate(
                          `notifications/${n._id}/retry`,
                          {
                            reason:
                              "Coordinator requested delivery retry after reviewing failure",
                            providerConfirmedNotSent: canApprove && n.failureReason?.includes("uncertain") ? window.confirm("Have you checked the provider records and verified this notification was NOT sent?") : false,
                          },
                          "Retry notification delivery? Uncertain external outcomes require provider reconciliation.",
                        )
                      }
                    >
                      Retry notification
                    </button>
                  )}
                <details>
                  <summary>Delivery history</summary>
                  <pre style={{ whiteSpace: "pre-wrap" }}>
                    {JSON.stringify(n.history, null, 2)}
                  </pre>
                </details>
              </article>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
