import { useEffect, useState } from "react";
import { ownerPanelApi } from "../../api";
import { inr } from "../dashboard/OwnerDashboard";

export function OwnerTripsPage() {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [status, setStatus] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<any | null>(null);
  const [error, setError] = useState("");

  async function load() {
    setError("");
    try {
      const res = await ownerPanelApi.trips({
        from,
        to,
        status,
        search,
        page,
        limit: 20,
      });
      setData(res.data);
    } catch (e: any) {
      setError(e?.message || "Failed to load trips");
    }
  }

  useEffect(() => {
    void load();
  }, [from, to, status, page]);

  const trips = data?.trips || [];
  const pagination = data?.pagination || { page: 1, pages: 1, total: 0 };

  return (
    <div style={{ display: "grid", gap: 16 }}>
      {error && <div className="op-alert error">{error}</div>}
      <div className="op-card">
        <div className="op-card-header">
          <h2>Trips & Schedules ({pagination.total})</h2>
        </div>
        <div className="op-filters">
          <label className="op-field">
            Journey From
            <input
              type="date"
              value={from}
              onChange={(e) => {
                setFrom(e.target.value);
                setPage(1);
              }}
            />
          </label>
          <label className="op-field">
            Journey To
            <input
              type="date"
              value={to}
              onChange={(e) => {
                setTo(e.target.value);
                setPage(1);
              }}
            />
          </label>
          <label className="op-field">
            Trip Status
            <select
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All Statuses</option>
              <option value="Scheduled">Scheduled</option>
              <option value="Boarding">Boarding</option>
              <option value="Running">Running</option>
              <option value="Completed">Completed</option>
              <option value="Delayed">Delayed</option>
              <option value="Cancelled">Cancelled</option>
            </select>
          </label>
          <label className="op-field">
            Search
            <div style={{ display: "flex", gap: 6 }}>
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Trip, reg, route..."
              />
              <button className="op-btn" onClick={() => { setPage(1); void load(); }}>
                Go
              </button>
            </div>
          </label>
        </div>
      </div>

      <div className="op-card">
        <div className="op-table-wrap">
          <table className="op-table">
            <thead>
              <tr>
                <th>Trip #</th>
                <th>Vehicle</th>
                <th>Operator</th>
                <th>Driver</th>
                <th>Route</th>
                <th>Journey Date</th>
                <th>Occupancy</th>
                <th>Revenue</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {trips.map((t: any) => (
                <tr key={t.id}>
                  <td><strong>{t.tripNumber}</strong></td>
                  <td>
                    {t.vehicle?.registration}
                    <div style={{ fontSize: 11.5, color: "var(--op-muted)" }}>
                      {t.vehicle?.category}
                    </div>
                  </td>
                  <td>{t.operator?.name}</td>
                  <td>{t.driver?.name || "—"}</td>
                  <td>{t.routeName}</td>
                  <td>{t.journeyDate}</td>
                  <td>
                    {t.bookedSeats}/{t.totalCapacity} ({t.occupancyPercent}%)
                  </td>
                  <td>{inr(t.tripRevenuePaise)}</td>
                  <td>
                    <span
                      className={`op-badge ${
                        t.status === "Completed"
                          ? "success"
                          : t.status === "Cancelled"
                            ? "danger"
                            : "info"
                      }`}
                    >
                      {t.status}
                    </span>
                  </td>
                </tr>
              ))}
              {!trips.length && (
                <tr>
                  <td colSpan={9} className="op-empty">
                    No trips scheduled for your fleet yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
