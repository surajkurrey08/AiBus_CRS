import { OwnerConnections } from "./OwnerConnections";
import { useEffect, useState } from "react";
import { ownerPanelApi } from "../../api";
import { inr } from "../dashboard/OwnerDashboard";

export function AssignedOperatorsPage() {
  const [data, setData] = useState<any | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    ownerPanelApi
      .operators()
      .then((res) => setData(res.data))
      .catch((e: any) => setError(e?.message || "Failed to load operators"));
  }, []);

  const operators = data?.operators || [];

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <OwnerConnections />
      {error && <div className="op-alert error">{error}</div>}
      <div className="op-card">
        <div className="op-card-header">
          <h2>Assigned Operators & Commercial Terms ({operators.length})</h2>
        </div>
        {!operators.length ? (
          <p className="op-empty">
            No operator assignments found yet for your vehicles.
          </p>
        ) : (
          <div style={{ display: "grid", gap: 14 }}>
            {operators.map((op: any) => (
              <div
                key={op.operatorId}
                style={{
                  border: "1px solid var(--op-border)",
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
                  <div>
                    <h3 style={{ margin: 0 }}>{op.operatorName}</h3>
                    <div style={{ fontSize: 12.5, color: "var(--op-muted)" }}>
                      {op.email || ""} {op.phone ? `· ${op.phone}` : ""}
                    </div>
                  </div>
                  <span className="op-badge info">
                    {op.activeVehicles?.length || 0} Active Vehicles
                  </span>
                </div>

                {Boolean(op.activeVehicles?.length) && (
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    {op.activeVehicles.map((v: any) => (
                      <span key={v.id} className="op-badge neutral">
                        {v.registration} ({v.category})
                      </span>
                    ))}
                  </div>
                )}

                {Boolean(op.agreements?.length) && (
                  <div className="op-table-wrap">
                    <table className="op-table">
                      <thead>
                        <tr>
                          <th>Agreement Model</th>
                          <th>Owner Share</th>
                          <th>Operator Comm.</th>
                          <th>Platform Fee</th>
                          <th>Fixed / Per Trip</th>
                          <th>Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {op.agreements.map((a: any) => (
                          <tr key={a.id}>
                            <td>{a.modelType}</td>
                            <td>{(Number(a.ownerShareBps || 0) / 100).toFixed(2)}%</td>
                            <td>
                              {(Number(a.operatorCommissionBps || 0) / 100).toFixed(2)}%
                            </td>
                            <td>{(Number(a.platformFeeBps || 0) / 100).toFixed(2)}%</td>
                            <td>
                              {a.modelType === "FIXED_RENTAL"
                                ? `${inr(a.fixedRentalPaise)} (${a.rentalPeriod})`
                                : a.modelType === "PER_TRIP"
                                  ? inr(a.perTripPaise)
                                  : "Ticket Revenue Based"}
                            </td>
                            <td>
                              <span
                                className={`op-badge ${a.status === "Active" ? "success" : "neutral"}`}
                              >
                                {a.status}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {Boolean(op.historicalAssignments?.length) && (
                  <div className="op-table-wrap">
                    <table className="op-table">
                      <thead>
                        <tr>
                          <th>Vehicle</th>
                          <th>Start Date</th>
                          <th>End Date</th>
                          <th>Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {op.historicalAssignments.map((h: any) => (
                          <tr key={h.id}>
                            <td>{h.vehicleRegistration || h.vehicleId}</td>
                            <td>{new Date(h.startDate).toLocaleDateString()}</td>
                            <td>
                              {h.endDate
                                ? new Date(h.endDate).toLocaleDateString()
                                : "Ongoing"}
                            </td>
                            <td>{h.status}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
