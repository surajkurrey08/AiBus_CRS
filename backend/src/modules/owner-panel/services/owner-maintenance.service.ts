import mongoose from "mongoose";
import * as M from "../../../models/index.js";
import { fail } from "../../../utils/core.js";
import {
  requireOwnerPermission,
  type AuthorizedOwnerContext,
} from "../middleware/owner-context.middleware.js";
import { requireAuthorizedVehicle } from "./owner-attachment.service.js";
import { addDaysIst, istToday, loadOwnerLookups } from "./owner-shared.service.js";

async function syncMaintenanceExpense(
  ownerProfileId: mongoose.Types.ObjectId,
  record: any,
  userId: string,
) {
  if (record.status !== "Completed" || Number(record.totalCostPaise || 0) <= 0) {
    return;
  }
  await M.VehicleExpense.updateOne(
    {
      ownerProfileId,
      sourceModule: "Maintenance",
      sourceRecordId: String(record._id),
    },
    {
      $set: {
        vehicleId: record.vehicleId,
        operatorId: record.operatorId || null,
        category:
          record.category === "Tyre Replacement"
            ? "Tyres"
            : record.category === "Battery Replacement"
              ? "Battery"
              : record.category === "Accident Repair"
                ? "Repairs"
                : "Maintenance",
        expenseType: "Operating",
        expenseDate: record.actualCompletionDate || record.serviceDate,
        amountPaise: record.totalCostPaise,
        taxAmountPaise: record.taxAmountPaise || 0,
        paidBy: record.paidBy || "Owner",
        vendorDetails: record.garageName || undefined,
        invoiceNumber: record.invoiceNumber || undefined,
        invoiceAttachmentId: record.invoiceAttachmentId || null,
        approvalStatus: "Approved",
        notes: `${record.category}: ${record.problemDescription}`.slice(0, 280),
        updatedBy: userId,
      },
      $setOnInsert: { createdBy: userId },
    },
    { upsert: true },
  );
}

async function applyVehicleAvailabilitySideEffects(
  ctx: AuthorizedOwnerContext,
  record: any,
  lookups: Awaited<ReturnType<typeof loadOwnerLookups>>,
  requestId?: string,
) {
  const car = lookups.carMap.get(String(record.vehicleId));
  const bus = lookups.busMap.get(String(record.vehicleId));
  const registration = car?.registrationNumber || bus?.registration || "Vehicle";
  const operatorId = record.operatorId || car?.operatorId || bus?.operatorId;

  const activeUnavailable =
    record.makesVehicleUnavailable &&
    ["Scheduled", "Pending", "In Progress", "Waiting for Spare Parts"].includes(
      record.status,
    );

  if (activeUnavailable) {
    if (car) {
      await M.Car.updateOne({ _id: car._id }, { $set: { status: "Under Maintenance" } });
    } else if (bus) {
      await M.Bus.updateOne({ _id: bus._id }, { $set: { status: "Under Maintenance" } });
    }
    if (operatorId) {
      const now = new Date();
      await M.OperationalIssue.updateOne(
        {
          operatorId,
          key: `owner-maint:${String(record.vehicleId)}:${String(record._id)}`,
        },
        {
          $set: {
            code: "OWNER_VEHICLE_MAINTENANCE",
            resourceId: String(record.vehicleId),
            category: "Inventory",
            status: "Open",
            lastSeenAt: now,
          },
          $setOnInsert: { firstSeenAt: now },
        },
        { upsert: true },
      );
    }
    await M.OwnerNotification.create({
      ownerProfileId: ctx.ownerProfileId,
      operatorId: operatorId || undefined,
      category: "vehicle",
      title: `${registration} marked Under Maintenance`,
      message: `${record.category} (${record.status}). Assigned operator has been alerted to manage any scheduled trips.`,
    });
  } else if (record.status === "Completed" || record.status === "Cancelled") {
    const currentStatus = car?.status || bus?.status;
    if (currentStatus === "Under Maintenance") {
      if (car) await M.Car.updateOne({ _id: car._id }, { $set: { status: "Active" } });
      else if (bus) await M.Bus.updateOne({ _id: bus._id }, { $set: { status: "Active" } });
    }
  }

  await M.Audit.create({
    actorId: ctx.userId,
    operatorId: operatorId || undefined,
    action: "owner.maintenance.save",
    resource: "VehicleMaintenanceRecord",
    resourceId: String(record._id),
    requestId,
    metadata: {
      ownerProfileId: String(ctx.ownerProfileId),
      vehicleId: String(record.vehicleId),
      status: record.status,
    },
  });
}

export async function listMaintenanceRecords(
  ctx: AuthorizedOwnerContext,
  query: {
    vehicleId?: string;
    category?: string;
    status?: string;
    from?: string;
    to?: string;
    search?: string;
    page?: number;
    limit?: number;
  },
) {
  requireOwnerPermission(ctx, "maintenance:view");
  if (!ctx.ownerProfileId) {
    return { items: [], summary: { totalRecords: 0, totalCostPaise: 0, totalDowntimeHours: 0 }, total: 0 };
  }
  const filter: Record<string, unknown> = { ownerProfileId: ctx.ownerProfileId };
  if (query.vehicleId) {
    requireAuthorizedVehicle(ctx, query.vehicleId);
    filter.vehicleId = new mongoose.Types.ObjectId(query.vehicleId);
  }
  if (query.category) filter.category = query.category;
  if (query.status) filter.status = query.status;
  if (query.from || query.to) {
    const sd: Record<string, string> = {};
    if (query.from) sd.$gte = query.from;
    if (query.to) sd.$lte = query.to;
    filter.serviceDate = sd;
  }

  const page = Math.max(1, Number(query.page || 1));
  const limit = Math.min(100, Math.max(1, Number(query.limit || 25)));
  const [lookups, allRows] = await Promise.all([
    loadOwnerLookups(ctx),
    M.VehicleMaintenanceRecord.find(filter).sort({ serviceDate: -1, createdAt: -1 }).lean(),
  ]);

  const term = (query.search || "").trim().toLowerCase();
  const mapped = (allRows as any[])
    .map((r) => {
      const car = lookups.carMap.get(String(r.vehicleId));
      const bus = lookups.busMap.get(String(r.vehicleId));
      const reg = car?.registrationNumber || bus?.registration || "Vehicle";
      return {
        ...r,
        id: String(r._id),
        vehicleId: String(r.vehicleId),
        vehicleRegistration: reg,
        vehicleName: car ? `${car.make} ${car.model}` : bus?.name || reg,
      };
    })
    .filter((r) =>
      !term
        ? true
        : [r.vehicleRegistration, r.category, r.problemDescription, r.garageName, r.invoiceNumber]
            .filter(Boolean)
            .some((v) => String(v).toLowerCase().includes(term)),
    );

  const totalCostPaise = mapped.reduce((a, b) => a + Number(b.totalCostPaise || 0), 0);
  const totalDowntimeHours = mapped.reduce((a, b) => a + Number(b.downtimeHours || 0), 0);

  return {
    summary: {
      totalRecords: mapped.length,
      totalCostPaise,
      totalDowntimeHours,
    },
    items: mapped.slice((page - 1) * limit, page * limit),
    total: mapped.length,
    page,
    limit,
  };
}

export async function createMaintenanceRecord(
  ctx: AuthorizedOwnerContext,
  input: any,
  requestId?: string,
) {
  requireOwnerPermission(ctx, "maintenance:manage");
  if (!ctx.ownerProfileId) return fail(400, "PROFILE_REQUIRED", "Owner profile required");
  requireAuthorizedVehicle(ctx, input.vehicleId);

  const lookups = await loadOwnerLookups(ctx);
  const car = lookups.carMap.get(input.vehicleId);
  const bus = lookups.busMap.get(input.vehicleId);

  const partsSum =
    input.sparePartsCostPaise > 0
      ? input.sparePartsCostPaise
      : (input.sparePartsUsed || []).reduce(
          (acc: number, p: any) =>
            acc + Math.round(Number(p.costPaise || 0) * Number(p.quantity || 1)),
          0,
        );
  const totalCostPaise =
    partsSum + Math.round(Number(input.labourCostPaise || 0)) + Math.round(Number(input.taxAmountPaise || 0));

  const created: any = await M.VehicleMaintenanceRecord.create({
    ...input,
    ownerProfileId: ctx.ownerProfileId,
    vehicleKind: bus ? "Bus" : "Car",
    operatorId: car?.operatorId || bus?.operatorId || null,
    sparePartsCostPaise: partsSum,
    totalCostPaise,
    createdBy: ctx.userId,
    updatedBy: ctx.userId,
  });

  await syncMaintenanceExpense(ctx.ownerProfileId, created, ctx.userId);
  await applyVehicleAvailabilitySideEffects(ctx, created, lookups, requestId);
  return { id: String(created._id), ...created.toObject() };
}

export async function updateMaintenanceRecord(
  ctx: AuthorizedOwnerContext,
  maintenanceId: string,
  input: any,
  requestId?: string,
) {
  requireOwnerPermission(ctx, "maintenance:manage");
  if (!ctx.ownerProfileId) return fail(400, "PROFILE_REQUIRED", "Owner profile required");
  const existing: any = await M.VehicleMaintenanceRecord.findOne({
    _id: maintenanceId,
    ownerProfileId: ctx.ownerProfileId,
  });
  if (!existing) fail(404, "NOT_FOUND", "Maintenance record not found");

  if (input.vehicleId) requireAuthorizedVehicle(ctx, input.vehicleId);
  Object.assign(existing, input, { updatedBy: ctx.userId });
  const partsSum =
    existing.sparePartsCostPaise > 0
      ? existing.sparePartsCostPaise
      : (existing.sparePartsUsed || []).reduce(
          (acc: number, p: any) =>
            acc + Math.round(Number(p.costPaise || 0) * Number(p.quantity || 1)),
          0,
        );
  existing.sparePartsCostPaise = partsSum;
  existing.totalCostPaise =
    partsSum + Math.round(Number(existing.labourCostPaise || 0)) + Math.round(Number(existing.taxAmountPaise || 0));
  await existing.save();

  const lookups = await loadOwnerLookups(ctx);
  await syncMaintenanceExpense(ctx.ownerProfileId, existing, ctx.userId);
  await applyVehicleAvailabilitySideEffects(ctx, existing, lookups, requestId);
  return { id: String(existing._id), ...existing.toObject() };
}

export async function listMaintenanceSchedules(
  ctx: AuthorizedOwnerContext,
  vehicleId?: string,
) {
  requireOwnerPermission(ctx, "maintenance:view");
  if (!ctx.ownerProfileId) return { items: [] };
  const filter: Record<string, unknown> = { ownerProfileId: ctx.ownerProfileId };
  if (vehicleId) {
    requireAuthorizedVehicle(ctx, vehicleId);
    filter.vehicleId = new mongoose.Types.ObjectId(vehicleId);
  }
  const [lookups, rows] = await Promise.all([
    loadOwnerLookups(ctx),
    M.VehicleMaintenanceSchedule.find(filter).sort({ nextDueDate: 1 }).lean(),
  ]);
  const today = istToday();
  const soon = addDaysIst(today, 30);

  return {
    items: (rows as any[]).map((s) => {
      const car = lookups.carMap.get(String(s.vehicleId));
      const bus = lookups.busMap.get(String(s.vehicleId));
      const reg = car?.registrationNumber || bus?.registration || "Vehicle";
      const dueState = !s.active
        ? "Inactive"
        : s.nextDueDate && s.nextDueDate < today
          ? "Overdue"
          : s.nextDueDate && s.nextDueDate <= soon
            ? "Due Soon"
            : "Scheduled";
      return {
        ...s,
        id: String(s._id),
        vehicleId: String(s.vehicleId),
        vehicleRegistration: reg,
        dueState,
      };
    }),
  };
}

export async function createMaintenanceSchedule(
  ctx: AuthorizedOwnerContext,
  input: any,
) {
  requireOwnerPermission(ctx, "maintenance:manage");
  if (!ctx.ownerProfileId) fail(400, "PROFILE_REQUIRED", "Owner profile required");
  requireAuthorizedVehicle(ctx, input.vehicleId);

  const nextDueDate =
    input.nextDueDate ||
    (input.lastServiceDate && input.intervalDays
      ? addDaysIst(input.lastServiceDate, input.intervalDays)
      : input.intervalDays
        ? addDaysIst(istToday(), input.intervalDays)
        : null);
  const nextDueOdometerKm =
    input.nextDueOdometerKm ??
    (input.intervalKm
      ? Number(input.lastServiceOdometerKm || 0) + Number(input.intervalKm)
      : null);

  const created: any = await M.VehicleMaintenanceSchedule.create({
    ...input,
    ownerProfileId: ctx.ownerProfileId,
    nextDueDate,
    nextDueOdometerKm,
  });
  return { id: String(created._id), ...created.toObject() };
}
