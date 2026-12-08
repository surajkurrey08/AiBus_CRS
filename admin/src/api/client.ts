import { ApiError } from "./ApiError.ts";
import { readApiResponse } from "./response.ts";
export { ApiError } from "./ApiError.ts";
export type Identity = {
  id: string;
  userId?: string;
  name: string;
  email: string;
  role: string;
  platformProfile?: string;
  operatorId: string | null;
  permissions: string[];
};
let accessToken = "",
  identity: Identity | null = null,
  refreshing: Promise<void> | null = null;
const listeners = new Set<() => void>();
export const authState = () => ({ accessToken, user: identity });
export const subscribeAuth = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
function session(value: { accessToken: string; user: Identity }) {
  accessToken = value.accessToken;
  identity = value.user;
  listeners.forEach((fn) => fn());
}
export async function refreshSession() {
  if (!refreshing)
    refreshing = (async () => {
      const res = await fetch("/api/v1/auth/refresh", {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          "X-Aibus-Client": "admin",
        },
      });
      const body = await readApiResponse(res);
      session(body.data);
    })()
      .catch((error) => {
        accessToken = "";
        identity = null;
        listeners.forEach((fn) => fn());
        throw error;
      })
      .finally(() => {
        refreshing = null;
      });
  return refreshing;
}
export async function api<T = any>(
  path: string,
  options: RequestInit = {},
  retry = true,
): Promise<{
  data: T;
  meta?: { page: number; limit: number; total: number; pages: number };
}> {
  const headers = new Headers(options.headers);
  headers.set("X-Aibus-Client", "admin");
  if (!(options.body instanceof FormData))
    headers.set("Content-Type", "application/json");
  if (accessToken) headers.set("Authorization", `Bearer ${accessToken}`);
  let res: Response;
  try {
    res = await fetch(`/api/v1${path}`, {
      ...options,
      headers,
      credentials: "include",
    });
  } catch {
    throw new ApiError(
      0,
      "NETWORK_ERROR",
      "Cannot reach the operator API. Check your connection and try again.",
    );
  }
  if (res.status === 401 && retry && !path.startsWith("/auth/")) {
    await refreshSession();
    return api(path, options, false);
  }
  const result = await readApiResponse(res);
  return result;
}
export async function login(email: string, password: string) {
  const result = await api<{ accessToken: string; user: Identity }>(
    "/auth/login",
    { method: "POST", body: JSON.stringify({ email, password }) },
  );
  session(result.data);
}
export async function logout() {
  try {
    await api("/auth/logout", { method: "POST" });
  } finally {
    accessToken = "";
    identity = null;
    listeners.forEach((fn) => fn());
  }
}

export async function downloadFinancialReport(name: string, query: Record<string, string>, retry = true): Promise<void> {
 const response = await fetch('/api/v1/platform/finance/reports/' + encodeURIComponent(name) + '.csv?' + new URLSearchParams(query), { credentials: 'include', headers: { Authorization: 'Bearer ' + accessToken, 'X-Aibus-Client': 'admin' } });
 if (response.status === 401 && retry) { await refreshSession(); return downloadFinancialReport(name, query, false); }
 if (!response.ok) { const body = await readApiResponse(response); throw Error(body.error?.message || 'Financial export failed'); }
 const url = URL.createObjectURL(await response.blob()), link = document.createElement('a'); link.href = url; link.download = 'aibus-platform-finance.csv'; link.click(); URL.revokeObjectURL(url);
}

export async function downloadPlatformCsv(path: string, query: string, retry = true): Promise<void> {
 if (!path.startsWith('/platform/')) throw Error('Invalid platform export');
 const response = await fetch('/api/v1' + path + '.csv?' + query, { credentials: 'include', headers: { Authorization: 'Bearer ' + accessToken, 'X-Aibus-Client': 'admin' } });
 if (response.status === 401 && retry) { await refreshSession(); return downloadPlatformCsv(path, query, false); }
 if (!response.ok) { const body = await readApiResponse(response); throw Error(body.error?.message || 'Platform export failed'); }
 const url = URL.createObjectURL(await response.blob()), link = document.createElement('a'); link.href = url; link.download = 'aibus-platform-report.csv'; link.click(); URL.revokeObjectURL(url);
}

export async function downloadPlatformBookingIncomeExport(
 scope: "summary" | "details" | "agents" | "api-partners",
 format: "xlsx" | "pdf",
 query: Record<string, string>,
 retry = true,
): Promise<void> {
 const params = new URLSearchParams({ ...query, scope, format });
 const response = await fetch(
  `/api/v1/platform/reports/booking-income/export?${params}`,
  {
   credentials: "include",
   headers: { Authorization: `Bearer ${accessToken}`, "X-Aibus-Client": "admin" },
  },
 );
 if (response.status === 401 && retry) {
  await refreshSession();
  return downloadPlatformBookingIncomeExport(scope, format, query, false);
 }
 if (!response.ok) {
  const body = await readApiResponse(response);
  throw new Error(body.error?.message || "Platform report export failed");
 }
 const url = URL.createObjectURL(await response.blob());
 const link = document.createElement("a");
 link.href = url;
 link.download = `crs-platform-${scope}-report.${format}`;
 link.click();
 URL.revokeObjectURL(url);
}

export async function fetchPlatformAttachmentBlobUrl(
 attachmentId: string,
 retry = true,
): Promise<{ url: string; mimeType: string }> {
 const response = await fetch(
  `/api/v1/platform/vehicle-document-requests/attachments/${attachmentId}`,
  {
   credentials: "include",
   headers: { Authorization: `Bearer ${accessToken}`, "X-Aibus-Client": "admin" },
  },
 );
 if (response.status === 401 && retry) {
  await refreshSession();
  return fetchPlatformAttachmentBlobUrl(attachmentId, false);
 }
 if (!response.ok) {
  const body = await readApiResponse(response);
  throw new Error(body.error?.message || "Failed to load document preview");
 }
 const blob = await response.blob();
 return { url: URL.createObjectURL(blob), mimeType: blob.type || "application/octet-stream" };
}
