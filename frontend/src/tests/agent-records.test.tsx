// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { api } from "../api/client";
import { AgentRecordsPage } from "../features/agents/AgentRecordsPage";

vi.mock("../api/client", () => ({ api: vi.fn() }));

it("lists agents without bookings and opens only the selected agent's dated records", async () => {
  vi.mocked(api).mockImplementation(async path =>
    path.startsWith("/operator/agents?")
      ? { data: [
          { id: "one", agencyName: "First Agency", status: "Active" },
          { id: "two", agencyName: "Second Agency", status: "Suspended" },
        ] }
      : { data: { page: 1, pages: 1, bookings: [], totals: [] } },
  );
  render(<AgentRecordsPage staff={[
    { _id: "staff-a", name: "Internal Booking Agent", role: "booking_staff", active: true },
    { _id: "manager-a", name: "Internal Manager", role: "manager", active: true },
  ]} />);
  expect(await screen.findByRole("button", { name: /First Agency/ })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: /Second Agency/ }));
  expect(await screen.findByRole("heading", { name: "Second Agency" })).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Booked from (IST)"), { target: { value: "2020-01-01" } });
  fireEvent.change(screen.getByLabelText("Booked to (IST)"), { target: { value: "2020-01-31" } });
  fireEvent.click(screen.getByRole("button", { name: "Apply dates" }));
  await waitFor(() => expect(api).toHaveBeenLastCalledWith(
    "/operator/agents/two/records?from=2020-01-01&to=2020-01-31&page=1", expect.anything(),
  ));
  fireEvent.click(screen.getByRole("button", { name: "Back to agents" }));
  expect(screen.getByRole("button", { name: /First Agency/ })).toBeTruthy();
  expect(screen.queryByRole("button", { name: /Internal Manager/ })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /Internal Booking Agent/ }));
  await waitFor(() => expect(api).toHaveBeenLastCalledWith(
    expect.stringMatching(/^\/operator\/staff\/staff-a\/booking-records\?/), expect.anything(),
  ));
});
