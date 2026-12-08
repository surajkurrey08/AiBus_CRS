// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { OwnerConnectionsPanel } from "../features/vehicle-owner/OwnerConnectionsPanel";
import { api } from "../api/client";

vi.mock("../api/client", () => ({ api: vi.fn() }));
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});
it("previews a connection link and accepts the same request without creating an owner account", async () => {
  const user = userEvent.setup();
  const row = {
    id: "connection1",
    ownerProfileId: "owner1",
    operatorId: "op1",
    status: "Pending",
    revision: 0,
    vehicleIds: [],
    message: "Please manage my vehicles",
    owner: {
      name: "Suraj Fleet",
      email: "owner@example.test",
      status: "Active",
      verificationStatus: "Verified",
    },
    vehicles: [],
  };
  vi.mocked(api).mockImplementation(async (path, options) => {
    if (path.endsWith("/preview")) {
      expect(JSON.parse(String(options?.body))).toEqual({
        token: "a".repeat(64),
      });
      return { data: row } as never;
    }
    if (path.endsWith("/decision")) {
      expect(JSON.parse(String(options?.body))).toEqual({
        decision: "Connected",
        expectedRevision: 0,
      });
      return { data: { ...row, status: "Connected" } } as never;
    }
    return { data: [] } as never;
  });
  render(<OwnerConnectionsPanel />);
  await user.click(screen.getByText("Have an existing owner connection link?"));
  await user.type(
    screen.getByLabelText("Owner connection link or code"),
    `http://127.0.0.1:5173/?view=standalone#owners?invite=${"a".repeat(64)}`,
  );
  await user.click(screen.getByRole("button", { name: "Preview Connection" }));
  expect(
    await screen.findByRole("heading", { name: "Review Suraj Fleet" }),
  ).toBeTruthy();
  expect(screen.getByText(/No vehicles shared yet/)).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Accept & Connect" }));
  await waitFor(() =>
    expect(api).toHaveBeenCalledWith(
      "/operator/owner-connections/connection1/decision",
      expect.objectContaining({ method: "POST" }),
    ),
  );
  expect(screen.queryByRole("button", { name: "Create owner" })).toBeNull();
});
