import { useEffect, useState } from "react";
import { backgroundRefresh } from "../utils/background-refresh";
import "./booking-records.css";

type Summary = {
  _id?: string;
  name?: string;
  count: number;
  confirmed: number;
  amountPaise: number;
  commissionPaise?: number;
  netPayablePaise?: number;
};
type RecordRow = {
  id: string;
  pnr?: string;
  reference: string;
  createdAt: string;
  actor: { label: string; name?: string };
  agency?: string;
  trip?: {
    routeName?: string;
    carRegistration?: string;
    journeyDate: string;
    tripNumber?: string;
  };
  status: string;
  paymentStatus: string;
  passengers: { name: string; seat: string }[];
  totalPaise: number;
  commissionPaise?: number;
  canCancel?: boolean;
};
type Report = {
  page: number;
  pages: number;
  totals: Summary[];
  bookings: RecordRow[];
};
type Loader = (path: string, options?: RequestInit) => Promise<{ data: any }>;
const timeZone = "Asia/Kolkata";
const dateFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const timeFormat = new Intl.DateTimeFormat("en-IN", {
  timeZone,
  dateStyle: "medium",
  timeStyle: "short",
});
const rupees = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
});
const money = (paise: number) => rupees.format(paise / 100);

export function BookingRecords({
  load,
  path,
  groupedBy,
  initialAllHistory = false,
  cancelPath,
  onCancelled,
}: {
  load: Loader;
  path: string;
  groupedBy?: "agency" | "vehicle";
  initialAllHistory?: boolean;
  cancelPath?: string;
  onCancelled?: () => void;
}) {
  const [dates, setDates] = useState(() => {
    const today = dateFormat.format(new Date());
    return { from: today, to: today };
  });
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState<{
    from?: string;
    to?: string;
    page: number;
    q?: string;
  }>(initialAllHistory ? { page: 1 } : { ...dates, page: 1 });
  const [report, setReport] = useState<Report>();
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [cancelTarget, setCancelTarget] = useState<RecordRow | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState("");
  const [cancelNotice, setCancelNotice] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    setReport(undefined);
    setError("");
    const params = new URLSearchParams(
      query.from && query.to
        ? { from: query.from, to: query.to, page: String(query.page) }
        : { page: String(query.page) },
    );
    if (query.q) params.set("q", query.q);
    const fetchReport = () =>
      load(`${path}?${params}`, { signal: controller.signal }).then(
        ({ data }) => {
          if (controller.signal.aborted) return;
          if (!Array.isArray(data?.totals) || !Array.isArray(data?.bookings))
            throw new Error(
              "Booking records could not be loaded. Apply the date filter to retry.",
            );
          setReport(data);
          setError("");
        },
      );
    void fetchReport().catch((issue: Error) => {
      if (!controller.signal.aborted) setError(issue.message);
    });
    backgroundRefresh(controller.signal, fetchReport);
    return () => controller.abort();
  }, [load, path, query, revision]);

  async function confirmCancellation(event: React.FormEvent) {
    event.preventDefault();
    if (!cancelPath || !cancelTarget || cancelling) return;
    setCancelling(true);
    setCancelError("");
    try {
      const reasonText = cancelReason.trim() || "Cancelled by counter";
      await load(`${cancelPath}/${cancelTarget.id}/cancel`, {
        method: "POST",
        body: JSON.stringify({ reason: reasonText }),
      });
      setCancelNotice(
        `Booking ${cancelTarget.pnr || cancelTarget.reference} cancelled. Seats released for rebooking.`,
      );
      setCancelTarget(null);
      setCancelReason("");
      setRevision((v) => v + 1);
      onCancelled?.();
    } catch (issue) {
      setCancelError((issue as Error).message || "Unable to cancel booking.");
    } finally {
      setCancelling(false);
    }
  }
  const commission = report?.totals.some(
    (row) => row.commissionPaise !== undefined,
  );
  return (
    <section className="booking-records" aria-label="Booking records">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          setQuery({ ...dates, q: search.trim() || undefined, page: 1 });
        }}
      >
        <label className="booking-history-search">
          Search bookings
          <input
            type="search"
            maxLength={120}
            placeholder="PNR, reference, passenger, phone or seat"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
        <button
          type="button"
          className="btn secondary"
          onClick={() =>
            setQuery({ ...query, q: search.trim() || undefined, page: 1 })
          }
        >
          Search
        </button>
        <label>
          Booked from (IST)
          <input
            type="date"
            required
            value={dates.from}
            max={dates.to}
            onChange={(event) =>
              setDates({ ...dates, from: event.target.value })
            }
          />
        </label>
        <label>
          Booked to (IST)
          <input
            type="date"
            required
            value={dates.to}
            min={dates.from}
            onChange={(event) => setDates({ ...dates, to: event.target.value })}
          />
        </label>
        <button className="btn primary">Apply dates</button>
        {initialAllHistory && (
          <button
            type="button"
            className="btn secondary"
            onClick={() => setQuery({ page: 1, q: search.trim() || undefined })}
          >
            All history
          </button>
        )}
      </form>
      {initialAllHistory && (
        <p>
          {query.from
            ? `Bookings created from ${query.from} to ${query.to} (IST)`
            : "All booking history · newest first"}
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      {cancelNotice && (
        <p className="booking-cancel-notice" role="status">
          {cancelNotice}
        </p>
      )}
      {cancelTarget && (
        <form
          className="booking-cancel-confirm"
          role="dialog"
          aria-label="Confirm ticket cancellation"
          onSubmit={confirmCancellation}
        >
          <div className="booking-cancel-copy">
            <strong>
              Cancel ticket {cancelTarget.pnr || cancelTarget.reference}?
            </strong>
            <small>
              Seats {cancelTarget.passengers.map((p) => p.seat).join(", ")} will
              be released immediately so they can be booked again.
            </small>
          </div>
          <label>
            Reason (optional)
            <input
              aria-label="Cancellation reason"
              type="text"
              maxLength={240}
              placeholder="e.g. Passenger requested"
              value={cancelReason}
              onChange={(event) => setCancelReason(event.target.value)}
              disabled={cancelling}
            />
          </label>
          {cancelError && (
            <p className="booking-cancel-error" role="alert">
              {cancelError}
            </p>
          )}
          <div className="booking-cancel-actions">
            <button type="submit" className="btn primary" disabled={cancelling}>
              {cancelling ? "Cancelling…" : "Confirm cancellation"}
            </button>
            <button
              type="button"
              className="btn secondary"
              disabled={cancelling}
              onClick={() => {
                setCancelTarget(null);
                setCancelError("");
              }}
            >
              Keep booking
            </button>
          </div>
        </form>
      )}
      {!error && !report && <p role="status">Loading booking records…</p>}
      {report?.totals.map((row) => (
        <div className="booking-record-summary" key={row._id ?? "total"}>
          {groupedBy && (
            <strong>
              {row.name ||
                (groupedBy === "agency" ? "Travel agency" : "Vehicle")}
            </strong>
          )}
          <span>
            {row.count} bookings · {row.confirmed} confirmed
          </span>
          <span>Confirmed amount {money(row.amountPaise)}</span>
          {row.commissionPaise !== undefined && (
            <span>Commission cut {money(row.commissionPaise)}</span>
          )}
          {(row.netPayablePaise !== undefined ||
            row.commissionPaise !== undefined) && (
            <span>
              Net after commission{" "}
              {money(
                row.netPayablePaise ??
                  Math.max(0, row.amountPaise - (row.commissionPaise || 0)),
              )}
            </span>
          )}
        </div>
      ))}
      {report && !report.bookings.length && (
        <p>
          {query.from
            ? "No bookings in this date range."
            : "No bookings recorded for this agent yet."}
        </p>
      )}
      {!!report?.bookings.length && (
        <div
          className="booking-record-table"
          tabIndex={0}
          aria-label="Booking details"
        >
          <table>
            <thead>
              <tr>
                <th>Booking / PNR</th>
                <th>Trip / vehicle</th>
                <th>Booked by</th>
                <th>Passengers / seats</th>
                <th>Status</th>
                <th>Amount</th>
                {commission && <th>Commission at booking</th>}
                {cancelPath && <th>Actions</th>}
              </tr>
            </thead>
            <tbody>
              {report.bookings.map((row) => (
                <tr key={row.id}>
                  <td>
                    <strong>{row.pnr || row.reference}</strong>
                    <small>
                      {timeFormat.format(new Date(row.createdAt))} IST
                    </small>
                  </td>
                  <td>
                    {row.trip?.routeName || row.trip?.tripNumber || "—"}
                    <small>
                      {[row.trip?.carRegistration, row.trip?.journeyDate]
                        .filter(Boolean)
                        .join(" · ")}
                    </small>
                  </td>
                  <td>
                    {row.actor.label}
                    {row.actor.name && <small>{row.actor.name}</small>}
                    {groupedBy === "agency" && row.agency && (
                      <small>{row.agency}</small>
                    )}
                  </td>
                  <td>
                    {row.passengers.map((passenger) => (
                      <div key={passenger.seat}>
                        {passenger.name} · {passenger.seat}
                      </div>
                    ))}
                  </td>
                  <td>
                    {row.status}
                    <small>{row.paymentStatus}</small>
                  </td>
                  <td>{money(row.totalPaise)}</td>
                  {commission && (
                    <td>
                      {row.commissionPaise === undefined
                        ? "—"
                        : money(row.commissionPaise)}
                    </td>
                  )}
                  {cancelPath && (
                    <td>
                      {row.canCancel !== false &&
                      ["Confirmed", "Pending payment"].includes(row.status) ? (
                        <button
                          type="button"
                          className="btn secondary booking-cancel-btn"
                          onClick={() => {
                            setCancelTarget(row);
                            setCancelReason("");
                            setCancelError("");
                            setCancelNotice("");
                          }}
                        >
                          Cancel ticket
                        </button>
                      ) : (
                        <small>
                          {row.status === "Confirmed"
                            ? row.actor.label
                            : row.status}
                        </small>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {report && report.pages > 1 && (
        <div className="booking-record-pagination">
          <button
            className="btn"
            disabled={query.page === 1}
            onClick={() => setQuery({ ...query, page: query.page - 1 })}
          >
            Previous
          </button>
          <span>
            Page {report.page} of {report.pages}
          </span>
          <button
            className="btn"
            disabled={query.page >= report.pages}
            onClick={() => setQuery({ ...query, page: query.page + 1 })}
          >
            Next
          </button>
        </div>
      )}
    </section>
  );
}
