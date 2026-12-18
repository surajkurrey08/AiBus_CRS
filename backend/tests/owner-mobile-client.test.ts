import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { OwnerSession } from "../../owner-mobile/src/api/types.js";

vi.mock("../../owner-mobile/node_modules/react-native/index.js", () => ({
  Platform: { OS: "android" },
}));
vi.mock("../../owner-mobile/src/api/config", () => ({
  API_BASE_URL: "http://owner-api.test/api/v1",
}));

import {
  apiRequest,
  bindAuthHandlers,
  ownerApi,
} from "../../owner-mobile/src/api/client.js";

const expiredSession: OwnerSession = {
  accessToken: "expired",
  refreshToken: "first-refresh",
  user: { id: "owner", name: "Owner", role: "vehicle_owner" },
};
const refreshedSession: OwnerSession = {
  ...expiredSession,
  accessToken: "fresh",
  refreshToken: "rotated-refresh",
};

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(status === 200 ? { data } : { error: { message: data } }), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("Owner mobile API requests", () => {
  let session: OwnerSession | null;

  beforeEach(() => {
    session = expiredSession;
    bindAuthHandlers(() => session, (next) => { session = next; });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("uses the strict booking query and omits cookies on native requests", async () => {
    const fetchMock = vi.fn().mockResolvedValue(json({ bookings: [], pagination: { pages: 1 } }));
    vi.stubGlobal("fetch", fetchMock);
    await ownerApi.bookings({ page: 2, search: "PNR 123", status: "Confirmed" });
    const [url, options] = fetchMock.mock.calls[0];
    expect(new URL(url).searchParams.get("search")).toBe("PNR 123");
    expect(new URL(url).searchParams.has("q")).toBe(false);
    expect(new URL(url).pathname).toBe("/api/v1/owner/bookings");
    expect(options.credentials).toBe("omit");
    expect(options.headers.get("X-Aibus-Client")).toBe("owner-mobile");
  });

  it("shares one token rotation across concurrent 401 responses and retries both requests", async () => {
    const fetchMock = vi.fn(async (url: string, options: RequestInit) => {
      if (url.endsWith("/auth/refresh")) {
        expect(JSON.parse(String(options.body))).toEqual({ refreshToken: "first-refresh" });
        await new Promise((resolve) => setTimeout(resolve, 5));
        return json(refreshedSession);
      }
      return new Headers(options.headers).get("Authorization") === "Bearer fresh"
        ? json({ loaded: true })
        : json("Sign in to continue", 401);
    });
    vi.stubGlobal("fetch", fetchMock);
    const results = await Promise.all([apiRequest("/owner/vehicles"), apiRequest("/owner/profile")]);
    expect(results).toEqual([{ loaded: true }, { loaded: true }]);
    expect(fetchMock.mock.calls.filter(([url]) => url.endsWith("/auth/refresh"))).toHaveLength(1);
    expect(session).toEqual(refreshedSession);
  });

  it("keeps the session when refresh fails because the network is unavailable", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url.endsWith("/auth/refresh")) throw new TypeError("Network unavailable");
      return json("Sign in to continue", 401);
    }));
    await expect(apiRequest("/owner/vehicles")).rejects.toMatchObject({ status: 0 });
    expect(session).toBe(expiredSession);
  });

  it("ends a stalled request so Retry can become available", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", vi.fn((_url: string, options: RequestInit) =>
      new Promise((_resolve, reject) => {
        options.signal?.addEventListener("abort", () => reject(new Error("Aborted")));
      }),
    ));
    const request = expect(apiRequest("/owner/vehicles")).rejects.toMatchObject({
      status: 0,
      message: "The request timed out. Check your connection and retry.",
    });
    await vi.advanceTimersByTimeAsync(20000);
    await request;
    expect(session).toBe(expiredSession);
  });
});
