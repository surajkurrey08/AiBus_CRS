// @vitest-environment jsdom
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { afterEach, beforeEach, it, expect, vi } from "vitest";
import { BookingAllowance } from "../features/agents/BookingAllowance";
import { api } from "../api/client";
vi.mock("../api/client", () => ({ api: vi.fn() }));
const allowance = { day: "2026-11-30", limitPaise: 300000, usedPaise: 300000, remainingPaise: 0, allowancePaise: 0, confirmedPaise: 300000, commissionPaise: 15000, netPayablePaise: 285000, revision: 3 };
beforeEach(() => { vi.mocked(api).mockReset(); vi.mocked(api).mockResolvedValue({ data: allowance }); });
afterEach(cleanup);
it("shows own allowance without operator controls", async () => {
  render(<BookingAllowance />);
  expect(await screen.findByText(/Limit reached/)).toBeTruthy();
  expect(api).toHaveBeenCalledWith("/operator/my-booking-limit", expect.anything());
  expect(screen.queryByRole("button", { name: "Remove limit" })).toBeNull();
});
it("requires receipt verification before restoring allowance", async () => {
  render(<BookingAllowance agentId="staff-one" />);
  const button = await screen.findByRole("button", { name: /Acknowledge receipt/ });
  expect((button as HTMLButtonElement).disabled).toBe(true);
  fireEvent.change(screen.getByLabelText(/Reason \/ payment/), { target: { value: "Bank transfer 123" } });
  fireEvent.change(screen.getByLabelText(/Verified amount received/), { target: { value: "2850" } });
  fireEvent.change(screen.getByLabelText(/Additional booking allowance/), { target: { value: "3000" } });
  fireEvent.click(button);
  await waitFor(() => expect(api).toHaveBeenCalledWith("/operator/staff/staff-one/booking-limit", { method: "PATCH", body: JSON.stringify({ revision: 3, reference: "Bank transfer 123", restorePaise: 300000, receivedPaise: 285000 }) }));
});
