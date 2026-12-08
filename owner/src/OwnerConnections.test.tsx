// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { OwnerConnections } from "./features/operators/OwnerConnections";
import { ownerConnectionApi } from "./api";

vi.mock("./api", () => ({
  ownerPanelApi: { profile: vi.fn(async () => ({ data: { teamRole: "Primary Owner" } })) },
  ownerConnectionApi: {
    overview: vi.fn(),
    request: vi.fn(),
    link: vi.fn(),
    share: vi.fn(),
    close: vi.fn(),
    confirmVehicle: vi.fn(),
  },
}));
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});
it("sends a selected operator only selected approved vehicles and displays its invitation", async () => {
  const user = userEvent.setup();
  vi.mocked(ownerConnectionApi.overview).mockResolvedValue({
    data: {
      operators: [{ id: "op1", name: "Anshu Travels", address: "Pune" }],
      connections: [],
      confirmations: [],
      vehicles: [
        {
          id: "car1",
          registration: "MH12ABC1",
          name: "Sedan",
          operatorId: null,
          approvalStatus: "Approved",
        },
        {
          id: "car2",
          registration: "MH12ABC2",
          name: "MUV",
          operatorId: "other",
          approvalStatus: "Approved",
        },
      ],
    },
  });
  vi.mocked(ownerConnectionApi.request).mockResolvedValue({
    data: {
      token: "a".repeat(64),
      connection: {
        id: "c1",
        operatorId: "op1",
        ownerProfileId: "owner1",
        status: "Pending",
        revision: 0,
        vehicleIds: ["car1"],
        message: "",
      },
    },
  });
  render(<OwnerConnections />);
  await user.click(screen.getByRole("button", { name: "Operator requests & sharing" }));
  await screen.findByRole("option", { name: /Anshu Travels/ });
  await user.selectOptions(
    screen.getByLabelText("Approved CRS operator"),
    "op1",
  );
  await user.click(screen.getByRole("checkbox", { name: /MH12ABC1/ }));
  expect(
    (screen.getByRole("checkbox", { name: /MH12ABC2/ }) as HTMLInputElement)
      .disabled,
  ).toBe(true);
  await user.click(
    screen.getByRole("button", {
      name: "Send Connection Request & Generate Link",
    }),
  );
  await waitFor(() =>
    expect(ownerConnectionApi.request).toHaveBeenCalledWith({
      operatorId: "op1",
      vehicleIds: ["car1"],
      message: "",
    }),
  );
  expect(
    ((await screen.findByLabelText("Connection link")) as HTMLInputElement)
      .value,
  ).toContain(`#owners?invite=${"a".repeat(64)}`);
});
it("confirms operator-submitted ownership and can finish disconnection", async () => {
  const user = userEvent.setup();
  vi.mocked(ownerConnectionApi.overview).mockResolvedValue({
    data: {
      operators: [],
      vehicles: [],
      connections: [
        {
          id: "c1",
          operatorId: "op1",
          operatorName: "Anshu Travels",
          ownerProfileId: "owner1",
          status: "Disconnecting",
          revision: 0,
          vehicleIds: [],
          message: "",
        },
      ],
      confirmations: [
        {
          id: "s1",
          operatorId: "op1",
          operatorName: "Anshu Travels",
          payload: {
            registrationNumber: "MH12NEW1",
            make: "Tata",
            model: "Sedan",
            seatingCapacity: 4,
          },
        },
      ],
    },
  });
  vi.mocked(ownerConnectionApi.confirmVehicle).mockResolvedValue({ data: {} });
  vi.mocked(ownerConnectionApi.close).mockResolvedValue({
    data: { status: "Disconnected" },
  });
  render(<OwnerConnections />);
  await user.click(screen.getByRole("button", { name: "Operator requests & sharing" }));
  await user.click(
    await screen.findByRole("button", { name: "Confirm ownership" }),
  );
  await waitFor(() =>
    expect(ownerConnectionApi.confirmVehicle).toHaveBeenCalledWith("s1", true),
  );
  await user.click(
    screen.getByRole("button", { name: "Finish Disconnection" }),
  );
  await waitFor(() =>
    expect(ownerConnectionApi.close).toHaveBeenCalledWith("c1"),
  );
});
