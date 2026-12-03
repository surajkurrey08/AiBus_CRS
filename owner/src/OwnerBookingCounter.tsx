import { useEffect, useMemo, useRef, useState } from "react";
import { backgroundRefresh } from "../../frontend/src/utils/background-refresh";
import {
  ArrowLeftRight,
  CalendarDays,
  CarFront,
  CheckCircle2,
  Clock,
  MapPin,
  Printer,
  RefreshCw,
  Search,
  Ticket,
  X,
} from "lucide-react";
import { CarBlueprint } from "./CarBlueprint";
import { MiniBusCabin } from "./MiniBusCabin";
import {
  ownerCounterApi,
  type OwnerCounterTrip,
  type OwnerHold,
  type OwnerQuote,
  type OwnerSeat,
  type OwnerTripBooking,
} from "./api";

const todayFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Kolkata",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const timeFormat = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  hour: "2-digit",
  minute: "2-digit",
  hour12: true,
});

function money(rupees: number) {
  return `₹${rupees.toLocaleString("en-IN", {
    minimumFractionDigits: rupees % 1 ? 2 : 0,
    maximumFractionDigits: 2,
  })}`;
}

function shortRef(value?: string) {
  if (!value) return "—";
  return value.length > 14 ? `${value.slice(0, 3)}…${value.slice(-6)}` : value;
}

function makeKey() {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `owner-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

function resolveMatchedSegmentKey(value: OwnerCounterTrip | null) {
  const autoSeg = value?.matchedSegment
    ? value.segmentFares?.find(
        (seg) =>
          seg.fromCity.trim().toLowerCase() ===
            value.matchedSegment!.fromCity.trim().toLowerCase() &&
          seg.toCity.trim().toLowerCase() ===
            value.matchedSegment!.toCity.trim().toLowerCase(),
      )
    : undefined;
  return autoSeg ? `${autoSeg.fromCity}->${autoSeg.toCity}` : "";
}

interface PassengerDraft {
  seat: string;
  name: string;
  phone: string;
  boarding: string;
  dropping: string;
  age: string;
  gender: "female" | "male" | "other" | "unspecified";
}

function OwnerCityInput({
  label,
  ariaLabel,
  placeholder,
  value,
  onChange,
  onSelectCity,
  cities,
  preferredCities = [],
  disabled,
  inputRef,
}: {
  label: string;
  ariaLabel: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
  onSelectCity?: () => void;
  cities: string[];
  preferredCities?: string[];
  disabled?: boolean;
  inputRef?: React.RefObject<HTMLInputElement | null>;
}) {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);

  const suggestions = useMemo(() => {
    const query = value.trim().toLowerCase();
    const preferredSet = new Set(preferredCities.map((c) => c.trim().toLowerCase()));
    const merged: { city: string; preferred: boolean }[] = [];
    const seen = new Set<string>();
    for (const raw of [...preferredCities, ...cities]) {
      const city = raw.trim();
      const key = city.toLowerCase();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      merged.push({ city, preferred: preferredSet.has(key) });
    }
    const filtered = query
      ? merged.filter((item) => item.city.toLowerCase().includes(query))
      : merged;
    filtered.sort((a, b) => {
      if (a.preferred !== b.preferred) return a.preferred ? -1 : 1;
      if (query) {
        const aStarts = a.city.toLowerCase().startsWith(query);
        const bStarts = b.city.toLowerCase().startsWith(query);
        if (aStarts !== bStarts) return aStarts ? -1 : 1;
      }
      return a.city.localeCompare(b.city);
    });
    return filtered.slice(0, 10);
  }, [cities, preferredCities, value]);

  const showMenu = open && !disabled && suggestions.length > 0;
  const clamped = suggestions.length
    ? Math.min(Math.max(activeIndex, 0), suggestions.length - 1)
    : -1;

  function pick(city: string) {
    onChange(city);
    setOpen(false);
    setActiveIndex(0);
    onSelectCity?.();
  }

  return (
    <label className="owner-counter-city-field">
      <span>{label}</span>
      <div className="owner-counter-input">
        <MapPin size={15} aria-hidden="true" />
        <input
          ref={inputRef}
          aria-label={ariaLabel}
          autoComplete="off"
          value={value}
          placeholder={placeholder}
          disabled={disabled}
          onChange={(e) => {
            onChange(e.target.value);
            setOpen(true);
            setActiveIndex(0);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onKeyDown={(e) => {
            if (!suggestions.length) return;
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setOpen(true);
              setActiveIndex((p) => (p + 1) % suggestions.length);
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setOpen(true);
              setActiveIndex((p) => (p <= 0 ? suggestions.length - 1 : p - 1));
            } else if (e.key === "Enter" && showMenu && clamped >= 0) {
              const candidate = suggestions[clamped]?.city;
              if (candidate && candidate.toLowerCase() !== value.trim().toLowerCase()) {
                e.preventDefault();
                pick(candidate);
              }
            } else if (e.key === "Escape") {
              setOpen(false);
            }
          }}
        />
        {value && !disabled && (
          <button
            type="button"
            className="owner-clear-btn"
            aria-label={`Clear ${label}`}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              onChange("");
              setOpen(true);
              inputRef?.current?.focus();
            }}
          >
            <X size={13} />
          </button>
        )}
      </div>
      {showMenu && (
        <ul className="owner-city-suggest" role="listbox" aria-label={`${label} suggestions`}>
          {suggestions.map((item, index) => (
            <li
              key={item.city}
              role="option"
              aria-selected={index === clamped}
              className={index === clamped ? "is-active" : undefined}
              onMouseDown={(e) => {
                e.preventDefault();
                pick(item.city);
              }}
            >
              <span>{item.city}</span>
              {item.preferred && <small>Route stop</small>}
            </li>
          ))}
        </ul>
      )}
    </label>
  );
}

export function OwnerBookingCounter({ onBooked }: { onBooked?: () => void }) {
  const [citiesCatalog, setCitiesCatalog] = useState<{
    cities: string[];
    destinationsByOrigin: Record<string, string[]>;
  }>({ cities: [], destinationsByOrigin: {} });
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [journeyDate, setJourneyDate] = useState(() => todayFormat.format(new Date()));
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState("");
  const [trips, setTrips] = useState<OwnerCounterTrip[]>([]);
  const [hasSearched, setHasSearched] = useState(false);
  const [selectedTrip, setSelectedTrip] = useState<OwnerCounterTrip | null>(null);
  const [selectedSegmentKey, setSelectedSegmentKey] = useState("");
  const [seats, setSeats] = useState<OwnerSeat[]>([]);
  const [seatsLoading, setSeatsLoading] = useState(false);
  const [selectedSeats, setSelectedSeats] = useState<string[]>([]);
  const [quote, setQuote] = useState<OwnerQuote | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [hold, setHold] = useState<OwnerHold | null>(null);
  const [passengers, setPassengers] = useState<Record<string, PassengerDraft>>({});
  const [contactPhone, setContactPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const [confirmed, setConfirmed] = useState<{
    bookingId: string;
    pnr?: string;
    reference: string;
    totalPaise: number;
    route: string;
    registration: string;
    departureAt: string;
    passengers: { seat: string; name: string; boarding?: string; dropping?: string }[];
  } | null>(null);
  const [notice, setNotice] = useState("");
  const [tripBookings, setTripBookings] = useState<OwnerTripBooking[]>([]);
  const [tripBookingsError, setTripBookingsError] = useState("");
  const [confirmCancelId, setConfirmCancelId] = useState<string | null>(null);

  const fromInputRef = useRef<HTMLInputElement | null>(null);
  const toInputRef = useRef<HTMLInputElement | null>(null);
  const idempotencyKeyRef = useRef("");

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!ownerCounterApi.cities) return;
    const controller = new AbortController();
    void ownerCounterApi
      .cities(controller.signal)
      .then((res) => {
        if (!controller.signal.aborted && res?.data) setCitiesCatalog(res.data);
      })
      .catch(() => {});
    return () => controller.abort();
  }, []);

  const holdSeconds = hold
    ? Math.max(0, Math.ceil((Date.parse(hold.expiresAt) - now) / 1000))
    : 0;

  useEffect(() => {
    if (hold && holdSeconds === 0) {
      setHold(null);
      setQuote(null);
      setSelectedSeats([]);
      setError("Seat hold expired. Select seats again to book.");
      if (selectedTrip) void loadSeats(selectedTrip.id);
    }
  }, [hold, holdSeconds]);

  const activeSegment = selectedSegmentKey
    ? selectedTrip?.segmentFares?.find(
        (seg) => `${seg.fromCity}->${seg.toCity}` === selectedSegmentKey,
      )
    : undefined;

  const displayedSeats = useMemo(
    () =>
      activeSegment
        ? seats.map((s) =>
            s.isDriver || s.number === "D" || s.category === "driver"
              ? s
              : {
                  ...s,
                  farePaise: activeSegment.seatFares?.[s.number] ?? activeSegment.farePaise,
                },
          )
        : seats,
    [seats, activeSegment],
  );

  async function runSearch(nextFrom = from, nextTo = to, nextDate = journeyDate) {
    if (hold || busy) return;
    setSearching(true);
    setSearchError("");
    setError("");
    setConfirmed(null);
    setHasSearched(true);
    try {
      const res = await ownerCounterApi.trips({
        from: nextFrom.trim(),
        to: nextTo.trim(),
        journeyDate: nextDate,
      });
      setTrips(res.data);
      if (res.data.length) {
        const keep = selectedTrip
          ? res.data.find((t) => t.id === selectedTrip.id)
          : undefined;
        const pick = keep || res.data[0];
        selectTrip(pick);
      } else {
        selectTrip(null);
      }
    } catch (e) {
      setSearchError((e as Error).message);
      setTrips([]);
      selectTrip(null);
    } finally {
      setSearching(false);
    }
  }

  function selectTrip(trip: OwnerCounterTrip | null) {
    if (hold || busy) return;
    setSelectedTrip(trip);
    setSelectedSegmentKey(resolveMatchedSegmentKey(trip));
    setSelectedSeats([]);
    setQuote(null);
    setError("");
    setConfirmed(null);
    if (trip) {
      void loadSeats(trip.id);
    } else {
      setSeats([]);
      setTripBookings([]);
      setTripBookingsError("");
      setConfirmCancelId(null);
    }
  }

  async function loadSeats(tripId: string) {
    setSeatsLoading(true);
    try {
      const [res, bookingsRes] = await Promise.all([
        ownerCounterApi.seats(tripId),
        ownerCounterApi.tripBookings
          ? ownerCounterApi.tripBookings(tripId).then(
              (r) => ({ data: r.data, err: "" }),
              (err: Error) => ({ data: { bookings: [] as OwnerTripBooking[] }, err: err.message }),
            )
          : Promise.resolve({ data: { bookings: [] as OwnerTripBooking[] }, err: "" }),
      ]);
      setSeats(res.data.seats);
      setTripBookings(bookingsRes.data.bookings || []);
      setTripBookingsError(bookingsRes.err);
    } catch (e) {
      setError((e as Error).message);
      setSeats([]);
      setTripBookings([]);
    } finally {
      setSeatsLoading(false);
    }
  }

  const activeTripId = selectedTrip?.id;
  useEffect(() => {
    if (!activeTripId) return;
    const controller = new AbortController();
    backgroundRefresh(controller.signal, async () => {
      const [{ data }, bookingsRes] = await Promise.all([
        ownerCounterApi.seats(activeTripId, controller.signal),
        ownerCounterApi.tripBookings
          ? ownerCounterApi
              .tripBookings(activeTripId, controller.signal)
              .then(
                (r) => ({ data: r.data, err: "" }),
                (err: Error) => ({ data: { bookings: [] as OwnerTripBooking[] }, err: err.message }),
              )
          : Promise.resolve({ data: { bookings: [] as OwnerTripBooking[] }, err: "" }),
      ]);
      if (controller.signal.aborted) return;
      setSeats(data.seats);
      setTripBookings(bookingsRes.data.bookings || []);
      setTripBookingsError(bookingsRes.err);
      const available = data.seats.filter((seat) =>
        seat.state === "available" && !seat.isDriver && seat.isBookable !== false,
      ).length;
      setTrips((current) => current.map((trip) =>
        trip.id === activeTripId ? { ...trip, availableSeats: available } : trip,
      ));
    }, 2000);
    return () => controller.abort();
  }, [activeTripId, hold?.holdId, busy]);

  // Load initial departures for today on mount cleanly
  useEffect(() => {
    void runSearch("", "", todayFormat.format(new Date()));
  }, []);

  // Re-fetch quote whenever selected seats, segment, or hold changes
  const selectionKey = [...selectedSeats].sort().join("|");
  useEffect(() => {
    if (!selectedTrip || !selectedSeats.length) {
      setQuote(null);
      return;
    }
    const controller = new AbortController();
    setQuoting(true);
    const timer = setTimeout(async () => {
      try {
        const res = await ownerCounterApi.quote(
          selectedTrip.id,
          {
            seats: selectedSeats,
            ...(hold ? { holdId: hold.holdId } : {}),
            ...(activeSegment
              ? { fromCity: activeSegment.fromCity, toCity: activeSegment.toCity }
              : {}),
          },
          controller.signal,
        );
        if (!controller.signal.aborted) setQuote(res.data);
      } catch (e) {
        if (!controller.signal.aborted) setError((e as Error).message);
      } finally {
        if (!controller.signal.aborted) setQuoting(false);
      }
    }, 150);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [selectedTrip?.id, selectionKey, hold?.holdId, selectedSegmentKey]);

  function toggleSeat(seatNumber: string) {
    if (hold || busy) return;
    setError("");
    setSelectedSeats((prev) =>
      prev.includes(seatNumber)
        ? prev.filter((n) => n !== seatNumber)
        : prev.length >= 6
          ? prev
          : [...prev, seatNumber],
    );
  }

  async function acquireHold() {
    if (!selectedTrip || !selectedSeats.length || busy) return;
    setBusy(true);
    setError("");
    try {
      const res = await ownerCounterApi.hold(
        selectedTrip.id,
        selectedSeats,
        activeSegment
          ? { fromCity: activeSegment.fromCity, toCity: activeSegment.toCity }
          : undefined,
      );
      setHold(res.data);
      idempotencyKeyRef.current = makeKey();
      const defaultBoarding = selectedTrip.boarding?.[0]?.name || "";
      const defaultDropping = selectedTrip.dropping?.[0]?.name || "";
      const nextPassengers: Record<string, PassengerDraft> = {};
      for (const seat of selectedSeats) {
        nextPassengers[seat] = passengers[seat] || {
          seat,
          name: "",
          phone: "",
          boarding: defaultBoarding,
          dropping: defaultDropping,
          age: "",
          gender: "unspecified",
        };
      }
      setPassengers(nextPassengers);
    } catch (e) {
      setError((e as Error).message);
      await loadSeats(selectedTrip.id);
    } finally {
      setBusy(false);
    }
  }

  async function releaseCurrentHold() {
    if (!selectedTrip || !hold || busy) return;
    setBusy(true);
    setError("");
    try {
      await ownerCounterApi.releaseHold(selectedTrip.id, hold.holdId);
      setHold(null);
      idempotencyKeyRef.current = "";
      await loadSeats(selectedTrip.id);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function confirmBookingSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedTrip || !hold || busy) return;
    if (contactPhone && !/^[0-9]{10}$/.test(contactPhone.trim())) {
      setError("Enter a valid 10-digit contact mobile number.");
      return;
    }
    if (
      quote?.pricing.requirements.mobile &&
      !contactPhone.trim() &&
      !selectedSeats.some((s) => /^[0-9]{10}$/.test(passengers[s]?.phone.trim() || ""))
    ) {
      setError("Enter a 10-digit contact mobile number.");
      return;
    }
    for (const seat of selectedSeats) {
      const p = passengers[seat];
      if (!p?.name?.trim()) {
        setError(`Enter full passenger name for seat ${seat}.`);
        return;
      }
      if (p.phone && !/^[0-9]{10}$/.test(p.phone.trim())) {
        setError(`Enter a valid 10-digit mobile number for seat ${seat}.`);
        return;
      }
    }

    setBusy(true);
    setError("");
    try {
      const payloadPassengers = selectedSeats.map((seat) => {
        const p = passengers[seat];
        return {
          seat,
          name: p.name.trim(),
          ...(p.phone.trim() || contactPhone.trim()
            ? { phone: p.phone.trim() || contactPhone.trim() }
            : {}),
          ...(p.boarding.trim() ? { boarding: p.boarding.trim() } : {}),
          ...(p.dropping.trim() ? { dropping: p.dropping.trim() } : {}),
          ...(p.age ? { age: Number(p.age) } : {}),
          ...(p.gender && p.gender !== "unspecified" ? { gender: p.gender } : {}),
        };
      });
      const bookingRes = await ownerCounterApi.createBooking(
        {
          tripId: selectedTrip.id,
          holdId: hold.holdId,
          ...(quote?.quoteId ? { quoteId: quote.quoteId } : {}),
          ...(activeSegment
            ? { fromCity: activeSegment.fromCity, toCity: activeSegment.toCity }
            : {}),
          passengers: payloadPassengers,
          ...(contactPhone.trim() ? { contact: { phone: contactPhone.trim() } } : {}),
        },
        idempotencyKeyRef.current || makeKey(),
      );
      const confirmedRes = await ownerCounterApi.confirmDirect(bookingRes.data._id);
      setNotice("");
      setConfirmed({
        bookingId: bookingRes.data._id,
        pnr: confirmedRes.data.pnr,
        reference: confirmedRes.data.reference || bookingRes.data.reference,
        totalPaise: bookingRes.data.totalPaise ?? quote?.pricing.totalPaise ?? 0,
        route: activeSegment
          ? `${activeSegment.fromCity} → ${activeSegment.toCity}`
          : selectedTrip.route,
        registration: selectedTrip.registration,
        departureAt: selectedTrip.departureAt,
        passengers: payloadPassengers.map((p) => ({
          seat: p.seat,
          name: p.name,
          boarding: p.boarding,
          dropping: p.dropping,
        })),
      });
      setHold(null);
      setQuote(null);
      setSelectedSeats([]);
      setPassengers({});
      setContactPhone("");
      idempotencyKeyRef.current = "";
      await loadSeats(selectedTrip.id);
      onBooked?.();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function cancelConfirmedTicket() {
    if (!confirmed || busy) return;
    setBusy(true);
    setError("");
    try {
      await ownerCounterApi.cancelBooking(
        confirmed.bookingId,
        "Cancelled by vehicle owner",
      );
      const label = confirmed.pnr || confirmed.reference;
      setConfirmed(null);
      setNotice(`Ticket ${label} cancelled and seats released for rebooking.`);
      if (selectedTrip) await loadSeats(selectedTrip.id);
      onBooked?.();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function cancelTripBooking(booking: OwnerTripBooking) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await ownerCounterApi.cancelBooking(
        booking.id,
        "Cancelled by vehicle owner",
      );
      setConfirmCancelId(null);
      if (confirmed?.bookingId === booking.id) setConfirmed(null);
      setNotice(
        `Ticket ${booking.pnr || booking.reference} (${booking.passengers.map((p) => p.seat).join(", ")}) cancelled and seats released for rebooking.`,
      );
      if (selectedTrip) await loadSeats(selectedTrip.id);
      onBooked?.();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const cabinType = selectedTrip?.busType.trim().toLowerCase().replace(/[_-]+/g, " ") || "";
  const miniBusType = cabinType === "mini bus" || cabinType === "minibus";
  const carType = cabinType === "car" || cabinType === "custom car" || /sedan|muv|suv/.test(cabinType);

  const isMiniBus = useMemo(
    () =>
      !!selectedTrip &&
      displayedSeats.length > 0 &&
      !displayedSeats.some((s) => s.deck === "upper") &&
      miniBusType,
    [selectedTrip, displayedSeats, miniBusType],
  );

  const isCarLayout = useMemo(
    () =>
      cabinType !== "bus" &&
      !displayedSeats.some((s) => s.deck === "upper") &&
      !isMiniBus &&
      (carType || (!displayedSeats.some((s) => s.number.startsWith("CS-")) && displayedSeats.some(
        (s) =>
          s.number === "FP" ||
          s.number === "D" ||
          s.isDriver ||
          s.category === "driver" ||
          s.category === "front_passenger" ||
          ["2L", "2M", "2R", "3L", "3M", "3R"].includes(s.number),
      ))),
    [displayedSeats, isMiniBus, cabinType, carType],
  );

  const hasCustomCarSeats =
    isCarLayout && displayedSeats.some((s) => s.number.startsWith("CS-"));

  const minCarRow = useMemo(
    () =>
      displayedSeats.length
        ? Math.min(...displayedSeats.map((s) => s.row ?? 0))
        : 0,
    [displayedSeats],
  );

  const carGridRows = useMemo(
    () =>
      displayedSeats.length
        ? Math.max(2, ...displayedSeats.map((s) => (s.row ?? 0) - minCarRow + 1))
        : 2,
    [displayedSeats, minCarRow],
  );

  const carGridColumns = useMemo(
    () => Math.max(3, ...displayedSeats.map((s) => (s.column ?? 0) + 1)),
    [displayedSeats],
  );

  const isMuv = useMemo(
    () =>
      carGridRows >= 3 ||
      displayedSeats.some((s) => s.row === 3 || s.number.startsWith("3")) ||
      displayedSeats.filter((s) => !s.isDriver && s.number !== "D").length >= 6,
    [displayedSeats, carGridRows],
  );

  const hasCabin = isCarLayout || isMiniBus;

  const carRows = useMemo(() => {
    if (hasCustomCarSeats) return [];
    const grouped = new Map<number, OwnerSeat[]>();
    for (const seat of displayedSeats) {
      const r =
        typeof seat.row === "number"
          ? seat.row
          : seat.number.startsWith("3")
            ? 3
            : seat.number.startsWith("2")
              ? 2
              : 1;
      const list = grouped.get(r) || [];
      list.push(seat);
      grouped.set(r, list);
    }
    return [...grouped.entries()]
      .sort(([a], [b]) => a - b)
      .map(([rowNum, rowSeats]) => [
        rowNum,
        [...rowSeats].sort((a, b) => a.column - b.column),
      ] as const);
  }, [displayedSeats, hasCustomCarSeats]);

  const maxBusColumns = useMemo(
    () => Math.max(1, ...displayedSeats.map((s) => s.column + 1)),
    [displayedSeats],
  );

  const bookableSeats = useMemo(
    () =>
      displayedSeats.filter(
        (s) => s.number !== "D" && !s.isDriver && s.category !== "driver",
      ),
    [displayedSeats],
  );

  const inventoryCounts = useMemo(() => {
    if (hasCabin) {
      return [
        ["Bookable", bookableSeats.length],
        ["Available", bookableSeats.filter((s) => s.state === "available").length],
        ["Booked", bookableSeats.filter((s) => s.state === "booked").length],
        ["Held", bookableSeats.filter((s) => s.state === "held").length],
        ["Blocked", bookableSeats.filter((s) => s.state === "blocked").length],
        [
          "Driver",
          displayedSeats.some(
            (s) => s.number === "D" || s.isDriver || s.category === "driver",
          )
            ? 1
            : 0,
        ],
      ] as const;
    }
    return [
      ["Total", displayedSeats.length],
      ["Available", displayedSeats.filter((s) => s.state === "available").length],
      ["Booked", displayedSeats.filter((s) => s.state === "booked").length],
      ["Held", displayedSeats.filter((s) => s.state === "held").length],
      ["Blocked", displayedSeats.filter((s) => s.state === "blocked").length],
      ["Quota", displayedSeats.filter((s) => s.state === "quota").length],
    ] as const;
  }, [hasCabin, bookableSeats, displayedSeats]);

  function renderCabinSeat(seat: OwnerSeat) {
    const isDriverSeat =
      seat.number === "D" || seat.isDriver || seat.category === "driver";
    const picked = selectedSeats.includes(seat.number);
    const state = picked ? "selected" : seat.state;
    const ariaLabel = `${seat.number}, ${seat.state}, ${seat.farePaise / 100} rupees`;

    if (isDriverSeat) {
      return (
        <button
          type="button"
          key={seat.number}
          className="owner-cabin-seat is-driver"
          disabled
          aria-label={ariaLabel}
          title="Driver Cockpit — Locked"
        >
          <span className="owner-seat-headrest" />
          <div className="owner-driver-title">
            <span aria-hidden="true">🛞</span>
            <span>D</span>
          </div>
          <span className="owner-driver-sub">LOCKED</span>
        </button>
      );
    }

    const isFront = seat.number === "FP" || seat.category === "front_passenger";
    const isMiddle = seat.number.endsWith("M") || seat.category === "middle";
    const isWindow =
      seat.number.endsWith("L") ||
      seat.number.endsWith("R") ||
      seat.category === "window";
    const bookedChannelClass =
      seat.state === "booked"
        ? seat.bookedByChannel === "owner" ? "is-booked-owner" : seat.bookedByChannel === "operator"
          ? "is-booked-operator"
          : seat.bookedByChannel === "agent"
            ? "is-booked-agent"
            : seat.bookedByChannel === "customer" ||
                seat.bookedByChannel === "external"
              ? "is-booked-api"
              : ""
        : "";
    const badgeText =
      seat.state === "booked"
        ? seat.bookedByChannel === "owner" ? "Owner" : seat.bookedByChannel === "operator"
          ? "Counter"
          : seat.bookedByChannel === "agent"
            ? "Agent"
            : seat.bookedByChannel === "customer" ||
                seat.bookedByChannel === "external"
              ? "API"
              : "Booked"
        : isFront
          ? "+10%"
          : isMiddle
            ? "-10%"
            : isWindow
              ? "Win"
              : seat.quotaLabel || "";
    const unavailable = !seat.isBookable || seat.state !== "available";

    return (
      <button
        type="button"
        key={seat.number}
        className={`owner-cabin-seat is-${state} ${bookedChannelClass}`}
        title={seat.bookedByName}
        disabled={unavailable || !!hold || busy}
        aria-pressed={picked}
        aria-label={ariaLabel}
        onClick={() => toggleSeat(seat.number)}
      >
        <span className="owner-seat-headrest" />
        <div className="owner-cabin-seat-top">
          <strong className="owner-cabin-seat-code">{seat.number}</strong>
          {badgeText && <span className="owner-cabin-seat-pill">{badgeText}</span>}
        </div>
        <small className="owner-cabin-seat-price">{money(seat.farePaise / 100)}</small>
      </button>
    );
  }

  const selectedSeatObjects = displayedSeats.filter((s) =>
    selectedSeats.includes(s.number),
  );
  const previewBasePaise = selectedSeatObjects.reduce(
    (sum, seat) => sum + seat.farePaise,
    0,
  );

  return (
    <section className="owner-counter" aria-label="Owner Booking Counter">
      <form
        className="owner-counter-search"
        onSubmit={(e) => {
          e.preventDefault();
          void runSearch(from, to, journeyDate);
        }}
      >
        <OwnerCityInput
          label="From"
          ariaLabel="Counter from"
          placeholder="Origin city"
          value={from}
          onChange={setFrom}
          onSelectCity={() => toInputRef.current?.focus()}
          cities={citiesCatalog.cities}
          disabled={!!hold || busy}
          inputRef={fromInputRef}
        />
        <button
          type="button"
          className="btn secondary owner-swap-btn"
          aria-label="Swap origin and destination"
          disabled={!!hold || busy}
          onClick={() => {
            setFrom(to);
            setTo(from);
          }}
        >
          <ArrowLeftRight size={17} />
        </button>
        <OwnerCityInput
          label="To"
          ariaLabel="Counter to"
          placeholder="Destination city"
          value={to}
          onChange={setTo}
          cities={citiesCatalog.cities}
          preferredCities={
            from.trim()
              ? citiesCatalog.destinationsByOrigin[from.trim().toLowerCase()] || []
              : []
          }
          disabled={!!hold || busy}
          inputRef={toInputRef}
        />
        <label className="owner-counter-date-field">
          <span>Journey date</span>
          <input
            aria-label="Counter journey date"
            type="date"
            value={journeyDate}
            onChange={(e) => setJourneyDate(e.target.value)}
            disabled={!!hold || busy}
          />
        </label>
        <button className="btn primary" disabled={searching || !!hold || busy}>
          <Search size={16} aria-hidden="true" />
          {searching ? "Searching…" : "Search trips"}
        </button>
      </form>

      {searchError && <p className="owner-counter-alert" role="alert">{searchError}</p>}
      {error && <p className="owner-counter-alert" role="alert">{error}</p>}
      {notice && <p className="owner-counter-notice" role="status">{notice}</p>}

      {confirmed && (
        <div className="owner-ticket-card" role="status">
          <div className="owner-ticket-head">
            <div>
              <span className="owner-ticket-badge">
                <CheckCircle2 size={15} aria-hidden="true" /> Confirmed Booking
              </span>
              <h3>PNR: {confirmed.pnr}</h3>
              <p>
                {confirmed.route} · {confirmed.registration} ·{" "}
                {timeFormat.format(new Date(confirmed.departureAt))} IST
              </p>
            </div>
            <div className="owner-ticket-actions">
              <button
                type="button"
                className="btn secondary"
                onClick={() => window.print()}
              >
                <Printer size={15} /> Print receipt
              </button>
              <button
                type="button"
                className="btn secondary owner-cancel-btn"
                disabled={busy}
                onClick={() => void cancelConfirmedTicket()}
              >
                Cancel ticket
              </button>
              <button
                type="button"
                className="btn primary"
                onClick={() => setConfirmed(null)}
              >
                <Ticket size={15} /> Book another ticket
              </button>
            </div>
          </div>
          <div className="owner-ticket-meta">
            <span>Reference: {confirmed.reference}</span>
            <strong>Total Paid: {money(confirmed.totalPaise / 100)}</strong>
          </div>
          <ul className="owner-ticket-pax">
            {confirmed.passengers.map((p) => (
              <li key={p.seat}>
                <strong>Seat {p.seat}</strong> — {p.name}
                {p.boarding || p.dropping
                  ? ` (${[p.boarding, p.dropping].filter(Boolean).join(" → ")})`
                  : ""}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="owner-counter-grid">
        <div className="owner-counter-panel owner-seat-panel">
          <div className="owner-counter-panel-head">
            <h3>
              <CarFront size={16} aria-hidden="true" />{" "}
              {selectedTrip
                ? `Vehicle : ${selectedTrip.registration || selectedTrip.busName} (${selectedTrip.busType})`
                : "Assigned Vehicle Seat Map"}
            </h3>
            {selectedTrip && (
              <button
                type="button"
                className="btn secondary owner-mini-btn"
                disabled={seatsLoading || busy}
                onClick={() => void loadSeats(selectedTrip.id)}
              >
                <RefreshCw size={13} /> Refresh
              </button>
            )}
          </div>

          {!selectedTrip ? (
            <div className="vehicle-owner-empty">
              <CalendarDays size={22} aria-hidden="true" />
              <strong>
                {hasSearched && !searching
                  ? "No scheduled trips found for your vehicles"
                  : "Select a trip to view seats"}
              </strong>
              <p>
                Search trips for your assigned vehicles above to select seats and create a booking.
              </p>
            </div>
          ) : (
            <>
              <div className={`owner-seat-legend ${hasCabin ? "is-cabin" : ""}`}>
                {hasCabin ? (
                  <>
                    <span><i className="is-available" /> Available</span>
                    <span><i className="is-selected" /> Selected</span>
                    <span><i className="is-booked-operator" /> Booked (Operator)</span>
                    <span><i className="is-booked-agent" /> Booked (Agent)</span>
                    <span><i className="is-booked-owner" /> Booked (Owner)</span>
                    <span><i className="is-booked-api" /> Booked (API / App)</span>
                    <span><i className="is-held" /> Held</span>
                    <span><i className="is-blocked" /> Blocked</span>
                    <span><i className="is-driver" /> Driver (Cockpit)</span>
                  </>
                ) : (
                  <>
                    <span><i className="is-available" /> Available</span>
                    <span><i className="is-selected" /> Selected</span>
                    <span><i className="is-booked" /> Booked</span>
                    <span><i className="is-booked-operator" /> Booked (Operator)</span>
                    <span><i className="is-booked-agent" /> Booked (Agent)</span>
                    <span><i className="is-booked-owner" /> Booked (Owner)</span>
                    <span><i className="is-held" /> Held</span>
                    <span><i className="is-blocked" /> Unavailable</span>
                  </>
                )}
              </div>

              <div className="owner-map-stage">
                {seatsLoading && !displayedSeats.length ? (
                  <p role="status">Loading seat chart…</p>
                ) : isMiniBus ? (
                  <MiniBusCabin columns={maxBusColumns}>
                    {displayedSeats.map((seat) => (
                      <div
                        key={seat.number}
                        style={{ gridRow: seat.row + 1, gridColumn: seat.column + 1 }}
                      >
                        {renderCabinSeat(seat)}
                      </div>
                    ))}
                  </MiniBusCabin>
                ) : isCarLayout ? (
                  <div
                    className={`owner-car-blueprint ${isMuv ? "is-muv" : "is-sedan"}`}
                    style={{
                      height: hasCustomCarSeats
                        ? isMuv
                          ? `${carGridRows > 4 ? 396 + (carGridRows - 4) * 46 : 396}px`
                          : "312px"
                        : isMuv
                          ? "378px"
                          : "312px",
                    }}
                  >
                    <CarBlueprint isMuv={isMuv} />
                    {hasCustomCarSeats ? (
                      <div
                        className={`owner-car-grid-overlay ${isMuv ? "is-muv" : "is-sedan"}`}
                        style={{
                          gridTemplateColumns: `repeat(${carGridColumns}, minmax(0, 1fr))`,
                          gridTemplateRows: `repeat(${carGridRows}, minmax(0, 1fr))`,
                        }}
                      >
                        {displayedSeats.map((seat) => (
                          <div
                            key={seat.number}
                            className="owner-car-grid-slot"
                            style={{
                              gridRow: seat.row - minCarRow + 1,
                              gridColumn: seat.column + 1,
                            }}
                          >
                            {renderCabinSeat(seat)}
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className={`owner-car-overlay ${isMuv ? "is-muv" : "is-sedan"}`}>
                        {carRows.map(([rowNum, rowSeats]) => {
                          const isRow1 = rowNum === 1;
                          const isRow2 = rowNum === 2;
                          const rowTitle = isRow1
                            ? "ROW 1 — FRONT CABIN"
                            : isRow2
                              ? isMuv
                                ? "ROW 2 — MIDDLE ROW"
                                : "ROW 2 — REAR BENCH"
                              : "ROW 3 — REAR BENCH";
                          const isDriverRowSeat = (s?: OwnerSeat) =>
                            !!s &&
                            (s.number === "D" || s.isDriver || s.category === "driver");
                          const driverSeat = rowSeats.find(isDriverRowSeat) || rowSeats[1];
                          const fpSeat =
                            rowSeats.find((s) => !isDriverRowSeat(s)) || rowSeats[0];

                          return (
                            <div key={rowNum} className="owner-car-row-group">
                              <div className="owner-car-row-label">{rowTitle}</div>
                              <div
                                className={`owner-car-row-seats ${isRow1 ? "is-front" : "is-bench"}`}
                              >
                                {isRow1 ? (
                                  <>
                                    {fpSeat && fpSeat !== driverSeat && renderCabinSeat(fpSeat)}
                                    <div className="owner-center-console" aria-hidden="true">
                                      <div className="owner-gear-knob" />
                                      <span>PRND</span>
                                    </div>
                                    {driverSeat && renderCabinSeat(driverSeat)}
                                  </>
                                ) : (
                                  rowSeats.map((seat) => renderCabinSeat(seat))
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                ) : (
                  <div
                    className="owner-bus-grid"
                    style={{ gridTemplateColumns: `repeat(${maxBusColumns}, minmax(44px, 1fr))` }}
                  >
                    {displayedSeats.map((seat) => {
                      const picked = selectedSeats.includes(seat.number);
                      const unavailable =
                        seat.isDriver || !seat.isBookable || seat.state !== "available";
                      return (
                        <button
                          key={seat.number}
                          type="button"
                          style={{ gridRow: seat.row + 1, gridColumn: seat.column + 1 }}
                          className={`owner-seat-btn ${picked ? "is-selected" : `is-${seat.state}`} ${seat.state === "booked" && seat.bookedByChannel ? `is-booked-${seat.bookedByChannel}` : ""}`}
                          title={seat.bookedByName}
                          disabled={unavailable || !!hold || busy}
                          aria-pressed={picked}
                          aria-label={`${seat.number}, ${seat.state}, ${seat.farePaise / 100} rupees`}
                          onClick={() => toggleSeat(seat.number)}
                        >
                          <strong>{seat.number}</strong>
                          <small>{money(seat.farePaise / 100)}</small>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="owner-inventory-counts">
                {inventoryCounts.map(([label, count]) => (
                  <div key={label}>
                    <strong>{count}</strong>
                    <span>{label}</span>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>

        <div className="owner-counter-right">
          <div className="owner-counter-panel">
            <div className="owner-counter-panel-head">
              <h3>Your Assigned Departures ({trips.length})</h3>
            </div>
            {trips.length ? (
              <ul className="owner-trip-list">
                {trips.map((trip) => {
                  const active = selectedTrip?.id === trip.id;
                  return (
                    <li key={trip.id}>
                      <button
                        type="button"
                        className={`owner-trip-item ${active ? "is-selected" : ""}`}
                        disabled={!!hold || busy}
                        onClick={() => selectTrip(trip)}
                      >
                        <div>
                          <strong>{trip.route}</strong>
                          <span>
                            {trip.registration || trip.busName} ·{" "}
                            {timeFormat.format(new Date(trip.departureAt))} IST
                          </span>
                          {trip.viaLabel && <small>Via {trip.viaLabel}</small>}
                        </div>
                        <div className="owner-trip-fare">
                          <strong>
                            {trip.baseFarePaise != null ? money(trip.baseFarePaise / 100) : "—"}
                          </strong>
                          <small>
                            {trip.availableSeats ?? 0} / {trip.totalSeats ?? 0} open
                          </small>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="owner-counter-muted">
                No scheduled departures match this search for your assigned vehicles.
              </p>
            )}
          </div>

          {selectedTrip && (
            <div className="owner-counter-panel">
              <div className="owner-counter-panel-head">
                <h3>Fare Summary</h3>
                {hold && (
                  <span className="owner-hold-timer">
                    <Clock size={14} aria-hidden="true" /> Hold {Math.floor(holdSeconds / 60)}:
                    {String(holdSeconds % 60).padStart(2, "0")}
                  </span>
                )}
              </div>

              {selectedTrip.segmentFares && selectedTrip.segmentFares.length > 0 && (
                <label className="owner-segment-picker">
                  <span>Distance / Stop Segment</span>
                  <select
                    aria-label="Distance / Stop Segment"
                    value={selectedSegmentKey}
                    disabled={!!hold || busy}
                    onChange={(e) => setSelectedSegmentKey(e.target.value)}
                  >
                    <option value="">Default seat fare ({selectedTrip.route})</option>
                    {selectedTrip.segmentFares.map((seg) => (
                      <option
                        key={`${seg.fromCity}->${seg.toCity}`}
                        value={`${seg.fromCity}->${seg.toCity}`}
                      >
                        {seg.fromCity} → {seg.toCity}
                        {seg.distanceKm ? ` (${seg.distanceKm} km)` : ""} —{" "}
                        {money(seg.farePaise / 100)}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              <div className="owner-fare-breakdown">
                <div>
                  <span>Selected seats</span>
                  <strong>{selectedSeats.length ? selectedSeats.join(", ") : "None"}</strong>
                </div>
                <div>
                  <span>Base fare</span>
                  <strong>
                    {quote
                      ? money(quote.pricing.grossPaise / 100)
                      : selectedSeats.length
                        ? money(previewBasePaise / 100)
                        : "—"}
                  </strong>
                </div>
                <div>
                  <span>Tax</span>
                  <strong>{quote ? money(quote.pricing.taxPaise / 100) : "—"}</strong>
                </div>
                <div className="is-total">
                  <span>Total payable</span>
                  <strong>
                    {quoting
                      ? "Calculating…"
                      : quote
                        ? money(quote.pricing.totalPaise / 100)
                        : "—"}
                  </strong>
                </div>
              </div>

              {!hold ? (
                <button
                  type="button"
                  className="btn primary owner-full-btn"
                  disabled={!selectedSeats.length || busy}
                  onClick={() => void acquireHold()}
                >
                  {busy ? "Holding seats…" : "Hold seats & add passengers"}
                </button>
              ) : (
                <form className="owner-pax-form" onSubmit={(e) => void confirmBookingSubmit(e)}>
                  <label className="owner-pax-field">
                    <span>Booking contact mobile {quote?.pricing.requirements.mobile ? "*" : ""}</span>
                    <input
                      type="tel"
                      maxLength={10}
                      placeholder="10-digit mobile"
                      value={contactPhone}
                      disabled={busy}
                      onChange={(e) => setContactPhone(e.target.value.replace(/\D/g, ""))}
                    />
                  </label>

                  {selectedSeats.map((seat) => {
                    const p = passengers[seat] || {
                      seat,
                      name: "",
                      phone: "",
                      boarding: "",
                      dropping: "",
                      age: "",
                      gender: "unspecified",
                    };
                    return (
                      <div key={seat} className="owner-pax-card">
                        <strong>Seat {seat} passenger</strong>
                        <div className="owner-pax-grid">
                          <label>
                            <span>Full name *</span>
                            <input
                              aria-label={`Passenger full name ${seat}`}
                              required
                              value={p.name}
                              disabled={busy}
                              placeholder="Passenger full name"
                              onChange={(e) =>
                                setPassengers((prev) => ({
                                  ...prev,
                                  [seat]: { ...p, name: e.target.value },
                                }))
                              }
                            />
                          </label>
                          <label>
                            <span>Mobile (optional)</span>
                            <input
                              aria-label={`Passenger mobile ${seat}`}
                              type="tel"
                              maxLength={10}
                              value={p.phone}
                              disabled={busy}
                              placeholder="10-digit mobile"
                              onChange={(e) =>
                                setPassengers((prev) => ({
                                  ...prev,
                                  [seat]: { ...p, phone: e.target.value.replace(/\D/g, "") },
                                }))
                              }
                            />
                          </label>
                          {selectedTrip.boarding.length > 0 && (
                            <label>
                              <span>Boarding point</span>
                              <select
                                aria-label={`Boarding point ${seat}`}
                                value={p.boarding}
                                disabled={busy}
                                onChange={(e) =>
                                  setPassengers((prev) => ({
                                    ...prev,
                                    [seat]: { ...p, boarding: e.target.value },
                                  }))
                                }
                              >
                                {selectedTrip.boarding.map((stop) => (
                                  <option key={stop.name} value={stop.name}>
                                    {stop.name}
                                    {stop.time ? ` (${stop.time})` : ""}
                                  </option>
                                ))}
                              </select>
                            </label>
                          )}
                          {selectedTrip.dropping.length > 0 && (
                            <label>
                              <span>Dropping point</span>
                              <select
                                aria-label={`Dropping point ${seat}`}
                                value={p.dropping}
                                disabled={busy}
                                onChange={(e) =>
                                  setPassengers((prev) => ({
                                    ...prev,
                                    [seat]: { ...p, dropping: e.target.value },
                                  }))
                                }
                              >
                                {selectedTrip.dropping.map((stop) => (
                                  <option key={stop.name} value={stop.name}>
                                    {stop.name}
                                    {stop.time ? ` (${stop.time})` : ""}
                                  </option>
                                ))}
                              </select>
                            </label>
                          )}
                          {quote?.pricing.requirements.age && (
                            <label>
                              <span>Age</span>
                              <input
                                type="number"
                                min={1}
                                max={120}
                                value={p.age}
                                disabled={busy}
                                onChange={(e) =>
                                  setPassengers((prev) => ({
                                    ...prev,
                                    [seat]: { ...p, age: e.target.value },
                                  }))
                                }
                              />
                            </label>
                          )}
                          {quote?.pricing.requirements.gender && (
                            <label>
                              <span>Gender</span>
                              <select
                                value={p.gender}
                                disabled={busy}
                                onChange={(e) =>
                                  setPassengers((prev) => ({
                                    ...prev,
                                    [seat]: {
                                      ...p,
                                      gender: e.target.value as PassengerDraft["gender"],
                                    },
                                  }))
                                }
                              >
                                <option value="unspecified">Select</option>
                                <option value="male">Male</option>
                                <option value="female">Female</option>
                                <option value="other">Other</option>
                              </select>
                            </label>
                          )}
                        </div>
                      </div>
                    );
                  })}

                  <div className="owner-pax-actions">
                    <button
                      type="button"
                      className="btn secondary"
                      disabled={busy}
                      onClick={() => void releaseCurrentHold()}
                    >
                      Release hold
                    </button>
                    <button type="submit" className="btn primary" disabled={busy}>
                      {busy ? "Confirming…" : "Confirm booking"}
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}

          {selectedTrip && (
            <div className="owner-counter-panel">
              <div className="owner-counter-panel-head">
                <h3>My Booked Tickets ({tripBookings.length})</h3>
                <span className="owner-panel-note">Owner bookings only</span>
              </div>
              {tripBookingsError ? (
                <p className="owner-counter-alert" role="alert">
                  Could not load booked tickets ({tripBookingsError}). Restart the backend server if recently updated.
                </p>
              ) : tripBookings.length ? (
                <ul className="owner-trip-bookings">
                  {tripBookings.map((booking) => (
                    <li key={booking.id} className="owner-trip-booking-row">
                      <div className="owner-trip-booking-info">
                        <div className="owner-trip-booking-main">
                          <span className="owner-seat-chip">
                            {booking.passengers.map((p) => p.seat).join(", ")}
                          </span>
                          <strong>{booking.passengers.map((p) => p.name).join(", ")}</strong>
                          <span className="owner-booking-fare">
                            {money(booking.totalPaise / 100)}
                          </span>
                        </div>
                        <small title={booking.pnr || booking.reference}>
                          PNR {shortRef(booking.pnr || booking.reference)} · {booking.status}
                        </small>
                      </div>
                      <div className="owner-trip-booking-actions">
                        {confirmCancelId === booking.id ? (
                          <>
                            <button
                              type="button"
                              className="btn primary owner-mini-btn"
                              disabled={busy}
                              onClick={() => void cancelTripBooking(booking)}
                            >
                              Confirm cancel
                            </button>
                            <button
                              type="button"
                              className="btn secondary owner-mini-btn"
                              disabled={busy}
                              onClick={() => setConfirmCancelId(null)}
                            >
                              Keep
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            className="btn secondary owner-mini-btn owner-cancel-btn"
                            disabled={busy}
                            onClick={() => setConfirmCancelId(booking.id)}
                          >
                            Cancel ticket
                          </button>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="owner-counter-muted">
                  No active tickets booked by you on this trip.
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
