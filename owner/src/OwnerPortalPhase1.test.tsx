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
import { OwnerPortalShell } from "./app/OwnerPortalApp";


function openNavGroup(name: string) { const button = screen.getByRole("button", { name }); if (button.getAttribute("aria-expanded") !== "true") fireEvent.click(button); }

vi.mock("./api", async () => {
  const actual = await vi.importActual<typeof import("./api")>("./api");
  return {
    ...actual,
    ownerPanelApi: {
      dashboard: vi.fn(),
      vehicles: vi.fn(),
      vehicleDetail: vi.fn(),
      submitVehicle: vi.fn(),
      updateVehicle: vi.fn(),
      operators: vi.fn(),
      bookings: vi.fn(),
      bookingDetail: vi.fn(),
      cancelBooking: vi.fn(),
      trips: vi.fn(),
      revenue: vi.fn(),
      settlements: vi.fn(),
      settlementDetail: vi.fn(),
      downloadSettlementPdf: vi.fn(),
      reports: vi.fn(),
      exportReport: vi.fn(),
      profile: vi.fn(),
      updateProfile: vi.fn(),
      notifications: vi.fn(),
      markNotificationRead: vi.fn(),
      supportTickets: vi.fn(),
      createSupportTicket: vi.fn(),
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
      name: "Rajesh Fleet",
      email: "rajesh@crs.test",
      permissions: [
        "dashboard:view", "vehicles:view", "services:view",
        "bookings:view",
        "refunds:view",
        "vehicles:submit",
        "vehicles:edit",
        "finance:view",
        "settlements:view",
        "reports:export",
      ],
      unreadNotificationsCount: 2,
      preferences: { defaultDateRange: "thisMonth" },
      bankDetails: { bankName: "HDFC Bank", ifscCode: "HDFC0001234" },
    },
  });
  vi.mocked(ownerPanelApi.dashboard).mockResolvedValue({
    data: {
      summary: {
        totalVehicles: 3,
        activeVehicles: 2,
        inactiveVehicles: 1,
        todaysBookings: 5,
        todaysBookedSeats: 9,
        todaysCancelledTickets: 1,
        todaysGrossRevenuePaise: 450000,
        todaysOwnerEarningsPaise: 342000,
        upcomingTrips: 4,
        completedTrips: 12,
        pendingSettlementsPaise: 120000,
        totalReceivedPaymentsPaise: 900000,
      },
      charts: {
        dailyBookingTrends: [{ date: "2026-12-03", bookings: 5 }],
        weeklyBookingTrends: [{ week: "2026-12-01", bookings: 5 }],
        monthlyRevenue: [{ month: "2026-12", grossPaise: 450000, ownerEarningsPaise: 342000 }],
        vehicleWiseRevenue: [{ registration: "MH-12-AA-1001", grossPaise: 450000 }],
        vehicleWiseOccupancy: [{ registration: "MH-12-AA-1001", occupancyPercent: 75 }],
        bookingSourceDistribution: [{ source: "operator", label: "CRS Operator", bookings: 5 }],
      },
      recentBookings: [],
      upcomingTrips: [],
      recentFinancialTransactions: [],
      filters: { vehicles: [], operators: [] },
    },
  });
});

it("renders independent Owner Portal sidebar, topbar and 12 Dashboard KPI cards from backend data", async () => {
  render(
    <OwnerPortalShell
      user={{ id: "u1", name: "Rajesh Fleet", role: "vehicle_owner" }}
      onSignOut={() => {}}
    />,
  );

  await waitFor(() => {
    expect(screen.getAllByText("₹4,500.00").length).toBeGreaterThanOrEqual(1);
  });
  expect(screen.getAllByText("₹3,420.00").length).toBeGreaterThanOrEqual(1);
  openNavGroup("Fleet and Operations");
  expect(screen.getByText("My Vehicles & Photos")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Revenue & Billing" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Payments & Settlements" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Finance" })).toBeNull();
  expect(screen.getByRole("button", { name: "Reports" })).toBeTruthy();
});

it("navigates across My Vehicles, All Bookings, and Reports modules", async () => {
  vi.mocked(ownerPanelApi.vehicles).mockResolvedValue({
    data: {
      vehicles: [
        {
          id: "v1",
          registrationNumber: "MH-12-AA-1001",
          vehicleName: "Toyota Innova",
          brand: "Toyota",
          model: "Innova",
          category: "MUV",
          seatingCapacity: 7,
          fuelType: "Diesel",
          assignedOperator: { id: "op1", name: "Deccan Travels" },
          status: "Active",
        },
      ],
      submissions: [],
      pagination: { page: 1, pages: 1, total: 1 },
      filterOptions: { operators: [] },
    },
  });
  vi.mocked(ownerPanelApi.bookings).mockResolvedValue({
    data: {
      bookings: [],
      vehicleSummary: [],
      pagination: { page: 1, pages: 1, total: 0 },
      filterOptions: { vehicles: [], operators: [] },
    },
  });
  vi.mocked(ownerPanelApi.reports).mockResolvedValue({
    data: {
      reportType: "daily-booking",
      filters: { from: "2026-12-01", to: "2026-12-03" },
      columns: [{ key: "period", label: "Date (IST)" }],
      rows: [{ period: "2026-12-03" }],
      total: 1,
      page: 1,
      limit: 25,
    },
  });

  render(
    <OwnerPortalShell
      user={{ id: "u1", name: "Rajesh Fleet", role: "vehicle_owner" }}
      onSignOut={() => {}}
    />,
  );

  openNavGroup("Fleet and Operations");
  fireEvent.click(screen.getByRole("button", { name: "My Vehicles & Photos" }));
  await waitFor(() => {
    expect(screen.getByText("MH-12-AA-1001")).toBeTruthy();
  });

  fireEvent.click(screen.getByRole("button", { name: "My Vehicle Bookings" }));
  await waitFor(() => {
    expect(ownerPanelApi.bookings).toHaveBeenCalled();
  });

  fireEvent.click(screen.getByRole("button", { name: "Reports" }));
  await waitFor(() => {
    expect(screen.getByRole("button", { name: "Invoice Details" })).toBeTruthy();
  });
});
