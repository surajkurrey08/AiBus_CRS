import { useEffect, useState } from "react";
import { ArrowUpRight, Plus, RefreshCw } from "lucide-react";
import { api } from "../../api/client";
import { Overlay, Panel } from "../../components";
import { OwnerAccountForm, type Owner } from "./OwnerAccountForm";

const portalUrl = ["localhost", "127.0.0.1"].includes(window.location.hostname)
  ? "http://127.0.0.1:5177/"
  : "https://owner.bookmybus.pro/";

type AssignedVehicle = {
  id: string;
  registration: string;
  name: string;
  category: string;
  capacity: number;
  status: string;
};

function OwnerVehicles({ owner, onClose }: { owner: Owner; onClose: () => void }) {
  const [vehicles, setVehicles] = useState<AssignedVehicle[]>();
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    api<AssignedVehicle[]>(`/operator/vehicle-owners/${owner.id}/vehicles`, {
      signal: controller.signal,
    }).then(({ data }) => {
      if (!controller.signal.aborted) setVehicles(data);
    }).catch((issue: Error) => {
      if (!controller.signal.aborted) setError(issue.message);
    });
    return () => controller.abort();
  }, [owner.id, attempt]);

  return (
    <Overlay title={`${owner.name} · Assigned vehicles`} onClose={onClose}>
      <div className="car-editor-body">
        {error ? (
          <>
            <p role="alert">{error}</p>
            <button type="button" className="btn secondary" onClick={() => {
              setError("");
              setAttempt((value) => value + 1);
            }}>Retry</button>
          </>
        ) : !vehicles ? (
          <p role="status">Loading assigned vehicles…</p>
        ) : (
          <>
            <strong>{vehicles.length} assigned {vehicles.length === 1 ? "vehicle" : "vehicles"}</strong>
            {vehicles.length === 0 ? <p>No vehicles assigned to this owner yet.</p> : (
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th scope="col">Registration</th>
                      <th scope="col">Vehicle</th>
                      <th scope="col">Category</th>
                      <th scope="col">Passenger seats</th>
                      <th scope="col">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {vehicles.map((vehicle) => (
                      <tr key={vehicle.id}>
                        <td>{vehicle.registration}</td>
                        <td>{vehicle.name}</td>
                        <td>{vehicle.category}</td>
                        <td>{vehicle.capacity}</td>
                        <td>{vehicle.status}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </div>
    </Overlay>
  );
}

export function VehicleOwnersPage({
  onOpenVehicles,
}: {
  onOpenVehicles: () => void;
}) {
  const [owners, setOwners] = useState<Owner[]>([]);
  const [editor, setEditor] = useState<{ owner?: Owner } | null>(null);
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [created, setCreated] = useState<Owner>();
  const [selectedOwner, setSelectedOwner] = useState<Owner>();

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    api<Owner[]>("/operator/vehicle-owners", { signal: controller.signal })
      .then(({ data }) => {
        if (!controller.signal.aborted) setOwners(data);
      })
      .catch((issue: Error) => {
        if (!controller.signal.aborted) setError(issue.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [revision]);

  return (
    <Panel
      title="Vehicle owner accounts"
      aside={
        <div className="heading-actions">
          <button
            className="btn secondary"
            disabled={loading}
            onClick={() => setRevision((value) => value + 1)}
          >
            <RefreshCw size={16} /> Refresh
          </button>
          <button className="btn primary" onClick={() => setEditor({})}>
            <Plus size={16} /> Create owner
          </button>
        </div>
      }
    >
      <div className="car-editor-body">
        <div className="heading-actions">
          <a
            className="btn secondary"
            href={portalUrl}
            target="_blank"
            rel="noreferrer"
          >
            Owner sign-in <ArrowUpRight size={16} />
          </a>
          <button className="text-btn" onClick={onOpenVehicles}>
            Go to Vehicles to assign an owner
          </button>
        </div>
        {created && (
          <p role="status">
            Login created for <strong>{created.loginEmail}</strong>. Share the
            owner sign-in link and initial password privately.
          </p>
        )}
        {error && <p role="alert">{error}</p>}
        {loading && <p role="status">Loading owners…</p>}
        {owners.length > 0 ? (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th scope="col">Owner</th>
                  <th scope="col">Login email</th>
                  <th scope="col">Action</th>
                </tr>
              </thead>
              <tbody>
                {owners.map((owner) => (
                  <tr key={owner.id}>
                    <td>
                      <button type="button" className="text-btn" onClick={() => setSelectedOwner(owner)}>
                        {owner.name} <ArrowUpRight size={14} aria-hidden="true" />
                      </button>
                    </td>
                    <td>{owner.loginEmail ?? "Login pending"}</td>
                    <td>
                      {owner.loginEmail ? (
                        "Login created"
                      ) : (
                        <button
                          className="btn secondary"
                          aria-label={`Create login for ${owner.name}`}
                          onClick={() => setEditor({ owner })}
                        >
                          Create login
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          !loading && !error && <p>No vehicle owners yet.</p>
        )}
      </div>
      {selectedOwner && (
        <OwnerVehicles key={selectedOwner.id} owner={selectedOwner} onClose={() => setSelectedOwner(undefined)} />
      )}
      {editor && (
        <OwnerAccountForm
          owner={editor.owner}
          onClose={() => setEditor(null)}
          onCreated={(owner) => {
            setCreated(owner);
            setEditor(null);
            setRevision((value) => value + 1);
          }}
        />
      )}
    </Panel>
  );
}
