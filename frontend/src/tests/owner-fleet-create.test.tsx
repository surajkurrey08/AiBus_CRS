// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CarMaster } from "../features/car-master/CarMaster";
import { api } from "../api/client";
vi.mock("../api/client", () => ({ api: vi.fn() }));
vi.mock("../context/WorkspaceContext", () => ({
  useWorkspace: () => ({
    demo: false,
    revision: 0,
    user: { permissions: ["read", "fleet:write"] },
  }),
}));
beforeEach(() => {
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", {
    configurable: true,
    value: function () {
      this.setAttribute("open", "");
    },
  });
  Object.defineProperty(HTMLDialogElement.prototype, "close", {
    configurable: true,
    value: function () {
      this.removeAttribute("open");
    },
  });
  Object.defineProperty(URL, "createObjectURL", {
    configurable: true,
    value: vi.fn(() => "blob:vehicle-preview"),
  });
  Object.defineProperty(URL, "revokeObjectURL", {
    configurable: true,
    value: vi.fn(),
  });
  vi.mocked(api).mockImplementation(
    async (path) =>
      ({
        data:
          path === "/operator/owner-connections"
            ? [
                {
                  id: "connection1",
                  status: "Connected",
                  accessEnabled: true,
                  owner: { name: "Owner Fleet" },
                  connectionPermissions: ["vehicles:submit", "photos:manage"],
                },
              ]
            : [],
      }) as never,
  );
});
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});
it("saves photos and the selected connected owner with the new vehicle", async () => {
  const user = userEvent.setup();
  render(<CarMaster />);
  await user.click(await screen.findByRole("button", { name: "Add Vehicle" }));
  await screen.findByRole("option", { name: "Owner Fleet" });
  await user.selectOptions(
    screen.getByLabelText("Assign connected owner"),
    "connection1",
  );
  const photo = new File([new Uint8Array([137, 80, 78, 71])], "bus.png", {
    type: "image/png",
  });
  await user.upload(screen.getByLabelText(/Vehicle photos/), photo);
  await user.type(
    screen.getByPlaceholderText("e.g. DL-01-AB-1234"),
    "MH12UP1234",
  );
  await user.type(screen.getByLabelText("Car Make"), "Tata");
  await user.type(screen.getByLabelText("Car Model"), "Sedan");
  await user.click(screen.getByRole("button", { name: "Save Car" }));
  await waitFor(() =>
    expect(api).toHaveBeenCalledWith(
      "/operator/owner-connections/connection1/fleet-vehicles",
      expect.objectContaining({ method: "POST", body: expect.any(FormData) }),
    ),
  );
  const options = vi
    .mocked(api)
    .mock.calls.find(([path]) => path.endsWith("/fleet-vehicles"))![1]!;
  const body = options.body as FormData;
  expect(JSON.parse(String(body.get("vehicle"))).registrationNumber).toBe(
    "MH12UP1234",
  );
  expect(body.getAll("images")).toHaveLength(1);
  expect(String(body.get("creationKey"))).toMatch(/^[a-f\d-]{36}$/);
  expect(await screen.findByText(/Ready to use/)).toBeTruthy();
});
