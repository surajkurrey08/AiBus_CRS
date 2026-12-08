import { PageView as Overlay } from "../../components/ui/PageView";
import { useEffect, useState } from "react";
import { ArrowUpRight, RefreshCw } from "lucide-react";
import { AuthenticatedPhoto } from "../../../../integrations/owner-connections/AuthenticatedPhoto";
import { authState } from "../../api/client";
import { api } from "../../api/client";
import { Panel } from "../../components";
import type { Owner } from "./OwnerAccountForm";
import { OwnerOperationRequestsPanel } from "./OwnerOperationRequestsPanel";
import { OwnerConnectionsPanel } from "./OwnerConnectionsPanel";
import "./owners-workspace.css";

const portalUrl = ["localhost", "127.0.0.1"].includes(window.location.hostname)
  ? "http://127.0.0.1:5177/"
  : "https://owner.bookmybus.pro/";

const imageToken = () => authState().accessToken;
type AssignedVehicle = {
  photos?: string[];
  approvalStatus?: string;
  id: string;
  registration: string;
  name: string;
  category: string;
  capacity: number;
  status: string;
};

function OwnerVehicles({
  owner,
  onClose,
}: {
  owner: Owner;
  onClose: () => void;
}) {
  const [vehicles, setVehicles] = useState<AssignedVehicle[]>();
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    api<AssignedVehicle[]>(`/operator/vehicle-owners/${owner.id}/vehicles`, {
      signal: controller.signal,
    })
      .then(({ data }) => {
        if (!controller.signal.aborted) setVehicles(data);
      })
      .catch((issue: Error) => {
        if (!controller.signal.aborted) setError(issue.message);
      });
    return () => controller.abort();
  }, [owner.id, attempt]);

  return (
    <Overlay title={`${owner.name} · Assigned vehicles`} onClose={onClose} className="owner-vehicles-page">
      <div className="car-editor-body">
        <div className="owner-detail-summary">
          <span className="owner-list-avatar" aria-hidden="true">{owner.name.slice(0, 1).toUpperCase()}</span>
          <div><h3>{owner.name}</h3><p>{owner.loginEmail || owner.email || "Email not available"}</p></div>
        </div>
        {error ? (
          <>
            <p role="alert">{error}</p>
            <button
              type="button"
              className="btn secondary"
              onClick={() => {
                setError("");
                setAttempt((value) => value + 1);
              }}
            >
              Retry
            </button>
          </>
        ) : !vehicles ? (
          <p role="status">Loading assigned vehicles…</p>
        ) : (
          <>
            <strong>
              {vehicles.length} assigned{" "}
              {vehicles.length === 1 ? "vehicle" : "vehicles"}
            </strong>
            {vehicles.length === 0 ? (
              <p>No vehicles assigned to this owner yet.</p>
            ) : (
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th scope="col">Photo</th><th scope="col">Registration</th>
                      <th scope="col">Vehicle</th>
                      <th scope="col">Category</th>
                      <th scope="col">Passenger seats</th>
                      <th scope="col">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {vehicles.map((vehicle) => (
                      <tr key={vehicle.id}>
                        <td>{vehicle.photos?.length ? <div className="owner-vehicle-photos">{vehicle.photos.map((src, index) => <AuthenticatedPhoto key={src} src={src} alt={`${vehicle.registration} photo ${index + 1}`} token={imageToken} className="owner-directory-photo" />)}</div> : "No photo"}</td><td>{vehicle.registration}</td>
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
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selectedOwner, setSelectedOwner] = useState<Owner>();
  const [tab, setTab] = useState("directory");
  const [search, setSearch] = useState("");
  const filteredOwners = owners.filter(owner => [owner.name, owner.loginEmail, owner.email].some(value => value?.toLowerCase().includes(search.trim().toLowerCase())));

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
      className="owners-workspace-page"
      title="Owners & Connections"
      aside={
        <div className="heading-actions">
          <button
            className="btn secondary"
            disabled={loading}
            onClick={() => setRevision((value) => value + 1)}
          >
            <RefreshCw size={16} /> Refresh
          </button>
        </div>
      }
    >
      <nav className="owner-hub-tabs" aria-label="Owner workspace sections">
        {[
          ["directory", "Owner List"],
          ["connections", "API & Connections"],
          ["requests", "Service requests"],
        ].map(([id, label]) => (
          <button
            type="button"
            key={id}
            aria-pressed={tab === id}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </nav>
      {tab === "connections" && <OwnerConnectionsPanel key={revision} />}
      {tab === "requests" && (
        <OwnerOperationRequestsPanel key={`requests-${revision}`} />
      )}
      {tab === "directory" && (
        <div className="car-editor-body owner-directory-body">
          <div className="owner-list-heading"><div><h3>Owner List <span>({owners.length})</span></h3></div><label>Find owner<input type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder="Search name or email" /></label></div>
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
              Go to Vehicles
            </button>
          </div>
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
                  {filteredOwners.map((owner) => (
                    <tr key={owner.id}>
                      <td>
                        <button
                          type="button"
                          className="text-btn owner-name-link"
                          onClick={() => setSelectedOwner(owner)}
                        >
                          <span className="owner-directory-avatar" aria-hidden="true">{owner.name.slice(0, 1).toUpperCase()}</span>
                          {owner.name}{" "}
                          <ArrowUpRight size={14} aria-hidden="true" />
                        </button>
                      </td>
                      <td>{owner.loginEmail ?? "Login pending"}</td>
                      <td>
                        <button type="button" className="btn secondary" onClick={() => setSelectedOwner(owner)}>View details</button>
                      </td>
                    </tr>
                  ))}
                  {!filteredOwners.length && <tr><td colSpan={3}>No owners match your search.</td></tr>}
                </tbody>
              </table>
            </div>
          ) : (
            !loading && !error && <p>No vehicle owners yet. Open API &amp; Connections to connect an owner first.</p>
          )}
        </div>
      )}
      {selectedOwner && (
        <OwnerVehicles
          key={selectedOwner.id}
          owner={selectedOwner}
          onClose={() => setSelectedOwner(undefined)}
        />
      )}
    </Panel>
  );
}
