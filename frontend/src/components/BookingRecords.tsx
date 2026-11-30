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
};
type Report = {
  page: number;
  pages: number;
  totals: Summary[];
  bookings: RecordRow[];
};
type Loader = (
  path: string,
  options?: RequestInit,
) => Promise<{ data: Report }>;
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
}: {
  load: Loader;
  path: string;
  groupedBy?: "agency" | "vehicle";
}) {
  const [dates, setDates] = useState(() => {
    const today = dateFormat.format(new Date());
    return { from: today, to: today };
  });
  const [query, setQuery] = useState({ ...dates, page: 1 });
  const [report, setReport] = useState<Report>();
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    setReport(undefined);
    setError("");
    const params = new URLSearchParams({ ...query, page: String(query.page) });
    const fetchReport = () => load(`${path}?${params}`, { signal: controller.signal })
      .then(({ data }) => {
        if (controller.signal.aborted) return;
        if (!Array.isArray(data?.totals) || !Array.isArray(data?.bookings))
          throw new Error(
            "Booking records could not be loaded. Apply the date filter to retry.",
          );
        setReport(data);
        setError("");
      });
    void fetchReport().catch((issue: Error) => {
      if (!controller.signal.aborted) setError(issue.message);
    });
    backgroundRefresh(controller.signal, fetchReport);
    return () => controller.abort();
  }, [load, path, query]);
  const commission = report?.totals.some(
    (row) => row.commissionPaise !== undefined,
  );
  return (
    <section className="booking-records" aria-label="Booking records">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          setQuery({ ...dates, page: 1 });
        }}
      >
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
      </form>
      {error && <p role="alert">{error}</p>}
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
            <span>Earned commission {money(row.commissionPaise)}</span>
          )}
        </div>
      ))}
      {report && !report.bookings.length && (
        <p>No bookings in this date range.</p>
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
