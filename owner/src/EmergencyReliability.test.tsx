// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { EmergencyWorkflowPanel } from "../../integrations/owner-emergency/EmergencyWorkflowPanel";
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
      tripId: "trip",
      capacity: 2,
      status: "Confirmed",
      expiresAt: new Date().toISOString(),
      history: [],
    },
  ],
  allocations: [
    {
      _id: "allocation",
      reservationId: "res",
      passengerKey: "booking:0",
      seat: "1",
      status: "Transferring",
    },
  ],
  passengers: [
    {
      bookingId: "booking",
      tripId: "trip",
      passengerIndex: 0,
      seat: "1",
      reference: "PNR-KEEP",
    },
  ],
  clearances: [
    {
      _id: "clearance",
      vehicleId: "car",
      status: "Safety Hold",
      reason: "Accident",
      history: [],
    },
  ],
  operations: [
    {
      _id: "operation",
      kind: "replacementLifecycle",
      state: "Manual Intervention",
      attempts: 5,
      checkpoint: "Rolled Back",
      lastError: "Review required",
    },
  ],
  notifications: [
    {
      _id: "delivery",
      title: "SOS persisted",
      channel: "inApp",
      status: "Sent",
      attempts: 1,
      history: [],
    },
  ],
  inspections: [],
  repairs: [],
  documents: [],
};
async function open(request: any, props: any = {}) {
  render(
    <EmergencyWorkflowPanel
      request={request}
      base="/owner/emergency"
      canManage={true}
      canInspect={true}
      {...props}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: /Emergency transfers/ }));
  await screen.findByText(/Reservation res/);
}
it("records selected actual passenger boarding without altering a booking", async () => {
  vi.spyOn(window, "confirm").mockReturnValue(true);
  const request = vi.fn().mockResolvedValue({ data });
  await open(request);
  fireEvent.click(screen.getByLabelText(/Passenger booking:0/));
  fireEvent.click(
    screen.getByRole("button", { name: "Record selected boarding" }),
  );
  await waitFor(() =>
    expect(
      request.mock.calls.some(([path]) => path.endsWith("replacements/req")),
    ).toBe(true),
  );
  const call = request.mock.calls.find(
    ([, options]) => options?.method === "POST",
  );
  expect(JSON.parse(call![1].body)).toMatchObject({
    action: "record",
    allocationIds: ["allocation"],
    idempotencyKey: expect.any(String),
  });
  expect(call![0]).not.toContain("booking");
});
it("preserves operation identity after an uncertain transfer response", async () => {
  vi.spyOn(window, "confirm").mockReturnValue(true);
  const request = vi.fn(async (_path: string, options?: RequestInit) => {
    if (options) throw Error("Connection lost");
    return { data };
  });
  await open(request);
  fireEvent.click(screen.getByRole("button", { name: "Start transfer" }));
  await screen.findByRole("alert");
  fireEvent.click(screen.getByRole("button", { name: "Start transfer" }));
  await waitFor(() =>
    expect(request.mock.calls.filter(([, options]) => options).length).toBe(2),
  );
  const calls = request.mock.calls.filter(([, options]) => options);
  expect(calls[0][1]?.body).toBe(calls[1][1]?.body);
});
it("shows partial transfer, history and persisted notification receipt", async () => {
  vi.spyOn(window, "confirm").mockReturnValue(true);
  const request = vi.fn().mockResolvedValue({ data });
  await open(request);
  expect(screen.getByText(/0 boarded; 1 awaiting/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Acknowledge receipt" }));
  await waitFor(() =>
    expect(request).toHaveBeenCalledWith(
      "/owner/emergency/workflows/notifications/delivery/ack",
      expect.objectContaining({ method: "POST" }),
    ),
  );
});
it("hides transfer, retry and safety mutation controls for read-only owners", async () => {
  await open(vi.fn().mockResolvedValue({ data }), {
    canManage: false,
    canInspect: false,
  });
  expect(screen.queryByRole("button", { name: "Start transfer" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Retry operation" })).toBeNull();
  expect(
    screen.queryByRole("button", { name: "Cleared for Service" }),
  ).toBeNull();
});
it("requires confirmation before reservation release", async () => {
  vi.spyOn(window, "confirm").mockReturnValue(false);
  const request = vi.fn().mockResolvedValue({ data });
  await open(request);
  fireEvent.click(screen.getByRole("button", { name: "Release reservation" }));
  expect(request.mock.calls.filter(([, options]) => options)).toHaveLength(0);
});
