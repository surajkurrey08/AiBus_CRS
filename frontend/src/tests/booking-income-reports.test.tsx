// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { api, downloadBookingIncomeExport } from "../api/client";
import { BookingIncomeReports } from "../features/reports/BookingIncomeReports";

vi.mock("../api/client", () => ({
  api: vi.fn(),
  downloadBookingIncomeExport: vi.fn(),
}));

const sampleReport = {
  mode: "operator",
  disclaimer:
    "Net payable is a calculated sales amount after commission and approved cancellation adjustments — it is not a verified unpaid ledger balance or bank receipt.",
  appliedFilters: {
    dateBasis: "booking",
    from: "2026-12-01",
    to: "2026-12-31",
  },
  totals: {
    id: "totals",
    name: "All",
    bookingCount: 4,
    confirmedBookings: 2,
    pendingBookings: 1,
    failedBookings: 1,
    cancelledBookings: 0,
    seatsBooked: 3,
    confirmedAmountPaise: 180000,
    retainedCancellationPaise: 0,
    effectiveGrossPaise: 180000,
    commissionPaise: 10000,
    commissionReversedPaise: 0,
    netPayablePaise: 170000,
    pendingAmountPaise: 45000,
    failedAmountPaise: 50000,
  },
  byChannel: [
    {
      id: "agent",
      channel: "agent",
      name: "Agents",
      bookingCount: 1,
      confirmedBookings: 1,
      pendingBookings: 0,
      failedBookings: 0,
      cancelledBookings: 0,
      seatsBooked: 1,
      confirmedAmountPaise: 100000,
      commissionPaise: 10000,
      netPayablePaise: 90000,
    },
    {
      id: "api_partner",
      channel: "api_partner",
      name: "API Partners",
      bookingCount: 1,
      confirmedBookings: 1,
      pendingBookings: 0,
      failedBookings: 0,
      cancelledBookings: 0,
      seatsBooked: 2,
      confirmedAmountPaise: 80000,
      commissionPaise: 0,
      netPayablePaise: 80000,
    },
  ],
  byAgent: [
    {
      id: "staff:som-1",
      name: "som",
      subtitle: "Booking Agent",
      bookingCount: 1,
      confirmedBookings: 1,
      pendingBookings: 0,
      failedBookings: 0,
      cancelledBookings: 0,
      seatsBooked: 1,
      confirmedAmountPaise: 100000,
      retainedCancellationPaise: 0,
      commissionPaise: 10000,
      commissionReversedPaise: 0,
      netPayablePaise: 90000,
    },
  ],
  byApiPartner: [
    {
      id: "partner-x",
      name: "API Partner X",
      subtitle: "External API Partner",
      bookingCount: 1,
      confirmedBookings: 1,
      pendingBookings: 0,
      failedBookings: 0,
      cancelledBookings: 0,
      seatsBooked: 2,
      confirmedAmountPaise: 80000,
      commissionPaise: 0,
      netPayablePaise: 80000,
    },
  ],
  byVehicle: [],
  byRoute: [],
  filterOptions: {
    agents: [{ id: "staff:som-1", name: "som (Booking Agent)" }],
    apiPartners: [{ id: "partner-x", name: "API Partner X" }],
    vehicles: [],
    routes: [],
  },
  bookings: [
    {
      id: "b1",
      bookingId: "b1",
      reference: "AB-API-1",
      pnr: "PNR-API-1",
      bookingDateIst: "2026-12-01",
      journeyDateIst: "2026-12-15",
      vehicleRegistration: "MH12MT1001",
      vehicleType: "7-Passenger MUV",
      routeName: "Pune → Mumbai",
      seats: ["2L", "2R"],
      seatCount: 2,
      channel: "api_partner",
      channelLabel: "API Partners",
      actorName: "API Partner X",
      actorRole: "API Partner",
      status: "Confirmed",
      paymentStatus: "Paid",
      bookingAmountPaise: 80000,
      commissionPaise: 0,
      netAmountPaise: 80000,
    },
  ],
  pagination: { page: 1, limit: 25, total: 1, pages: 1 },
};

beforeEach(() => {
  window.history.replaceState(null, "", "/?view=standalone#reports");
  vi.mocked(api).mockResolvedValue({ data: sampleReport });
  vi.mocked(downloadBookingIncomeExport).mockResolvedValue(undefined);
});

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  window.history.replaceState(null, "", "/");
});

it("renders operator report totals, agent/partner drill-down, and Excel/PDF exports", async () => {
  render(<BookingIncomeReports />);

  expect(await screen.findByText("2 · 3 seats")).toBeTruthy();
  expect(screen.getByText("₹1,800.00")).toBeTruthy();
  expect(screen.getByText(/not a verified unpaid ledger balance/i)).toBeTruthy();

  // Switch to Agents summary and verify net payable after commission & auto-scoped export
  fireEvent.click(screen.getByRole("tab", { name: /Agents/i }));
  expect(screen.getByRole("button", { name: "som" })).toBeTruthy();
  expect(screen.getByText("₹900.00")).toBeTruthy();
  expect(
    (screen.getByLabelText("Export report scope") as HTMLSelectElement).value,
  ).toBe("agents");

  fireEvent.click(screen.getByRole("button", { name: /Excel/i }));
  await waitFor(() =>
    expect(downloadBookingIncomeExport).toHaveBeenCalledWith(
      "agents",
      "xlsx",
      expect.any(Object),
    ),
  );

  // Click som to drill into Booking Details filtered by som (keeps Agents scope)
  fireEvent.click(screen.getByRole("button", { name: "som" }));
  await waitFor(() =>
    expect(api).toHaveBeenLastCalledWith(
      expect.stringContaining("agentId=staff%3Asom-1"),
      expect.anything(),
    ),
  );
  expect(
    (screen.getByLabelText("Export report scope") as HTMLSelectElement).value,
  ).toBe("agents");
  fireEvent.click(screen.getByRole("button", { name: /Excel/i }));
  await waitFor(() =>
    expect(downloadBookingIncomeExport).toHaveBeenLastCalledWith(
      "agents",
      "xlsx",
      expect.objectContaining({ agentId: "staff:som-1" }),
    ),
  );
  expect(screen.getByRole("button", { name: "PNR-API-1" })).toBeTruthy();

  // Click booking row to inspect details modal
  fireEvent.click(screen.getByRole("button", { name: "PNR-API-1" }));
  expect(screen.getByRole("region", { name: "Selected booking breakdown" })).toBeTruthy();

  // Manual scope override to Booking details still exports details
  fireEvent.change(screen.getByLabelText("Export report scope"), {
    target: { value: "details" },
  });
  fireEvent.click(screen.getByRole("button", { name: /Excel/i }));
  await waitFor(() =>
    expect(downloadBookingIncomeExport).toHaveBeenLastCalledWith(
      "details",
      "xlsx",
      expect.any(Object),
    ),
  );

  fireEvent.click(screen.getByRole("button", { name: /PDF/i }));
  await waitFor(() =>
    expect(downloadBookingIncomeExport).toHaveBeenLastCalledWith(
      "details",
      "pdf",
      expect.any(Object),
    ),
  );
});

it("opens dedicated sub-pages with browser history sync and Back navigation for channel options", async () => {
  render(<BookingIncomeReports />);
  expect(await screen.findByText("2 · 3 seats")).toBeTruthy();

  // Clicking Agents channel row opens a dedicated Agents view and pushes history
  fireEvent.click(screen.getByRole("button", { name: "Agents" }));
  expect(
    await screen.findByRole("heading", {
      name: "Agents — Booking & Income Report",
    }),
  ).toBeTruthy();
  expect(window.location.search).toContain("view=standalone");
  expect(window.location.search).toContain("rDrill=1");
  expect(window.location.search).toContain("rChannel=agent");
  expect(window.location.hash).toBe("#reports");
  expect(screen.getByRole("button", { name: "Back to Reports" })).toBeTruthy();
  expect(screen.queryByRole("tab", { name: /Vehicles/i })).toBeNull();

  // Simulating Browser Back returns to the Channels summary view
  window.history.back();
  await waitFor(() =>
    expect(
      screen.getByRole("heading", { name: "Booking & Income Reports" }),
    ).toBeTruthy(),
  );
  expect(screen.getByRole("tab", { name: /Vehicles/i })).toBeTruthy();

  // Clicking API Partners opens its dedicated page and Back button returns
  fireEvent.click(screen.getByRole("button", { name: "API Partners" }));
  expect(
    await screen.findByRole("heading", {
      name: "API Partners — Booking & Income Report",
    }),
  ).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Back to Reports" }));
  expect(
    screen.getByRole("heading", { name: "Booking & Income Reports" }),
  ).toBeTruthy();
});
