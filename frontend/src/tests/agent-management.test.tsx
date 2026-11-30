// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { api } from "../api/client";
import { LiveStaff } from "../features/settings/StaffManagement";

const workspace = vi.hoisted(() => ({
  user: { permissions: ["staff:write"] },
  raw: { staff: [{ _id: "staff", name: "Internal booking agent", role: "booking_staff", active: true }] },
}));
vi.mock("../context/WorkspaceContext", () => ({ useWorkspace: () => workspace }));
vi.mock("../api/client", () => ({ api: vi.fn() }));
afterEach(cleanup);

it("shows internal staff and does not request agency settings", async () => {
  vi.mocked(api).mockResolvedValue({ data: workspace.raw.staff, meta: { page: 1, limit: 6, total: 1, pages: 1 } });
  render(<LiveStaff />);
  expect(await screen.findByText("Internal booking agent")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Add internal staff" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Add agency" })).toBeNull();
  expect(api).toHaveBeenCalled();
  for (const [path] of vi.mocked(api).mock.calls) {
    expect(path).toMatch(/^\/operator\/staff\?/);
  }
});

it("checks staff management permission", () => {
  workspace.user.permissions = ["agents:read"];
  render(<LiveStaff />);
  expect(screen.getByText("You do not have permission to manage internal staff.")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Add internal staff" })).toBeNull();
});
