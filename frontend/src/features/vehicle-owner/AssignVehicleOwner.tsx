import { Overlay } from "../../components";
export function AssignVehicleOwner({
  registration,
  onClose,
}: {
  vehicleId: string;
  registration: string;
  currentOwner?: string | null;
  onClose: () => void;
  onSaved: (ownerId: string | null) => void;
}) {
  return (
    <Overlay title="Owner vehicle connections" onClose={onClose}>
      <div className="car-editor-body">
        <p>
          {registration}: Owner accounts and ownership corrections are managed
          by the platform administrator.
        </p>
        <p>
          Open Owners to accept a connection request or add a vehicle for a
          connected owner. The owner must confirm ownership before administrator
          approval.
        </p>
        <button className="btn secondary" onClick={onClose}>
          Close
        </button>
      </div>
    </Overlay>
  );
}
