import { useEffect, useState } from "react";
import { ArrowRight } from "lucide-react";
import { api } from "../../api/client";
import { Panel } from "../../components";
import {
  formatCommissionRule,
  formatPaise,
  type AgentSummaryResponse,
} from "./AgentRecordsPage";

export function AgentCommissionOverviewPanel({
  onManageAgents,
}: {
  onManageAgents: () => void;
}) {
  const [summary, setSummary] = useState<AgentSummaryResponse>();
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    api<AgentSummaryResponse>("/operator/agents/summary", {
      signal: controller.signal,
    })
      .then(({ data }) => {
        if (!controller.signal.aborted && Array.isArray(data?.agents)) {
          setSummary(data);
        }
      })
      .catch((issue: Error) => {
        if (!controller.signal.aborted) setError(issue.message);
      });
    return () => controller.abort();
  }, []);

  if (error || !summary) return null;

  return (
    <Panel
      title="Agent bookings & commission cut"
      aside={
        <button className="text-btn" onClick={onManageAgents}>
          Manage agents
          <ArrowRight size={14} />
        </button>
      }
    >
      <div className="agent-commission-kpis" style={{ marginBottom: "12px" }}>
        <div className="agent-commission-kpi">
          <span>Confirmed Agent Bookings</span>
          <strong>{summary.totals.confirmedBookings}</strong>
          <small>{summary.totals.totalBookings} total reservations</small>
        </div>
        <div className="agent-commission-kpi">
          <span>Confirmed Agent Sales</span>
          <strong>{formatPaise(summary.totals.confirmedAmountPaise)}</strong>
          <small>{summary.totals.activeAgents} active agents</small>
        </div>
        <div className="agent-commission-kpi highlight">
          <span>Commission Cut (Deduct)</span>
          <strong>{formatPaise(summary.totals.commissionCutPaise)}</strong>
          <small>Payable / deductible to agents</small>
        </div>
        <div className="agent-commission-kpi">
          <span>Net Operator Amount</span>
          <strong>{formatPaise(summary.totals.netPayablePaise)}</strong>
          <small>After cutting commission</small>
        </div>
      </div>

      {!summary.agents.length ? (
        <p style={{ margin: 0, color: "#64748b", fontSize: "13px" }}>
          No agents configured yet. Create an agent in the Agents section to track bookings and commission deductions.
        </p>
      ) : (
        <div className="booking-record-table">
          <table className="agent-summary-table">
            <thead>
              <tr>
                <th>Agent</th>
                <th>Commission Rule</th>
                <th>Bookings</th>
                <th>Confirmed Amount</th>
                <th>Commission Cut</th>
                <th>Net Receivable</th>
              </tr>
            </thead>
            <tbody>
              {summary.agents.slice(0, 6).map((agent) => (
                <tr key={`${agent.kind}:${agent.id}`}>
                  <td>
                    <strong>{agent.name}</strong>
                    <small style={{ display: "block", color: "#594a48" }}>
                      {agent.kind === "staff" ? "Booking agent" : "Agency"} · {agent.status}
                    </small>
                  </td>
                  <td>
                    {formatCommissionRule(
                      agent.commissionType,
                      agent.commissionRate,
                    )}
                  </td>
                  <td>
                    <strong>{agent.confirmedBookings} confirmed</strong>
                    <small style={{ display: "block", color: "#594a48" }}>
                      {agent.totalBookings} total
                    </small>
                  </td>
                  <td>{formatPaise(agent.confirmedAmountPaise)}</td>
                  <td className="agent-commission-cut">
                    - {formatPaise(agent.commissionCutPaise)}
                  </td>
                  <td className="agent-net-amount">
                    {formatPaise(agent.netPayablePaise)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}
