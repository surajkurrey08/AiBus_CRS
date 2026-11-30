import { useState } from "react";
import { api } from "../../api/client.ts";
import { DataTable, Panel, RecordForm } from "../../components/index.ts";
import { useWorkspace } from "../../context/WorkspaceContext.tsx";
import type { Row } from "../../data/demo-data.ts";
import { workspaceRoleLabel } from "../../utils/workspace-access.ts";

export function LiveStaff() {
  const ws = useWorkspace();
  const [staffForm, setStaffForm] = useState<Row | null>(null);
  if (!ws.user.permissions.includes("staff:write")) {
    return <Panel><p className="empty">You do not have permission to manage internal staff.</p></Panel>;
  }

  const staff = (ws.raw.staff ?? []).filter(user => !user.salesPartnerId).map(user => ({
    id: String(user._id || user.id),
    name: user.name,
    email: user.email,
    role: user.role,
    roleLabel: workspaceRoleLabel(user.role ?? ""),
    status: user.active === false ? "Inactive" : "Active",
  }));

  return (
    <Panel title="Internal Staff" aside={
      <button className="btn" onClick={() => setStaffForm({ role: "booking_staff" })}>
        Add internal staff
      </button>
    }>
      <DataTable
        title="staff"
        rows={staff}
        columns={[["name", "Name"], ["email", "Email"], ["roleLabel", "Role"], ["status", "Status"]]}
        onEdit={row => { if (row.role !== "operator_admin") setStaffForm(row); }}
      />
      {staffForm && (
        <RecordForm
          title={staffForm.id ? "Edit staff access" : "Add internal staff"}
          fields={staffForm.id ? ["name", "role", "status"] : ["name", "email", "password", "role"]}
          record={staffForm}
          onClose={() => setStaffForm(null)}
          onSave={async value => {
            await api("/operator/staff" + (staffForm.id ? "/" + staffForm.id : ""), {
              method: staffForm.id ? "PATCH" : "POST",
              body: JSON.stringify({
                name: value.name,
                role: value.role,
                ...(staffForm.id ? { active: value.status === "Active" } : { email: value.email, password: value.password }),
              }),
            });
            setStaffForm(null);
            await ws.refresh();
            ws.notify("Staff access saved");
          }}
        />
      )}
    </Panel>
  );
}
