// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { driverPortalApi, ownerPanelApi, ownerPhase3Api } from "./api";
import { DriverEmergencyApp } from "./features/emergency/DriverEmergencyApp";
import { OwnerPortalShell } from "./app/OwnerPortalApp";

vi.mock("./api", async () => {
  const actual = await vi.importActual<typeof import("./api")>("./api");
  return {
    ...actual,
    ownerPanelApi: {
      dashboard: vi.fn(),
      fleetOverview: vi.fn(),
      vehicles: vi.fn(),
      insuranceList: vi.fn(),
      notifications: vi.fn(),
      profile: vi.fn(),
    },
    ownerPhase3Api: {
      trackingVehicles: vi.fn(),
      registerTrackingDevice: vi.fn(),
      vehicleLocation: vi.fn(),
      vehicleLocationHistory: vi.fn(),
      emergencyDashboard: vi.fn(),
      escalationSettings: vi.fn(),
      updateEscalationSettings: vi.fn(),
      runEscalationSweep: vi.fn(),
      incidents: vi.fn(),
      createIncident: vi.fn(),
      incidentDetail: vi.fn(),
      updateIncidentStatus: vi.fn(),
      breakdowns: vi.fn(),
      createBreakdown: vi.fn(),
      updateBreakdown: vi.fn(),
      serviceProviders: vi.fn(),
      nearbyProviders: vi.fn(),
      createServiceProvider: vi.fn(),
      mechanics: vi.fn(),
      createMechanic: vi.fn(),
      updateMechanic: vi.fn(),
      towing: vi.fn(),
      createTowing: vi.fn(),
      updateTowing: vi.fn(),
      replacements: vi.fn(),
      createReplacement: vi.fn(),
      replacementCandidates: vi.fn(),
      approveReplacement: vi.fn(),
      accidents: vi.fn(),
      createAccident: vi.fn(),
      insuranceClaims: vi.fn(),
      createInsuranceClaim: vi.fn(),
      updateInsuranceClaim: vi.fn(),
      configureDriverPortalAccess: vi.fn(),
      emergencyReports: vi.fn(),
      exportEmergencyReport: vi.fn(),
    },
  };
});

afterEach(cleanup);
afterEach(() => {
  vi.restoreAllMocks();
});

beforeEach(() => {
  window.history.replaceState(null, "", "/dashboard");
  vi.clearAllMocks();
  vi.mocked(ownerPanelApi.profile).mockResolvedValue({
    data: {
      id: "owner-1",
      name: "Fleet Owner",
      permissions: [
        "dashboard:view", "vehicles:view", "services:view",
        "bookings:view",
        "finance:view",
        "tracking:view",
        "tracking:manage",
        "emergency:view",
        "emergency:manage",
        "providers:manage",
        "replacements:manage",
        "claims:manage",
      ],
      unreadNotificationsCount: 0,
      preferences: { defaultDateRange: "thisMonth" },
    },
  });
  vi.mocked(ownerPanelApi.dashboard).mockResolvedValue({
    data: {
      summary: { totalVehicles: 2 },
      charts: {},
      filters: { vehicles: [], operators: [] },
    },
  });
  vi.mocked(ownerPanelApi.vehicles).mockResolvedValue({
    data: {
      vehicles: [
        { id: "v1", registrationNumber: "MH-12-P3-1001", category: "MUV" },
      ],
    },
  });
  vi.mocked(ownerPhase3Api.trackingVehicles).mockResolvedValue({
    data: {
      summary: { total: 1, live: 1, delayed: 0, offline: 0, notConnected: 0 },
      vehicles: [
        {
          vehicleId: "v1",
          registration: "MH-12-P3-1001",
          vehicleName: "Toyota Innova",
          category: "MUV",
          trackingStatus: "Live",
          movementState: "Moving",
          location: {
            latitude: 18.5204,
            longitude: 73.8567,
            speedKmh: 55,
            accuracyMeters: 10,
            locationSource: "GPS Hardware",
          },
          lastUpdatedAt: new Date().toISOString(),
        },
      ],
    },
  });
  vi.mocked(ownerPhase3Api.emergencyDashboard).mockResolvedValue({
    data: {
      kpis: {
        totalRunningVehicles: 1,
        vehiclesWithActiveTracking: 1,
        offlineVehicles: 0,
        activeEmergencyRequests: 1,
        openBreakdownCases: 1,
        openAccidentCases: 0,
        monthlyEmergencyExpensesPaise: 250000,
      },
      highPriorityAlerts: [
        {
          id: "inc-1",
          sosReference: "SOS-2026-001",
          vehicleRegistration: "MH-12-P3-1001",
          incidentType: "Mechanical Breakdown",
          severity: "Critical",
          status: "Reported",
          reportedAt: new Date().toISOString(),
        },
      ],
      recentSosRequests: [
        {
          id: "inc-1",
          sosReference: "SOS-2026-001",
          vehicleRegistration: "MH-12-P3-1001",
          incidentType: "Mechanical Breakdown",
          severity: "Critical",
          status: "Reported",
          reportedAt: new Date().toISOString(),
        },
      ],
      emergencyDirectory: [],
      activeIncidentTimeline: [],
    },
  });
  vi.mocked(ownerPhase3Api.incidents).mockResolvedValue({
    data: { items: [] },
  });
  vi.mocked(ownerPhase3Api.serviceProviders).mockResolvedValue({
    data: { items: [] },
  });
  vi.mocked(ownerPhase3Api.breakdowns).mockResolvedValue({
    data: { items: [] },
  });
  vi.mocked(ownerPhase3Api.mechanics).mockResolvedValue({
    data: { items: [] },
  });
  vi.mocked(ownerPhase3Api.towing).mockResolvedValue({ data: { items: [] } });
  vi.mocked(ownerPhase3Api.replacements).mockResolvedValue({
    data: { items: [] },
  });
});

it("exposes only owner SOS and removes operator-style emergency management navigation", async () => {
  render(
    <OwnerPortalShell
      user={{
        id: "u1",
        name: "Fleet Owner",
        role: "vehicle_owner",
        ownerPermissions: [
          "tracking:view",
          "tracking:manage",
          "emergency:view",
          "emergency:manage",
          "providers:manage",
          "replacements:manage",
          "claims:manage",
        ],
      }}
      onSignOut={() => {}}
    />,
  );

  expect(screen.queryByRole("button", { name: "Emergency" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "SOS - Contact Admin" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Send SOS to Admin" })).toBeTruthy());
  expect(screen.queryByRole("button", { name: "Live Fleet Tracking" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Emergency Control Centre" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Breakdowns" })).toBeNull();

});

it("does not submit fallback coordinates when device geolocation fails", async () => {
  vi.spyOn(driverPortalApi, "login").mockResolvedValue({
    accessToken: "test-token",
    driver: {},
  });
  vi.spyOn(driverPortalApi, "me").mockResolvedValue({
    data: {
      driver: { id: "driver-1", fullName: "Driver", portalShiftActive: true },
      assignedVehicle: { id: "v1", registrationNumber: "MH12TEST" },
      activeTrips: [],
      contacts: {},
      incidents: [],
    },
  });
  const submit = vi.spyOn(driverPortalApi, "submitLocation");
  const original = Object.getOwnPropertyDescriptor(navigator, "geolocation");
  Object.defineProperty(navigator, "geolocation", {
    configurable: true,
    value: {
      getCurrentPosition: (
        _success: unknown,
        failure: (error: Error) => void,
      ) => failure(new Error("Location permission denied")),
    },
  });
  try {
    const view = render(<DriverEmergencyApp onExit={() => {}} />);
    const inputs = view.container.querySelectorAll("input");
    fireEvent.change(inputs[0], { target: { value: "9812345678" } });
    fireEvent.change(inputs[1], { target: { value: "4321" } });
    fireEvent.submit(view.container.querySelector("form")!);
    await screen.findByRole("button", { name: /Send Ping/ });
    fireEvent.click(screen.getByRole("button", { name: /Send Ping/ }));
    await screen.findByText("Location permission denied");
    expect(submit).not.toHaveBeenCalled();
    expect((screen.getByLabelText("Lat") as HTMLInputElement).value).toBe("");
  } finally {
    if (original) Object.defineProperty(navigator, "geolocation", original);
    else Reflect.deleteProperty(navigator, "geolocation");
  }
});
