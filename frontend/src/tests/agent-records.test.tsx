// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { api, downloadBookingIncomeExport } from "../api/client";
import { AgentRecordsPage } from "../features/agents/AgentRecordsPage";

vi.mock("../api/client", () => ({
  api: vi.fn(),
  downloadBookingIncomeExport: vi.fn().mockResolvedValue(undefined),
}));

afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "/");
});

it("lists agents without bookings and opens only the selected agent's dated records", async () => {
  vi.mocked(api).mockImplementation(async (path) =>
    path.startsWith("/operator/agents?")
      ? {
          data: [
            { id: "one", agencyName: "First Agency", status: "Active" },
            { id: "two", agencyName: "Second Agency", status: "Suspended" },
          ],
        }
      : { data: { page: 1, pages: 1, bookings: [], totals: [] } },
  );
  render(
    <AgentRecordsPage
      staff={[
        {
          _id: "staff-a",
          name: "Internal Booking Agent",
          role: "booking_staff",
          active: true,
        },
        {
          _id: "manager-a",
          name: "Internal Manager",
          role: "manager",
          active: true,
        },
      ]}
    />,
  );
  expect(
    await screen.findByRole("button", { name: /First Agency/ }),
  ).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: /Second Agency/ }));
  expect(
    await screen.findByRole("heading", { name: "Second Agency" }),
  ).toBeTruthy();
  await waitFor(() =>
    expect(api).toHaveBeenLastCalledWith(
      "/operator/agents/two/records?page=1",
      expect.anything(),
    ),
  );
  fireEvent.change(screen.getByLabelText("Booked from (IST)"), {
    target: { value: "2020-01-01" },
  });
  fireEvent.change(screen.getByLabelText("Booked to (IST)"), {
    target: { value: "2020-01-31" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Apply dates" }));
  await waitFor(() =>
    expect(api).toHaveBeenLastCalledWith(
      "/operator/agents/two/records?from=2020-01-01&to=2020-01-31&page=1",
      expect.anything(),
    ),
  );
  fireEvent.click(screen.getByRole("button", { name: "All history" }));
  await waitFor(() =>
    expect(api).toHaveBeenLastCalledWith(
      "/operator/agents/two/records?page=1",
      expect.anything(),
    ),
  );
  fireEvent.change(screen.getByLabelText("Search bookings"), {
    target: { value: "AI-TEST" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Search" }));
  await waitFor(() =>
    expect(api).toHaveBeenLastCalledWith(
      "/operator/agents/two/records?page=1&q=AI-TEST",
      expect.anything(),
    ),
  );
  fireEvent.click(screen.getByRole("button", { name: "Back to agents" }));
  fireEvent.change(screen.getByLabelText("Search agents"), {
    target: { value: "Internal Booking" },
  });
  expect(screen.queryByRole("button", { name: /First Agency/ })).toBeNull();
  fireEvent.change(screen.getByLabelText("Search agents"), {
    target: { value: "" },
  });
  expect(screen.getByRole("button", { name: /First Agency/ })).toBeTruthy();
  expect(screen.queryByRole("button", { name: /Internal Manager/ })).toBeNull();
  fireEvent.click(
    screen.getByRole("button", { name: /Internal Booking Agent/ }),
  );
  await waitFor(() =>
    expect(api).toHaveBeenLastCalledWith(
      expect.stringMatching(/^\/operator\/staff\/staff-a\/booking-records\?/),
      expect.anything(),
    ),
  );
});

it("lets operator cancel a confirmed booking from agent booking history", async () => {
  vi.mocked(api).mockImplementation(async (path, options) => {
    if (path.startsWith("/operator/agents?")) {
      return {
        data: [{ id: "one", agencyName: "First Agency", status: "Active" }],
      };
    }
    if (
      options?.method === "POST" &&
      path === "/operator/bookings/bk-hist-1/cancel"
    ) {
      return {
        data: {
          bookingId: "bk-hist-1",
          status: "Cancelled",
          releasedSeats: ["2L"],
        },
      };
    }
    return {
      data: {
        page: 1,
        pages: 1,
        totals: [{ count: 1, confirmed: 1, amountPaise: 50000 }],
        bookings: [
          {
            id: "bk-hist-1",
            pnr: "AI-HIST-1",
            reference: "AB-HIST-1",
            createdAt: "2030-12-01T10:00:00.000Z",
            actor: { label: "Travel Agent", name: "First Agency" },
            trip: {
              routeName: "Pune -> Mumbai",
              carRegistration: "MH12AB1234",
              journeyDate: "2030-12-05",
            },
            status: "Confirmed",
            paymentStatus: "Paid",
            passengers: [{ name: "Amit Shah", seat: "2L" }],
            totalPaise: 50000,
          },
        ],
      },
    };
  });

  render(<AgentRecordsPage staff={[]} />);
  fireEvent.click(await screen.findByRole("button", { name: /First Agency/ }));
  fireEvent.click(await screen.findByRole("button", { name: "Cancel ticket" }));
  fireEvent.change(screen.getByLabelText("Cancellation reason"), {
    target: { value: "Passenger requested" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Confirm cancellation" }));

  await waitFor(() =>
    expect(api).toHaveBeenCalledWith(
      "/operator/bookings/bk-hist-1/cancel",
      expect.objectContaining({ method: "POST" }),
    ),
  );
  expect(await screen.findByText(/Seats released for rebooking/i)).toBeTruthy();
});

it("displays agent-wise booking counts, commission cut, and net receivable in operator summary", async () => {
  vi.mocked(api).mockImplementation(async (path) => {
    if (path.startsWith("/operator/agents/summary")) {
      return {
        data: {
          agents: [
            {
              id: "staff-som",
              kind: "staff",
              name: "som",
              email: "som@aibus.test",
              status: "Active",
              commissionType: "Percent",
              commissionRate: 1000,
              totalBookings: 3,
              confirmedBookings: 2,
              pendingBookings: 1,
              cancelledBookings: 0,
              confirmedAmountPaise: 100000,
              commissionCutPaise: 10000,
              netPayablePaise: 90000,
            },
          ],
          totals: {
            totalAgents: 1,
            activeAgents: 1,
            totalBookings: 3,
            confirmedBookings: 2,
            pendingBookings: 1,
            cancelledBookings: 0,
            confirmedAmountPaise: 100000,
            commissionCutPaise: 10000,
            netPayablePaise: 90000,
          },
        },
      };
    }
    if (path.startsWith("/operator/agents?")) {
      return { data: [] };
    }
    return { data: { page: 1, pages: 1, bookings: [], totals: [] } };
  });

  render(
    <AgentRecordsPage
      staff={[
        {
          _id: "staff-som",
          name: "som",
          email: "som@aibus.test",
          role: "booking_staff",
          active: true,
          commissionType: "Percent",
          commissionRate: 1000,
        },
      ]}
    />,
  );

  expect(await screen.findByText(/Agent Commission Cut/i)).toBeTruthy();
  expect(screen.getByText(/2 confirmed/i)).toBeTruthy();
  expect(screen.getByText(/- ₹100\.00/)).toBeTruthy();
  expect(screen.getAllByText(/₹900\.00/)).toHaveLength(2);

  fireEvent.click(screen.getByRole("button", { name: /Excel/i }));
  await waitFor(() =>
    expect(downloadBookingIncomeExport).toHaveBeenCalledWith("agents", "xlsx", {
      dateBasis: "booking",
    }),
  );

  fireEvent.click(screen.getByRole("button", { name: /som/ }));
  expect(await screen.findByRole("heading", { name: "som" })).toBeTruthy();
  expect(window.location.search).toContain("aId=staff-som");
  fireEvent.click(screen.getByRole("button", { name: /Excel/i }));
  await waitFor(() =>
    expect(downloadBookingIncomeExport).toHaveBeenLastCalledWith("agents", "xlsx", {
      dateBasis: "booking",
      agentId: "staff:staff-som",
    }),
  );

  fireEvent.click(screen.getByRole("button", { name: "Back to agents" }));
  expect(await screen.findByText(/Agent Commission Cut/i)).toBeTruthy();
});
