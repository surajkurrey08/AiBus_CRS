// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { api } from "../api/client";
import { AdminOwnerWorkspaceContent } from "../features/owners/AdminOwnerWorkspaceContent";
vi.mock("../api/client", () => ({ api: vi.fn() }));
afterEach(() => { cleanup(); vi.resetAllMocks(); });
it("records exact paise for the selected owner and keeps publication an explicit choice", async () => {
  const user = userEvent.setup(); vi.mocked(api).mockResolvedValue({ data: [] } as never);
  render(<AdminOwnerWorkspaceContent ownerId="owner1" canWrite />); await user.click(screen.getByRole("button", { name: "Source Statements" }));
  await user.type(screen.getByLabelText("Source invoice / statement reference"), "INV-001"); await user.type(screen.getByLabelText("Journey / period from"), "2026-12-01"); await user.type(screen.getByLabelText("Journey / period to"), "2026-12-05"); await user.type(screen.getByLabelText("Invoice date"), "2026-12-05"); await user.type(screen.getByLabelText("Total amount INR"), "1234.56"); await user.type(screen.getByLabelText("Source document / system"), "Accounting source document"); await user.click(screen.getByRole("button", { name: "Record source statement" }));
  await waitFor(() => { const post = vi.mocked(api).mock.calls.find(([, options]) => options?.method === "POST"); expect(post?.[0]).toBe("/platform/owners/workspace/statements"); expect(JSON.parse(String(post?.[1]?.body))).toMatchObject({ ownerProfileId: "owner1", amountPaise: 123456, published: false, reference: "INV-001" }); });
});
it("discards a source-statement draft when the selected owner changes", async () => {
  const user = userEvent.setup(); vi.mocked(api).mockResolvedValue({ data: [] } as never);
  const view = render(<AdminOwnerWorkspaceContent ownerId="owner1" canWrite />); await user.click(screen.getByRole("button", { name: "Source Statements" })); await user.type(screen.getByLabelText("Source invoice / statement reference"), "OWNER-ONE-DRAFT"); view.rerender(<AdminOwnerWorkspaceContent ownerId="owner2" canWrite />);
  expect((screen.getByLabelText("Source invoice / statement reference") as HTMLInputElement).value).toBe("");
});
