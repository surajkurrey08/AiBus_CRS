// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { OwnerApiConnections } from "./features/operators/OwnerApiConnections";
import { ownerConnectionApi, ownerPanelApi } from "./api";
vi.mock("./api", () => ({
  ownerPanelApi: { profile: vi.fn() },
  ownerConnectionApi: {
    approve: vi.fn(),
    access: vi.fn(),
    revoke: vi.fn(),
    invitation: vi.fn(),
    expireInvitation: vi.fn(),
  },
}));
beforeEach(() =>
  vi
    .mocked(ownerPanelApi.profile)
    .mockResolvedValue({ data: { teamRole: "Primary Owner" } } as never),
);
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});
const base = {
  operators: [],
  confirmations: [],
  vehicles: [
    {
      id: "v1",
      registration: "MH12TEST",
      name: "Sedan",
      operatorId: null,
      approvalStatus: "Approved",
    },
  ],
};
const row = {
  id: "c1",
  ownerProfileId: "o1",
  operatorId: "op1",
  operatorName: "Verified Travels",
  status: "AwaitingOwnerApproval",
  revision: 3,
  vehicleIds: [],
  message: "Connect",
  connectionPermissions: [],
};
it("requires selecting scoped vehicles and permissions before approving an operator", async () => {
  const user = userEvent.setup();
  const refresh = vi.fn(async () => {});
  render(
    <OwnerApiConnections
      data={{ ...base, connections: [row] }}
      refresh={refresh}
    />,
  );
  await user.click(
    await screen.findByRole("button", { name: "Review access request" }),
  );
  await user.click(screen.getByRole("checkbox", { name: /MH12TEST/ }));
  await user.click(
    screen.getByRole("checkbox", { name: "Schedule and manage trips" }),
  );
  await user.click(
    screen.getByRole("button", { name: "Save approval / permissions" }),
  );
  await waitFor(() =>
    expect(ownerConnectionApi.approve).toHaveBeenCalledWith("c1", {
      decision: "Approve",
      expectedRevision: 3,
      vehicleIds: ["v1"],
      permissions: ["vehicles:view", "trips:manage"],
    }),
  );
  expect(refresh).toHaveBeenCalled();
});
it("disables a current connection with revision protection", async () => {
  const user = userEvent.setup();
  render(
    <OwnerApiConnections
      data={{
        ...base,
        connections: [
          {
            ...row,
            status: "Connected",
            accessEnabled: true,
            connectionPermissions: ["vehicles:view"],
          },
        ],
      }}
      refresh={async () => {}}
    />,
  );
  await user.click(
    await screen.findByRole("button", { name: "Disable access" }),
  );
  await waitFor(() =>
    expect(ownerConnectionApi.access).toHaveBeenCalledWith("c1", {
      expectedRevision: 3,
      accessEnabled: false,
    }),
  );
});
it("does not expose owner authorization controls to delegated team members", async () => {
  vi.mocked(ownerPanelApi.profile).mockResolvedValue({
    data: { teamRole: "Manager" },
  } as never);
  render(
    <OwnerApiConnections
      data={{ ...base, connections: [row] }}
      refresh={async () => {}}
    />,
  );
  await waitFor(() => expect(ownerPanelApi.profile).toHaveBeenCalled());
  expect(
    screen.queryByRole("button", { name: "Review access request" }),
  ).toBeNull();
  expect(
    screen.queryByRole("button", { name: "Generate / Rotate Invitation" }),
  ).toBeNull();
});

it("shows setup guidance instead of invitation controls for an unlinked legacy owner", async () => {
  vi.mocked(ownerPanelApi.profile).mockResolvedValue({ data: { teamRole: "Primary Owner", connectionSetupRequired: true, canAuthorizeConnections: false } } as never);
  render(<OwnerApiConnections data={{ ...base, connections: [] }} refresh={async () => {}} />);
  expect(await screen.findByRole("status")).toHaveProperty("textContent", expect.stringContaining("Admin profile setup"));
  expect(screen.queryByRole("button", { name: "Generate / Rotate Invitation" })).toBeNull();
});
