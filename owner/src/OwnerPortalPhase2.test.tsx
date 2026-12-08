// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ownerPanelApi } from "./api";
import { FleetOverviewPage } from "./features/fleet/FleetOverviewPage";
import { MaintenancePage } from "./features/maintenance/MaintenancePage";
import { VehicleProfitabilityPage } from "./features/expenses/ExpensesProfitabilityChallansPages";



vi.mock("./api", async () => {
  const actual = await vi.importActual<typeof import("./api")>("./api");
  return {
    ...actual,
    ownerPanelApi: {
      dashboard: vi.fn(),
      fleetOverview: vi.fn(),
      vehicles: vi.fn(),
      vehicleHealth: vi.fn(),
      vehicleDetail: vi.fn(),
      maintenanceList: vi.fn(),
      maintenanceSchedules: vi.fn(),
      documents: vi.fn(),
      insuranceList: vi.fn(),
      driversList: vi.fn(),
      driverAssignments: vi.fn(),
      staffAttendance: vi.fn(),
      staffSalary: vi.fn(),
      fuelList: vi.fn(),
      tyresAndBatteries: vi.fn(),
      inspections: vi.fn(),
      expenses: vi.fn(),
      profitability: vi.fn(),
      challans: vi.fn(),
      tolls: vi.fn(),
      reminders: vi.fn(),
      notifications: vi.fn(),
      profile: vi.fn(),
    },
  };
});

afterEach(cleanup);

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
        "settlements:view",
        "reports:export",
        "maintenance:view",
        "maintenance:manage",
        "documents:view",
        "documents:manage",
        "drivers:manage",
        "fuel:manage",
        "inspections:manage",
        "expenses:manage",
      ],
      unreadNotificationsCount: 1,
      preferences: { defaultDateRange: "thisMonth" },
    },
  });
  vi.mocked(ownerPanelApi.dashboard).mockResolvedValue({
    data: {
      summary: { totalVehicles: 2, activeVehicles: 2 },
      charts: {},
      filters: { vehicles: [], operators: [] },
    },
  });
  vi.mocked(ownerPanelApi.vehicles).mockResolvedValue({
    data: { vehicles: [{ id: "v1", registrationNumber: "MH-12-P2-1001" }] },
  });
});

it("keeps standalone legacy fleet components functional outside owner navigation", async () => {
  vi.mocked(ownerPanelApi.fleetOverview).mockResolvedValue({
    data: {
      kpis: {
        totalFleetVehicles: 4,
        activeVehicles: 3,
        availableVehicles: 2,
        underMaintenanceVehicles: 1,
        totalMaintenanceExpensesPaise: 250000,
        totalFuelExpensesPaise: 180000,
      },
      charts: {
        monthlyMaintenanceExpenses: [{ month: "2026-12", costPaise: 250000 }],
        vehicleWiseProfitability: [
          {
            vehicleId: "v1",
            registration: "MH-12-P2-1001",
            earningsPaise: 500000,
            expensesPaise: 250000,
            estimatedProfitPaise: 250000,
          },
        ],
      },
    },
  });
  vi.mocked(ownerPanelApi.maintenanceList).mockResolvedValue({
    data: {
      summary: { totalRecords: 1, totalCostPaise: 150000, totalDowntimeHours: 4 },
      items: [
        {
          id: "m1",
          serviceDate: "2026-12-03",
          vehicleRegistration: "MH-12-P2-1001",
          category: "Brake Maintenance",
          problemDescription: "Front pads",
          odometerKm: 50000,
          totalCostPaise: 150000,
          status: "Completed",
        },
      ],
    },
  });
  vi.mocked(ownerPanelApi.maintenanceSchedules).mockResolvedValue({ data: { items: [] } });
  vi.mocked(ownerPanelApi.profitability).mockResolvedValue({
    data: {
      summary: {
        grossTicketRevenuePaise: 900000,
        ownerEarningsPaise: 700000,
        totalRecordedExpensesPaise: 250000,
        estimatedOperatingProfitPaise: 450000,
      },
      vehicles: [],
    },
  });

  const view = render(<FleetOverviewPage />);


  await waitFor(() => {
    expect(screen.getAllByText("₹2,500.00").length).toBeGreaterThanOrEqual(1);
  });

  view.rerender(<MaintenancePage />);
  await waitFor(() => {
    expect(screen.getByText("Brake Maintenance")).toBeTruthy();
  });

  view.rerender(<VehicleProfitabilityPage />);
  await waitFor(() => {
    expect(screen.getByText("₹4,500.00")).toBeTruthy();
  });
});
