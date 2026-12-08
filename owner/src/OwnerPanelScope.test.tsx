// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { OwnerPortalShell } from "./app/OwnerPortalApp";
import { ownerPanelApi } from "./api";
vi.mock("./api", async () => {
  const original = await vi.importActual<typeof import("./api")>("./api");
  return {
    ...original,
    ownerPanelApi: {
      ...original.ownerPanelApi,
      profile: vi.fn(),
      dashboard: vi.fn(),
    },
  };
});
const permissions = [
  "dashboard:view",
  "vehicles:view",
  "documents:view",
  "services:view",
  "bookings:view",
  "settlements:view",
  "finance:view",
  "emergency:view",
  "team:view",
  "tutorials:view",
  "feedback:view",
  "fuel:manage",
  "maintenance:view",
  "tracking:view",
];
beforeEach(() => {
  window.history.replaceState(null, "", "/dashboard");
  vi.mocked(ownerPanelApi.profile).mockResolvedValue({
    data: { name: "Fleet Owner", permissions, teamRole: "Primary Owner" },
  } as never);
  vi.mocked(ownerPanelApi.dashboard).mockResolvedValue({
    data: { filters: { vehicles: [], operators: [] } },
  } as never);
});
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});
function mount() {
  render(
    <OwnerPortalShell
      user={{
        id: "owner1",
        name: "Fleet Owner",
        role: "vehicle_owner",
        ownerPermissions: permissions,
      }}
      onSignOut={() => {}}
    />,
  );
}
it("keeps only the requested owner modules even when legacy permissions are present", async () => {
  mount();
  fireEvent.click(screen.getByRole("button", { name: "Fleet and Operations" }));
  const nav = within(
    screen.getByRole("navigation", { name: "Owner navigation" }),
  );
  for (const removedGroup of ["Overview", "Booking Management", "Finance", "Emergency"]) {
    expect(nav.queryByRole("button", { name: removedGroup })).toBeNull();
  }
  for (const name of [
    "Dashboard",
    "My Vehicles & Photos",
    "Fleet Safety Check",
    "Vehicle Documents",
    "Routes & Today's Operations",
    "Owner API Connections",
    "My Vehicle Bookings",
    "Reports",
    "SOS - Contact Admin",
    "Notifications & Renewals",
    "My Profile",
  ]) {
    if (["Notifications & Renewals", "My Profile"].includes(name)) {
      const button = nav.getByRole("button", { name: "Account" });
      if (button.getAttribute("aria-expanded") !== "true")
        fireEvent.click(button);
    } else if (
      [
        "My Vehicles & Photos",
        "Fleet Safety Check",
        "Vehicle Documents",
        "Routes & Today's Operations",
        "Owner API Connections",
      ].includes(name)
    ) {
      const button = nav.getByRole("button", { name: "Fleet and Operations" });
      if (button.getAttribute("aria-expanded") !== "true")
        fireEvent.click(button);
    }
    expect(nav.getByRole("button", { name })).toBeTruthy();
  }
  for (const name of [
    "Manage Team",
    "Tutorial Videos & Guides",
    "Ratings & Reviews",
    "Fuel Management",
    "Service Cache",
    "Vehicle Maintenance",
    "Vehicle Profitability",
    "Live Fleet Tracking",
    "Settings",
  ])
    expect(nav.queryByRole("button", { name })).toBeNull();
});
it("redirects a removed owner route to dashboard", async () => {
  window.history.replaceState(null, "", "/fuel");
  mount();
  await waitFor(() => expect(window.location.pathname).toBe("/dashboard"));
  expect(screen.queryByRole("heading", { name: "Fuel Management" })).toBeNull();
});
