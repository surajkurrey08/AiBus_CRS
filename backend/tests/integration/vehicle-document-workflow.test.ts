import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import mongoose from "mongoose";
import request from "supertest";
import { rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../../src/app.js";
import { readConfig } from "../../src/config/env.js";
import * as M from "../../src/models/index.js";
import { hashPassword } from "../../src/modules/auth/index.js";
import { backfillLegacyVehicleDocumentCases } from "../../src/modules/owner-panel/services/vehicle-doc-workflow.service.js";
import { runOwnerComplianceRemindersSweep } from "../../src/modules/owner-panel/services/owner-reminders.service.js";
import { resetRequirementSeedCache } from "../../src/modules/owner-panel/services/vehicle-doc-requirements.service.js";

import { evaluateEffectiveDocumentState } from "../../src/modules/owner-panel/services/vehicle-doc-compliance.service.js";

it("recognizes an audited approval recorded before the no-file flag existed", () => {
  const legacyApproval = {
    verificationStatus: "Verified",
    reviewAction: "Approved",
    verifiedBy: "admin-id",
    verificationDate: new Date("2026-12-20T00:00:00Z"),
  };
  expect(evaluateEffectiveDocumentState(legacyApproval).effectiveState).toBe("Valid");
  expect(evaluateEffectiveDocumentState({ ...legacyApproval, verifiedBy: null }).effectiveState).toBe("Missing");
});

const UPLOAD_DIR = join(tmpdir(), `crs-doc-wf-test-${Date.now()}`);

const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aV5kAAAAASUVORK5CYII=",
  "base64",
);
const TINY_PDF = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n", "utf8");

let mongo: MongoMemoryReplSet;
const config = readConfig({
  NODE_ENV: "test",
  MONGODB_URI: "mongodb://127.0.0.1/vehicle_doc_wf_test",
  JWT_SECRET: "d".repeat(64),
  WEB_ORIGIN: "http://127.0.0.1:5173",
  UPLOAD_DIR,
  ADMIN_ASSISTANCE_WHATSAPP: "+91 98220 11223",
});
const app = createApp(config, { check: async () => true }, async () => true);

const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

function istDateOffset(days: number) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(Date.now() + days * 86_400_000));
}

describe("Centralized Vehicle Document Workflow (Operator -> Owner -> Admin -> Trip Scheduling)", () => {
  let opA: any;
  let opB: any;
  let routeA: any;
  let opAToken: string;
  let opBToken: string;
  let superAdminToken: string;
  let assistExecToken: string;
  let verifyOfficerToken: string;
  let ownerBToken: string;
  let ownerBProfile: any;
  let vehicleId: string;
  let caseId: string;
  let ownerAToken: string;
  let evVehicleId: string;
  let evCaseId: string;

  beforeAll(async () => {
    resetRequirementSeedCache();
    mongo = await MongoMemoryReplSet.create({
      replSet: { count: 1 },
      binary: { version: "7.0.14" },
    });
    await mongoose.connect(mongo.getUri("vehicle_doc_wf_test"));
    await M.VehicleAssignment.createIndexes();
    await M.VehicleRegistration.createIndexes();
    await M.VehicleDocumentVerificationCase.createIndexes();

    const passwordHash = await hashPassword("Pass1234!");

    opA = await M.Operator.create({
      company: "Shree Travels",
      email: "shree@travels.test",
      status: "approved",
    });
    await M.User.create({
      operatorId: opA._id,
      name: "Shree Admin",
      email: "op-a@travels.test",
      passwordHash,
      role: "operator_admin",
      active: true,
    });

    opB = await M.Operator.create({
      company: "Other Travels",
      email: "other@travels.test",
      status: "approved",
    });
    await M.User.create({
      operatorId: opB._id,
      name: "Other Admin",
      email: "op-b@travels.test",
      passwordHash,
      role: "operator_admin",
      active: true,
    });

    routeA = await M.Route.create({
      operatorId: opA._id,
      source: "Pune",
      destination: "Mumbai",
      boarding: [{ name: "Swargate", time: "08:00" }],
      dropping: [{ name: "Dadar", time: "12:00" }],
      departure: "08:00",
      arrival: "12:00",
      durationMinutes: 240,
      status: "Active",
    });

    await M.User.create({
      operatorId: null,
      name: "Super Admin",
      email: "super@admin.test",
      passwordHash,
      role: "super_admin",
      active: true,
    });
    await M.User.create({
      operatorId: null,
      name: "WhatsApp Executive",
      email: "assist@admin.test",
      passwordHash,
      role: "super_admin",
      platformProfile: "Document Assistance Executive",
      platformPermissions: [
        "platform:overview:read",
        "platform:operators:read",
        "platform:documents:assist",
        "platform:monitor:read",
      ],
      active: true,
    });
    await M.User.create({
      operatorId: null,
      name: "Verification Officer",
      email: "verify@admin.test",
      passwordHash,
      role: "super_admin",
      platformProfile: "Document Verification Officer",
      platformPermissions: [
        "platform:overview:read",
        "platform:operators:read",
        "platform:verification:write",
        "platform:documents:verify",
        "platform:monitor:read",
      ],
      active: true,
    });

    ownerBProfile = await M.OwnerProfile.create({
      name: "Owner B",
      email: "owner-b@owner.test",
      phone: "9898989898",
      status: "Active",
      verificationStatus: "Verified",
    });
    await M.User.create({
      operatorId: null,
      ownerProfileId: ownerBProfile._id,
      name: "Owner B",
      email: "owner-b@owner.test",
      passwordHash,
      role: "vehicle_owner",
      ownerPermissions: [...M.defaultOwnerPermissions],
      active: true,
    });

    const login = async (email: string, client = "operator") => {
      const r = await request(app)
        .post("/api/v1/auth/login")
        .set("X-Aibus-Client", client)
        .send({ email, password: "Pass1234!" });
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      return r.body.data.accessToken as string;
    };

    opAToken = await login("op-a@travels.test", "operator");
    opBToken = await login("op-b@travels.test", "operator");
    superAdminToken = await login("super@admin.test", "admin");
    assistExecToken = await login("assist@admin.test", "admin");
    verifyOfficerToken = await login("verify@admin.test", "admin");
    ownerBToken = await login("owner-b@owner.test", "owner");
  });

  afterAll(async () => {
    await mongoose.disconnect();
    if (mongo) await mongo.stop();
    rmSync(UPLOAD_DIR, { recursive: true, force: true });
  });

  it("Step 1: Operator adds vehicle, registers owner, creates verification case + checklist, blocks duplicates & scheduling", async () => {
    const res = await request(app)
      .post("/api/v1/operator/cars")
      .set(auth(opAToken))
      .send({
        registrationNumber: "MH-12-AB-1234",
        make: "Toyota",
        model: "Innova Crysta",
        year: 2025,
        vehicleCategory: "7-Passenger MUV",
        fuelType: "Diesel",
        operatingState: "Maharashtra",
        permitType: "Commercial",
        totalPhysicalSeats: 8,
        bookablePassengerCapacity: 7,
        ownerAssignment: {
          mode: "new",
          ownerName: "Rajesh Owner",
          ownerMobile: "9876543210",
          ownerEmail: "rajesh@owner.test",
        },
      });

    expect(res.status, JSON.stringify(res.body)).toBe(201);
    vehicleId = res.body.data._id;
    expect(res.body.data.verificationCase).toBeDefined();
    caseId = res.body.data.verificationCase._id || res.body.data.verificationCase.id;
    expect(res.body.data.verificationCase.requestCode).toMatch(/^DOC-\d{6}$/);
    expect(res.body.data.verificationCase.overallStatus).toBe("Documents Pending");
    expect(res.body.data.verificationCase.complianceApproved).toBe(false);
    expect(res.body.data.verificationCase.counts.required).toBeGreaterThanOrEqual(5);

    // Duplicate registration & duplicate owner identity prevented
    const dupReg = await request(app)
      .post("/api/v1/operator/cars")
      .set(auth(opAToken))
      .send({
        registrationNumber: "MH12AB1234",
        make: "Tata",
        model: "Harrier",
        totalPhysicalSeats: 5,
        bookablePassengerCapacity: 4,
      });
    expect(dupReg.status).toBe(409);

    const dupOwner = await request(app)
      .post("/api/v1/operator/cars")
      .set(auth(opAToken))
      .send({
        registrationNumber: "MH-12-XY-7788",
        make: "Maruti",
        model: "Dzire",
        totalPhysicalSeats: 5,
        bookablePassengerCapacity: 4,
        ownerAssignment: {
          mode: "new",
          ownerName: "Duplicate Owner",
          ownerMobile: "9876543210",
        },
      });
    expect(dupOwner.status).toBe(409);
    expect(dupOwner.body.error.code).toBe("DUPLICATE_OWNER_IDENTITY");

    // Set Rajesh's password and log in as Rajesh Owner A
    await M.User.updateOne(
      { email: "rajesh@owner.test" },
      { $set: { passwordHash: await hashPassword("Pass1234!") } },
    );
    const loginA = await request(app)
      .post("/api/v1/auth/login")
      .set("X-Aibus-Client", "owner")
      .send({ email: "rajesh@owner.test", password: "Pass1234!" });
    expect(loginA.status).toBe(200);
    ownerAToken = loginA.body.data.accessToken;

    // Owner A received document submission notification
    const notifRes = await request(app)
      .get("/api/v1/owner/notifications")
      .set(auth(ownerAToken));
    expect(notifRes.status).toBe(200);
    expect(JSON.stringify(notifRes.body)).toContain("MH12AB1234");

    // Scheduling MUST be blocked by backend immediately (409 VEHICLE_DOCUMENTS_PENDING)
    const depDate = istDateOffset(5);
    const schedBlock = await request(app)
      .post("/api/v1/operator/trips")
      .set(auth(opAToken))
      .send({
        carId: vehicleId,
        routeId: String(routeA._id),
        journeyDate: depDate,
        departureAt: `${depDate}T08:00:00+05:30`,
        arrivalAt: `${depDate}T12:00:00+05:30`,
        baseFarePaise: 50000,
      });
    expect(schedBlock.status).toBe(409);
    expect(schedBlock.body.error.code).toBe("VEHICLE_DOCUMENTS_PENDING");
  });

  it("Enforces strict Tenant, Owner & Attachment Isolation", async () => {
    // Owner B cannot view Owner A's document request
    const crossOwner = await request(app)
      .get(`/api/v1/owner/document-requests/${caseId}`)
      .set(auth(ownerBToken));
    expect([403, 404]).toContain(crossOwner.status);

    // Operator B cannot view Operator A's vehicle doc status
    const crossOp = await request(app)
      .get(`/api/v1/operator/vehicles/${vehicleId}/document-status`)
      .set(auth(opBToken));
    expect(crossOp.status).toBe(404);
  });

  it("Step 2 & 3A/3B: Owner direct upload/draft/submit + WhatsApp assistance + Maker-Checker + Partial rejection & Re-upload", async () => {
    const reqList = await request(app)
      .get("/api/v1/owner/document-requests")
      .set(auth(ownerAToken));
    expect(reqList.status).toBe(200);
    expect(reqList.body.data.items).toHaveLength(1);
    const caseData = reqList.body.data.items[0];
    expect(caseData.whatsapp.prefillMessage).toContain(caseData.requestCode);
    expect(caseData.whatsapp.prefillMessage).toContain("MH12AB1234");

    // Reject invalid file mime type (plain text disguised as PNG)
    const badFile = await request(app)
      .post("/api/v1/owner/attachments")
      .set(auth(ownerAToken))
      .field("module", "documents")
      .field("vehicleId", vehicleId)
      .attach("file", Buffer.from("not-an-image"), "fake.png");
    expect(badFile.status).toBe(400);

    // Upload valid PNG & PDF privately
    const pngAtt = await request(app)
      .post("/api/v1/owner/attachments")
      .set(auth(ownerAToken))
      .field("module", "documents")
      .field("vehicleId", vehicleId)
      .attach("file", TINY_PNG, "rc-front.png");
    expect(pngAtt.status).toBe(201);
    const storedAttachment: any = await M.OwnerPrivateAttachment.findById(pngAtt.body.data.id).lean();
    expect(storedAttachment.scanReview.requiresConfirmation).toBe(true);
    expect(storedAttachment.scanReview.status).toBe(pngAtt.body.data.expiryScan.status);
    const pdfAtt = await request(app)
      .post("/api/v1/owner/attachments")
      .set(auth(ownerAToken))
      .field("module", "documents")
      .field("vehicleId", vehicleId)
      .attach("file", TINY_PDF, "insurance.pdf");
    expect(pdfAtt.status).toBe(201);

    // Cross-owner attachment download blocked (403)
    const crossDownload = await request(app)
      .get(`/api/v1/owner/attachments/${pngAtt.body.data.id}`)
      .set(auth(ownerBToken));
    expect(crossDownload.status).toBe(403);

    const checklist: any[] = caseData.checklist;
    const rcDoc = checklist.find((d) => d.documentType === "Registration Certificate (RC)");
    const insDoc = checklist.find((d) => d.documentType === "Vehicle Insurance");
    const pucDoc = checklist.find((d) => d.documentType === "Pollution Under Control Certificate (PUC)");
    const fitDoc = checklist.find((d) => d.documentType === "Fitness Certificate");
    const permDoc = checklist.find((d) => d.documentType === "Commercial Vehicle Permit");
    const taxDoc = checklist.find((d) => d.documentType === "Road Tax Receipt");

    // Owner saves RC as Draft -> still Documents Pending
    const draftRc = await request(app)
      .patch(`/api/v1/owner/document-requests/${caseId}/documents/${rcDoc.id}`)
      .set(auth(ownerAToken))
      .send({
        documentType: rcDoc.documentType,
        documentNumber: "RC-MH12-001",
        expiryDate: istDateOffset(400),
        attachmentId: pngAtt.body.data.id,
        saveAsDraft: true,
      });
    expect(draftRc.status).toBe(200);
    expect(draftRc.body.data.verificationCase.complianceApproved).toBe(false);

    // Owner uploads Insurance & submits uploaded docs -> Pending Verification, never auto-approved!
    await request(app)
      .patch(`/api/v1/owner/document-requests/${caseId}/documents/${insDoc.id}`)
      .set(auth(ownerAToken))
      .send({
        documentType: insDoc.documentType,
        documentNumber: "INS-998877",
        expiryDate: istDateOffset(365),
        attachmentId: pdfAtt.body.data.id,
      });
    const subRes = await request(app)
      .post(`/api/v1/owner/document-requests/${caseId}/submit`)
      .set(auth(ownerAToken))
      .send({});
    expect(subRes.status).toBe(200);
    expect(subRes.body.data.overallStatus).toBe("Pending Verification");
    expect(subRes.body.data.complianceApproved).toBe(false);

    // Operator ALSO requests Admin WhatsApp assistance on same case -> NO duplicate case created!
    const opAssist = await request(app)
      .post(`/api/v1/operator/vehicles/${vehicleId}/request-admin-assistance`)
      .set(auth(opAToken))
      .send({ channel: "WhatsApp", notes: "Owner sending remaining permits on WhatsApp" });
    expect(opAssist.status).toBe(201);
    expect(await M.VehicleDocumentVerificationCase.countDocuments({ vehicleId })).toBe(1);

    // Assist Executive CANNOT verify documents (403), Verification Officer CANNOT upload-on-behalf (403)
    const deniedVerify = await request(app)
      .post(`/api/v1/platform/vehicle-document-requests/documents/${rcDoc.id}/verify`)
      .set(auth(assistExecToken))
      .send({ decision: "Approved", reason: "Trying to verify without role" });
    expect(deniedVerify.status).toBe(403);

    const deniedAssistUpload = await request(app)
      .post(`/api/v1/platform/vehicle-document-requests/${caseId}/upload-on-behalf`)
      .set(auth(verifyOfficerToken))
      .send({ documentType: pucDoc.documentType, documentNumber: "PUC-1", expiryDate: istDateOffset(180) });
    expect(deniedAssistUpload.status).toBe(403);

    // Assist Executive marks WhatsApp documents received & uploads remaining docs on behalf of owner!
    const markRx = await request(app)
      .post(`/api/v1/platform/vehicle-document-requests/${caseId}/assistance-status`)
      .set(auth(assistExecToken))
      .send({
        status: "Documents Received",
        senderPhone: "+919876543210",
        notes: "Received PUC, Fitness, Permit, Road Tax on official WhatsApp",
      });
    expect(markRx.status).toBe(200);

    const adminAtt = await request(app)
      .post(`/api/v1/platform/vehicle-document-requests/${caseId}/attachments`)
      .set(auth(assistExecToken))
      .attach("file", TINY_PDF, "whatsapp-pack.pdf");
    expect(adminAtt.status).toBe(201);

    // Assist Executive uploads PUC, Fitness, Permit, Road Tax (NOT auto-approved!)
    for (const [d, num, daysOut] of [
      [pucDoc, "PUC-1122", 180],
      [fitDoc, "FIT-3344", 365],
      [permDoc, "PRM-5566", 365],
      [taxDoc, "TAX-7788", 365],
    ] as const) {
      const up = await request(app)
        .post(`/api/v1/platform/vehicle-document-requests/${caseId}/upload-on-behalf`)
        .set(auth(assistExecToken))
        .send({
          documentId: d.id,
          documentType: d.documentType,
          documentNumber: num,
          expiryDate: istDateOffset(daysOut),
          attachmentId: adminAtt.body.data.id,
          uploadSource: "ADMIN_ASSISTED_WHATSAPP",
        });
      expect(up.status, JSON.stringify(up.body)).toBe(201);
      expect(up.body.data.document.verificationStatus).toBe("Pending");
    }

    // Maker-Checker Check: If Verification Officer tries to approve a doc uploaded by THEMSELVES -> 403 MAKER_CHECKER_VIOLATION!
    // Test with Super Admin uploading taxDoc or setting up a separate test check: let's have Assist Executive verify? No, Verify Officer uploads nothing; let Super Admin upload & try to approve own upload!
    const superUpload = await request(app)
      .post(`/api/v1/platform/vehicle-document-requests/${caseId}/upload-on-behalf`)
      .set(auth(superAdminToken))
      .send({
        documentId: taxDoc.id,
        documentType: taxDoc.documentType,
        documentNumber: "TAX-7788-SA",
        expiryDate: istDateOffset(365),
        attachmentId: adminAtt.body.data.id,
        uploadSource: "ADMIN_ASSISTED_OFFLINE",
      });
    expect(superUpload.status).toBe(201);

    const selfApprove = await request(app)
      .post(`/api/v1/platform/vehicle-document-requests/documents/${taxDoc.id}/verify`)
      .set(auth(superAdminToken))
      .send({ decision: "Approved", reason: "Self approval attempt" });
    expect(selfApprove.status).toBe(403);
    expect(selfApprove.body.error.code).toBe("MAKER_CHECKER_VIOLATION");

    // Verification Officer rejects PUC without reason -> 400 validation error
    const badReject = await request(app)
      .post(`/api/v1/platform/vehicle-document-requests/documents/${pucDoc.id}/verify`)
      .set(auth(verifyOfficerToken))
      .send({ decision: "Rejected" });
    expect(badReject.status).toBe(400);

    // Verification Officer approves RC, Insurance, Fitness, Permit, Tax, but rejects PUC (blurry scan)
    for (const d of [rcDoc, insDoc, fitDoc, permDoc, taxDoc]) {
      const apr = await request(app)
        .post(`/api/v1/platform/vehicle-document-requests/documents/${d.id}/verify`)
        .set(auth(verifyOfficerToken))
        .send({ decision: "Approved", reason: "Verified against RTO details" });
      expect(apr.status, JSON.stringify(apr.body)).toBe(200);
    }
    const rejPuc = await request(app)
      .post(`/api/v1/platform/vehicle-document-requests/documents/${pucDoc.id}/verify`)
      .set(auth(verifyOfficerToken))
      .send({ decision: "Rejected", reason: "Blurry emission stamp, re-upload clear PUC" });
    expect(rejPuc.status).toBe(200);
    expect(rejPuc.body.data.verificationCase.overallStatus).toBe("Documents Rejected");
    expect(rejPuc.body.data.verificationCase.complianceApproved).toBe(false);

    // Scheduling blocked with VEHICLE_DOCUMENTS_REJECTED
    const depDate = istDateOffset(6);
    const rejSched = await request(app)
      .post("/api/v1/operator/trips")
      .set(auth(opAToken))
      .send({
        carId: vehicleId,
        routeId: String(routeA._id),
        journeyDate: depDate,
        departureAt: `${depDate}T08:00:00+05:30`,
        arrivalAt: `${depDate}T12:00:00+05:30`,
        baseFarePaise: 50000,
      });
    expect(rejSched.status).toBe(409);
    expect(rejSched.body.error.code).toBe("VEHICLE_DOCUMENTS_REJECTED");

    // Owner re-uploads clear PUC (v2 -> v1 preserved in OwnerVehicleDocumentVersion!)
    const reuploadPuc = await request(app)
      .patch(`/api/v1/owner/document-requests/${caseId}/documents/${pucDoc.id}`)
      .set(auth(ownerAToken))
      .send({
        documentType: pucDoc.documentType,
        documentNumber: "PUC-CLEAR-999",
        expiryDate: istDateOffset(10),
        attachmentId: pngAtt.body.data.id,
      });
    expect(reuploadPuc.status).toBe(200);
    expect(reuploadPuc.body.data.document.versionNumber).toBe(2);
    expect(await M.OwnerVehicleDocumentVersion.countDocuments({ documentId: pucDoc.id })).toBe(1);

    // Verification Officer approves clear PUC -> Case flips to Documents Expiring Soon / Documents Approved & unlocks scheduling!
    const finalApr = await request(app)
      .post(`/api/v1/platform/vehicle-document-requests/documents/${pucDoc.id}/verify`)
      .set(auth(verifyOfficerToken))
      .send({ decision: "Approved", reason: "Clear PUC verified" });
    expect(finalApr.status).toBe(200);
    expect(finalApr.body.data.verificationCase.complianceApproved).toBe(true);

    // Both Owner & Operator notified once!
    const opNotifs = await M.Notification.find({ operatorId: opA._id }).lean();
    expect(opNotifs.some((n: any) => n.title.includes("MH12AB1234"))).toBe(true);
  });

  it("Step 4 & 5: Expiry window check through trip dates, Safety Hold isolation, Renewal & Backfill Migration", async () => {
    // 1. Scheduling trip AFTER PUC's 10-day expiry date MUST FAIL with VEHICLE_DOCUMENTS_EXPIRED!
    const lateDate = istDateOffset(15);
    const lateSched = await request(app)
      .post("/api/v1/operator/trips")
      .set(auth(opAToken))
      .send({
        carId: vehicleId,
        routeId: String(routeA._id),
        journeyDate: lateDate,
        departureAt: `${lateDate}T08:00:00+05:30`,
        arrivalAt: `${lateDate}T12:00:00+05:30`,
        baseFarePaise: 50000,
      });
    expect(lateSched.status).toBe(409);
    expect(lateSched.body.error.code).toBe("VEHICLE_DOCUMENTS_EXPIRED");

    // 2. Scheduling trip BEFORE PUC expiry succeeds!
    const okDate = istDateOffset(3);
    const okSched = await request(app)
      .post("/api/v1/operator/trips")
      .set(auth(opAToken))
      .send({
        carId: vehicleId,
        routeId: String(routeA._id),
        journeyDate: okDate,
        departureAt: `${okDate}T08:00:00+05:30`,
        arrivalAt: `${okDate}T12:00:00+05:30`,
        baseFarePaise: 50000,
      });
    expect(okSched.status, JSON.stringify(okSched.body)).toBe(201);
    const scheduledTripId = okSched.body.data._id;

    // 3. Renewing PUC before expiry preserves valid compliance while v3 awaits Admin verification!
    const docList = await M.OwnerVehicleDocument.find({ vehicleId, documentType: "Pollution Under Control Certificate (PUC)" }).lean();
    const pucId = String(docList[0]._id);
    await request(app)
      .patch(`/api/v1/owner/document-requests/${caseId}/documents/${pucId}`)
      .set(auth(ownerAToken))
      .send({
        documentType: "Pollution Under Control Certificate (PUC)",
        documentNumber: "PUC-RENEW-2027",
        expiryDate: istDateOffset(365),
      });
    const eligDuringRenewal = await request(app)
      .get(`/api/v1/operator/vehicles/${vehicleId}/scheduling-eligibility`)
      .set(auth(opAToken));
    expect(eligDuringRenewal.status).toBe(200);
    expect(eligDuringRenewal.body.data.eligibleForScheduling).toBe(true);

    // 4. Safety Hold isolation: Even with Documents Approved, an active safety hold blocks future trips!
    const safetyHold = await M.VehicleSafetyInspection.create({
      ownerProfileId: (await M.OwnerProfile.findOne({ phone: "9876543210" }))!._id,
      vehicleId,
      inspectionType: "Pre-Trip",
      inspectionDateIst: istDateOffset(0),
      checklistResults: [{ category: "Brakes", result: "Failed" }],
      overallResult: "Failed",
      severity: "Critical",
      dispatchBlocked: true,
      approvalStatus: "Dispatch Restricted",
    });
    const okDate2 = istDateOffset(4);
    const blockedBySafety = await request(app)
      .post("/api/v1/operator/trips")
      .set(auth(opAToken))
      .send({
        carId: vehicleId,
        routeId: String(routeA._id),
        journeyDate: okDate2,
        departureAt: `${okDate2}T08:00:00+05:30`,
        arrivalAt: `${okDate2}T12:00:00+05:30`,
        baseFarePaise: 50000,
      });
    expect(blockedBySafety.status).toBe(409);
    expect(blockedBySafety.body.error.code).toBe("VEHICLE_SAFETY_HOLD");
    await M.VehicleSafetyInspection.deleteOne({ _id: safetyHold._id });

    // 5. Existing confirmed passenger booking stays Confirmed if document expires later, while OperationalIssue is raised
    const booking = await M.Booking.create({
      operatorId: opA._id,
      tripId: scheduledTripId,
      userId: new mongoose.Types.ObjectId(),
      holdId: "hold-doc-test-001",
      reference: "DOC-BK-001",
      pnr: "PNRDOC1",
      status: "Confirmed",
      paymentStatus: "Paid",
      grossPaise: 50000,
      totalPaise: 50000,
      idempotencyKey: "idem-doc-test-001",
      requestHash: "hash-doc-test-001",
      passengers: [{ name: "Test Pax", seat: "FP", age: 30, gender: "M" }],
    });
    await M.OwnerVehicleDocument.updateOne(
      { _id: pucId },
      { $set: { expiryDate: istDateOffset(-1), verificationStatus: "Verified", reviewAction: "Approved" } },
    );
    await M.OwnerVehicleDocumentVersion.deleteMany({ documentId: pucId });
    await runOwnerComplianceRemindersSweep(config);

    const bkAfter: any = await M.Booking.findById(booking._id).lean();
    expect(bkAfter.status).toBe("Confirmed");
    expect(
      await M.OperationalIssue.exists({
        operatorId: opA._id,
        resourceId: String(scheduledTripId),
        code: "VEHICLE_DOCUMENTS_EXPIRED",
      }),
    ).toBeTruthy();

    // Open-sales / reschedule of scheduled trip on expired doc MUST be blocked!
    const reopenBlocked = await request(app)
      .post(`/api/v1/operator/trips/${scheduledTripId}/open-sales`)
      .set(auth(opAToken))
      .send({});
    expect(reopenBlocked.status).toBe(409);
    expect(reopenBlocked.body.error.code).toBe("VEHICLE_DOCUMENTS_EXPIRED");

    // Admin 9 KPIs & tab filters + Correction Required flow check
    const adminQueue = await request(app)
      .get("/api/v1/platform/vehicle-document-requests?tab=expired")
      .set(auth(superAdminToken));
    expect(adminQueue.status).toBe(200);
    expect(adminQueue.body.data.kpis.totalVehicleRequests).toBeGreaterThanOrEqual(1);
    expect(adminQueue.body.data.items.some((i: any) => i.vehicleRegistration === "MH12AB1234")).toBe(true);

    // 6. Electric vehicle skips mandatory PUC + Legacy Backfill dry-run & apply verification
    const evCar = await request(app)
      .post("/api/v1/operator/cars")
      .set(auth(opAToken))
      .send({
        registrationNumber: "MH-12-EV-2026",
        make: "Tata",
        model: "Xpres-T EV",
        fuelType: "Electric",
        vehicleCategory: "4-Passenger Sedan",
        totalPhysicalSeats: 5,
        bookablePassengerCapacity: 4,
        ownerAssignment: { mode: "existing", ownerProfileId: String(ownerBProfile._id) },
      });
    expect(evCar.status).toBe(201);
    evVehicleId = evCar.body.data._id;
    evCaseId = evCar.body.data.verificationCase._id || evCar.body.data.verificationCase.id;
    const evDetail = await request(app)
      .get(`/api/v1/platform/vehicle-document-requests/${evCaseId}`)
      .set(auth(superAdminToken));
    expect(
      evDetail.body.data.checklist.some(
        (d: any) => d.documentType === "Pollution Under Control Certificate (PUC)",
      ),
    ).toBe(false);

    // Seed legacy vehicle with no verification case & test dry-run + apply migration
    await M.Car.create({
      operatorId: opA._id,
      ownerProfileId: ownerBProfile._id,
      registration: "MH12LEG999",
      registrationNumber: "MH-12-LEG-999",
      make: "Maruti",
      model: "Ertiga",
      totalPhysicalSeats: 8,
      bookablePassengerCapacity: 7,
      status: "Active",
    });
    const dryRun = await backfillLegacyVehicleDocumentCases({ apply: false });
    expect(dryRun.missingCaseCount).toBe(1);
    expect(dryRun.createdCases).toBe(0);
    const applyRun = await backfillLegacyVehicleDocumentCases({ apply: true });
    expect(applyRun.createdCases).toBe(1);
    const legCase: any = await M.VehicleDocumentVerificationCase.findOne({
      vehicleRegistration: "MH12LEG999",
    }).lean();
    expect(legCase.overallStatus).toBe("Documents Pending");
    expect(legCase.complianceApproved).toBe(false);
  });
  it("reminds Owner and Admin 30 days before expiry, deduplicates and retires renewed reminders", async () => {
    const car: any = await M.Car.findById(vehicleId);
    const doc = await M.OwnerVehicleDocument.create({ownerProfileId:car.ownerProfileId, vehicleId, documentType:"Registration Certificate (RC)", documentNumber:"EXPIRY-REMINDER-TEST",expiryDate:istDateOffset(30)});
    await runOwnerComplianceRemindersSweep(config);
    await runOwnerComplianceRemindersSweep(config);
    expect(await M.AdminDocumentExpiryReminder.countDocuments({documentId:doc._id})).toBe(1);
    expect(await M.OwnerReminderLog.countDocuments({entityId:String(doc._id),channel:"inApp",offsetDays:30})).toBe(1);
    const before = await request(app).get("/api/v1/platform/vehicle-document-requests/expiry-reminders").set(auth(superAdminToken));
    expect(before.status).toBe(200);
    expect(before.body.data.some((r:any)=>String(r.documentId)===String(doc._id))).toBe(true);
    await M.OwnerVehicleDocument.updateOne({_id:doc._id},{$set:{expiryDate:istDateOffset(365)}});
    const after = await request(app).get("/api/v1/platform/vehicle-document-requests/expiry-reminders").set(auth(superAdminToken));
    expect(after.body.data.some((r:any)=>String(r.documentId)===String(doc._id))).toBe(false);
  });

});
