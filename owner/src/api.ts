export type Identity = { id: string; name: string; role: "vehicle_owner" };
type Session = { accessToken: string; user: Identity };
let token = "";
const authListeners = new Set<() => void>();
export const accessToken = () => token;
export function subscribeAuth(listener: () => void) {
  authListeners.add(listener);
  return () => { authListeners.delete(listener); };
}
let refreshing: Promise<Identity> | undefined;

export interface OwnerCounterTrip {
  id: string;
  routeId: string;
  busId: string;
  route: string;
  source: string;
  destination: string;
  boarding: { name: string; time?: string; address?: string }[];
  dropping: { name: string; time?: string; address?: string }[];
  viaLabel?: string;
  viaStops?: { city: string; distanceKm: number; durationMinutes: number }[];
  segmentFares?: {
    fromCity: string;
    toCity: string;
    distanceKm?: number;
    farePaise: number;
    seatFares?: Record<string, number>;
  }[];
  matchedSegment?: {
    fromCity: string;
    toCity: string;
    farePaise?: number;
  };
  busName: string;
  registration: string;
  busType: string;
  journeyDate: string;
  departureAt: string;
  arrivalAt?: string;
  bookingOpen: boolean;
  availableSeats: number | null;
  totalSeats: number | null;
  baseFarePaise: number | null;
}

export interface OwnerSeat {
  number: string;
  deck: "lower" | "upper";
  row: number;
  column: number;
  category: string;
  farePaise: number;
  quotaLabel?: string;
  isDriver?: boolean;
  isBookable?: boolean;
  state: "available" | "held" | "booked" | "blocked" | "quota";
  bookedByChannel?: "operator" | "agent" | "owner" | "customer" | "external";
  bookedByName?: string;
}

export interface OwnerHold {
  holdId: string;
  expiresAt: string;
  amountPaise: number;
  seats: string[];
}

export interface OwnerTripBooking {
  id: string;
  reference: string;
  pnr?: string;
  status: string;
  paymentStatus: string;
  totalPaise: number;
  createdAt: string;
  actor: { channel: string; label: string; name?: string };
  passengers: { seat: string; name: string }[];
}

export interface OwnerQuote {
  quoteId: string;
  holdId?: string;
  expiresAt: string;
  pricing: {
    currency: string;
    seatFares: { number: string; basePaise: number }[];
    grossPaise: number;
    discountPaise: number;
    taxPaise: number;
    chargePaise: number;
    totalPaise: number;
    requirements: {
      age: boolean;
      gender: boolean;
      mobile: boolean;
      gstEnabled: boolean;
    };
  };
}

class RequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function request<T>(
  path: string,
  options: RequestInit = {},
): Promise<{ data: T }> {
  const headers = new Headers(options.headers);
  headers.set("X-Aibus-Client", "owner");
  if (options.body) headers.set("Content-Type", "application/json");
  if (token) headers.set("Authorization", `Bearer ${token}`);
  const response = await fetch(`/api/v1${path}`, {
    ...options,
    headers,
    credentials: "same-origin",
  });
  const body = await response.json().catch(() => null);
  if (!response.ok || !body || !("data" in Object(body)))
    throw new RequestError(
      body?.error?.message || "The owner service is unavailable. Try again.",
      response.status,
    );
  return body;
}

function session({ data }: { data: Session }) {
  if (data.user.role !== "vehicle_owner")
    throw new Error("Use a Vehicle Owner account.");
  token = data.accessToken;
  authListeners.forEach((listener) => listener());
  return data.user;
}

export async function login(email: string, password: string) {
  return session(
    await request<Session>("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    }),
  );
}

export function refresh() {
  refreshing ??= request<Session>("/auth/refresh", { method: "POST" })
    .then(session)
    .finally(() => {
      refreshing = undefined;
    });
  return refreshing;
}

export async function logout() {
  await request("/auth/logout", { method: "POST" });
  token = "";
  authListeners.forEach((listener) => listener());
}

export const ownerCounterApi = {
  cities: (signal?: AbortSignal) =>
    api<{ cities: string[]; destinationsByOrigin: Record<string, string[]> }>(
      "/owner/counter/cities",
      { signal },
    ),
  trips: (
    filters: { from: string; to: string; journeyDate: string },
    signal?: AbortSignal,
  ) =>
    api<OwnerCounterTrip[]>(
      `/owner/counter/trips?${new URLSearchParams({
        from: filters.from,
        to: filters.to,
        journeyDate: filters.journeyDate,
        limit: "25",
      })}`,
      { signal },
    ),
  seats: (tripId: string, signal?: AbortSignal) =>
    api<{ tripId: string; status: string; inventoryOwner: string; seats: OwnerSeat[] }>(
      `/owner/counter/trips/${tripId}/seats`,
      { signal },
    ),
  tripBookings: (tripId: string, signal?: AbortSignal) =>
    api<{ bookings: OwnerTripBooking[] }>(
      `/owner/counter/trips/${tripId}/bookings`,
      { signal },
    ),
  quote: (
    tripId: string,
    body: {
      seats: string[];
      holdId?: string;
      fromCity?: string;
      toCity?: string;
    },
    signal?: AbortSignal,
  ) =>
    api<OwnerQuote>(`/owner/counter/trips/${tripId}/quote`, {
      method: "POST",
      body: JSON.stringify(body),
      signal,
    }),
  hold: (
    tripId: string,
    seats: string[],
    segment?: { fromCity?: string; toCity?: string },
  ) =>
    api<OwnerHold>(`/owner/counter/trips/${tripId}/holds`, {
      method: "POST",
      body: JSON.stringify({
        seats,
        ...(segment?.fromCity && segment?.toCity
          ? { fromCity: segment.fromCity, toCity: segment.toCity }
          : {}),
      }),
    }),
  releaseHold: (tripId: string, holdId: string) =>
    api<{ released: boolean }>(`/owner/counter/trips/${tripId}/holds/${holdId}`, {
      method: "DELETE",
    }),
  createBooking: (
    body: {
      tripId: string;
      holdId: string;
      quoteId?: string;
      fromCity?: string;
      toCity?: string;
      passengers: {
        seat: string;
        name: string;
        phone?: string;
        boarding?: string;
        dropping?: string;
        age?: number;
        gender?: "female" | "male" | "other" | "unspecified";
      }[];
      contact?: { phone?: string; email?: string };
    },
    idempotencyKey: string,
  ) =>
    api<{
      _id: string;
      reference: string;
      status: string;
      totalPaise: number;
    }>("/owner/counter/bookings", {
      method: "POST",
      headers: { "Idempotency-Key": idempotencyKey },
      body: JSON.stringify(body),
    }),
  confirmDirect: (bookingId: string) =>
    api<{
      status: string;
      paymentStatus: string;
      reference: string;
      pnr?: string;
    }>(`/owner/counter/bookings/${bookingId}/confirm-direct`, {
      method: "POST",
    }),
  cancelBooking: (bookingId: string, reason = "Cancelled by vehicle owner") =>
    api<{
      bookingId: string;
      reference: string;
      pnr?: string;
      status: string;
      paymentStatus: string;
      releasedSeats: string[];
    }>(`/owner/counter/bookings/${bookingId}/cancel`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    }),
};

export async function api<T>(path: string, options?: RequestInit) {
  try {
    return await request<T>(path, options);
  } catch (error) {
    if (
      !(error instanceof RequestError) ||
      error.status !== 401 ||
      options?.signal?.aborted
    )
      throw error;
    await refresh();
    return request<T>(path, options);
  }
}
