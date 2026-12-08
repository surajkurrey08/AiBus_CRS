// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { api, ownerCounterApi } from "./api";
import { VehicleOwnerPanel } from "./VehicleOwnerPanel";
import { OwnerBookingCounter } from "./OwnerBookingCounter";

vi.mock("./api", () => ({
  accessToken: () => "",
  subscribeAuth: () => () => {},
  api: vi.fn(),
  ownerCounterApi: {
    cities: vi.fn(),
    trips: vi.fn(),
    seats: vi.fn(),
    quote: vi.fn(),
    hold: vi.fn(),
    releaseHold: vi.fn(),
    createBooking: vi.fn(),
    confirmDirect: vi.fn(),
    cancelBooking: vi.fn(),
  },
}));
afterEach(cleanup);

it.each(["Custom Car", "Mini Bus", "Bus"])(
  "uses vehicle type %s rather than CS seat numbers to choose the cabin",
  async (busType) => {
    vi.mocked(api).mockResolvedValue({ data: [] });
    vi.mocked(ownerCounterApi.cities).mockResolvedValue({
      data: { cities: ["Pune", "Mumbai"], destinationsByOrigin: {} },
    });
    vi.mocked(ownerCounterApi.trips).mockResolvedValue({ data: [{
      id: "trip-layout", routeId: "route", busId: "vehicle",
      route: "Pune → Mumbai", source: "Pune", destination: "Mumbai",
      boarding: [], dropping: [], busName: "Test vehicle", registration: "MH05AS0020",
      busType, journeyDate: "2031-12-09", departureAt: "2031-12-09T03:30:00.000Z",
      bookingOpen: true, availableSeats: 1, totalSeats: 1, baseFarePaise: 50000,
    }] });
    vi.mocked(ownerCounterApi.seats).mockResolvedValue({ data: {
      tripId: "trip-layout", status: "Scheduled", inventoryOwner: "internal",
      seats: [
        { number: "D", deck: "lower", row: 1, column: 3, category: "driver", farePaise: 0, isDriver: true, isBookable: false, state: "blocked" },
        { number: "CS-1", deck: "lower", row: 1, column: 1, category: "seater", farePaise: 50000, isBookable: true, state: "available" },
      ],
    } });
    const { container } = render(<OwnerBookingCounter />);
    await screen.findByRole("button", { name: /CS-1, available/ });
    expect(!!container.querySelector(".owner-car-blueprint-svg")).toBe(busType === "Custom Car");
    expect(!!screen.queryByRole("group", { name: "Mini bus seat layout" })).toBe(busType === "Mini Bus");
  },
);

it("renders 0-based saved SUV/MUV (6+1) custom car layout across all rows in owner counter", async () => {
  vi.mocked(api).mockResolvedValue({ data: [] });
  vi.mocked(ownerCounterApi.cities).mockResolvedValue({
    data: { cities: ["Pune", "Mumbai"], destinationsByOrigin: {} },
  });
  vi.mocked(ownerCounterApi.trips).mockResolvedValue({
    data: [{
      id: "trip-muv-6", routeId: "route", busId: "vehicle",
      route: "Pune → Mumbai", source: "Pune", destination: "Mumbai",
      boarding: [], dropping: [], busName: "MUV 6+1", registration: "MH05AS0061",
      busType: "Custom Car", journeyDate: "2031-12-09", departureAt: "2031-12-09T03:30:00.000Z",
      bookingOpen: true, availableSeats: 6, totalSeats: 6, baseFarePaise: 50000,
    }],
  });
  vi.mocked(ownerCounterApi.seats).mockResolvedValue({
    data: {
      tripId: "trip-muv-6", status: "Scheduled", inventoryOwner: "internal",
      seats: [
        { number: "D", deck: "lower", row: 0, column: 2, category: "seater", farePaise: 0, isDriver: true, isBookable: false, state: "blocked" },
        { number: "CS-1", deck: "lower", row: 0, column: 0, category: "seater", farePaise: 50000, isBookable: true, state: "available" },
        { number: "CS-3", deck: "lower", row: 1, column: 0, category: "seater", farePaise: 50000, isBookable: true, state: "available" },
        { number: "CS-2", deck: "lower", row: 1, column: 2, category: "seater", farePaise: 50000, isBookable: true, state: "available" },
        { number: "CS-5", deck: "lower", row: 2, column: 0, category: "seater", farePaise: 50000, isBookable: true, state: "available" },
        { number: "CS-4", deck: "lower", row: 2, column: 2, category: "seater", farePaise: 50000, isBookable: true, state: "available" },
        { number: "CS-6", deck: "lower", row: 3, column: 1, category: "seater", farePaise: 50000, isBookable: true, state: "available" },
      ],
    },
  });
  const { container } = render(<OwnerBookingCounter />);
  await screen.findByRole("button", { name: /^CS-6, available/ });
  expect(container.querySelector(".owner-car-blueprint.is-muv")).toBeTruthy();
  expect((screen.getByRole("button", { name: /^D,/ }) as HTMLButtonElement).disabled).toBe(true);
  for (let i = 1; i <= 6; i += 1) {
    expect(screen.getByRole("button", { name: new RegExp(`^CS-${i}, available`) })).toBeTruthy();
  }
});

it("shows assigned vehicles and occupancy and filters trips using an IST date range", async () => {
  vi.mocked(api).mockResolvedValue({
    data: {
      vehicles: [
        {
          id: "vehicle",
          registration: "MH05AS0001",
          name: "Force Traveller",
          category: "Mini Bus",
          capacity: 12,
          status: "Active",
        },
      ],
      trips: [
        {
          id: "trip",
          route: "Pune to Solapur",
          departureAt: "2031-12-09T02:30:00.000Z",
          status: "Scheduled",
          capacity: 12,
          bookedSeats: 3,
        },
      ],
      totalTrips: 1,
    },
  });
  render(
    <VehicleOwnerPanel
      user={{ id: "owner", name: "Owner A", role: "vehicle_owner" }}
      onSignOut={vi.fn()}
    />,
  );
  expect(
    screen.getByAltText("CRS — Central Reservation System"),
  ).toBeTruthy();
  expect(screen.queryByText(/\baibus\b/i)).toBeNull();
  expect(await screen.findByText("MH05AS0001")).toBeTruthy();
  expect(screen.getByText("3 / 12 booked")).toBeTruthy();
  expect(screen.getByText(/8:00.*IST/)).toBeTruthy();
  fireEvent.change(screen.getByLabelText("To"), {
    target: { value: "2031-12-31" },
  });
  fireEvent.change(screen.getByLabelText("From"), {
    target: { value: "2031-12-01" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Apply dates" }));
  await waitFor(() =>
    expect(api).toHaveBeenLastCalledWith(
      "/owner/overview?from=2031-12-01&to=2031-12-31&page=1",
      expect.anything(),
    ),
  );
});

it("keeps the legacy owner workspace view-only without counter or booking actions", async () => {
  vi.mocked(api).mockResolvedValue({ data: { vehicles: [], trips: [], totalTrips: 0 } });
  render(<VehicleOwnerPanel user={{ id: "owner", name: "Owner A", role: "vehicle_owner" }} onSignOut={vi.fn()} />);
  expect(await screen.findByRole("heading", { name: "Vehicle Owner Dashboard" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Booking counter" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Book seats" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Confirm booking" })).toBeNull();
});
