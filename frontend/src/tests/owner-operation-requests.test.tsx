// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { api } from "../api/client";
import { OwnerOperationRequestsPanel } from "../features/vehicle-owner/OwnerOperationRequestsPanel";
vi.mock("../api/client", () => ({ api: vi.fn() }));
afterEach(() => { cleanup(); vi.resetAllMocks(); });
it("requires a review reason before the operator can apply an owner request", async () => {
  const user = userEvent.setup();
  vi.mocked(api).mockResolvedValue({ data: [{ id: "req1", ownerName: "Suraj Fleet", kind: "ASSIGNMENT", status: "Pending", createdAt: new Date().toISOString(), payload: { routeName: "Pune to Mumbai", registration: "MH12TEST", driverName: "Verified Driver" } }] } as never);
  render(<OwnerOperationRequestsPanel />); const apply = await screen.findByRole("button", { name: "Apply Request" }); expect((apply as HTMLButtonElement).disabled).toBe(true); expect(screen.getByText(/Verified Driver/)).toBeTruthy();
  await user.type(screen.getByLabelText("Review reason"), "Verified assignment details"); await user.click(apply);
  await waitFor(() => expect(api).toHaveBeenCalledWith("/operator/owner-workspace/requests/req1/review", { method: "POST", body: JSON.stringify({ decision: "Applied", reason: "Verified assignment details" }) }));
});
