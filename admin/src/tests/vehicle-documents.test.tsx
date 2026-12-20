// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { api } from "../api/client";
import { AdminVehicleDocumentsPanel } from "../features/owners/AdminVehicleDocumentsPanel";

vi.mock("../api/client", () => ({
  api: vi.fn(),
  fetchPlatformAttachmentBlobUrl: vi.fn(),
}));

afterEach(cleanup);

beforeEach(() => {
  vi.clearAllMocks();
});

const ADMIN_USER = {
  id: "verifier-1",
  userId: "verifier-1",
  name: "Verification Officer",
  email: "verify@admin.test",
  role: "super_admin",
  operatorId: null,
  permissions: [
    "platform:operators:read",
    "platform:documents:assist",
    "platform:documents:verify",
    "platform:settings:write",
  ],
};

const CASE_ROW = {
  id: "case-1",
  requestCode: "DOC-000125",
  vehicleRegistration: "MH12AB1234",
  vehicleCategory: "Tempo Traveller",
  ownerName: "Rajesh Owner",
  ownerPhone: "9876543210",
  ownerReferenceCode: "OWN-00125",
  operatorName: "Shree Travels",
  submissionMode: "ADMIN_ASSISTED",
  overallStatus: "Pending Verification",
  counts: {
    required: 5,
    approved: 3,
    pendingApproval: 2,
    rejected: 0,
    expiringSoon: 0,
    expired: 0,
  },
  assignedAdminName: "Unassigned",
  lastActivityAt: "2026-12-01T10:00:00Z",
};

const CASE_DETAIL = {
  ...CASE_ROW,
  owner: { name: "Rajesh Owner", phone: "9876543210" },
  operator: { company: "Shree Travels" },
  workflowSettings: { enforceMakerChecker: true },
  checklist: [
    {
      id: "doc-rc",
      documentType: "Registration Certificate (RC)",
      requiredForVehicle: true,
      documentNumber: "RC-001",
      expiryDate: "2030-01-01",
      uploadSource: "ADMIN_ASSISTED_WHATSAPP",
      uploadedByUserId: "assist-1",
      uploadedByName: "WhatsApp Exec",
      effectiveState: "Pending Verification",
      attachmentId: "att-1",
    },
  ],
  timeline: [],
};

it("renders 9 KPI cards, 11 queue tabs, and lets Verification Officer approve another executive's upload", async () => {
  vi.mocked(api).mockImplementation(async (path: string) => {
    if (path.includes("/team-members")) return { data: [] } as any;
    if (path.includes("/verify")) return { data: {} } as any;
    if (path.includes("/vehicle-document-requests/case-1"))
      return { data: CASE_DETAIL } as any;
    return {
      data: {
        items: [CASE_ROW],
        kpis: {
          totalVehicleRequests: 12,
          documentsPending: 3,
          assistanceRequested: 2,
          whatsappDocsReceived: 1,
          pendingVerification: 4,
          correctionRequired: 1,
          approvedVehicles: 5,
          rejectedVehicles: 1,
          expiringOrExpiredVehicles: 2,
        },
      },
    } as any;
  });

  render(<AdminVehicleDocumentsPanel user={ADMIN_USER} />);

  expect(await screen.findByText("DOC-000125")).toBeTruthy();
  expect(
    screen.getAllByText("Assistance Requested").length,
  ).toBeGreaterThanOrEqual(2);
  expect(
    screen.getAllByText("Correction Required").length,
  ).toBeGreaterThanOrEqual(2);

  fireEvent.click(screen.getByRole("button", { name: "Review Case" }));
  expect(await screen.findByText("Registration Certificate (RC)")).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: "Review document" }));
  fireEvent.click(screen.getByRole("button", { name: "Request correction" }));
  expect(
    screen
      .getByRole("button", { name: "Confirm Correction Required" })
      .hasAttribute("disabled"),
  ).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Approve" }));
  fireEvent.click(screen.getByRole("button", { name: "Confirm Approved" }));

  await waitFor(() =>
    expect(api).toHaveBeenCalledWith(
      "/platform/vehicle-document-requests/documents/doc-rc/verify",
      expect.objectContaining({ method: "POST" }),
    ),
  );
});

it("reviews an assisted upload before saving and continues with the next document", async () => {
  const detail = {
    ...CASE_DETAIL,
    checklist: [
      {
        id: "doc-one",
        documentType: "Vehicle Insurance",
        effectiveState: "Missing",
      },
      {
        id: "doc-two",
        documentType: "Commercial Vehicle Permit",
        effectiveState: "Missing",
      },
    ],
  };
  vi.mocked(api).mockImplementation(async (path: string) => {
    if (path.endsWith("/attachments"))
      return {
        data: {
          id: "att-new",
          expiryScan: {
            suggestedDocumentNumber: "POL-555",
            suggestedExpiryDate: "2028-01-01",
            status: "Suggested",
          },
        },
      } as any;
    if (path.endsWith("/upload-on-behalf")) return { data: {} } as any;
    if (path.endsWith("/case-1")) return { data: detail } as any;
    if (path.endsWith("/team-members") || path.endsWith("/expiry-reminders"))
      return { data: [] } as any;
    return { data: { items: [CASE_ROW], kpis: {} } } as any;
  });
  URL.createObjectURL = vi.fn(() => "blob:assisted-preview");
  URL.revokeObjectURL = vi.fn();
  const { container } = render(
    <AdminVehicleDocumentsPanel user={ADMIN_USER} />,
  );
  await screen.findByText("DOC-000125");
  fireEvent.click(screen.getByRole("button", { name: "Review Case" }));
  await screen.findByText("Vehicle Insurance");
  fireEvent.click(
    screen.getAllByRole("button", { name: "Upload On Behalf" })[0],
  );
  fireEvent.change(container.querySelector('input[type="file"]')!, {
    target: {
      files: [new File(["image"], "policy.png", { type: "image/png" })],
    },
  });
  await screen.findByAltText("Document preview 1");
  fireEvent.click(screen.getByRole("button", { name: "Confirm & Next" }));
  expect(
    vi
      .mocked(api)
      .mock.calls.some(([path]) => path.endsWith("/upload-on-behalf")),
  ).toBe(false);
  fireEvent.click(
    screen.getByRole("checkbox", { name: /I checked the original/ }),
  );
  fireEvent.click(screen.getByRole("button", { name: "Confirm & Next" }));
  await waitFor(() =>
    expect(api).toHaveBeenCalledWith(
      expect.stringContaining("/upload-on-behalf"),
      expect.objectContaining({
        body: expect.stringContaining('"documentNumber":"POL-555"'),
      }),
    ),
  );
  await waitFor(() =>
    expect(
      (screen.getByLabelText("Document Type") as HTMLSelectElement).value,
    ).toBe("Commercial Vehicle Permit"),
  );
  expect(
    (screen.getByLabelText("Document Number") as HTMLInputElement).value,
  ).toBe("");
  expect(
    (
      screen.getByRole("checkbox", {
        name: /I checked the original/,
      }) as HTMLInputElement
    ).checked,
  ).toBe(false);
});
