// @vitest-environment jsdom
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { CarTripMaster } from "../features/car-trip-master/CarTripMaster";
import { api } from "../api/client";

vi.mock("../api/client", () => ({ api: vi.fn() }));
vi.mock("../context/WorkspaceContext", () => ({
  useWorkspace: () => ({
    demo: false,
    revision: 0,
    user: { role: "operator_admin", permissions: ["read", "routes:write", "fleet:write"] },
    records: { routes: [] },
    notify: vi.fn(),
    refresh: vi.fn(),
  }),
}));

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute("open");
  };
});

afterEach(cleanup);
beforeEach(() => vi.clearAllMocks());

it("locks CarTripMaster Schedule Trip submit button when vehicle document compliance is not approved", async () => {
  vi.mocked(api).mockImplementation(async (url: string) => {
    if (url.includes("/operator/cars")) {
      return {
        data: [
          {
            _id: "car-locked-1",
            registrationNumber: "MH12LOCKED1",
            make: "Toyota",
            model: "Innova",
            vehicleCategory: "7-Passenger MUV",
            bookablePassengerCapacity: 7,
            totalPhysicalSeats: 8,
            status: "Active",
          },
        ],
      } as any;
    }
    if (url.includes("/operator/routes")) {
      return {
        data: [{ _id: "route-1", source: "Pune", destination: "Mumbai", distanceKm: 150, status: "Active" }],
      } as any;
    }
    if (url.includes("/operator/fleet/compliance-status")) {
      return {
        data: {
          vehicles: [
            {
              vehicleId: "car-locked-1",
              registration: "MH12LOCKED1",
              availableForTrip: false,
              documentsApproved: false,
              overallDocumentStatus: "Documents Pending",
              blockingReasons: ["Registration Certificate (RC) is missing"],
            },
          ],
        },
      } as any;
    }
    return { data: [] } as any;
  });

  render(<CarTripMaster />);
  fireEvent.click(await screen.findByRole("button", { name: /Schedule Car Trip/i }));

  expect(await screen.findByText(/Trip Scheduling Locked — Documents Pending/)).toBeTruthy();
  expect(screen.getByText(/Registration Certificate \(RC\) is missing/)).toBeTruthy();
  const submit = screen.getByRole("button", { name: /^Schedule Trip$/i }) as HTMLButtonElement;
  expect(submit.disabled).toBe(true);
});
