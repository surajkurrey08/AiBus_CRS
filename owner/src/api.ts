import type { OwnerConnection, OwnerConnectionOverview } from "../../integrations/owner-connections/types";
import { withEmergencyRequestIdentity } from "../../integrations/owner-emergency/requestIdentity";
export type Identity = {
  id: string;
  name: string;
  email?: string;
  role: "vehicle_owner";
  ownerProfileId?: string | null;
  ownerPermissions?: string[];
};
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

export async function downloadOwnerBlob(path: string, fallbackFilename: string) {
  const send = async () => {
    const headers = new Headers();
    headers.set("X-Aibus-Client", "owner");
    if (token) headers.set("Authorization", `Bearer ${token}`);
    return fetch(`/api/v1${path}`, { headers, credentials: "same-origin" });
  };
  let response = await send();
  if (response.status === 401) {
    await refresh();
    response = await send();
  }
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new RequestError(
      body?.error?.message || "Failed to download file.",
      response.status,
    );
  }
  const blob = await response.blob();
  const disposition = response.headers.get("Content-Disposition") || "";
  const match = /filename="?([^"]+)"?/i.exec(disposition);
  const filename = match?.[1] || fallbackFilename;
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export const ownerPanelApi = {
  dashboard: (params: {
    preset: string;
    from?: string;
    to?: string;
    vehicleId?: string;
    operatorId?: string;
  }) => {
    const qs = new URLSearchParams({ preset: params.preset });
    if (params.from) qs.set("from", params.from);
    if (params.to) qs.set("to", params.to);
    if (params.vehicleId) qs.set("vehicleId", params.vehicleId);
    if (params.operatorId) qs.set("operatorId", params.operatorId);
    return api<any>(`/owner/dashboard?${qs}`);
  },
  vehicles: (params: Record<string, string | number | undefined>) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== "") qs.set(k, String(v));
    });
    return api<any>(`/owner/vehicles?${qs}`);
  },
  vehicleDetail: (vehicleId: string) => api<any>(`/owner/vehicles/${vehicleId}`),
  submitVehicle: (payload: Record<string, unknown>) =>
    api<any>("/owner/vehicles/submissions", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updateVehicle: (vehicleId: string, payload: Record<string, unknown>) =>
    api<any>(`/owner/vehicles/${vehicleId}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  operators: () => api<any>("/owner/operators"),
  bookings: (params: Record<string, string | number | undefined>) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== "") qs.set(k, String(v));
    });
    return api<any>(`/owner/bookings?${qs}`);
  },
  bookingDetail: (bookingId: string) => api<any>(`/owner/bookings/${bookingId}`),
  cancelBooking: (bookingId: string, reason: string) =>
    api<any>(`/owner/bookings/${bookingId}/cancel`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    }),
  trips: (params: Record<string, string | number | undefined>) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== "") qs.set(k, String(v));
    });
    return api<any>(`/owner/trips?${qs}`);
  },
  revenue: (params: Record<string, string | undefined>) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v) qs.set(k, v);
    });
    return api<any>(`/owner/revenue?${qs}`);
  },
  settlements: (params: Record<string, string | number | undefined>) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== "") qs.set(k, String(v));
    });
    return api<any>(`/owner/settlements?${qs}`);
  },
  settlementDetail: (settlementId: string) =>
    api<any>(`/owner/settlements/${settlementId}`),
  downloadSettlementPdf: (settlementId: string) =>
    downloadOwnerBlob(
      `/owner/settlements/${settlementId}/statement`,
      `owner-settlement-${settlementId}.pdf`,
    ),
  reports: (params: Record<string, string | number | undefined>) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== "") qs.set(k, String(v));
    });
    return api<any>(`/owner/reports?${qs}`);
  },
  exportReport: (
    params: Record<string, string | number | undefined>,
    format: "xlsx" | "csv" | "pdf",
  ) => {
    const qs = new URLSearchParams({ format });
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== "") qs.set(k, String(v));
    });
    return downloadOwnerBlob(
      `/owner/reports/export?${qs}`,
      `owner-report.${format}`,
    );
  },
  profile: () => api<any>("/owner/profile"),
  updateProfile: (payload: Record<string, unknown>) =>
    api<any>("/owner/profile", {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  notifications: () => api<any>("/owner/notifications"),
  markNotificationRead: (id: string) =>
    api<any>(`/owner/notifications/${id}/read`, { method: "POST" }),
  supportTickets: () => api<any>("/owner/support"),
  createSupportTicket: (payload: {
    subject: string;
    category: string;
    message: string;
  }) =>
    api<any>("/owner/support", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  // ---- Phase 2 Endpoints ----
  uploadAttachment: async (file: File, module: string, vehicleId?: string) => {
    const fd = new FormData();
    fd.append("file", file);
    fd.append("module", module);
    if (vehicleId) fd.append("vehicleId", vehicleId);
    const send = async () => {
      const headers = new Headers();
      headers.set("X-Aibus-Client", "owner");
      if (token) headers.set("Authorization", `Bearer ${token}`);
      return fetch("/api/v1/owner/attachments", {
        method: "POST",
        headers,
        body: fd,
        credentials: "same-origin",
      });
    };
    let response = await send();
    if (response.status === 401) {
      await refresh();
      response = await send();
    }
    const body = await response.json().catch(() => null);
    if (!response.ok || !body || !("data" in Object(body))) {
      throw new RequestError(
        body?.error?.message || "Upload failed.",
        response.status,
      );
    }
    return body as {
      data: { id: string; originalName: string; mimeType: string; sizeBytes: number };
    };
  },
  downloadAttachment: (attachmentId: string, filename?: string) =>
    downloadOwnerBlob(
      `/owner/attachments/${attachmentId}`,
      filename || `document-${attachmentId}`,
    ),
  previewAttachmentBlobUrl: async (attachmentId: string): Promise<{ url: string; mimeType: string }> => {
    const send = () => {
      const headers = new Headers();
      headers.set("X-Aibus-Client", "owner");
      if (token) headers.set("Authorization", `Bearer ${token}`);
      return fetch(`/api/v1/owner/attachments/${attachmentId}`, {
        headers,
        credentials: "same-origin",
      });
    };
    let response = await send();
    if (response.status === 401) {
      await refresh();
      response = await send();
    }
    if (!response.ok) throw new RequestError("Unable to load attachment preview.", response.status);
    const blob = await response.blob();
    return { url: URL.createObjectURL(blob), mimeType: blob.type || "application/octet-stream" };
  },
  documentRequests: () => api<any>("/owner/document-requests"),
  documentRequestDetail: (id: string) => api<any>(`/owner/document-requests/${id}`),
  uploadChecklistDocument: (caseId: string, payload: Record<string, unknown>) =>
    api<any>(`/owner/document-requests/${caseId}/documents`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updateChecklistDocument: (caseId: string, docId: string, payload: Record<string, unknown>) =>
    api<any>(`/owner/document-requests/${caseId}/documents/${docId}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  submitDocumentRequest: (caseId: string, payload: { documentIds?: string[]; remarks?: string } = {}) =>
    api<any>(`/owner/document-requests/${caseId}/submit`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  requestDocumentAssistance: (caseId: string, payload: { channel?: string; notes?: string; senderPhone?: string } = {}) =>
    api<any>(`/owner/document-requests/${caseId}/request-assistance`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  fleetOverview: (params: { preset?: string; from?: string; to?: string }) => {
    const qs = new URLSearchParams();
    if (params.preset) qs.set("preset", params.preset);
    if (params.from) qs.set("from", params.from);
    if (params.to) qs.set("to", params.to);
    return api<any>(`/owner/fleet/overview?${qs}`);
  },
  vehicleHealth: (vehicleId: string) =>
    api<any>(`/owner/vehicles/${vehicleId}/health`),
  maintenanceList: (params: Record<string, string | number | undefined>) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== "") qs.set(k, String(v));
    });
    return api<any>(`/owner/maintenance?${qs}`);
  },
  createMaintenance: (payload: Record<string, unknown>) =>
    api<any>("/owner/maintenance", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updateMaintenance: (id: string, payload: Record<string, unknown>) =>
    api<any>(`/owner/maintenance/${id}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  maintenanceSchedules: (vehicleId?: string) =>
    api<any>(
      `/owner/maintenance/schedules${vehicleId ? `?vehicleId=${vehicleId}` : ""}`,
    ),
  createMaintenanceSchedule: (payload: Record<string, unknown>) =>
    api<any>("/owner/maintenance/schedules", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  documents: (vehicleId?: string) =>
    api<any>(
      vehicleId ? `/owner/vehicles/${vehicleId}/documents` : "/owner/documents",
    ),
  createDocument: (vehicleId: string, payload: Record<string, unknown>) =>
    api<any>(`/owner/vehicles/${vehicleId}/documents`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  renewDocument: (docId: string, payload: Record<string, unknown>) =>
    api<any>(`/owner/documents/${docId}/renew`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  insuranceList: (vehicleId?: string) =>
    api<any>(`/owner/insurance${vehicleId ? `?vehicleId=${vehicleId}` : ""}`),
  createInsurance: (payload: Record<string, unknown>) =>
    api<any>("/owner/insurance", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  driversList: (params: Record<string, string | undefined> = {}) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v) qs.set(k, v);
    });
    return api<any>(`/owner/drivers?${qs}`);
  },
  createDriver: (payload: Record<string, unknown>) =>
    api<any>("/owner/drivers", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updateDriver: (id: string, payload: Record<string, unknown>) =>
    api<any>(`/owner/drivers/${id}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  driverAssignments: () => api<any>("/owner/drivers/assignments"),
  createDriverAssignment: (payload: Record<string, unknown>) =>
    api<any>("/owner/drivers/assignments", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  staffAttendance: (params: Record<string, string | undefined> = {}) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v) qs.set(k, v);
    });
    return api<any>(`/owner/staff/attendance?${qs}`);
  },
  recordAttendance: (payload: Record<string, unknown>) =>
    api<any>("/owner/staff/attendance", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  staffSalary: (month?: string) =>
    api<any>(`/owner/staff/salary${month ? `?month=${month}` : ""}`),
  createSalary: (payload: Record<string, unknown>) =>
    api<any>("/owner/staff/salary", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  fuelList: (params: Record<string, string | undefined> = {}) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v) qs.set(k, v);
    });
    return api<any>(`/owner/fuel?${qs}`);
  },
  createFuel: (payload: Record<string, unknown>) =>
    api<any>("/owner/fuel", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  tyresAndBatteries: (vehicleId?: string) =>
    api<any>(`/owner/tyres${vehicleId ? `?vehicleId=${vehicleId}` : ""}`),
  createTyre: (payload: Record<string, unknown>) =>
    api<any>("/owner/tyres", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  createBattery: (payload: Record<string, unknown>) =>
    api<any>("/owner/batteries", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  inspections: (vehicleId?: string) =>
    api<any>(`/owner/inspections${vehicleId ? `?vehicleId=${vehicleId}` : ""}`),
  createInspection: (payload: Record<string, unknown>) =>
    api<any>("/owner/inspections", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  expenses: (params: Record<string, string | number | undefined> = {}) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== "") qs.set(k, String(v));
    });
    return api<any>(`/owner/expenses?${qs}`);
  },
  createExpense: (payload: Record<string, unknown>) =>
    api<any>("/owner/expenses", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updateExpense: (id: string, payload: Record<string, unknown>) =>
    api<any>(`/owner/expenses/${id}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  profitability: (params: { preset?: string; from?: string; to?: string; vehicleId?: string } = {}) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v) qs.set(k, v);
    });
    return api<any>(`/owner/profitability?${qs}`);
  },
  challans: (vehicleId?: string) =>
    api<any>(`/owner/challans${vehicleId ? `?vehicleId=${vehicleId}` : ""}`),
  createChallan: (payload: Record<string, unknown>) =>
    api<any>("/owner/challans", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updateChallan: (id: string, payload: Record<string, unknown>) =>
    api<any>(`/owner/challans/${id}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  tolls: (vehicleId?: string) =>
    api<any>(`/owner/tolls${vehicleId ? `?vehicleId=${vehicleId}` : ""}`),
  createToll: (payload: Record<string, unknown>) =>
    api<any>("/owner/tolls", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  reminders: () => api<any>("/owner/reminders"),
  updateReminders: (payload: Record<string, unknown>) =>
    api<any>("/owner/reminders", {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  runReminders: () =>
    api<any>("/owner/reminders/run", {
      method: "POST",
    }),
  fleetReports: (params: Record<string, string | number | undefined>) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== "") qs.set(k, String(v));
    });
    return api<any>(`/owner/fleet/reports?${qs}`);
  },
  exportFleetReport: (
    params: Record<string, string | number | undefined>,
    format: "xlsx" | "csv" | "pdf",
  ) => {
    const qs = new URLSearchParams({ format });
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== "") qs.set(k, String(v));
    });
    return downloadOwnerBlob(
      `/owner/fleet/reports/export?${qs}`,
      `owner-fleet-report.${format}`,
    );
  },
};

function buildQs(params?: Record<string, string | number | undefined>) {
  if (!params) return "";
  const qs = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== "") qs.set(k, String(v));
  });
  const str = qs.toString();
  return str ? `?${str}` : "";
}

async function phase3Mutation(path: string, options: RequestInit) {
  const payload = JSON.parse(String(options.body));
  if (payload.idempotencyKey) return api<any>(path, options);
  return withEmergencyRequestIdentity(path, payload, (key) => api<any>(path, { ...options, body: JSON.stringify({ ...payload, idempotencyKey: key }) }));
}
export const ownerPhase3Api = {
  trackingVehicles: (params?: Record<string, string | number | undefined>) =>
    api<any>(`/owner/tracking/vehicles${buildQs(params)}`),
  registerTrackingDevice: (payload: Record<string, unknown>) =>
    api<any>("/owner/tracking/devices", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  vehicleLocation: (vehicleId: string) =>
    api<any>(`/owner/tracking/vehicles/${vehicleId}/location`),
  vehicleLocationHistory: (
    vehicleId: string,
    params?: Record<string, string | number | undefined>,
  ) => api<any>(`/owner/tracking/vehicles/${vehicleId}/history${buildQs(params)}`),
  emergencyDashboard: (params?: Record<string, string | number | undefined>) =>
    api<any>(`/owner/emergency/dashboard${buildQs(params)}`),
  escalationSettings: () => api<any>("/owner/emergency/escalation"),
  updateEscalationSettings: (payload: Record<string, unknown>) =>
    api<any>("/owner/emergency/escalation", {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  runEscalationSweep: () =>
    api<any>("/owner/emergency/escalation/run", { method: "POST" }),
  incidents: (params?: Record<string, string | number | undefined>) =>
    api<any>(`/owner/emergency/incidents${buildQs(params)}`),
  createIncident: (payload: Record<string, unknown>) =>
    phase3Mutation("/owner/emergency/incidents", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  incidentDetail: (id: string) => api<any>(`/owner/emergency/incidents/${id}`),
  updateIncidentStatus: (id: string, payload: Record<string, unknown>) =>
    phase3Mutation(`/owner/emergency/incidents/${id}/status`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  breakdowns: (vehicleId?: string) =>
    api<any>(`/owner/breakdowns${vehicleId ? `?vehicleId=${vehicleId}` : ""}`),
  createBreakdown: (payload: Record<string, unknown>) =>
    phase3Mutation("/owner/breakdowns", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updateBreakdown: (id: string, payload: Record<string, unknown>) =>
    phase3Mutation(`/owner/breakdowns/${id}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  serviceProviders: (params?: Record<string, string | number | undefined>) =>
    api<any>(`/owner/service-providers${buildQs(params)}`),
  nearbyProviders: (params: {
    lat: number;
    lng: number;
    maxKm?: number;
    category?: string;
  }) => api<any>(`/owner/service-providers/nearby${buildQs(params as any)}`),
  createServiceProvider: (payload: Record<string, unknown>) =>
    api<any>("/owner/service-providers", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  mechanics: () => api<any>("/owner/assistance/mechanics"),
  createMechanic: (payload: Record<string, unknown>) =>
    phase3Mutation("/owner/assistance/mechanics", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updateMechanic: (id: string, payload: Record<string, unknown>) =>
    phase3Mutation(`/owner/assistance/mechanics/${id}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  towing: () => api<any>("/owner/assistance/towing"),
  createTowing: (payload: Record<string, unknown>) =>
    phase3Mutation("/owner/assistance/towing", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updateTowing: (id: string, payload: Record<string, unknown>) =>
    phase3Mutation(`/owner/assistance/towing/${id}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  replacements: () => api<any>("/owner/replacements"),
  createReplacement: (payload: Record<string, unknown>) =>
    phase3Mutation("/owner/replacements", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  replacementCandidates: (id: string) =>
    api<any>(`/owner/replacements/${id}/candidates`),
  approveReplacement: (id: string, payload: Record<string, unknown>) =>
    phase3Mutation(`/owner/replacements/${id}/approve`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  accidents: (vehicleId?: string) =>
    api<any>(`/owner/accidents${vehicleId ? `?vehicleId=${vehicleId}` : ""}`),
  createAccident: (payload: Record<string, unknown>) =>
    phase3Mutation("/owner/accidents", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  insuranceClaims: (vehicleId?: string) =>
    api<any>(`/owner/insurance/claims${vehicleId ? `?vehicleId=${vehicleId}` : ""}`),
  createInsuranceClaim: (payload: Record<string, unknown>) =>
    phase3Mutation("/owner/insurance/claims", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updateInsuranceClaim: (id: string, payload: Record<string, unknown>) =>
    phase3Mutation(`/owner/insurance/claims/${id}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  configureDriverPortalAccess: (
    driverId: string,
    payload: { enabled: boolean; pin: string },
  ) =>
    api<any>(`/owner/drivers/${driverId}/portal-access`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  emergencyReports: (params: Record<string, string | number | undefined>) =>
    api<any>(`/owner/emergency/reports${buildQs(params)}`),
  exportEmergencyReport: (
    params: Record<string, string | number | undefined>,
    format: "xlsx" | "csv" | "pdf",
  ) => {
    const qs = new URLSearchParams({ format });
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== "") qs.set(k, String(v));
    });
    return downloadOwnerBlob(
      `/owner/emergency/reports/export?${qs}`,
      `owner-emergency-report.${format}`,
    );
  },
};

let driverToken = "";

async function driverRequest<T>(path: string, options?: RequestInit, explicitToken?: string) {
  const headers = new Headers(options?.headers);
  headers.set("X-Aibus-Client", "owner");
  const tok = explicitToken || driverToken;
  if (tok) headers.set("Authorization", `Bearer ${tok}`);
  if (!(options?.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  const response = await fetch(`/api/v1${path}`, {
    ...options,
    headers,
    credentials: "same-origin",
  });
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(body?.error?.message || `Driver request failed (${response.status})`);
  }
  return body as { data: T };
}

export const driverPortalApi = {
  setToken: (tok: string) => {
    driverToken = tok;
  },
  login: async (contactOrLicence: string, pin: string) => {
    const res = await driverRequest<{ accessToken: string; driver: any }>("/driver/auth/login", {
      method: "POST",
      body: JSON.stringify({ contactOrLicence, pin }),
    });
    driverToken = res.data.accessToken;
    return res.data;
  },
  me: (tok?: string) => driverRequest<any>("/driver/me", undefined, tok),
  toggleShift: (action: "start" | "end", tripId?: string | null, tok?: string) =>
    driverRequest<any>(
      "/driver/shift",
      { method: "POST", body: JSON.stringify({ action, tripId: tripId ?? null }) },
      tok,
    ),
  submitLocation: (
    payload: {
      latitude: number;
      longitude: number;
      speedKmh?: number;
      heading?: number;
      accuracyMeters?: number;
    },
    tok?: string,
  ) =>
    driverRequest<any>(
      "/driver/location",
      { method: "POST", body: JSON.stringify(payload) },
      tok,
    ),
  reportIncident: (payload: Record<string, unknown>, tok?: string) => withEmergencyRequestIdentity("driver:/incidents", payload, (key) => driverRequest<any>("/driver/incidents", { method: "POST", body: JSON.stringify({ ...payload, idempotencyKey: payload.idempotencyKey || key }) }, tok)),
  updateIncidentStatus: (
    id: string,
    payload: { status: string; notes?: string },
    tok?: string,
  ) =>
    driverRequest<any>(
      `/driver/incidents/${id}/status`,
      { method: "PATCH", body: JSON.stringify(payload) },
      tok,
    ),
  uploadAttachment: (file: File, tok?: string) => {
    const fd = new FormData();
    fd.append("file", file);
    return driverRequest<any>("/driver/attachments", { method: "POST", body: fd }, tok);
  },
};

export const ownerConnectionApi = {
  invitation: () => request<{ token: string; expiresAt: string }>("/owner/connections/invitation", { method: "POST" }),
  expireInvitation: () => request("/owner/connections/invitation", { method: "DELETE" }),
  approve: (id: string, input: { decision: "Approve" | "Reject"; expectedRevision: number; vehicleIds: string[]; permissions: string[] }) => request(`/owner/connections/${id}/approval`, { method: "POST", body: JSON.stringify(input) }),
  access: (id: string, input: { expectedRevision: number; accessEnabled?: boolean; permissions?: string[] }) => request(`/owner/connections/${id}/access`, { method: "PATCH", body: JSON.stringify(input) }),
  revoke: (id: string) => request(`/owner/connections/${id}/revoke`, { method: "POST" }),
  release: (id: string, vehicleId: string) => request<{ status: string }>(`/owner/connections/${id}/vehicles/${vehicleId}/release`, { method: "POST" }),
  overview: (search = "") => request<OwnerConnectionOverview>(`/owner/connections?search=${encodeURIComponent(search)}`),
  request: (input: { operatorId: string; vehicleIds: string[]; message: string }) => request<{ connection: OwnerConnection; token: string }>("/owner/connections", { method: "POST", body: JSON.stringify(input) }),
  link: (id: string) => request<{ token: string }>(`/owner/connections/${id}/link`, { method: "POST" }),
  share: (id: string, vehicleIds: string[]) => request(`/owner/connections/${id}/vehicles`, { method: "POST", body: JSON.stringify({ vehicleIds }) }),
  close: (id: string) => request<{ status: string }>(`/owner/connections/${id}/close`, { method: "POST" }),
  confirmVehicle: (id: string, confirmed: boolean) => request(`/owner/vehicle-confirmations/${id}`, { method: "POST", body: JSON.stringify({ confirmed }) }),
};
