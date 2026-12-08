import { RouteScheduleStops, istLocal } from "./RouteScheduleStops";
import { PageView as Overlay } from "../../components/ui/PageView";
import React, { useEffect, useState } from "react";
import {
  CalendarClock,
  Plus,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  Play,
  Pause,
  XCircle,
  ShieldCheck,
  ArrowRight,
  Car,
} from "lucide-react";
import { api } from "../../api/client";
import { DataTable, MiniStats, Panel } from "../../components/index";
import { useWorkspace } from "../../context/WorkspaceContext";
import "../car-master/car-master.css";
import "./car-trip-master.css";

export interface CarTripRecord {
  _id: string;
  tripNumber: string;
  tripType: "ONE_WAY" | "ROUND_TRIP";
  carId: string;
  carRegistration?: string;
  vehicleCategory: "4-Passenger Sedan" | "7-Passenger MUV" | "Custom Car" | "Mini Bus" | "Bus";
  bookableCapacity: number;
  totalPhysicalSeats: number;
  routeId: string;
  routeName?: string;
  departureAt: string;
  estimatedArrivalAt: string;
  baseFarePaise: number;
  bookingOpen: boolean;
  status:
    | "Draft"
    | "Scheduled"
    | "Boarding"
    | "On Road"
    | "Arrived"
    | "Completed"
    | "Cancelled";
  availableSeatsCount: number;
}

const DEMO_TRIPS: CarTripRecord[] = [
  {
    _id: "trip-001",
    tripNumber: "CAR-TRIP-PUN-MUM-001",
    tripType: "ONE_WAY",
    carId: "car-001",
    carRegistration: "DL-01-AB-1234 (Maruti Dzire)",
    vehicleCategory: "4-Passenger Sedan",
    bookableCapacity: 4,
    totalPhysicalSeats: 5,
    routeId: "route-001",
    routeName: "Pune → Mumbai",
    departureAt: new Date(Date.now() + 3600000 * 2).toISOString(),
    estimatedArrivalAt: new Date(Date.now() + 3600000 * 6).toISOString(),
    baseFarePaise: 45000,
    bookingOpen: true,
    status: "Scheduled",
    availableSeatsCount: 3,
  },
  {
    _id: "trip-002",
    tripNumber: "CAR-TRIP-BLR-CHE-002",
    tripType: "ROUND_TRIP",
    carId: "car-002",
    carRegistration: "MH-02-CD-5678 (Toyota Innova)",
    vehicleCategory: "7-Passenger MUV",
    bookableCapacity: 7,
    totalPhysicalSeats: 8,
    routeId: "route-002",
    routeName: "Bengaluru ⇄ Chennai",
    departureAt: new Date(Date.now() + 3600000 * 4).toISOString(),
    estimatedArrivalAt: new Date(Date.now() + 3600000 * 10).toISOString(),
    baseFarePaise: 65000,
    bookingOpen: true,
    status: "Scheduled",
    availableSeatsCount: 6,
  },
  {
    _id: "trip-003",
    tripNumber: "CAR-TRIP-DEL-JAI-003",
    tripType: "ONE_WAY",
    carId: "car-003",
    carRegistration: "KA-03-EF-9012 (Hyundai Aura)",
    vehicleCategory: "4-Passenger Sedan",
    bookableCapacity: 4,
    totalPhysicalSeats: 5,
    routeId: "route-003",
    routeName: "Delhi → Jaipur",
    departureAt: new Date(Date.now() + 3600000 * 24).toISOString(),
    estimatedArrivalAt: new Date(Date.now() + 3600000 * 29).toISOString(),
    baseFarePaise: 55000,
    bookingOpen: false,
    status: "Draft",
    availableSeatsCount: 4,
  },
];

import { TripAmenitiesFields } from "../booking-counter/components/TripAmenitiesFields";
import type { CounterTrip } from "../booking-counter/api/counter.api";
import { VehicleDocumentStatusDrawer } from "../car-master/VehicleDocumentStatusDrawer";

export function CarTripMaster({ fromTrip, onClose }: { fromTrip?: CounterTrip; onClose?: () => void } = {}) {
  const ws = useWorkspace();
  const canManageAmenities = !ws.user.agentId && ws.user.role === "operator_admin";
  const canWrite = ws.user.permissions.includes("routes:write");
  const [trips, setTrips] = useState<CarTripRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [dialogOpen, setDialogOpen] = useState(Boolean(fromTrip));
  const [amenities, setAmenities] = useState<string[]>(fromTrip?.amenities ?? []);
  const [weekdays, setWeekdays] = useState<number[]>([]);
  const closeSchedule = () => {
    setDialogOpen(false);
    onClose?.();
  };
  const [repeat, setRepeat] = useState<"once" | "daily" | "weekdays" | "weekends" | "alternate" | "selected">("once");
  const [repeatEnd, setRepeatEnd] = useState("");
  const [cancelDialogOpen, setCancelDialogOpen] = useState(false);
  const [selectedTrip, setSelectedTrip] = useState<CarTripRecord | null>(null);
  const [cancelReason, setCancelReason] = useState("");

  const [cars, setCars] = useState<any[]>([]);
  const [routes, setRoutes] = useState<any[]>([]);
  const [routeLocations,setRouteLocations]=useState<any[]>([]);
  const [routeCities,setRouteCities]=useState<any[]>([]);
  const [stopTimeOverrides,setStopTimeOverrides]=useState<any>(null);
  const [complianceMap, setComplianceMap] = useState<Record<string, any>>({});
  const [docDrawerVehicle, setDocDrawerVehicle] = useState<{ id: string; registration: string } | null>(null);
  const [selectedCarId, setSelectedCarId] = useState(fromTrip?.busId ?? "");
  const assignedVehicle = cars.find((car) => car._id === selectedCarId);
  const assignedLayout = assignedVehicle?.seatLayout as { number: string; row: number; column: number }[] | undefined;
  const selectedCompliance = selectedCarId ? complianceMap[String(selectedCarId)] : undefined;
  const vehicleSchedulingBlocked = Boolean(
    !ws.demo && selectedCompliance && !selectedCompliance.availableForTrip,
  );
  const [selectedRouteId, setSelectedRouteId] = useState(fromTrip?.routeId ?? "");

  const [formData, setFormData] = useState(() => {
    const dateInIst = (value: Date) => new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit",
    }).format(value);
    const today = dateInIst(new Date());
    const firstDate = fromTrip
      ? new Date(Math.max(Date.parse(today), Date.parse(fromTrip.journeyDate)) + 86_400_000).toISOString().slice(0, 10)
      : today;
    const arrivalDate = fromTrip?.arrivalAt
      ? new Date(Date.parse(firstDate) + Date.parse(dateInIst(new Date(fromTrip.arrivalAt))) - Date.parse(fromTrip.journeyDate)).toISOString().slice(0, 10)
      : firstDate;
    return {
    tripType: fromTrip?.tripType === "ROUND_TRIP" ? "ROUND_TRIP" as const : "ONE_WAY" as const,
    vehicleCategory: "4-Passenger Sedan" as "4-Passenger Sedan" | "7-Passenger MUV" | "Custom Car" | "Mini Bus" | "Bus",
    carRegistration: "DL-01-AB-1234",
    routeName: "Pune → Mumbai",
    departureDate: firstDate,
    departureTime: fromTrip ? new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" }).format(new Date(fromTrip.departureAt)) : "08:00",
    arrivalDate,
    arrivalTime: fromTrip?.arrivalAt ? new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" }).format(new Date(fromTrip.arrivalAt)) : "12:00",
    baseFareRupees: fromTrip?.baseFarePaise == null ? 500 : fromTrip.baseFarePaise / 100,
    };
  });
  const routeDuration=routes.find(r=>String(r._id)===selectedRouteId)?.durationMinutes;
  useEffect(()=>{setStopTimeOverrides(null);},[selectedRouteId]);
  useEffect(()=>{const start=Date.parse(formData.departureDate+"T"+formData.departureTime+":00+05:30");if(routeDuration>0&&Number.isFinite(start)){const arrival=istLocal(start+routeDuration*60000);setFormData(f=>({...f,arrivalDate:arrival.slice(0,10),arrivalTime:arrival.slice(11,16)}));}},[selectedRouteId,routeDuration,formData.departureDate,formData.departureTime]);
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);

  const firstDay = Date.parse(formData.departureDate);
  const lastDay = repeat === "once" ? firstDay : Date.parse(repeatEnd);
  const dayMs = 86_400_000;
  const validRange = Number.isFinite(lastDay) && lastDay >= firstDay && lastDay - firstDay < 31 * dayMs;
  const departureDays: number[] = [];
  if (validRange) {
    for (let day = firstDay; day <= lastDay; day += dayMs) {
      const weekday = new Date(day).getUTCDay();
      const weekend = weekday === 0 || weekday === 6;
      if (repeat === "alternate" && ((day - firstDay) / dayMs) % 2 !== 0) continue;
      if (repeat === "selected" && !weekdays.includes(weekday)) continue;
      if ((repeat === "weekdays" && weekend) || (repeat === "weekends" && !weekend)) continue;
      departureDays.push(day);
    }
  }

  const loadFleetAndRoutes = async () => {
    if (ws.demo) return;
    try {
      const [carsRes, routesRes, citiesRes, compRes, locationsRes] = await Promise.all([
        api("/operator/cars?limit=100").catch(() => ({ data: [] })),
        api("/operator/routes?limit=100").catch(() => ({ data: [] })),
        api("/operator/area-master/cities?limit=100").catch(() => ({ data: [] })),
        api("/operator/fleet/compliance-status").catch(() => ({ data: { vehicles: [] } })),
        (async()=>{const points:any[]=[];let page=1;while(true){const result=await api("/operator/area-master/locations?limit=100&page="+page);if(!Array.isArray(result.data))break;points.push(...result.data);if(page>=(result.meta?.pages||1))break;page++;}return {data:points};})().catch(()=>({data:[]})),
      ]);
      const cMap: Record<string, any> = {};
      const compVehicles = (compRes as any)?.data?.vehicles;
      if (Array.isArray(compVehicles)) {
        for (const v of compVehicles) cMap[String(v.vehicleId)] = v;
      }
      setComplianceMap(cMap);
      const carList = carsRes.data || [];
      let routeList = routesRes.data || [];
      const cityList = citiesRes.data || [];

      if (routeList.length === 0 && cityList.length >= 2) {
        routeList = [
          {
            _id: "",
            source: cityList[0].name,
            destination: cityList[1].name,
            distanceKm: 150,
          },
          {
            _id: "",
            source: cityList[1].name,
            destination: cityList[0].name,
            distanceKm: 150,
          },
        ];
      }

      setRouteLocations(Array.isArray(locationsRes.data)?locationsRes.data:[]);
      setRouteCities(cityList);
      setCars(carList);
      setRoutes(routeList);

      if (carList.length > 0) {
        setSelectedCarId((prevId) => {
          const currentValid = carList.some((c: any) => c._id === prevId);
          const chosenId = currentValid ? prevId : fromTrip ? "" : carList[0]._id;
          if (!chosenId) return "";
          const chosen = carList.find((c: any) => c._id === chosenId) || carList[0];
          const reg = chosen.registrationNumber || chosen.registration || "";
          const cat = chosen.vehicleCategory || chosen.category || "4-Passenger Sedan";
          setFormData((f) => ({
            ...f,
            carRegistration: reg,
            vehicleCategory: cat,
          }));
          return chosenId;
        });
      }

      if (routeList.length > 0) {
        setSelectedRouteId((prevId) => {
          const currentValid = routeList.some((r: any) => r._id && r._id === prevId);
          const chosenId = currentValid ? prevId : fromTrip ? "" : (routeList[0]._id || "");
          if (fromTrip && !chosenId) return "";
          const chosen = routeList.find((r: any) => r._id === chosenId) || routeList[0];
          setFormData((f) => ({
            ...f,
            routeName: `${chosen.source} → ${chosen.destination}`,
          }));
          return chosenId;
        });
      }
    } catch (e: any) {
      console.warn("Could not prefetch cars or routes:", e.message);
    }
  };

  const loadTrips = async () => {
    setLoading(true);
    setError("");
    if (ws.demo) {
      setTrips(DEMO_TRIPS);
      setLoading(false);
      return;
    }
    try {
      const res = await api("/operator/trips?limit=100");
      setTrips((res.data || []).filter((trip: CarTripRecord) => trip.carId));
    } catch (e: any) {
      setTrips([]);
      setError(e.message || "Failed to load car trips");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!fromTrip) loadTrips();
    loadFleetAndRoutes();
  }, [ws.revision]);

  const handlePublish = async (tripId: string) => {
    setBusy(true);
    try {
      if (ws.demo) {
        setTrips((prev) =>
          prev.map((t) =>
            t._id === tripId ? { ...t, status: "Scheduled", bookingOpen: true } : t
          )
        );
        setNotice("Car trip published. Booking is now open.");
      } else {
        await api(`/operator/trips/${tripId}/publish`, { method: "POST" });
        setNotice("Car trip published successfully.");
        loadTrips();
      }
    } catch (e: any) {
      setError(e.message || "Failed to publish trip");
    } finally {
      setBusy(false);
    }
  };

  const handleCloseSales = async (tripId: string) => {
    setBusy(true);
    try {
      if (ws.demo) {
        setTrips((prev) =>
          prev.map((t) => (t._id === tripId ? { ...t, bookingOpen: false } : t))
        );
        setNotice("Booking sales closed for trip.");
      } else {
        await api(`/operator/trips/${tripId}/close-sales`, { method: "POST" });
        setNotice("Booking sales closed.");
        loadTrips();
      }
    } catch (e: any) {
      setError(e.message || "Failed to close sales");
    } finally {
      setBusy(false);
    }
  };

  async function manageTrip(trip: CarTripRecord, remove: boolean) {
    if (busy) return;
    if (remove && !window.confirm("Permanently delete trip " + trip.tripNumber + "—")) return;
    setBusy(true);
    setError("");
    try {
      if (ws.demo) setTrips((rows) => remove ? rows.filter((item) => item !== trip) : rows.map((item) => item === trip ? { ...item, bookingOpen: true } : item));
      else {
        await api("/operator/trips/" + trip._id + (remove ? "" : "/open-sales"), { method: remove ? "DELETE" : "POST" });
        await loadTrips();
      }
    } catch (error) {
      setError((error as Error).message === "Endpoint not found"
        ? "This action is unavailable on the connected API. Restart the local backend with the latest code and try again."
        : (error as Error).message);
    } finally { setBusy(false); }
  }

  const handleCancel = async () => {
    if (!selectedTrip || !cancelReason.trim()) {
      setError("Cancellation reason is required.");
      return;
    }
    setBusy(true);
    try {
      if (ws.demo) {
        setTrips((prev) =>
          prev.map((t) =>
            t._id === selectedTrip._id
              ? { ...t, status: "Cancelled", bookingOpen: false }
              : t
          )
        );
        setNotice(`Trip ${selectedTrip.tripNumber} cancelled.`);
        setCancelDialogOpen(false);
      } else {
        await api(`/operator/trips/${selectedTrip._id}/cancel`, {
          method: "POST",
          body: JSON.stringify({ reason: cancelReason }),
        });
        setNotice("Trip cancelled.");
        setCancelDialogOpen(false);
        loadTrips();
      }
    } catch (e: any) {
      setError(e.message || "Failed to cancel trip");
    } finally {
      setBusy(false);
    }
  };

  const handleScheduleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError("");

    const dep = new Date(`${formData.departureDate}T${formData.departureTime}:00+05:30`);
    const arr = new Date(`${formData.arrivalDate}T${formData.arrivalTime}:00+05:30`);

    if (!Number.isFinite(dep.getTime()) || !Number.isFinite(arr.getTime()) || arr <= dep) {
      setFormError("Arrival time must be after departure time.");
      return;
    }

    const bookableCapacity = assignedVehicle?.bookablePassengerCapacity ?? (formData.vehicleCategory === "4-Passenger Sedan" ? 4 : 7);
    const totalPhysicalSeats = bookableCapacity + 1;

    if (!ws.demo) {
      if (cars.length > 0 && !selectedCarId) {
        setFormError("Please select an assigned vehicle from Vehicle Master.");
        return;
      }
      if (cars.length === 0 && !formData.carRegistration.trim()) {
        setFormError("Please register a vehicle in Vehicle Master first.");
        return;
      }
      if (!formData.routeName.trim()) {
        setFormError("Please select or enter a route.");
        return;
      }
    }

    const newTrip: CarTripRecord = {
      _id: `trip-${Date.now()}`,
      tripNumber: `CAR-TRIP-${Date.now().toString().slice(-6)}`,
      tripType: formData.tripType,
      carId: selectedCarId || `car-${Date.now()}`,
      carRegistration: formData.carRegistration,
      vehicleCategory: formData.vehicleCategory,
      bookableCapacity,
      totalPhysicalSeats,
      routeId: selectedRouteId || `route-${Date.now()}`,
      routeName: formData.routeName,
      departureAt: dep.toISOString(),
      estimatedArrivalAt: arr.toISOString(),
      baseFarePaise: Math.round(formData.baseFareRupees * 100),
      bookingOpen: true,
      status: "Scheduled",
      availableSeatsCount: bookableCapacity,
    };

    if (!validRange) {
      setFormError("Choose an end date within 31 days of the first departure, inclusive.");
      return;
    }
    const departures = departureDays.map((day) => ({
      date: new Date(day).toISOString().slice(0, 10),
      departureAt: new Date(dep.getTime() + day - firstDay).toISOString(),
      arrivalAt: new Date(arr.getTime() + day - firstDay).toISOString(),
    }));
    if (!departures.length) {
      setFormError("No departures match the repeat rule in this date range.");
      return;
    }

    setBusy(true);
    setNotice("");
    const failures: string[] = [];
    let created = 0;
    try {
      if (ws.demo) {
        const demoTrips = departures.map(({ date, departureAt, arrivalAt }) => ({
          ...newTrip,
          _id: newTrip._id + "-" + date,
          tripNumber: newTrip.tripNumber + "-" + date,
          departureAt,
          estimatedArrivalAt: arrivalAt,
        }));
        setTrips((prev) => [...demoTrips, ...prev]);
        created = demoTrips.length;
      } else {
        for (const { date, departureAt, arrivalAt } of departures) {
          try {
            await api("/operator/trips", {
              method: "POST",
              body: JSON.stringify({
                ...(selectedCarId ? { carId: selectedCarId, busId: selectedCarId } : {}),
                ...(selectedRouteId ? { routeId: selectedRouteId } : {}),
                ...(stopTimeOverrides ? {stopTimeOverrides}:{}),
                journeyDate: date, departureAt, estimatedArrivalAt: arrivalAt, arrivalAt,
                tripType: formData.tripType, vehicleCategory: formData.vehicleCategory,
                carRegistration: formData.carRegistration, routeName: formData.routeName,
                baseFarePaise: newTrip.baseFarePaise, baseFareRupees: formData.baseFareRupees,
                bookableCapacity, totalPhysicalSeats, status: "Scheduled", bookingOpen: true,
                ...(canManageAmenities ? { amenities } : {}),
              }),
            });
            created++;
          } catch (error) {
            failures.push(date + ": " + (error instanceof Error ? error.message : "Could not schedule trip"));
          }
        }
      }
      if (failures.length) {
        setFormError(created + " of " + departures.length + " trips scheduled. " + failures.join(" | "));
      } else {
        setNotice(created === 1 ? "Car trip created successfully." : created + " car trips scheduled successfully.");
        closeSchedule();
      }
      if (!ws.demo && !fromTrip) await loadTrips();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="car-trip-master-page">
      {!fromTrip && <>
      <MiniStats
        items={[
          [String(trips.length), "Total Car Trips"],
          [
            String(trips.filter((t) => t.status === "Scheduled" && t.bookingOpen && Date.parse(t.departureAt) > Date.now()).length),
            "Scheduled & Open",
          ],
          [
            String(trips.filter((t) => t.tripType === "ONE_WAY").length),
            "One Way Trips",
          ],
          [
            String(trips.filter((t) => t.tripType === "ROUND_TRIP").length),
            "Round Trips",
          ],
        ]}
      />

      <Panel
        title="Car Trip Master"
        aside={
          <div className="trip-header-actions">
            <button className="text-btn" onClick={loadTrips} disabled={loading}>
              <RefreshCw size={14} />
              {loading ? "Refreshing…" : "Refresh"}
            </button>
            {canWrite && (
              <button
                className="btn primary"
                onClick={() => {
                  setFormError("");
                  loadFleetAndRoutes();
                  setAmenities([]);
                  setWeekdays([]);
                  setRepeat("once");
                  setRepeatEnd("");
                  setDialogOpen(true);
                }}
              >
                <Plus size={15} />
                Schedule Car Trip
              </button>
            )}
          </div>
        }
      >
        {notice && (
          <div className="info-banner" style={{ marginBottom: "16px" }}>
            <CheckCircle2 size={18} />
            <div>
              <strong>{notice}</strong>
            </div>
          </div>
        )}

        {error && (
          <div className="counter-alert error" role="alert" style={{ marginBottom: "16px" }}>
            <AlertTriangle size={16} />
            <span>{error}</span>
          </div>
        )}

        <div className="car-trips-table">
          <table className="data-table">
            <thead>
              <tr>
                <th>Trip #</th>
                <th>Type</th>
                <th>Car & Category</th>
                <th>Route</th>
                <th>Departure IST</th>
                <th>Arrival IST</th>
                <th>Base Fare</th>
                <th>Available Seats</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {trips.length === 0 ? (
                <tr>
                  <td colSpan={10} style={{ textAlign: "center", padding: "24px" }}>
                    No car trips scheduled yet. Click "Schedule Car Trip" to create one.
                  </td>
                </tr>
              ) : (
                trips.map((trip) => (
                  <tr key={trip._id}>
                    <td data-label="Trip">
                      <strong>{trip.tripNumber || "—"}</strong>
                    </td>
                    <td data-label="Type">
                      <span className="badge">
                        {trip.tripType === "ONE_WAY" ? "One Way" : trip.tripType === "ROUND_TRIP" ? "Round Trip" : "—"}
                      </span>
                    </td>
                    <td data-label="Car">
                      <div>{trip.carRegistration || "—"}</div>
                      <small className="muted">{trip.vehicleCategory}</small>
                    </td>
                    <td data-label="Route">{trip.routeName || "—"}</td>
                    <td data-label="Departure (IST)">
                      {Number.isFinite(Date.parse(trip.departureAt)) ? <>
                      {new Date(trip.departureAt).toLocaleTimeString("en-IN", {
                        hour: "2-digit",
                        minute: "2-digit",
                        timeZone: "Asia/Kolkata",
                      })}{" "}
                      <small>
                        {new Date(trip.departureAt).toLocaleDateString("en-IN", {
                          timeZone: "Asia/Kolkata",
                        })}
                      </small></> : "—"}
                    </td>
                    <td data-label="Arrival (IST)">
                      {Number.isFinite(Date.parse(trip.estimatedArrivalAt)) ? new Date(trip.estimatedArrivalAt).toLocaleTimeString("en-IN", {
                        hour: "2-digit",
                        minute: "2-digit",
                        timeZone: "Asia/Kolkata",
                      }) : "—"}
                    </td>
                    <td data-label="Base fare">
                      {Number.isFinite(trip.baseFarePaise)
                        ? "₹" + (trip.baseFarePaise / 100).toLocaleString("en-IN")
                        : "—"}
                    </td>
                    <td data-label="Available seats">
                      <strong>
                        {Number.isFinite(trip.bookableCapacity) && Number.isFinite(trip.availableSeatsCount)
                          ? `${trip.availableSeatsCount} / ${trip.bookableCapacity} Seats`
                          : "—"}
                      </strong>
                    </td>
                    <td data-label="Status">
                      <span
                        className={`status-pill ${
                          trip.status === "Scheduled"
                            ? "active"
                            : trip.status === "Cancelled"
                              ? "inactive"
                              : "pending"
                        }`}
                      >
                        {trip.status === "Scheduled" && Date.parse(trip.departureAt) <= Date.now() ? "Departed" : trip.status === "Scheduled" && !trip.bookingOpen ? "Sales closed" : trip.status}
                      </span>
                    </td>
                    <td data-label="Actions">
                      <div className="car-trip-actions">
                        {trip.status === "Draft" && canWrite && (
                          <button
                            className="btn primary small"
                            onClick={() => handlePublish(trip._id)}
                            disabled={busy}
                          >
                            <Play size={12} /> Publish
                          </button>
                        )}
                        {trip.status === "Scheduled" && trip.bookingOpen && Date.parse(trip.departureAt) > Date.now() && canWrite && (
                          <button
                            className="btn secondary small"
                            onClick={() => handleCloseSales(trip._id)}
                            disabled={busy}
                          >
                            <Pause size={12} /> Close Sales
                          </button>
                        )}
                        {canWrite && trip.status === "Scheduled" && !trip.bookingOpen && new Date(trip.departureAt).getTime() > Date.now() && (
                          <button className="btn secondary" disabled={busy} onClick={() => void manageTrip(trip, false)}>Open Sales</button>
                        )}
                        {canWrite && ws.user.role === "operator_admin" && (trip.status === "Draft" || trip.status === "Cancelled") && (
                          <button className="btn danger" disabled={busy} onClick={() => void manageTrip(trip, true)}>Hard Delete</button>
                        )}
                        {trip.status !== "Cancelled" && canWrite && (
                          <button
                            className="btn danger small"
                            onClick={() => {
                              setSelectedTrip(trip);
                              setCancelReason("");
                              setCancelDialogOpen(true);
                            }}
                            disabled={busy}
                          >
                            <XCircle size={12} /> Cancel
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Panel>

      </>}
      {dialogOpen && (
        <Overlay
          title={fromTrip ? "Schedule from selected trip" : "Schedule Vehicle Trip"}
          onClose={() => { if (!busy) closeSchedule(); }}
          className="car-editor-dialog trip-schedule-page"
        >
          <form onSubmit={handleScheduleSubmit} className="car-editor-form">
            <div className="car-editor-body">
              {formError && (
                <div className="counter-alert error" role="alert">
                  <AlertTriangle size={16} />
                  <span>{formError}</span>
                </div>
              )}

              <section className="trip-form-section">
                <div className="trip-section-heading"><h3>Vehicle &amp; route</h3></div>
              <div className="car-editor-row">
                <label>
                  Trip Type
                  <select
                    value={formData.tripType}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        tripType: e.target.value as "ONE_WAY" | "ROUND_TRIP",
                      })
                    }
                  >
                    <option value="ONE_WAY">One Way Trip</option>
                    <option value="ROUND_TRIP">Round Trip</option>
                  </select>
                </label>

                {assignedVehicle ? <div>
                  <strong>Assigned seat layout</strong>
                  <p>{assignedVehicle.vehicleCategory || assignedVehicle.category} · {assignedVehicle.bookablePassengerCapacity} passenger seats</p>
                </div> : (ws.demo || cars.length === 0) && <label>
                  Car Category
                  <select
                    value={formData.vehicleCategory}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        vehicleCategory: e.target.value as "4-Passenger Sedan" | "7-Passenger MUV" | "Custom Car" | "Mini Bus" | "Bus",
                      })
                    }
                  >
                    <option value="4-Passenger Sedan">4-Passenger Sedan (4 Bookable Seats)</option>
                    <option value="7-Passenger MUV">7-Passenger MUV (7 Bookable Seats)</option>
                  </select>
                </label>}
              </div>

              <div className="car-editor-row">
                <label>
                  Assigned Vehicle Registration
                  {cars.length > 0 ? (
                    <select
                      required
                      value={selectedCarId}
                      onChange={(e) => {
                        const cid = e.target.value;
                        setSelectedCarId(cid);
                        const c = cars.find((car) => String(car._id) === cid);
                        if (c) {
                          const reg = c.registrationNumber || c.registration || "";
                          const cat =
                            c.vehicleCategory || c.category || "4-Passenger Sedan";
                          setFormData((f) => ({
                            ...f,
                            carRegistration: reg,
                            vehicleCategory: cat,
                          }));
                        }
                      }}
                    >
                      <option value="">Select registered vehicle…</option>
                      {cars.map((c) => {
                        const cRow = complianceMap[String(c._id)];
                        const lockHint = cRow && !cRow.availableForTrip ? ` [LOCKED: ${cRow.overallDocumentStatus}]` : "";
                        return (
                          <option key={c._id} value={c._id}>
                            {c.registrationNumber || c.registration} ({c.make}{" "}
                            {c.model || c.modelName}) —{" "}
                            {c.vehicleCategory || c.category}{lockHint}
                          </option>
                        );
                      })}
                    </select>
                  ) : (
                    <input
                      type="text"
                      required
                      placeholder="e.g. CG-04-MG-2001"
                      value={formData.carRegistration}
                      onChange={(e) =>
                        setFormData({ ...formData, carRegistration: e.target.value })
                      }
                    />
                  )}
                </label>
                <label>
                  Route (City Pair)
                  {routes.length > 0 ? (
                    <select
                      required
                      value={selectedRouteId}
                      onChange={(e) => {
                        const rid = e.target.value;
                        setSelectedRouteId(rid);
                        const r = routes.find((rt) => String(rt._id) === rid);
                        if (r) {
                          setFormData((f) => ({
                            ...f,
                            routeName: `${r.source} → ${r.destination}`,

                          }));
                          setFormError("");
                        }
                      }}
                    >
                      <option value="">Select Route…</option>
                      {routes.map((r) => (
                        <option key={r._id} value={r._id}>
                          {r.source} → {r.destination}{" "}
                          {r.distanceKm ? `(${r.distanceKm} km)` : ""}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      required
                      placeholder="e.g. Raipur → Bilaspur"
                      value={formData.routeName}
                      onChange={(e) =>
                        setFormData({ ...formData, routeName: e.target.value })
                      }
                    />
                  )}
                </label>
              </div>

              {assignedLayout?.length ? <section aria-label="Saved seat layout">
                <div className="scheduled-layout-preview" style={{ gridTemplateColumns: `repeat(${Math.max(...assignedLayout.map((seat) => seat.column)) + 1}, minmax(0, 1fr))` }}>
                  {assignedLayout.map((seat) => <span key={seat.number} className={seat.number === "D" ? "driver-position" : undefined}
                    style={{ gridRow: seat.row + 1, gridColumn: seat.column + 1 }}>
                    {seat.number === "D" ? "Driver" : seat.number}
                  </span>)}
                </div>
              </section> : assignedVehicle && ["Mini Bus", "Bus", "Custom Car"].includes(formData.vehicleCategory) &&
                <p role="status">Save a seat layout for this vehicle in Layouts before scheduling.</p>}

              </section>
              <section className="trip-form-section">
                <div className="trip-section-heading"><h3>Departure &amp; arrival</h3></div>
              <div className="car-editor-row">
                <label>
                  Departure Date
                  <input
                    type="date"
                    required
                    value={formData.departureDate}
                    onChange={(e) => setFormData({ ...formData, departureDate: e.target.value })}
                  />
                </label>
                <label>
                  Departure Time (IST)
                  <input
                    type="time"
                    required
                    value={formData.departureTime}
                    onChange={(e) => setFormData({ ...formData, departureTime: e.target.value })}
                  />
                </label>
              </div>

              <div className="car-editor-row">
                <label>
                  Estimated Arrival Date
                  <input
                    type="date"
                    required
                    value={formData.arrivalDate}
                    onChange={(e) => setFormData({ ...formData, arrivalDate: e.target.value })}
                  />
                </label>
                <label>
                  Arrival Time (IST)
                  <input
                    type="time"
                    required
                    value={formData.arrivalTime}
                    onChange={(e) => setFormData({ ...formData, arrivalTime: e.target.value })}
                  />
                </label>
              </div>

              </section>
              <RouteScheduleStops route={routes.find(r=>String(r._id)===selectedRouteId)} locations={routeLocations} cities={routeCities} arrival={formData.arrivalDate+"T"+formData.arrivalTime} departure={formData.departureDate+"T"+formData.departureTime} overrides={stopTimeOverrides} onChange={setStopTimeOverrides} />
              <section className="trip-form-section">
                <div className="trip-section-heading"><h3>Schedule &amp; fare</h3></div>
              <div className="car-editor-row">
                <label>
                  Repeat schedule
                  <select value={repeat} disabled={busy} onChange={(e) => setRepeat(e.target.value as typeof repeat)}>
                    <option value="once">Single date</option>
                    <option value="alternate">Alternate days</option>
                    <option value="selected">Selected weekdays</option>
                    <option value="daily">Every day</option>
                    <option value="weekdays">Monday to Friday</option>
                    <option value="weekends">Saturday and Sunday</option>
                  </select>
                </label>
                {repeat === "selected" && <fieldset>
                  <legend>Running days</legend>
                  {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((name, day) => (
                    <label key={name}><input type="checkbox" disabled={busy} checked={weekdays.includes(day)}
                      onChange={(event) => setWeekdays((current) => event.target.checked ? [...current, day] : current.filter((value) => value !== day))} /> {name}</label>
                  ))}
                </fieldset>}
                {repeat !== "once" && (
                  <label>
                    Repeat through
                    <input type="date" required min={formData.departureDate} value={repeatEnd} disabled={busy} onChange={(e) => setRepeatEnd(e.target.value)} />
                  </label>
                )}
              </div>
              {repeat !== "once" && <p className="car-editor-intro">Departure Date is the first day of the range. We schedule up to 31 days using the same times and fare. Each departure has its own seats and bookings.</p>}
              <label>
                Base Fare per Seat (in Rupees ₹)
                <input
                  type="number"
                  min="50"
                  max="50000"
                  required
                  value={formData.baseFareRupees}
                  onChange={(e) => setFormData({ ...formData, baseFareRupees: Number(e.target.value) })}
                />
              </label>

              <div className="car-editor-capacity">
                <ShieldCheck size={18} />
                <div>
                  <strong>Bus-Style Individual Seat Booking Rules:</strong>{" "}
                  Front passenger seat carries 10% premium. Middle seats enjoy 10% discount. Driver seat (D) is strictly non-bookable and never sold.
                </div>
              </div>
              {repeat !== "once" && validRange && (
                <div aria-live="polite">
                  <strong>{departureDays.length} planned departures</strong>
                  <p>{departureDays.map((day) => new Date(day).toISOString().slice(0, 10)).join(", ")}</p>
                </div>
              )}
              </section>
              {canManageAmenities && <TripAmenitiesFields value={amenities} onChange={setAmenities} disabled={busy} />}
            </div>
              {vehicleSchedulingBlocked && selectedCompliance && (
                <div className="counter-alert error" role="alert" style={{ display: "grid", gap: 6 }}>
                  <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                    <AlertTriangle size={16} />
                    <strong>
                      Trip Scheduling Locked — {selectedCompliance.overallDocumentStatus}
                    </strong>
                  </div>
                  <div style={{ fontSize: 12.5 }}>
                    {(selectedCompliance.blockingReasons || []).join(" · ") ||
                      "All mandatory owner documents must be approved and safety checks cleared before scheduling."}
                  </div>
                  <div>
                    <button
                      type="button"
                      className="btn secondary"
                      onClick={() =>
                        setDocDrawerVehicle({
                          id: String(selectedCarId),
                          registration: selectedCompliance.registration || formData.carRegistration,
                        })
                      }
                    >
                      View Document Status & Request Approval
                    </button>
                  </div>
                </div>
              )}
              <div className="car-editor-footer">
              <button type="button" className="btn secondary" disabled={busy} onClick={closeSchedule}>
                Cancel
              </button>
              <button
                type="submit"
                className="btn primary"
                disabled={busy || vehicleSchedulingBlocked}
              >
                {busy ? "Scheduling…" : "Schedule Trip"}
              </button>
            </div>
          </form>
        </Overlay>
      )}

      {cancelDialogOpen && selectedTrip && (
        <Overlay
          title={`Cancel Trip ${selectedTrip.tripNumber}`}
          onClose={() => setCancelDialogOpen(false)}
          className="car-editor-dialog"
        >
          <div className="car-editor-form">
            <div className="car-editor-body">
              <p className="car-editor-intro">
                Are you sure you want to cancel car trip <strong>{selectedTrip.tripNumber}</strong> on route{" "}
                <strong>{selectedTrip.routeName}</strong>?
              </p>
              <label>
                Cancellation Reason (Required for audit log)
                <textarea
                  required
                  rows={3}
                  placeholder="e.g. Unforeseen vehicle maintenance, road blockage"
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                />
              </label>
            </div>
            <div className="car-editor-footer">
              <button className="btn secondary" onClick={() => setCancelDialogOpen(false)}>
                Go Back
              </button>
              <button className="btn danger" onClick={handleCancel} disabled={busy || !cancelReason.trim()}>
                {busy ? "Cancelling…" : "Confirm Trip Cancellation"}
              </button>
            </div>
          </div>
        </Overlay>
      )}
      {docDrawerVehicle && (
        <VehicleDocumentStatusDrawer
          vehicleId={docDrawerVehicle.id}
          registration={docDrawerVehicle.registration}
          canWrite={ws.user.permissions.includes("fleet:write")}
          onClose={() => setDocDrawerVehicle(null)}
          onChanged={() => void loadFleetAndRoutes()}
        />
      )}
    </div>
  );
}
