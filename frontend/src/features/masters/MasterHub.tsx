import { ChevronRight, CalendarClock, Route, Car } from "lucide-react";
import "./masters.css";
const modules = [
  {
    id: 1,
    name: "Vehicle Master",
    icon: Car,
    description:
      "Manage vehicle registrations, seating capacity and fleet status.",
  },
  {
    id: 2,
    name: "Route Master",
    icon: Route,
    description:
      "Manage routes, service cities, pickup points and drop points.",
  },
  {
    id: 3,
    name: "Trip Master",
    icon: CalendarClock,
    description:
      "Schedule one-way and round trips, set fares and manage departures.",
  },
] as const;
export function MasterHub({
  onOpen,
}: {
  onOpen: (module: 1 | 2 | 3) => void;
}) {
  return (
    <section className="masters-hub" aria-label="Master modules">
      {modules.map(({ id, name, icon: Icon, description }) => (
        <button
          type="button"
          className="masters-hub-row"
          key={id}
          aria-label={name}
          onClick={() => onOpen(id)}
        >
          <Icon className="masters-hub-icon" size={21} aria-hidden="true" />
          <span className="masters-hub-copy">
            <strong>{name}</strong>
            <span>{description}</span>
          </span>
          <ChevronRight className="masters-hub-chevron" size={18} aria-hidden="true" />
        </button>
      ))}
    </section>
  );
}
