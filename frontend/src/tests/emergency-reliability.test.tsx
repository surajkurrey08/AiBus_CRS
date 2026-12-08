// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { EmergencyWorkflowPanel } from "../../../integrations/owner-emergency/EmergencyWorkflowPanel";
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
const data = {
  reservations: [
    {
      _id: "res",
      replacementRequestId: "req",
      vehicleId: "car",
      status: "Converted to Trip Assignment",
      capacity: 2,
      expiresAt: new Date().toISOString(),
      history: [],
    },
  ],
  allocations: [
    {
      _id: "passenger",
      reservationId: "res",
      passengerKey: "booking:0",
      seat: "1",
      status: "Journey Resumed",
    },
  ],
  clearances: [],
  operations: [],
  notifications: [],
  passengers: [],
};
it("routes operator safe arrival through the scoped backend workflow", async () => {
  vi.spyOn(window, "confirm").mockReturnValue(true);
  const request = vi.fn().mockResolvedValue({ data });
  render(
    <EmergencyWorkflowPanel
      request={request}
      base="/operator/emergency"
      canManage={true}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: /Emergency transfers/ }));
  await screen.findByText(/Reservation res/);
  fireEvent.click(screen.getByRole("button", { name: "Confirm safe arrival" }));
  await waitFor(() =>
    expect(
      request.mock.calls.some(
        ([path]) => path === "/operator/emergency/workflows/replacements/req",
      ),
    ).toBe(true),
  );
  expect(
    screen.queryByRole("button", { name: "Cleared for Service" }),
  ).toBeNull();
});
it("displays server rejection of an unsafe release without reporting success", async () => {
  vi.spyOn(window, "confirm").mockReturnValue(true);
  const request = vi.fn(async (_path: string, options?: RequestInit) => {
    if (options)
      throw Error(
        "Confirm arrival before releasing a vehicle carrying passengers",
      );
    return { data };
  });
  render(
    <EmergencyWorkflowPanel
      request={request}
      base="/operator/emergency"
      canManage={true}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: /Emergency transfers/ }));
  await screen.findByText(/Reservation res/);
  fireEvent.click(screen.getByRole("button", { name: "Release reservation" }));
  expect((await screen.findByRole("alert")).textContent).toContain(
    "Confirm arrival",
  );
  expect(screen.queryByRole("status")).toBeNull();
});
