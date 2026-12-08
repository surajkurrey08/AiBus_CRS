// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { OwnerApiPlugin } from "../features/vehicle-owner/OwnerApiPlugin";
import { api } from "../api/client";
vi.mock("../api/client", () => ({ api: vi.fn() }));
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});
it("previews minimum owner identity and sends a request instead of granting access", async () => {
  vi.mocked(api).mockResolvedValue({ data: { name: "Owner Fleet" } } as never);
  const refresh = vi.fn(async () => {});
  const user = userEvent.setup();
  render(<OwnerApiPlugin refresh={refresh} />);
  await user.type(
    screen.getByLabelText("Owner API invitation code"),
    "a".repeat(64),
  );
  await user.click(screen.getByRole("button", { name: "Preview owner" }));
  expect(await screen.findByText("Owner Fleet")).toBeTruthy();
  await user.type(
    screen.getByLabelText("Message to owner"),
    "Please approve access",
  );
  await user.click(
    screen.getByRole("button", { name: "Request owner permission" }),
  );
  await waitFor(() =>
    expect(api).toHaveBeenCalledWith(
      "/operator/owner-connections/plugin/request",
      {
        method: "POST",
        body: JSON.stringify({
          token: "a".repeat(64),
          message: "Please approve access",
        }),
      },
    ),
  );
  expect(await screen.findByRole("status")).toHaveProperty(
    "textContent",
    expect.stringContaining("owner must approve"),
  );
  expect(refresh).toHaveBeenCalled();
});
