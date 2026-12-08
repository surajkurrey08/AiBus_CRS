import { FinanceReports } from "./FinanceReports";
import { SettlementHistory } from "./SettlementHistory";
import { useState } from "react";
import { Download } from "lucide-react";
import { MasterSectionLayout } from "../../components/navigation/MasterSectionLayout";
import { FinanceWorkspace } from "./FinanceWorkspace";
import { RefundManagement } from "./RefundManagement";
import "./finance-hub.css";
export function FinanceHub({ date, onDateChange, onExport }: { date?: string; onDateChange?: (date: string) => void; onExport?: () => Promise<void> } = {}) {
  const [section, setSection] = useState("wallet");
  return (
    <div className="finance-hub">
      {date && onDateChange && <div className="finance-hub-toolbar"><label>Report date<input type="date" aria-label="Journey date" value={date} onChange={(e) => { if (e.target.value) onDateChange(e.target.value); }} /></label>{onExport && <button type="button" className="btn primary" onClick={() => void onExport()}><Download size={15} />Export report</button>}</div>}
    <MasterSectionLayout
      label="Finance"
      sections={[
        {
          id: "earnings",
          label: "Earnings overview",
          group: "Financial records",
        },
        {
          id: "commissions",
          label: "Agency commissions",
          group: "Financial records",
        },
        {
          id: "settlements",
          label: "Settlement history",
          group: "Financial records",
        },
        {
          id: "reports",
          label: "Financial reports",
          group: "Financial records",
        },
        { id: "wallet", label: "Wallet & credit", group: "Agency finance" },
        { id: "refunds", label: "Refund management", group: "Recovery" },
      ]}
      selected={section}
      onSelect={setSection}
    >
      {section === "wallet" ? (
        <FinanceWorkspace />
      ) : section === "refunds" ? (
        <RefundManagement />
      ) : section === "settlements" ? (
        <SettlementHistory />
      ) : (
        <FinanceReports
          key={section}
          initial={
            section === "commissions"
              ? "commission-payable"
              : section === "earnings"
                ? "operator-revenue"
                : "daily-ticket-revenue"
          }
        />
      )}
    </MasterSectionLayout>
    </div>
  );
}
