import { Router } from "express";
import multer from "multer";
import { z } from "zod";
import type { Config } from "../../../config/env.js";
import { asyncRoute, ok } from "../../../utils/core.js";
import { dateOnly, id, text } from "../../../validators/common.schemas.js";
import { resolveOwnerContext } from "../middleware/owner-context.middleware.js";
import {
  ownerBookingsQuerySchema,
  ownerDashboardQuerySchema,
  ownerFinanceQuerySchema,
  ownerProfileUpdateSchema,
  ownerReportExportQuerySchema,
  ownerReportsQuerySchema,
  ownerSettlementsQuerySchema,
  ownerSupportTicketSchema,
  ownerTripsQuerySchema,
  ownerVehicleStatuses,
  ownerVehicleSubmissionSchema,
  ownerVehiclesQuerySchema,
} from "../validators/owner-panel.schemas.js";
import {
  batteryRecordSchema,
  challanSchema,
  createMaintenanceSchema,
  driverAssignmentSchema,
  driverProfileSchema,
  fleetReportQuerySchema,
  fuelRecordSchema,
  insurancePolicySchema,
  maintenanceScheduleSchema,
  reminderConfigSchema,
  renewVehicleDocumentSchema,
  safetyInspectionSchema,
  staffAttendanceSchema,
  staffSalarySchema,
  tollRecordSchema,
  tyreRecordSchema,
  updateMaintenanceSchema,
  vehicleDocumentCreateSchema,
  vehicleExpenseSchema,
} from "../validators/owner-panel-phase2.schemas.js";
import { getOwnerDashboard } from "../services/owner-dashboard.service.js";
import {
  getOwnerVehicleDetail,
  listOwnerOperators,
  listOwnerVehicles,
  submitOwnerVehicleRequest,
} from "../services/owner-vehicles.service.js";
import {
  cancelOwnerAuthorizedBooking,
  getOwnerBookingDetail,
  listOwnerBookings,
  listOwnerTrips,
} from "../services/owner-bookings-trips.service.js";
import {
  exportOwnerReportBuffer,
  exportOwnerSettlementStatementPdf,
  getOwnerReport,
  getOwnerRevenueSummary,
  getOwnerSettlementDetail,
  listOwnerSettlements,
} from "../services/owner-finance-reports.service.js";
import {
  createOwnerSupportTicketData,
  getOwnerProfileData,
  listOwnerNotificationsData,
  listOwnerSupportTicketsData,
  markOwnerNotificationReadData,
  updateOwnerProfileData,
} from "../services/owner-account.service.js";
import {
  readOwnerPrivateAttachment,
  saveOwnerPrivateAttachment,
} from "../services/owner-attachment.service.js";
import {
  getOwnerFleetOverview,
  getVehicleHealthProfile,
} from "../services/owner-fleet-overview.service.js";
import {
  createMaintenanceRecord,
  createMaintenanceSchedule,
  listMaintenanceRecords,
  listMaintenanceSchedules,
  updateMaintenanceRecord,
} from "../services/owner-maintenance.service.js";
import {
  getOwnerDocumentRequestDetail,
  listOwnerDocumentRequests,
  requestAdminAssistanceForCase,
  submitOwnerDocumentRequest,
  upsertOwnerChecklistDocument,
} from "../services/vehicle-doc-workflow.service.js";
import {
  documentSubmissionItemSchema,
  requestAdminAssistanceSchema,
  submitDocumentCaseSchema,
} from "../validators/vehicle-document-workflow.schemas.js";
import {
  createInsurancePolicy,
  createOrUpdateChallan,
  createTollRecord,
  createVehicleDocument,
  listChallans,
  listInsurancePolicies,
  listTolls,
  listVehicleDocuments,
  renewVehicleDocument,
} from "../services/owner-compliance.service.js";
import {
  createDriverAssignment,
  createOrUpdateOwnerDriver,
  createStaffSalaryRecord,
  listDriverAssignments,
  listOwnerDrivers,
  listStaffAttendance,
  listStaffSalaryRecords,
  upsertStaffAttendance,
} from "../services/owner-drivers-staff.service.js";
import {
  createBatteryRecord,
  createFuelRecord,
  createSafetyInspection,
  createTyreRecord,
  listFuelRecords,
  listSafetyInspections,
  listTyresAndBatteries,
} from "../services/owner-fuel-components-safety.service.js";
import {
  createManualExpense,
  getVehicleProfitabilityReport,
  listVehicleExpenses,
  updateExpenseRecord,
} from "../services/owner-expenses-profitability.service.js";
import {
  evaluateRemindersForOwner,
  getReminderSettingsAndLogs,
  updateReminderSettings,
} from "../services/owner-reminders.service.js";
import {
  exportPhase2ReportBuffer,
  getPhase2FleetReport,
} from "../services/owner-phase2-reports.service.js";

const attachmentUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024, files: 1 },
});

export function ownerPanelRouter(config: Config) {
  const router = Router();

  // ---- Phase 1 Core Routes ----
  router.get(
    "/dashboard",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const q = ownerDashboardQuerySchema.parse(req.query);
      const dashboard = await getOwnerDashboard(ctx, q);
      if (!ctx.permissions.has("finance:view")) {
        const { bookings, bookedSeats, cancelledBookings } = dashboard.periodSummary;
        return ok(res, { period: dashboard.period, periodSummary: { bookings, bookedSeats, cancelledBookings }, summary: Object.fromEntries(Object.entries(dashboard.summary).filter(([key]) => !/Paise|revenue|earning|settlement|payment/i.test(key))), charts: {}, recentBookings: [], upcomingTrips: [], recentFinancialTransactions: [], filters: { vehicles: [], operators: [] }, financeVisible: false });
      }
      ok(res, dashboard);
    }),
  );

  // Static Fleet Overview & Documents routes BEFORE /vehicles/:id
  router.get(
    "/fleet/overview",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const q = z
        .object({
          preset: z
            .enum(["today", "yesterday", "last7", "thisMonth", "lastMonth", "custom"])
            .default("thisMonth"),
          from: dateOnly.optional(),
          to: dateOnly.optional(),
        })
        .parse(req.query);
      ok(res, await getOwnerFleetOverview(ctx, q));
    }),
  );

  router.get(
    "/fleet/reports",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const q = fleetReportQuerySchema.parse(req.query);
      ok(res, await getPhase2FleetReport(ctx, q));
    }),
  );

  router.get(
    "/fleet/reports/export",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const q = fleetReportQuerySchema
        .extend({ format: z.enum(["xlsx", "csv", "pdf"]).default("xlsx") })
        .parse(req.query);
      const { filename, contentType, buffer } = await exportPhase2ReportBuffer(ctx, q);
      res.type(contentType).attachment(filename).send(buffer);
    }),
  );

  // Private attachment upload / download
  router.post(
    "/attachments",
    attachmentUpload.single("file"),
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const meta = z
        .object({
          module: z.string().trim().min(2).max(50).default("documents"),
          vehicleId: id.optional(),
        })
        .parse(req.body ?? {});
      ok(
        res,
        await saveOwnerPrivateAttachment(config, ctx, req.file, {
          module: meta.module,
          vehicleId: meta.vehicleId,
          requestId: req.requestId,
        }),
        undefined,
        201,
      );
    }),
  );

  router.get(
    "/attachments/:attachmentId",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const attId = id.parse(req.params.attachmentId);
      const { buffer, mimeType, filename } = await readOwnerPrivateAttachment(
        config,
        attId,
        {
          ownerProfileId: ctx.ownerProfileId ? String(ctx.ownerProfileId) : null,
          actorId: ctx.userId,
          requestId: req.requestId,
        },
      );
      res.setHeader("Cache-Control", "private, no-store");
      res.type(mimeType).attachment(filename).send(buffer);
    }),
  );

  router.get(
    "/vehicles",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const q = ownerVehiclesQuerySchema.parse(req.query);
      ok(res, await listOwnerVehicles(ctx, q));
    }),
  );

  router.post(
    "/vehicles/submissions",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const input = ownerVehicleSubmissionSchema.parse(req.body);
      const created = await submitOwnerVehicleRequest(ctx, input, req.requestId);
      ok(res, { id: String(created._id), status: created.status, vehicleId: String(created.vehicleId) }, undefined, 201);
    }),
  );

  router.get(
    "/vehicles/:id/health",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const vehicleId = id.parse(req.params.id);
      ok(res, await getVehicleHealthProfile(ctx, vehicleId));
    }),
  );

  router.get(
    "/vehicles/:id/documents",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const vehicleId = id.parse(req.params.id);
      ok(res, await listVehicleDocuments(ctx, vehicleId));
    }),
  );

  router.post(
    "/vehicles/:id/documents",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const vehicleId = id.parse(req.params.id);
      const input = vehicleDocumentCreateSchema.parse(req.body);
      ok(
        res,
        await createVehicleDocument(ctx, vehicleId, input, req.requestId),
        undefined,
        201,
      );
    }),
  );

  router.get(
    "/vehicles/:id",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const vehicleId = id.parse(req.params.id);
      ok(res, await getOwnerVehicleDetail(ctx, vehicleId));
    }),
  );

  router.patch(
    "/vehicles/:id",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const vehicleId = id.parse(req.params.id);
      const input = z
        .object({
          vehicleName: z.string().trim().min(1).max(120).optional(),
          fuelType: z.enum(["Petrol", "Diesel", "CNG", "Electric", "Hybrid", "Other"]).optional(),
          panoramaUrl: z.string().url().max(1000).refine(v => new URL(v).protocol === "https:").nullable().optional(),
          images: z.array(z.string().trim().url().max(500)).max(8).optional(),
          assignedDriverName: z.string().trim().max(100).optional(),
          assignedDriverPhone: z.string().trim().max(20).optional(),
          status: z.enum(ownerVehicleStatuses).optional(),
          color: z.string().trim().max(40).optional(),
        })
        .strict()
        .parse(req.body);
      const created = await submitOwnerVehicleRequest(
        ctx,
        { action: "UPDATE", vehicleId, ...input },
        req.requestId,
      );
      ok(res, { id: String(created._id), status: created.status, vehicleId: String(created.vehicleId) });
    }),
  );

  // ---- Phase 2 Compliance, Maintenance, Drivers, Fuel, Safety, Expenses, Challans, Reminders ----
  router.get(
    "/documents",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const vehicleId = req.query.vehicleId ? id.parse(req.query.vehicleId) : undefined;
      ok(res, await listVehicleDocuments(ctx, vehicleId));
    }),
  );

  router.post(
    "/documents/:docId/renew",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const docId = id.parse(req.params.docId);
      const input = renewVehicleDocumentSchema.parse(req.body);
      ok(res, await renewVehicleDocument(ctx, docId, input, req.requestId));
    }),
  );

  router.get(
    "/maintenance/schedules",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const vehicleId = req.query.vehicleId ? id.parse(req.query.vehicleId) : undefined;
      ok(res, await listMaintenanceSchedules(ctx, vehicleId));
    }),
  );

  router.post(
    "/maintenance/schedules",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const input = maintenanceScheduleSchema.parse(req.body);
      ok(res, await createMaintenanceSchedule(ctx, input), undefined, 201);
    }),
  );

  router.get(
    "/maintenance",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const q = z
        .object({
          vehicleId: id.optional(),
          category: z.string().optional(),
          status: z.string().optional(),
          from: dateOnly.optional(),
          to: dateOnly.optional(),
          search: z.string().max(100).optional(),
          page: z.coerce.number().int().min(1).default(1),
          limit: z.coerce.number().int().min(1).max(100).default(25),
        })
        .parse(req.query);
      ok(res, await listMaintenanceRecords(ctx, q));
    }),
  );

  router.post(
    "/maintenance",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const input = createMaintenanceSchema.parse(req.body);
      ok(res, await createMaintenanceRecord(ctx, input, req.requestId), undefined, 201);
    }),
  );

  router.patch(
    "/maintenance/:id",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const maintId = id.parse(req.params.id);
      const input = updateMaintenanceSchema.parse(req.body);
      ok(res, await updateMaintenanceRecord(ctx, maintId, input, req.requestId));
    }),
  );

  router.get(
    "/insurance",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const vehicleId = req.query.vehicleId ? id.parse(req.query.vehicleId) : undefined;
      ok(res, await listInsurancePolicies(ctx, vehicleId));
    }),
  );

  router.post(
    "/insurance",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const input = insurancePolicySchema.parse(req.body);
      ok(res, await createInsurancePolicy(ctx, input, req.requestId), undefined, 201);
    }),
  );

  router.get(
    "/drivers/assignments",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      ok(res, await listDriverAssignments(ctx));
    }),
  );

  router.post(
    "/drivers/assignments",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const input = driverAssignmentSchema.parse(req.body);
      ok(res, await createDriverAssignment(ctx, input, req.requestId), undefined, 201);
    }),
  );

  router.get(
    "/drivers",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const q = z
        .object({
          role: z.string().optional(),
          availabilityStatus: z.string().optional(),
          search: z.string().max(100).optional(),
        })
        .parse(req.query);
      ok(res, await listOwnerDrivers(ctx, q));
    }),
  );

  router.post(
    "/drivers",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const input = driverProfileSchema.parse(req.body);
      ok(res, await createOrUpdateOwnerDriver(ctx, input, undefined, req.requestId), undefined, 201);
    }),
  );

  router.patch(
    "/drivers/:id",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const driverId = id.parse(req.params.id);
      const input = driverProfileSchema.partial().strict().parse(req.body);
      ok(res, await createOrUpdateOwnerDriver(ctx, input, driverId, req.requestId));
    }),
  );

  router.get(
    "/staff/attendance",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const q = z
        .object({
          staffId: id.optional(),
          from: dateOnly.optional(),
          to: dateOnly.optional(),
        })
        .parse(req.query);
      ok(res, await listStaffAttendance(ctx, q));
    }),
  );

  router.post(
    "/staff/attendance",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const input = staffAttendanceSchema.parse(req.body);
      ok(res, await upsertStaffAttendance(ctx, input), undefined, 201);
    }),
  );

  router.get(
    "/staff/salary",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const month = req.query.month
        ? z.string().regex(/^\d{4}-\d{2}$/).parse(req.query.month)
        : undefined;
      ok(res, await listStaffSalaryRecords(ctx, month));
    }),
  );

  router.post(
    "/staff/salary",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const input = staffSalarySchema.parse(req.body);
      ok(res, await createStaffSalaryRecord(ctx, input), undefined, 201);
    }),
  );

  router.get(
    "/fuel",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const q = z
        .object({
          vehicleId: id.optional(),
          from: dateOnly.optional(),
          to: dateOnly.optional(),
          fuelType: z.string().optional(),
        })
        .parse(req.query);
      ok(res, await listFuelRecords(ctx, q));
    }),
  );

  router.post(
    "/fuel",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const input = fuelRecordSchema.parse(req.body);
      ok(res, await createFuelRecord(ctx, input, req.requestId), undefined, 201);
    }),
  );

  router.get(
    "/tyres",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const vehicleId = req.query.vehicleId ? id.parse(req.query.vehicleId) : undefined;
      ok(res, await listTyresAndBatteries(ctx, vehicleId));
    }),
  );

  router.post(
    "/tyres",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const input = tyreRecordSchema.parse(req.body);
      ok(res, await createTyreRecord(ctx, input), undefined, 201);
    }),
  );

  router.get(
    "/batteries",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const vehicleId = req.query.vehicleId ? id.parse(req.query.vehicleId) : undefined;
      ok(res, await listTyresAndBatteries(ctx, vehicleId));
    }),
  );

  router.post(
    "/batteries",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const input = batteryRecordSchema.parse(req.body);
      ok(res, await createBatteryRecord(ctx, input), undefined, 201);
    }),
  );

  router.get(
    "/inspections",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const vehicleId = req.query.vehicleId ? id.parse(req.query.vehicleId) : undefined;
      ok(res, await listSafetyInspections(ctx, vehicleId));
    }),
  );

  router.post(
    "/inspections",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const input = safetyInspectionSchema.parse(req.body);
      ok(res, await createSafetyInspection(ctx, input, req.requestId), undefined, 201);
    }),
  );

  router.get(
    "/expenses",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const q = z
        .object({
          vehicleId: id.optional(),
          category: z.string().optional(),
          paidBy: z.enum(["Owner", "Operator"]).optional(),
          expenseType: z.string().optional(),
          from: dateOnly.optional(),
          to: dateOnly.optional(),
          search: z.string().max(100).optional(),
          page: z.coerce.number().int().min(1).default(1),
          limit: z.coerce.number().int().min(1).max(100).default(25),
        })
        .parse(req.query);
      ok(res, await listVehicleExpenses(ctx, q));
    }),
  );

  router.post(
    "/expenses",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const input = vehicleExpenseSchema.parse(req.body);
      ok(res, await createManualExpense(ctx, input, req.requestId), undefined, 201);
    }),
  );

  router.patch(
    "/expenses/:id",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const expId = id.parse(req.params.id);
      const input = vehicleExpenseSchema.partial().strict().parse(req.body);
      ok(res, await updateExpenseRecord(ctx, expId, input, req.requestId));
    }),
  );

  router.get(
    "/profitability",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const q = z
        .object({
          preset: z
            .enum(["today", "yesterday", "last7", "thisMonth", "lastMonth", "custom"])
            .default("thisMonth"),
          from: dateOnly.optional(),
          to: dateOnly.optional(),
          vehicleId: id.optional(),
        })
        .parse(req.query);
      ok(res, await getVehicleProfitabilityReport(ctx, q));
    }),
  );

  router.get(
    "/challans",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const vehicleId = req.query.vehicleId ? id.parse(req.query.vehicleId) : undefined;
      ok(res, await listChallans(ctx, vehicleId));
    }),
  );

  router.post(
    "/challans",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const input = challanSchema.parse(req.body);
      ok(res, await createOrUpdateChallan(ctx, input), undefined, 201);
    }),
  );

  router.patch(
    "/challans/:id",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const challanId = id.parse(req.params.id);
      const input = challanSchema.partial().strict().parse(req.body);
      ok(res, await createOrUpdateChallan(ctx, input, challanId));
    }),
  );

  router.get(
    "/tolls",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const vehicleId = req.query.vehicleId ? id.parse(req.query.vehicleId) : undefined;
      ok(res, await listTolls(ctx, vehicleId));
    }),
  );

  router.post(
    "/tolls",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const input = tollRecordSchema.parse(req.body);
      ok(res, await createTollRecord(ctx, input), undefined, 201);
    }),
  );

  router.get(
    "/reminders",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      ok(res, await getReminderSettingsAndLogs(ctx));
    }),
  );

  router.patch(
    "/reminders",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const input = reminderConfigSchema.parse(req.body);
      ok(res, await updateReminderSettings(ctx, input));
    }),
  );

  router.post(
    "/reminders/run",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      if (!ctx.profile) return ok(res, { created: 0, failed: 0 });
      ok(res, await evaluateRemindersForOwner(ctx.profile, config));
    }),
  );

  // ---- Existing Phase 1 Routes ----
  router.get(
    "/operators",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      ok(res, await listOwnerOperators(ctx));
    }),
  );

  router.get(
    "/bookings",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const q = ownerBookingsQuerySchema.parse(req.query);
      ok(res, await listOwnerBookings(ctx, q));
    }),
  );

  router.get(
    "/bookings/:id",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const bookingId = id.parse(req.params.id);
      ok(res, await getOwnerBookingDetail(ctx, bookingId));
    }),
  );

  router.post(
    "/bookings/:id/cancel",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const bookingId = id.parse(req.params.id);
      const { reason } = z
        .object({ reason: text.default("Cancelled by vehicle owner") })
        .strict()
        .parse(req.body ?? {});
      ok(res, await cancelOwnerAuthorizedBooking(ctx, bookingId, reason));
    }),
  );

  router.get(
    "/trips",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const q = ownerTripsQuerySchema.parse(req.query);
      ok(res, await listOwnerTrips(ctx, q));
    }),
  );

  router.get(
    "/revenue",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const q = ownerFinanceQuerySchema.parse(req.query);
      ok(res, await getOwnerRevenueSummary(ctx, q));
    }),
  );

  router.get(
    "/settlements",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const q = ownerSettlementsQuerySchema.parse(req.query);
      ok(res, await listOwnerSettlements(ctx, q));
    }),
  );

  router.get(
    "/settlements/:id",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const settlementId = id.parse(req.params.id);
      ok(res, await getOwnerSettlementDetail(ctx, settlementId));
    }),
  );

  router.get(
    "/settlements/:id/statement",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const settlementId = id.parse(req.params.id);
      const { filename, buffer } = await exportOwnerSettlementStatementPdf(
        ctx,
        settlementId,
      );
      res.type("application/pdf").attachment(filename).send(buffer);
    }),
  );

  router.get(
    "/reports",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const q = ownerReportsQuerySchema.parse(req.query);
      ok(res, await getOwnerReport(ctx, q));
    }),
  );

  router.get(
    "/reports/export",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const q = ownerReportExportQuerySchema.parse(req.query);
      const { filename, contentType, buffer } = await exportOwnerReportBuffer(ctx, q);
      res.type(contentType).attachment(filename).send(buffer);
    }),
  );

  router.get(
    "/profile",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      ok(res, await getOwnerProfileData(ctx));
    }),
  );

  router.patch(
    "/profile",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const input = ownerProfileUpdateSchema.parse(req.body);
      ok(res, await updateOwnerProfileData(ctx, input, req.requestId));
    }),
  );

  router.get(
    "/notifications",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const { page, limit } = z
        .object({
          page: z.coerce.number().int().min(1).default(1),
          limit: z.coerce.number().int().min(1).max(100).default(30),
        })
        .parse(req.query);
      ok(res, await listOwnerNotificationsData(ctx, page, limit));
    }),
  );

  router.post(
    "/notifications/:id/read",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const notificationId = id.parse(req.params.id);
      ok(res, await markOwnerNotificationReadData(ctx, notificationId));
    }),
  );

  router.get(
    "/support",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      ok(res, await listOwnerSupportTicketsData(ctx));
    }),
  );

  router.post(
    "/support",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const input = ownerSupportTicketSchema.parse(req.body);
      ok(res, await createOwnerSupportTicketData(ctx, input), undefined, 201);
    }),
  );

  // ---- Centralized Vehicle Document Requests Workflow ----
  router.get(
    "/document-requests",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      ok(res, await listOwnerDocumentRequests(ctx, config));
    }),
  );

  router.get(
    "/document-requests/:id",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      ok(
        res,
        await getOwnerDocumentRequestDetail(
          ctx,
          id.parse(req.params.id),
          config,
        ),
      );
    }),
  );

  router.post(
    "/document-requests/:id/documents",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const input = documentSubmissionItemSchema.parse(req.body);
      ok(
        res,
        await upsertOwnerChecklistDocument(
          ctx,
          id.parse(req.params.id),
          input,
          req.requestId,
        ),
        undefined,
        201,
      );
    }),
  );

  router.patch(
    "/document-requests/:id/documents/:docId",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const input = documentSubmissionItemSchema.parse({
        ...req.body,
        documentId: id.parse(req.params.docId),
      });
      ok(
        res,
        await upsertOwnerChecklistDocument(
          ctx,
          id.parse(req.params.id),
          input,
          req.requestId,
        ),
      );
    }),
  );

  router.post(
    "/document-requests/:id/submit",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const input = submitDocumentCaseSchema.parse(req.body ?? {});
      ok(
        res,
        await submitOwnerDocumentRequest(
          ctx,
          id.parse(req.params.id),
          input,
          req.requestId,
        ),
      );
    }),
  );

  router.post(
    "/document-requests/:id/request-assistance",
    asyncRoute(async (req, res) => {
      const ctx = await resolveOwnerContext(req);
      const input = requestAdminAssistanceSchema.parse(req.body ?? {});
      ok(
        res,
        await requestAdminAssistanceForCase({
          actorId: ctx.userId,
          actorRole: "vehicle_owner",
          actorName: ctx.user?.name || "Owner",
          ownerProfileId: ctx.ownerProfileId ? String(ctx.ownerProfileId) : null,
          caseIdOrVehicleId: id.parse(req.params.id),
          channel: input.channel,
          notes: input.notes,
          senderPhone: input.senderPhone,
          requestId: req.requestId,
          config,
        }),
        undefined,
        201,
      );
    }),
  );

  return router;
}
