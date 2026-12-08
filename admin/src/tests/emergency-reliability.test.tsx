// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { EmergencyWorkflowPanel } from "../../../integrations/owner-emergency/EmergencyWorkflowPanel";
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
const data = {
  reservations: [],
  allocations: [],
  passengers: [],
  operations: [],
  notifications: [],
  clearances: [
    {
      _id: "safety",
      vehicleId: "car",
      status: "Awaiting Approval",
      reason: "Accident safety hold",
      history: [{ status: "Safety Hold" }],
    },
  ],
  inspections: [
    {
      _id: "inspection",
      inspectionDateIst: "2026-12-03",
      inspectorName: "Inspector",
      overallResult: "Passed",
    },
  ],
  repairs: [
    {
      _id: "repair",
      serviceDate: "2026-12-03",
      category: "Accident Repair",
      status: "Completed",
    },
  ],
  documents: [{ _id: "document", originalName: "Inspection report.pdf" }],
};
it("submits selected inspection and repair evidence with an authorized safety approval", async () => {
  vi.spyOn(window, "confirm").mockReturnValue(true);
  const request = vi.fn().mockResolvedValue({ data });
  render(
    <EmergencyWorkflowPanel
      request={request}
      base="/platform/owners/emergency"
      canManage={true}
      canApprove={true}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: /Emergency transfers/ }));
  await screen.findByText(/Accident safety hold/);
  fireEvent.change(screen.getByLabelText("Inspection reference"), {
    target: { value: "inspection" },
  });
  fireEvent.change(screen.getByLabelText("Repair reference"), {
    target: { value: "repair" },
  });
  fireEvent.change(screen.getByLabelText("Supporting document"), {
    target: { value: "document" },
  });
  fireEvent.change(screen.getByLabelText("Inspection findings"), {
    target: { value: "Critical defects repaired" },
  });
  fireEvent.change(screen.getByLabelText("Clearance notes"), {
    target: { value: "Approved after independent review" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Cleared for Service" }));
  await waitFor(() =>
    expect(request.mock.calls.some(([, options]) => options)).toBe(true),
  );
  const body = JSON.parse(
    request.mock.calls.find(([, options]) => options)![1].body,
  );
  expect(body).toMatchObject({
    status: "Cleared for Service",
    inspectionId: "inspection",
    repairId: "repair",
    documents: ["document"],
  });
});
it("does not offer clearance approval to read-only platform monitors", async () => {
  render(
    <EmergencyWorkflowPanel
      request={vi.fn().mockResolvedValue({ data })}
      base="/platform/owners/emergency"
      canManage={false}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: /Emergency transfers/ }));
  await screen.findByText(/Accident safety hold/);
  expect(
    screen.queryByRole("button", { name: "Cleared for Service" }),
  ).toBeNull();
  expect(screen.getByText("Safety audit history")).toBeTruthy();
});
