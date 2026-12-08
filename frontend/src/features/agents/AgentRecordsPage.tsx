import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, FileSpreadsheet, Pencil } from "lucide-react";
import { api, downloadBookingIncomeExport } from "../../api/client";
import { BookingRecords } from "../../components/BookingRecords";
import { BookingAllowance } from "./BookingAllowance";
import { Panel } from "../../components";
import type { ReactNode } from "react";
import "./agents-workspace.css";

type Agent = {
  id: string;
  agencyName: string;
  status: string;
  staff?: boolean;
};

function readAgentSelection(): Agent | undefined {
  if (typeof window === "undefined") return undefined;
  const params = new URLSearchParams(window.location.search);
  const id = params.get("aId");
  const name = params.get("aName");
  if (!id || !name) return undefined;
  return {
    id,
    agencyName: name,
    status: params.get("aStatus") || "Active",
    staff: params.get("aStaff") === "1",
  };
}

function writeAgentSelection(
  agent: Agent | undefined,
  mode: "push" | "replace" = "push",
): boolean {
  if (typeof window === "undefined") return false;
  const url = new URL(window.location.href);
  const syncParam = (key: string, val: string) => {
    if (val) url.searchParams.set(key, val);
    else url.searchParams.delete(key);
  };
  syncParam("aId", agent?.id || "");
  syncParam("aName", agent?.agencyName || "");
  syncParam("aStatus", agent?.status || "");
  syncParam("aStaff", agent?.staff ? "1" : "");
  const nextHref = `${url.pathname}${url.search}${url.hash}`;
  const currentHref = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  if (nextHref === currentHref) return false;
  if (mode === "push") {
    window.history.pushState({ crsAgentSelection: agent ?? null }, "", nextHref);
    return true;
  }
  window.history.replaceState({ crsAgentSelection: agent ?? null }, "", nextHref);
  return false;
}
export type AgentStaffMember = {
  id?: string;
  _id?: string;
  name?: string;
  email?: string;
  role?: string;
  active?: boolean;
  commissionType?: string;
  commissionRate?: number;
};

export type AgentSummaryRow = {
  id: string;
  kind: "staff" | "agency";
  name: string;
  email?: string;
  status: string;
  commissionType?: "Percent" | "Fixed";
  commissionRate?: number;
  totalBookings: number;
  confirmedBookings: number;
  pendingBookings: number;
  cancelledBookings: number;
  confirmedAmountPaise: number;
  commissionCutPaise: number;
  netPayablePaise: number;
};

export type AgentSummaryTotals = {
  totalAgents: number;
  activeAgents: number;
  totalBookings: number;
  confirmedBookings: number;
  pendingBookings: number;
  cancelledBookings: number;
  confirmedAmountPaise: number;
  commissionCutPaise: number;
  netPayablePaise: number;
};

export type AgentSummaryResponse = {
  agents: AgentSummaryRow[];
  totals: AgentSummaryTotals;
};

const rupees = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
});
const todayFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Kolkata",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export const formatPaise = (paise = 0) =>
  rupees.format(Number(paise || 0) / 100);

export function formatCommissionRule(
  commissionType?: string,
  commissionRate?: number,
) {
  const rate = Number(commissionRate ?? 0);
  if (commissionType === "Fixed") return `${formatPaise(rate)} / booking`;
  const percent = rate / 100;
  return `${Number.isInteger(percent) ? percent : percent.toFixed(2)}%`;
}

export function AgentRecordsPage({
  staff = [],
  title = "Agents",
  action,
  refreshKey = 0,
  onEditCommission,
}: {
  staff?: AgentStaffMember[];
  title?: string;
  action?: ReactNode;
  refreshKey?: number;
  onEditCommission?: (agent: {
    id: string;
    name: string;
    commissionType: "Percent" | "Fixed";
    commissionRate: number;
  }) => void;
}) {
  const [selection, setSelection] = useState<Agent | undefined>(
    readAgentSelection,
  );
  const [agentSearch, setAgentSearch] = useState("");
  const [agents, setAgents] = useState<Agent[]>();
  const [summary, setSummary] = useState<AgentSummaryResponse>();
  const [dates, setDates] = useState(() => {
    const today = todayFormat.format(new Date());
    return { from: today, to: today };
  });
  const [dateFilter, setDateFilter] = useState<{ from?: string; to?: string }>(
    {},
  );
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState("");
  const [exporting, setExporting] = useState(false);
  const [revision, setRevision] = useState(0);
  const historyDepthRef = useRef(0);
  const suppressPopRef = useRef(0);

  useEffect(() => {
    const onPopState = () => {
      if (suppressPopRef.current > 0) {
        suppressPopRef.current -= 1;
        return;
      }
      setSelection(readAgentSelection());
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  function openAgentSelection(agent: Agent) {
    if (writeAgentSelection(agent, "push")) {
      historyDepthRef.current += 1;
    }
    setSelection(agent);
  }

  function closeAgentSelection() {
    setSelection(undefined);
    if (historyDepthRef.current > 0) {
      historyDepthRef.current -= 1;
      suppressPopRef.current += 1;
      window.history.back();
      return;
    }
    writeAgentSelection(undefined, "push");
  }

  const bookingStaff = staff.flatMap((user) => {
    const id = user.id || user._id;
    return id &&
      user.name &&
      (user.role === "booking_staff" || user.role === "agent")
      ? [
          {
            id: String(id),
            agencyName: user.name,
            email: user.email,
            status: user.active === false ? "Inactive" : "Active",
            commissionType: (user.commissionType === "Fixed"
              ? "Fixed"
              : "Percent") as "Percent" | "Fixed",
            commissionRate: Number(user.commissionRate ?? 0),
            staff: true,
          },
        ]
      : [];
  });

  useEffect(() => {
    const controller = new AbortController();
    setAgents(undefined);
    setError("");
    const summaryParams = new URLSearchParams(
      dateFilter.from && dateFilter.to
        ? { from: dateFilter.from, to: dateFilter.to }
        : {},
    );
    const summaryQuery = summaryParams.toString();

    const loadAgents = api<Agent[]>(`/operator/agents?page=${page}&limit=25`, {
      signal: controller.signal,
    }).then(({ data, meta }) => {
      if (controller.signal.aborted) return;
      if (!Array.isArray(data))
        throw new Error("The agent list could not be loaded.");
      setAgents(data);
      setPages(meta?.pages ?? 1);
      setTotal(meta?.total ?? data.length);
    });

    const loadSummary = api<AgentSummaryResponse>(
      `/operator/agents/summary${summaryQuery ? `?${summaryQuery}` : ""}`,
      { signal: controller.signal },
    )
      .then(({ data }) => {
        if (controller.signal.aborted) return;
        if (Array.isArray(data?.agents) && data?.totals) {
          setSummary(data);
        }
      })
      .catch(() => {
        // Keep base directory functional even if summary fails or is unmocked.
      });

    void Promise.all([loadAgents, loadSummary]).catch((issue: Error) => {
      if (!controller.signal.aborted) setError(issue.message);
    });
    return () => controller.abort();
  }, [page, revision, refreshKey, dateFilter]);

  async function handleExportAgentExcel(target?: Agent) {
    setExporting(true);
    setError("");
    try {
      await downloadBookingIncomeExport("agents", "xlsx", {
        dateBasis: "booking",
        ...(dateFilter.from && dateFilter.to
          ? { from: dateFilter.from, to: dateFilter.to }
          : {}),
        ...(target
          ? { agentId: `${target.staff ? "staff" : "agency"}:${target.id}` }
          : {}),
      });
    } catch (issue: any) {
      setError(issue.message || "Failed to export agent Excel report");
    } finally {
      setExporting(false);
    }
  }

  if (selection) {
    return (
      <Panel
        className="agent-records-workspace agent-details-workspace"
        title={selection.agencyName}
        aside={
          <div className="agent-workspace-actions">
            <button
              type="button"
              className="btn secondary"
              disabled={exporting}
              onClick={() => void handleExportAgentExcel(selection)}
            >
              <FileSpreadsheet size={15} aria-hidden="true" />
              {exporting ? "Exporting…" : "Excel (.xlsx)"}
            </button>
            <button
              className="btn secondary"
              onClick={closeAgentSelection}
            >
              <ArrowLeft size={16} aria-hidden="true" /> Back to agents
            </button>
          </div>
        }
      >
        {selection.staff && <BookingAllowance agentId={selection.id} />}
        <BookingRecords
          initialAllHistory
          load={api}
          cancelPath="/operator/bookings"
          path={
            selection.staff
              ? `/operator/staff/${encodeURIComponent(selection.id)}/booking-records`
              : `/operator/agents/${encodeURIComponent(selection.id)}/records`
          }
        />
      </Panel>
    );
  }

  const summaryByKey = new Map(
    (summary?.agents ?? []).map((row) => [`${row.kind}:${row.id}`, row]),
  );

  const directoryRows = [
    ...bookingStaff.map((member) => {
      const stats = summaryByKey.get(`staff:${member.id}`);
      return {
        key: `staff:${member.id}`,
        selection: {
          id: member.id,
          agencyName: member.agencyName,
          status: member.status,
          staff: true,
        } satisfies Agent,
        name: member.agencyName,
        email: stats?.email || member.email,
        kindLabel: "Booking agent",
        status: stats?.status || member.status,
        commissionType: stats?.commissionType || member.commissionType,
        commissionRate: stats?.commissionRate ?? member.commissionRate,
        stats,
      };
    }),
    ...(agents ?? []).map((agency) => {
      const stats = summaryByKey.get(`agency:${agency.id}`);
      return {
        key: `agency:${agency.id}`,
        selection: {
          id: agency.id,
          agencyName: agency.agencyName,
          status: agency.status,
          staff: false,
        } satisfies Agent,
        name: agency.agencyName,
        email: stats?.email,
        kindLabel: "Agency",
        status: stats?.status || agency.status,
        commissionType: stats?.commissionType,
        commissionRate: stats?.commissionRate,
        stats,
      };
    }),
  ];

  // The summary also includes booking staff absent from a limited staff lookup.
  for (const row of summary?.agents || []) {
    if (row.kind !== "staff" || directoryRows.some((item) => item.key === "staff:" + row.id)) continue;
    directoryRows.push({
      key: "staff:" + row.id,
      selection: { id: row.id, agencyName: row.name, status: row.status, staff: true },
      name: row.name,
      email: row.email,
      kindLabel: "Booking agent",
      status: row.status,
      commissionType: row.commissionType || "Percent",
      commissionRate: row.commissionRate ?? 0,
      stats: row,
    });
  }
  const totals = summary?.totals;

  return (
    <Panel
      beforeHeading={
      <div className="booking-records agent-top-filters">

        <form
          onSubmit={(event) => {
            event.preventDefault();
            setDateFilter({ ...dates });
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
              onChange={(event) =>
                setDates({ ...dates, to: event.target.value })
              }
            />
          </label>
          <button className="btn primary">Apply dates</button>
          {dateFilter.from && (
            <button
              type="button"
              className="btn secondary"
              onClick={() => setDateFilter({})}
            >
              All history
            </button>
          )}
        </form>
      </div>
      }
      className={`agent-records-workspace${title === "Agent records" ? " agent-report-page" : ""}`}
      title={agents ? `${title} (${totals?.totalAgents ?? total + bookingStaff.length})` : title}
      aside={
        <div className="agent-workspace-actions">
          <button
            type="button"
            className="btn secondary"
            disabled={exporting}
            onClick={() => void handleExportAgentExcel()}
          >
            <FileSpreadsheet size={15} aria-hidden="true" />
            {exporting ? "Exporting…" : "Excel (.xlsx)"}
          </button>
          {action}
        </div>
      }
    >
      <div className="booking-records">

        {totals && (
          <div
            className="agent-commission-kpis"
            aria-label="Agent booking and commission totals"
          >
            <div className="agent-commission-kpi">
              <span>Total Agent Bookings</span>
              <strong>{totals.confirmedBookings}</strong>
              <small>
                {totals.totalBookings} total ({totals.pendingBookings} pending ·{" "}
                {totals.cancelledBookings} cancelled)
              </small>
            </div>
            <div className="agent-commission-kpi">
              <span>Confirmed Booking Sales</span>
              <strong>{formatPaise(totals.confirmedAmountPaise)}</strong>
              <small>
                {totals.activeAgents} active of {totals.totalAgents} agents
              </small>
            </div>
            <div className="agent-commission-kpi highlight">
              <span>Agent Commission Cut</span>
              <strong>{formatPaise(totals.commissionCutPaise)}</strong>
              <small>Total commission deductible</small>
            </div>
            <div className="agent-commission-kpi">
              <span>Net Receivable</span>
              <strong>{formatPaise(totals.netPayablePaise)}</strong>
              <small>After commission cut</small>
            </div>
          </div>
        )}

        {!agents && !error && <p role="status">Loading agents…</p>}
        {error && (
          <div role="alert">
            {error}{" "}
            <button
              className="btn secondary"
              onClick={() => setRevision((value) => value + 1)}
            >
              Retry
            </button>
          </div>
        )}
        {agents && !directoryRows.length && (
          <p>
            No booking agents or travel agencies found in this operator account.
          </p>
        )}

        <label className="agent-directory-search">
          Search agents
          <input
            type="search"
            placeholder="Agent name or email"
            value={agentSearch}
            onChange={(event) => setAgentSearch(event.target.value)}
          />
        </label>
        {!!directoryRows.length && (
          <div
            className="booking-record-table"
            tabIndex={0}
            aria-label="Agent bookings and commission table"
          >
            <table className="agent-summary-table">
              <thead>
                <tr>
                  <th>Agent</th>
                  <th>Commission Rate</th>
                  <th>Bookings</th>
                  <th>Confirmed Amount</th>
                  <th>Commission Cut</th>
                  <th>Net Receivable</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {agentSearch.trim() && !directoryRows.some((row) =>
                  `${row.name} ${row.email}`.toLowerCase().includes(agentSearch.trim().toLowerCase()),
                ) && <tr><td colSpan={7}>No agents match your search.</td></tr>}
                {directoryRows
                  .filter((row) =>
                    `${row.name} ${row.email}`
                      .toLowerCase()
                      .includes(agentSearch.trim().toLowerCase()),
                  )
                  .map((row) => (
                    <tr key={row.key}>
                      <td>
                        <button
                          type="button"
                          className="agent-row-trigger"
                          onClick={() => openAgentSelection(row.selection)}
                        >
                          <strong>{row.name}</strong>
                          <small>
                            {row.kindLabel} · {row.status}
                            {row.email ? ` · ${row.email}` : ""}
                          </small>
                        </button>
                      </td>
                      <td>
                        <div className="agent-rate-cell">
                          <span>
                            {row.commissionRate !== undefined
                              ? formatCommissionRule(
                                  row.commissionType,
                                  row.commissionRate,
                                )
                              : "Configured"}
                          </span>
                          {row.selection.staff && onEditCommission && (
                            <button
                              type="button"
                              className="btn secondary agent-mini-btn"
                              onClick={() =>
                                onEditCommission({
                                  id: row.selection.id,
                                  name: row.name,
                                  commissionType:
                                    row.commissionType || "Percent",
                                  commissionRate: row.commissionRate ?? 0,
                                })
                              }
                            >
                              <Pencil size={12} aria-hidden="true" /> Edit
                            </button>
                          )}
                        </div>
                      </td>
                      <td>
                        {row.stats ? (
                          <>
                            <strong>
                              {row.stats.confirmedBookings} confirmed
                            </strong>
                            <small>
                              {row.stats.totalBookings} total
                              {row.stats.pendingBookings
                                ? ` · ${row.stats.pendingBookings} pending`
                                : ""}
                              {row.stats.cancelledBookings
                                ? ` · ${row.stats.cancelledBookings} cancelled`
                                : ""}
                            </small>
                          </>
                        ) : (
                          <small>—</small>
                        )}
                      </td>
                      <td>
                        {row.stats
                          ? formatPaise(row.stats.confirmedAmountPaise)
                          : "—"}
                      </td>
                      <td className="agent-commission-cut">
                        {row.stats
                          ? `- ${formatPaise(row.stats.commissionCutPaise)}`
                          : "—"}
                      </td>
                      <td className="agent-net-amount">
                        {row.stats
                          ? formatPaise(row.stats.netPayablePaise)
                          : "—"}
                      </td>
                      <td>
                        <button
                          type="button"
                          className="btn secondary agent-mini-btn"
                          onClick={() => openAgentSelection(row.selection)}
                        >
                          View bookings{" "}
                          <ArrowRight size={14} aria-hidden="true" />
                        </button>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        )}

        {pages > 1 && (
          <div className="booking-record-pagination">
            <button
              className="btn secondary"
              disabled={!agents || page === 1}
              onClick={() => setPage(page - 1)}
            >
              Previous
            </button>
            <span>
              Page {page} of {pages}
            </span>
            <button
              className="btn secondary"
              disabled={!agents || page >= pages}
              onClick={() => setPage(page + 1)}
            >
              Next
            </button>
          </div>
        )}
      </div>
    </Panel>
  );
}
