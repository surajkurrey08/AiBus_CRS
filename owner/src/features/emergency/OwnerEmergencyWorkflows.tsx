import { useEffect, useState } from "react";
import { api, ownerPanelApi } from "../../api";
import { EmergencyWorkflowPanel } from "../../../../integrations/owner-emergency/EmergencyWorkflowPanel";
export function OwnerEmergencyWorkflows({ vehicleId }: { vehicleId?: string }) {
  const [permissions, setPermissions] = useState<string[]>([]);
  useEffect(() => {
    ownerPanelApi
      .profile()
      .then((r) => setPermissions(r.data?.permissions || []))
      .catch(() => setPermissions([]));
  }, []);
  return (
    <EmergencyWorkflowPanel
      request={api}
      base="/owner/emergency"
      canManage={permissions.includes("replacements:manage")}
      canInspect={permissions.includes("inspections:manage")}
      vehicleId={vehicleId}
    />
  );
}
