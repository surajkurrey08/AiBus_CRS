import { useEffect, useState } from "react";
import { ownerPanelApi } from "../../api";
import { inr } from "../dashboard/OwnerDashboard";

export function OwnerBookingsPage({
  defaultCategory = "all",
  permissions,
}: {
  defaultCategory?: string;
  permissions: string[];
}) {
  const canCancel = false;
  void permissions;

  const [category, setCategory] = useState(defaultCategory);
  const [bookingFrom, setBookingFrom] = useState("");
  const [bookingTo, setBookingTo] = useState("");
  const [journeyFrom, setJourneyFrom] = useState("");
  const [journeyTo, setJourneyTo] = useState("");
  const [vehicleId, setVehicleId] = useState("");
  const [operatorId, setOperatorId] = useState("");
  const [source, setSource] = useState("");
  const [status, setStatus] = useState("");
  const [paymentStatus, setPaymentStatus] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);

  const [data, setData] = useState<any | null>(null);
  const [detail, setDetail] = useState<any | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    setCategory(defaultCategory);
    setPage(1);
  }, [defaultCategory]);

  async function load() {
    setError("");
    try {
      const res = await ownerPanelApi.bookings({
        category,
        bookingFrom,
        bookingTo,
        journeyFrom,
        journeyTo,
        vehicleId,
        operatorId,
        source,
        status,
        paymentStatus,
        search,
        page,
        limit: 25,
      });
      setData(res.data);
    } catch (e: any) {
      setError(e?.message || "Failed to load bookings");
    }
  }

  useEffect(() => {
    void load();
  }, [
    category,
    bookingFrom,
    bookingTo,
    journeyFrom,
    journeyTo,
    vehicleId,
    operatorId,
    source,
    status,
    paymentStatus,
    page,
  ]);

  async function handleCancel(bookingId: string) {
    const reason = window.prompt(
      "Enter cancellation reason:",
      "Cancelled with admin-authorized owner permission",
    );
    if (!reason) return;
    setError("");
    setNotice("");
    try {
      await ownerPanelApi.cancelBooking(bookingId, reason);
      setNotice("Booking cancelled cleanly.");
      setDetail(null);
      await load();
    } catch (e: any) {
      setError(e?.message || "Cancellation denied");
    }
  }

  const bookings = data?.bookings || [];
  const vehicleSummary = data?.vehicleSummary || [];
  const pagination = data?.pagination || { page: 1, pages: 1, total: 0 };

  return (
    <div style={{ display: "grid", gap: 16 }}>
      {notice && <div className="op-alert success">{notice}</div>}
      {error && <div className="op-alert error">{error}</div>}

      <div className="op-card" style={{ display: "grid", gap: 12 }}>
        <div className="op-tabs">
          {(
            [
              ["all", "All Bookings"],
              ["today", "Today's Bookings"],
              ["upcoming", "Upcoming Bookings"],
              ["confirmed", "Confirmed Bookings"],
              ["completed", "Completed Bookings"],
              ["cancelled", "Cancelled Bookings"],
              ["refunds", "Refund History"],
              ["history", "Previous History"],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              className={`op-tab ${category === k ? "active" : ""}`}
              onClick={() => {
                setCategory(k);
                setPage(1);
              }}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="op-filters">
          <label className="op-field">
            Booking Date From
            <input
              type="date"
              value={bookingFrom}
              onChange={(e) => {
                setBookingFrom(e.target.value);
                setPage(1);
              }}
            />
          </label>
          <label className="op-field">
            Booking Date To
            <input
              type="date"
              value={bookingTo}
              onChange={(e) => {
                setBookingTo(e.target.value);
                setPage(1);
              }}
            />
          </label>
          <label className="op-field">
            Journey Date From
            <input
              type="date"
              value={journeyFrom}
              onChange={(e) => {
                setJourneyFrom(e.target.value);
                setPage(1);
              }}
            />
          </label>
          <label className="op-field">
            Journey Date To
            <input
              type="date"
              value={journeyTo}
              onChange={(e) => {
                setJourneyTo(e.target.value);
                setPage(1);
              }}
            />
          </label>
          <label className="op-field">
            Vehicle
            <select
              value={vehicleId}
              onChange={(e) => {
                setVehicleId(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All Vehicles</option>
              {(data?.filterOptions?.vehicles || []).map((v: any) => (
                <option key={v.id} value={v.id}>
                  {v.registration} ({v.category})
                </option>
              ))}
            </select>
          </label>
          <label className="op-field">
            Operator
            <select
              value={operatorId}
              onChange={(e) => {
                setOperatorId(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All Operators</option>
              {(data?.filterOptions?.operators || []).map((o: any) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
          </label>
          <label className="op-field">
            Source
            <select
              value={source}
              onChange={(e) => {
                setSource(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All Sources</option>
              <option value="operator">CRS Operator</option>
              <option value="agent">CRS Agent</option>
              <option value="customer">Website / Mobile App</option>
              <option value="external">API Partner</option>
            </select>
          </label>
          <label className="op-field">
            Booking Status
            <select
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All</option>
              <option value="Confirmed">Confirmed</option>
              <option value="Cancelled">Cancelled</option>
              <option value="Pending payment">Pending payment</option>
            </select>
          </label>
          <label className="op-field">
            Payment Status
            <select
              value={paymentStatus}
              onChange={(e) => {
                setPaymentStatus(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All</option>
              <option value="Paid">Paid</option>
              <option value="Refund pending">Refund pending</option>
              <option value="Refunded">Refunded</option>
              <option value="Pending">Pending</option>
            </select>
          </label>
          <label className="op-field">
            Search PNR / Route
            <div style={{ display: "flex", gap: 6 }}>
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="PNR, route, reg..."
              />
              <button className="op-btn" onClick={() => { setPage(1); void load(); }}>
                Apply
              </button>
            </div>
          </label>
        </div>
      </div>

      {Boolean(vehicleSummary.length) && (
        <div className="op-card">
          <div className="op-card-header">
            <h3>Vehicle-wise Bookings, Occupancy & Revenue Summary</h3>
          </div>
          <div className="op-table-wrap">
            <table className="op-table">
              <thead>
                <tr>
                  <th>Vehicle</th>
                  <th>Category</th>
                  <th>Confirmed Bookings</th>
                  <th>Booked Seats</th>
                  <th>Available Seats</th>
                  <th>Occupancy %</th>
                  <th>Cancelled Tickets</th>
                  <th>Gross Revenue</th>
                  <th>Owner Earnings</th>
                </tr>
              </thead>
              <tbody>
                {vehicleSummary.map((vs: any) => (
                  <tr key={vs.vehicleId}>
                    <td><strong>{vs.registration}</strong></td>
                    <td>{vs.vehicleCategory}</td>
                    <td>{vs.confirmedBookings}</td>
                    <td>{vs.bookedSeats}</td>
                    <td>{vs.availableSeats}</td>
                    <td>{vs.occupancyPercent}%</td>
                    <td>{vs.cancelledTickets}</td>
                    <td>{inr(vs.revenuePaise)}</td>
                    <td>{inr(vs.ownerEarningsPaise)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="op-card">
        <div className="op-card-header">
          <h3>Bookings ({pagination.total})</h3>
          <span style={{ fontSize: 12, color: "var(--op-muted)" }}>
            {canCancel
              ? "Admin granted cancellation permission"
              : "Read-only booking view (contact Admin for modification/cancellation rights)"}
          </span>
        </div>
        <div className="op-table-wrap">
          <table className="op-table">
            <thead>
              <tr>
                <th>PNR / ID</th>
                <th>Booked (IST)</th>
                <th>Journey Date</th>
                <th>Vehicle</th>
                <th>Operator</th>
                <th>Route</th>
                <th>Seats / Pax</th>
                <th>Source</th>
                <th>Ticket Amount</th>
                <th>Payment / Status</th>
                <th>Detail</th>
              </tr>
            </thead>
            <tbody>
              {bookings.map((b: any) => (
                <tr key={b.id}>
                  <td><strong>{b.pnr}</strong></td>
                  <td>{b.bookingDateIst}</td>
                  <td>{b.journeyDateIst}</td>
                  <td>
                    {b.vehicleNumber}
                    <div style={{ fontSize: 11.5, color: "var(--op-muted)" }}>
                      {b.vehicleType}
                    </div>
                  </td>
                  <td>{b.operatorName}</td>
                  <td>
                    {b.routeName}
                    <div style={{ fontSize: 11.5, color: "var(--op-muted)" }}>
                      {b.boardingPoint} → {b.droppingPoint}
                    </div>
                  </td>
                  <td>
                    {b.passengerCount} pax ({b.bookingType})
                    <div style={{ fontSize: 11.5, color: "var(--op-muted)" }}>
                      {(b.seatNumbers || []).join(", ")}
                    </div>
                  </td>
                  <td>{b.bookingSource?.label}</td>
                  <td>{inr(b.ticketAmountPaise)}</td>
                  <td>
                    <span
                      className={`op-badge ${
                        b.bookingStatus === "Confirmed"
                          ? "success"
                          : b.bookingStatus === "Cancelled"
                            ? "danger"
                            : "warn"
                      }`}
                    >
                      {b.bookingStatus} · {b.paymentStatus}
                    </span>
                  </td>
                  <td>
                    <button
                      className="op-btn"
                      onClick={() =>
                        ownerPanelApi
                          .bookingDetail(b.id)
                          .then((res) => setDetail(res.data.booking))
                          .catch((e: any) => setError(e?.message || "Failed"))
                      }
                    >
                      View
                    </button>
                  </td>
                </tr>
              ))}
              {!bookings.length && (
                <tr>
                  <td colSpan={11} className="op-empty">
                    No bookings match the selected filters.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {pagination.pages > 1 && (
          <div style={{ display: "flex", gap: 8, marginTop: 12, justifyContent: "flex-end" }}>
            <button
              className="op-btn"
              disabled={page <= 1}
              onClick={() => setPage((p) => p - 1)}
            >
              Prev
            </button>
            <span style={{ alignSelf: "center", fontSize: 12.5 }}>
              Page {pagination.page} of {pagination.pages}
            </span>
            <button
              className="op-btn"
              disabled={page >= pagination.pages}
              onClick={() => setPage((p) => p + 1)}
            >
              Next
            </button>
          </div>
        )}
      </div>

      {detail && (
        <div className="op-card" style={{ display: "grid", gap: 12 }}>
          <div className="op-card-header">
            <h3>Booking Detail — PNR {detail.pnr}</h3>
            <div style={{ display: "flex", gap: 8 }}>
              {canCancel && detail.bookingStatus === "Confirmed" && (
                <button
                  className="op-btn danger"
                  onClick={() => void handleCancel(detail.id)}
                >
                  Cancel Booking
                </button>
              )}
              <button className="op-btn" onClick={() => setDetail(null)}>
                Close
              </button>
            </div>
          </div>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))",
              gap: 8,
              fontSize: 13,
            }}
          >
            <div><strong>Reference:</strong> {detail.reference}</div>
            <div><strong>Vehicle:</strong> {detail.vehicleNumber} ({detail.vehicleType})</div>
            <div><strong>Operator:</strong> {detail.operatorName}</div>
            <div><strong>Route:</strong> {detail.routeName}</div>
            <div><strong>Journey Date:</strong> {detail.journeyDateIst}</div>
            <div><strong>Source:</strong> {detail.bookingSource?.label}</div>
            <div><strong>Ticket Amount:</strong> {inr(detail.ticketAmountPaise)}</div>
            <div><strong>Owner Share:</strong> {inr(detail.financials?.ownerPayablePaise)}</div>
          </div>
        </div>
      )}
    </div>
  );
}
