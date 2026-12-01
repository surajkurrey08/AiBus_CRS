// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  api,
  downloadPlatformBookingIncomeExport,
} from "../api/client";
import { PlatformBookingIncomeReports } from "../features/platform/PlatformBookingIncomeReports";

vi.mock("../api/client", () => ({
  api: vi.fn(),
  downloadPlatformBookingIncomeExport: vi.fn(),
  downloadPlatformCsv: vi.fn(),
  logout: vi.fn(),
  authState: () => ({ accessToken: "", user: null }),
  subscribeAuth: () => () => {},
}));

const adminReport = {
  financeRestricted: false,
  disclaimer:
    "Net payable is a calculated sales amount after commission and approved cancellation adjustments — it is not a verified unpaid ledger balance or bank receipt.",
  platformIncomeDisclaimer:
    "CRS platform income includes only configured/posted platform commission ledger entries. Ticket gross value is never counted as platform income.",
  appliedFilters: { dateBasis: "booking", from: "2026-12-01", to: "2026-12-31" },
  totals: {
    id: "totals",
    name: "All",
    bookingCount: 3,
    confirmedBookings: 3,
    pendingBookings: 0,
    failedBookings: 0,
    cancelledBookings: 0,
    seatsBooked: 4,
    confirmedAmountPaise: 250000,
    commissionPaise: 10000,
    commissionReversedPaise: 0,
    netPayablePaise: 237500,
    platformIncomePaise: 2500,
  },
  byChannel: [
    {
      id: "operator_counter",
      channel: "operator_counter",
      name: "Operator Counter",
      bookingCount: 1,
      confirmedBookings: 1,
      pendingBookings: 0,
      failedBookings: 0,
      cancelledBookings: 0,
      seatsBooked: 2,
      confirmedAmountPaise: 120000,
      commissionPaise: 0,
      netPayablePaise: 120000,
      platformIncomePaise: 0,
    },
    {
      id: "api_partner",
      channel: "api_partner",
      name: "API Partners",
      bookingCount: 2,
      confirmedBookings: 2,
      pendingBookings: 0,
      failedBookings: 0,
      cancelledBookings: 0,
      seatsBooked: 2,
      confirmedAmountPaise: 130000,
      commissionPaise: 10000,
      netPayablePaise: 117500,
      platformIncomePaise: 2500,
    },
  ],
  byOperator: [
    {
      id: "op-maven",
      name: "MavenTech Pune",
      bookingCount: 3,
      confirmedBookings: 3,
      pendingBookings: 0,
      failedBookings: 0,
      cancelledBookings: 0,
      seatsBooked: 4,
      confirmedAmountPaise: 250000,
      commissionPaise: 10000,
      netPayablePaise: 237500,
      platformIncomePaise: 2500,
    },
  ],
  byApiPartner: [
    {
      id: "partner-x",
      name: "API Partner X",
      bookingCount: 2,
      confirmedBookings: 2,
      pendingBookings: 0,
      failedBookings: 0,
      cancelledBookings: 0,
      seatsBooked: 2,
      confirmedAmountPaise: 130000,
      commissionPaise: 10000,
      netPayablePaise: 117500,
      platformIncomePaise: 2500,
    },
  ],
  byAgent: [],
  filterOptions: {
    operators: [{ id: "op-maven", name: "MavenTech Pune" }],
    agents: [],
    apiPartners: [{ id: "partner-x", name: "API Partner X" }],
  },
  bookings: [],
  pagination: { page: 1, limit: 25, total: 0, pages: 1 },
};

beforeEach(() => {
  window.history.replaceState(null, "", "/#platform-reports");
  vi.mocked(api).mockResolvedValue({ data: adminReport });
  vi.mocked(downloadPlatformBookingIncomeExport).mockResolvedValue(undefined);
});

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  window.history.replaceState(null, "", "/");
});

it("displays separated platform metrics, operator breakdown, and triggers Admin Excel/PDF exports", async () => {
  render(<PlatformBookingIncomeReports />);

  expect(await screen.findByText("3 conf · 4 seats")).toBeTruthy();
  expect(screen.getAllByText("₹2,500.00").length).toBeGreaterThan(0);
  expect(screen.getAllByText("₹25.00").length).toBeGreaterThan(0);
  expect(screen.getByText(/Ticket gross value is never counted as platform income/i)).toBeTruthy();

  // Drill into MavenTech Pune operator
  fireEvent.click(screen.getByRole("button", { name: "MavenTech Pune" }));
  await waitFor(() =>
    expect(api).toHaveBeenLastCalledWith(
      expect.stringContaining("operatorId=op-maven"),
      expect.anything(),
    ),
  );
  expect(
    screen.getByRole("heading", { name: "MavenTech Pune — Platform Report" }),
  ).toBeTruthy();
  expect(window.location.search).toContain("pOp=op-maven");

  fireEvent.click(screen.getByRole("button", { name: /Excel/i }));
  await waitFor(() =>
    expect(downloadPlatformBookingIncomeExport).toHaveBeenCalledWith(
      "summary",
      "xlsx",
      expect.any(Object),
    ),
  );

  fireEvent.click(screen.getByRole("button", { name: /PDF/i }));
  await waitFor(() =>
    expect(downloadPlatformBookingIncomeExport).toHaveBeenCalledWith(
      "summary",
      "pdf",
      expect.any(Object),
    ),
  );

  // Switching to Agents tab syncs export scope to agents
  fireEvent.click(screen.getByRole("tab", { name: /Agents/i }));
  expect(
    (screen.getByLabelText("Admin export scope") as HTMLSelectElement).value,
  ).toBe("agents");

  // Back returns to Platform Booking & Income Reports root
  fireEvent.click(
    screen.getByRole("button", { name: "Back to Platform Reports" }),
  );
  expect(
    screen.getByRole("heading", { name: "Platform Booking & Income Reports" }),
  ).toBeTruthy();
});
