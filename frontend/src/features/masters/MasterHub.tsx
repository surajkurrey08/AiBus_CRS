import { ChevronRight, CalendarClock, Route, Car } from "lucide-react";
import "./masters.css";
const modules = [
  {
    id: 1,
    name: "Vehicle Master",
    icon: Car,
    action: "Manage vehicles",
    description:
      "Maintain vehicle registrations, seating layouts and fleet availability.",
  },
  {
    id: 2,
    name: "Route Master",
    icon: Route,
    action: "Manage routes",
    description:
      "Organize city pairs, intermediate stops and pickup/drop locations.",
  },
  {
    id: 3,
    name: "Trip Master",
    icon: CalendarClock,
    action: "Schedule trips",
    description: "Assign vehicles, plan departures and configure trip fares.",
  },
] as const;
export function MasterHub({ onOpen }: { onOpen: (module: 1 | 2 | 3) => void }) {
  return (
    <section className="masters-hub" aria-label="Master modules">
      <header className="masters-intro">
        <div>
          <span>OPERATIONS WORKSPACE</span>
          <h2>Manage your master data</h2>
          <p>
            Keep your fleet, routes and trip schedules organized in one place.
          </p>
        </div>
        <span className="masters-intro-icon">
          <Route size={25} aria-hidden="true" />
        </span>
      </header>
      <div className="masters-cards">
        {modules.map(({ id, name, icon: Icon, description, action }) => (
          <button
            type="button"
            className="masters-hub-row"
            key={id}
            aria-label={name}
            onClick={() => onOpen(id)}
          >
            <span className="masters-card-top">
              <span className="masters-icon-box">
                <Icon size={25} aria-hidden="true" />
              </span>
              <span className="masters-card-index">0{id}</span>
            </span>
            <span className="masters-hub-copy">
              <strong>{name}</strong>
              <span>{description}</span>
            </span>
            <span className="masters-card-action">
              {action}
              <ChevronRight size={17} aria-hidden="true" />
            </span>
          </button>
        ))}
      </div>
      <aside className="masters-setup" aria-label="Service setup order">
        <div>
          <strong>New service setup</strong>
          <span>Complete these steps in order.</span>
        </div>
        <ol>
          <li>
            <span>1</span> Add a vehicle
          </li>
          <li>
            <span>2</span> Define the route
          </li>
          <li>
            <span>3</span> Schedule a trip
          </li>
        </ol>
      </aside>
    </section>
  );
}
