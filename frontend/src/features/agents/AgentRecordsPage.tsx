import { useEffect, useState } from "react";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { api } from "../../api/client";
import { BookingRecords } from "../../components/BookingRecords";
import { Panel } from "../../components";
import type { ReactNode } from "react";

type Agent = { id: string; agencyName: string; status: string; staff?: boolean };
type Staff = { id?: string; _id?: string; name?: string; role?: string; active?: boolean };

export function AgentRecordsPage({ staff = [], action }: { staff?: Staff[]; action?: ReactNode }) {
  const [selection, setSelection] = useState<Agent>();
  const [agents, setAgents] = useState<Agent[]>();
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const bookingStaff = staff.flatMap(user => {
    const id = user.id || user._id;
    return id && user.name && (user.role === "booking_staff" || user.role === "agent")
      ? [{ id, agencyName: user.name, status: user.active === false ? "Inactive" : "Active", staff: true }]
      : [];
  });
  const directory = [...bookingStaff, ...(agents ?? [])];

  useEffect(() => {
    const controller = new AbortController();
    setAgents(undefined);
    setError("");
    api<Agent[]>(`/operator/agents?page=${page}&limit=25`, { signal: controller.signal })
      .then(({ data, meta }) => {
        if (controller.signal.aborted) return;
        if (!Array.isArray(data)) throw new Error("The agent list could not be loaded.");
        setAgents(data);
        setPages(meta?.pages ?? 1);
        setTotal(meta?.total ?? data.length);
      })
      .catch((issue: Error) => {
        if (!controller.signal.aborted) setError(issue.message);
      });
    return () => controller.abort();
  }, [page, revision]);

  if (selection) {
    return (
      <Panel title={selection.agencyName} aside={
        <button className="btn secondary" onClick={() => setSelection(undefined)}>
          <ArrowLeft size={16} aria-hidden="true" /> Back to agents
        </button>
      }>
        <BookingRecords
          initialAllHistory
          load={api}
          cancelPath="/operator/bookings"
          path={selection.staff
            ? `/operator/staff/${encodeURIComponent(selection.id)}/booking-records`
            : `/operator/agents/${encodeURIComponent(selection.id)}/records`}
        />
      </Panel>
    );
  }

  return (
    <Panel title={agents ? `Agents (${total + bookingStaff.length})` : "Agents"} aside={action}>
      <div className="booking-records">
        <p>Select an agent to view date-wise bookings, passengers, seats, amounts and commission.</p>
        {!agents && !error && <p role="status">Loading agents…</p>}
        {error && <div role="alert">{error} <button className="btn secondary" onClick={() => setRevision(value => value + 1)}>Retry</button></div>}
        {agents && !directory.length && <p>No booking agents or travel agencies found in this operator account.</p>}
        {!!directory.length && <ul className="agent-record-directory">
          {directory.map(agent => (
            <li key={`${agent.staff ? "staff" : "agency"}:${agent.id}`}>
              <button className="btn secondary" onClick={() => setSelection(agent)}>
                <span><strong>{agent.agencyName}</strong><small>{agent.staff ? "Booking agent" : "Agency"} · {agent.status}</small></span>
                <ArrowRight size={16} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>}
        {pages > 1 && <div className="booking-record-pagination">
          <button className="btn secondary" disabled={!agents || page === 1} onClick={() => setPage(page - 1)}>Previous</button>
          <span>Page {page} of {pages}</span>
          <button className="btn secondary" disabled={!agents || page >= pages} onClick={() => setPage(page + 1)}>Next</button>
        </div>}
      </div>
    </Panel>
  );
}
