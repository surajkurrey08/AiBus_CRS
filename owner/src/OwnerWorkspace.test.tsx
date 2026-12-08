// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { api, downloadOwnerBlob } from "./api";
import { OwnerTeamPage } from "./features/workspace/OwnerTeamPage";
import { OwnerAssignmentsPage, OwnerFleetSafetyPage, OwnerServiceCachePage, OwnerStatementsPage, OwnerTutorialsPage } from "./features/workspace/OwnerWorkspacePages";
import { today } from "./features/workspace/shared";

vi.mock("./api", () => ({ api: vi.fn(), downloadOwnerBlob: vi.fn() }));
afterEach(() => { cleanup(); vi.resetAllMocks(); });
it("creates a separately authenticated team member with an eye button and selected role", async () => {
  const user = userEvent.setup();
  vi.mocked(api).mockImplementation(async (_path, options) => ({ data: options?.method === "POST" ? { id: "member1" } : { members: [], roles: [] } }) as never);
  render(<OwnerTeamPage permissions={["team:manage", "team:view"]} />);
  await user.click(screen.getByRole("button", { name: "+ Add Team Member" }));
  const dialog = screen.getByRole("dialog", { name: "Add Team Member" });
  await user.type(within(dialog).getByLabelText("First Name"), "Suraj"); await user.type(within(dialog).getByLabelText("Last Name"), "Staff"); await user.type(within(dialog).getByLabelText("Login ID"), "suraj-staff"); await user.type(within(dialog).getByLabelText("Email ID"), "staff@example.test"); await user.type(within(dialog).getByLabelText("Mobile No"), "9876543210");
  const password = within(dialog).getByLabelText("Password"); await user.type(password, "1234"); await user.click(within(dialog).getByRole("button", { name: "Show password" })); expect(password.getAttribute("type")).toBe("text"); expect((password as HTMLInputElement).value).toBe("1234");
  await user.click(within(dialog).getByRole("radio", { name: /Accountant/ })); await user.click(within(dialog).getByRole("button", { name: "Add Member" }));
  await waitFor(() => expect(api).toHaveBeenCalledWith("/owner/workspace/team", expect.objectContaining({ method: "POST", body: JSON.stringify({ firstName: "Suraj", lastName: "Staff", loginId: "suraj-staff", email: "staff@example.test", mobile: "9876543210", password: "1234", role: "Accountant" }) })));
  expect(await screen.findByRole("status")).toBeTruthy();
});
it("keeps read-only team viewers from seeing add or manage member actions", async () => {
  vi.mocked(api).mockResolvedValue({ data: { members: [{ id: "m1", name: "Staff", loginId: "staff", email: "staff@example.test", mobile: "9876543210", role: "Manager", active: true }], roles: [] } } as never);
  render(<OwnerTeamPage permissions={["team:view"]} />); expect(await screen.findByText(/staff@example\.test/)).toBeTruthy(); expect(screen.queryByRole("button", { name: /Add Team Member/ })).toBeNull(); expect(screen.queryByRole("button", { name: "Manage member" })).toBeNull();
});
it("switches statement tabs, displays source amounts and exports only the selected recorded statement", async () => {
  const user = userEvent.setup();
  vi.mocked(api).mockResolvedValue({ data: { entries: [{ id: "entry1", reference: "RECORDED-001", periodFrom: today(), periodTo: today(), invoiceDate: today(), bookedSeats: 12, cancelledSeats: 2, amountPaise: 123456, featuredDeductionPaise: 0, sponsorshipDeductionPaise: 0, otherDeductionPaise: 100, source: "Accounting document" }], summary: { bookedSeats: 12, amountPaise: 123456 }, lastUpdated: null } } as never);
  vi.mocked(downloadOwnerBlob).mockResolvedValue(undefined);
  render(<OwnerStatementsPage permissions={["reports:export"]} />); expect(await screen.findByText("RECORDED-001")).toBeTruthy(); expect(screen.getAllByText("₹1,234.56").length).toBeGreaterThan(0);
  await user.click(screen.getByRole("button", { name: "GST TDS Report" })); await waitFor(() => expect(api).toHaveBeenCalledWith(expect.stringContaining("category=gst-tds"), expect.anything()));
  await user.click(screen.getAllByRole("button", { name: "XLSX" })[1]); await waitFor(() => expect(downloadOwnerBlob).toHaveBeenCalledWith(expect.stringMatching(/category=gst-tds.*entryId=entry1.*format=xlsx/), "RECORDED-001.xlsx"));
});
it("submits a cache refresh request without claiming operator application", async () => {
  const user = userEvent.setup();
  vi.mocked(api).mockImplementation(async (_path, options) => ({ data: options?.method === "POST" ? { id: "req1", status: "Pending" } : { cities: ["Pune", "Mumbai"], routes: [{ id: "route1", operatorId: "op1", name: "Pune to Mumbai" }], summary: { totalServices: 1, activeDays: 1, inactiveDays: 29, averageServices: 1 }, days: [{ date: today(), services: 1 }], trips: [], requests: [], cache: [] } }) as never);
  render(<OwnerServiceCachePage permissions={["services:request"]} />); await user.selectOptions(await screen.findByLabelText("Operator route for refresh"), "route1"); await user.click(screen.getByRole("button", { name: /Request Next 7 Days Refresh/ }));
  await waitFor(() => { const post = vi.mocked(api).mock.calls.find(([, opts]) => opts?.method === "POST"); expect(post?.[0]).toBe("/owner/workspace/requests"); expect(JSON.parse(String(post?.[1]?.body))).toMatchObject({ kind: "CACHE_REFRESH", operatorId: "op1", payload: { routeId: "route1", from: today(), days: 7 } }); });
  expect(await screen.findByText(/Your operator must review and apply it/)).toBeTruthy();
});
it("submits a driver request for the current vehicle and does not change the trip in the owner UI", async () => {
  const user = userEvent.setup();
  vi.mocked(api).mockImplementation(async (_path, options) => ({ data: options?.method === "POST" ? { status: "Pending" } : { trips: [{ id: "t1", operatorId: "op1", route: "Pune to Mumbai", number: "S001", vehicleId: "v1", registration: "MH12TEST", status: "Scheduled", version: 3, departureAt: new Date(Date.now() + 86400000).toISOString(), location: null }], drivers: [{ id: "d1", name: "Verified Driver", verificationStatus: "Verified" }], requests: [] } }) as never);
  render(<OwnerAssignmentsPage permissions={["assignments:request"]} />); await user.click(await screen.findByRole("button", { name: "Request assignment" })); await user.selectOptions(screen.getByLabelText("Proposed driver"), "d1"); await user.click(screen.getByRole("button", { name: "Send request" }));
  await waitFor(() => { const post = vi.mocked(api).mock.calls.find(([, opts]) => opts?.method === "POST"); expect(JSON.parse(String(post?.[1]?.body))).toMatchObject({ kind: "ASSIGNMENT", payload: { tripId: "t1", vehicleId: "v1", driverId: "d1", tripVersion: 3 } }); });
});
it("shows missing fleet documents and saves photo updates without Admin approval", async () => {
  const user = userEvent.setup();
  vi.mocked(api).mockResolvedValue({ data: { summary: { totalVehicles: 1, missing: 1, noPhotos: 1 }, vehicles: [{ id: "v1", registration: "MH12TEST", name: "Sedan", status: "Active", photos: [], panoramaUrl: null, documents: [], missing: ["Fitness Certificate"] }] } } as never);
  render(<OwnerFleetSafetyPage permissions={["vehicles:edit"]} />); await user.click(await screen.findByRole("button", { name: "View Details" })); expect(screen.getByText("Fitness Certificate")).toBeTruthy(); await user.type(screen.getByLabelText("Photo URLs (up to 8, one per line)"), "https://example.test/vehicle.jpg"); await user.click(screen.getByRole("button", { name: "Save photos" }));
  await waitFor(() => expect(api).toHaveBeenCalledWith("/owner/vehicles/v1", expect.objectContaining({ method: "PATCH", body: JSON.stringify({ images: ["https://example.test/vehicle.jpg"], panoramaUrl: null }) })));
});
it("offers written guides when videos have not been published and plays Admin-provided video URLs", async () => {
  const user = userEvent.setup();
  vi.mocked(api).mockResolvedValue({ data: [{ _id: "video1", title: "Published Reports Video", category: "Reports", description: "Recorded training", videoUrl: "https://example.test/reports.mp4" }] } as never);
  render(<OwnerTutorialsPage />); expect(screen.getAllByText("Written guide").length).toBeGreaterThan(0); await user.click(screen.getByRole("button", { name: "Reports" })); await user.click(await screen.findByRole("button", { name: /Published Reports Video/ })); const dialog = screen.getByRole("dialog", { name: "Published Reports Video" }); expect(dialog.querySelector("video")?.getAttribute("src")).toBe("https://example.test/reports.mp4");
});
