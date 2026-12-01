import { useState } from "react";
import { Plus } from "lucide-react";
import { api } from "../../api/client";
import { RecordForm } from "../../components";
import { useWorkspace } from "../../context/WorkspaceContext";
import { AgentRecordsPage } from "./AgentRecordsPage";

export function AgentsPage() {
  const ws = useWorkspace();
  const [creating, setCreating] = useState(false);
  const [editingCommission, setEditingCommission] = useState<{
    id: string;
    name: string;
    commissionType: "Percent" | "Fixed";
    commissionRate: number;
  } | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const canManageStaff = ws.user.permissions.includes("staff:write");

  return (
    <>
      <AgentRecordsPage
        staff={ws.raw.staff}
        refreshKey={refreshKey}
        onEditCommission={
          canManageStaff ? (agent) => setEditingCommission(agent) : undefined
        }
        action={
          canManageStaff && (
            <button className="btn primary" onClick={() => setCreating(true)}>
              <Plus size={16} /> Create agent
            </button>
          )
        }
      />
      {creating && (
        <RecordForm
          title="Create agent login"
          fields={["name", "email", "password", "commissionType", "commissionRate"]}
          record={{ commissionType: "Percent", commissionRate: "0" }}
          onClose={() => setCreating(false)}
          onSave={async (value) => {
            const rate = Number(value.commissionRate);
            if (
              !Number.isFinite(rate) ||
              rate < 0 ||
              (value.commissionType === "Percent" && rate > 100)
            )
              throw new Error(
                "Enter a valid commission. Percentage must be between 0 and 100.",
              );
            await api("/operator/staff", {
              method: "POST",
              body: JSON.stringify({
                name: value.name,
                email: value.email,
                password: value.password,
                role: "booking_staff",
                commissionType: value.commissionType,
                commissionRate: Math.round(rate * 100),
              }),
            });
            setCreating(false);
            setRefreshKey((k) => k + 1);
            await ws.refresh();
            ws.notify(
              "Agent login created. Share the initial password privately with the agent.",
            );
          }}
        />
      )}
      {editingCommission && (
        <RecordForm
          title={`Update commission · ${editingCommission.name}`}
          fields={["commissionType", "commissionRate"]}
          record={{
            commissionType: editingCommission.commissionType,
            commissionRate: String(editingCommission.commissionRate / 100),
          }}
          onClose={() => setEditingCommission(null)}
          onSave={async (value) => {
            const rate = Number(value.commissionRate);
            if (
              !Number.isFinite(rate) ||
              rate < 0 ||
              (value.commissionType === "Percent" && rate > 100)
            )
              throw new Error(
                "Enter a valid commission. Percentage must be between 0 and 100.",
              );
            await api(`/operator/staff/${encodeURIComponent(editingCommission.id)}`, {
              method: "PATCH",
              body: JSON.stringify({
                commissionType: value.commissionType,
                commissionRate: Math.round(rate * 100),
              }),
            });
            setEditingCommission(null);
            setRefreshKey((k) => k + 1);
            await ws.refresh();
            ws.notify("Agent commission rate updated.");
          }}
        />
      )}
    </>
  );
}
