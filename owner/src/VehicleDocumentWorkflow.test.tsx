// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ownerPanelApi } from "./api";
import { VehicleDocumentRequestsPage } from "./features/compliance/VehicleDocumentRequestsPage";

vi.mock("./api", async () => {
  const actual = await vi.importActual<typeof import("./api")>("./api");
  return {
    ...actual,
    ownerPanelApi: {
      documentRequests: vi.fn(),
      documentRequestDetail: vi.fn(),
      uploadChecklistDocument: vi.fn(),
      updateChecklistDocument: vi.fn(),
      submitDocumentRequest: vi.fn(),
      requestDocumentAssistance: vi.fn(),
      uploadAttachment: vi.fn(),
      previewAttachmentBlobUrl: vi.fn(),
    },
  };
});

afterEach(cleanup);

beforeEach(() => {
  vi.clearAllMocks();
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute("open");
  };
});

const SAMPLE_CASE = {
  id: "case-1",
  vehicleId: "veh-1",
  requestCode: "DOC-000125",
  ownerReferenceCode: "OWN-00125",
  vehicleRegistration: "MH12AB1234",
  vehicleCategory: "7-Passenger MUV",
  overallStatus: "Documents Pending",
  submissionMode: "NOT_STARTED",
  createdAt: "2026-12-01T10:00:00Z",
  lastActivityAt: "2026-12-01T10:00:00Z",
  operator: { company: "Shree Travels" },
  counts: {
    required: 5,
    uploaded: 1,
    missing: 4,
    pendingApproval: 0,
    approved: 0,
    rejected: 1,
    expiringSoon: 0,
    expired: 0,
  },
  whatsapp: {
    whatsappNumber: "+91 98220 11223",
    prefillMessage:
      "Hello TripCRS Team,\nVehicle Number: MH12AB1234\nDocument Request ID: DOC-000125\nOwner Reference: OWN-00125",
    whatsappUrl: "https://wa.me/919822011223?text=Hello",
  },
  checklist: [
    {
      id: "doc-rc",
      documentType: "Registration Certificate (RC)",
      requiredForVehicle: true,
      expiryRequired: true,
      requiresFrontAndBack: true,
      effectiveState: "Rejected",
      rejectionReason: "Blurry back scan",
      versionNumber: 1,
    },
  ],
  timeline: [],
};

it("renders Vehicle Document Requests, direct upload & WhatsApp assistance options", async () => {
  vi.mocked(ownerPanelApi.documentRequests).mockResolvedValue({
    data: {
      items: [SAMPLE_CASE],
      summary: {
        total: 1,
        pending: 1,
        assistanceRequested: 0,
        approved: 0,
        rejected: 1,
      },
    },
  });
  vi.mocked(ownerPanelApi.documentRequestDetail).mockResolvedValue({
    data: SAMPLE_CASE,
  });
  vi.mocked(ownerPanelApi.requestDocumentAssistance).mockResolvedValue({
    data: {},
  });

  render(<VehicleDocumentRequestsPage />);

  expect(await screen.findByText("DOC-000125")).toBeTruthy();
  expect(screen.getAllByText(/MH12AB1234/).length).toBeGreaterThanOrEqual(1);
  expect(await screen.findByText("Registration Certificate (RC)")).toBeTruthy();
  expect(screen.getByText("Blurry back scan")).toBeTruthy();

  fireEvent.click(
    screen.getAllByRole("button", { name: "Request Admin Assistance" })[0],
  );
  expect(
    await screen.findByRole("dialog", { name: "Request Admin Assistance" }),
  ).toBeTruthy();
  expect(screen.queryByText("+91 98220 11223")).toBeNull();
  expect(screen.getByRole("link", { name: "Open WhatsApp" })).toBeTruthy();

  fireEvent.click(
    screen.getByRole("button", {
      name: "Submit request",
    }),
  );
  await waitFor(() =>
    expect(ownerPanelApi.requestDocumentAssistance).toHaveBeenCalledWith(
      "case-1",
      expect.any(Object),
    ),
  );
});

it("requires review, saves corrected details and opens the next missing document", async () => {
  const detail = {
    ...SAMPLE_CASE,
    checklist: [
      {
        id: "insurance",
        documentType: "Insurance",
        expiryRequired: true,
        effectiveState: "Missing",
      },
      {
        id: "pollution",
        documentType: "Pollution Certificate",
        expiryRequired: true,
        effectiveState: "Missing",
      },
    ],
  };
  vi.mocked(ownerPanelApi.documentRequests).mockResolvedValue({
    data: { items: [detail] },
  });
  vi.mocked(ownerPanelApi.documentRequestDetail).mockResolvedValue({
    data: detail,
  });
  vi.mocked(ownerPanelApi.uploadAttachment).mockResolvedValue({
    data: {
      id: "attachment-1",
      expiryScan: {
        suggestedDocumentNumber: "POL-123",
        suggestedExpiryDate: "2027-12-31",
        status: "Suggested",
      },
    },
  } as any);
  vi.mocked(ownerPanelApi.updateChecklistDocument).mockResolvedValue({
    data: {},
  });
  URL.createObjectURL = vi.fn(() => "blob:document-preview");
  URL.revokeObjectURL = vi.fn();
  const { container } = render(<VehicleDocumentRequestsPage />);
  await screen.findByText("DOC-000125");
  fireEvent.click(screen.getAllByRole("button", { name: "Upload" })[0]);
  expect(screen.getByRole("dialog").hasAttribute("open")).toBe(true);
  fireEvent.change(container.querySelector('input[type="file"]')!, {
    target: {
      files: [new File(["image"], "policy.png", { type: "image/png" })],
    },
  });
  await screen.findByAltText("Document preview 1");
  const number = screen.getByLabelText("Document Number") as HTMLInputElement;
  expect(number.value).toBe("POL-123");
  fireEvent.click(screen.getByRole("button", { name: "Confirm & Next" }));
  expect(ownerPanelApi.updateChecklistDocument).not.toHaveBeenCalled();
  const confirmation = screen.getByRole("checkbox", {
    name: /I checked the original/,
  });
  fireEvent.click(confirmation);
  fireEvent.change(number, { target: { value: "POL-CORRECTED" } });
  await waitFor(() =>
    expect((confirmation as HTMLInputElement).checked).toBe(false),
  );
  fireEvent.click(confirmation);
  fireEvent.click(screen.getByRole("button", { name: "Confirm & Next" }));
  await waitFor(() =>
    expect(ownerPanelApi.updateChecklistDocument).toHaveBeenCalledWith(
      "case-1",
      "insurance",
      expect.objectContaining({
        documentNumber: "POL-CORRECTED",
        expiryDate: "2027-12-31",
        attachmentId: "attachment-1",
      }),
    ),
  );
  expect(
    await screen.findByText("Upload / Update: Pollution Certificate"),
  ).toBeTruthy();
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
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  expect(screen.queryByRole("dialog")).toBeNull();
});
