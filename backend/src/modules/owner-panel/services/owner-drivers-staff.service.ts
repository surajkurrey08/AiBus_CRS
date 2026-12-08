import mongoose from "mongoose";
import * as M from "../../../models/index.js";
import { fail } from "../../../utils/core.js";
import {
  requireOwnerPermission,
  type AuthorizedOwnerContext,
} from "../middleware/owner-context.middleware.js";
import { requireAuthorizedVehicle } from "./owner-attachment.service.js";
import { addDaysIst, istToday, loadOwnerLookups } from "./owner-shared.service.js";

export async function listOwnerDrivers(
  ctx: AuthorizedOwnerContext,
  query: { role?: string; availabilityStatus?: string; search?: string },
) {
  requireOwnerPermission(ctx, "drivers:manage");
  if (!ctx.ownerProfileId) return { items: [], expiringLicencesCount: 0 };

  const filter: Record<string, unknown> = { ownerProfileId: ctx.ownerProfileId };
  if (query.role) filter.role = query.role;
  if (query.availabilityStatus) filter.availabilityStatus = query.availabilityStatus;

  const [lookups, drivers] = await Promise.all([
    loadOwnerLookups(ctx),
    M.OwnerDriverProfile.find(filter).sort({ createdAt: -1 }).lean(),
  ]);

  const today = istToday();
  const soon30 = addDaysIst(today, 30);
  const term = (query.search || "").trim().toLowerCase();

  let expiringLicencesCount = 0;
  const items = (drivers as any[])
    .map((d) => {
      const car = d.assignedVehicleId ? lookups.carMap.get(String(d.assignedVehicleId)) : null;
      const bus = d.assignedVehicleId ? lookups.busMap.get(String(d.assignedVehicleId)) : null;
      const op = d.assignedOperatorId ? lookups.operatorMap.get(String(d.assignedOperatorId)) : null;
      const licenceAlert = d.licenceExpiryDate
        ? d.licenceExpiryDate < today
          ? "Expired"
          : d.licenceExpiryDate <= soon30
            ? "Expiring Soon"
            : "Valid"
        : "Not Recorded";
      if (["Expired", "Expiring Soon"].includes(licenceAlert)) {
        expiringLicencesCount += 1;
      }
      return {
        ...d,
        id: String(d._id),
        assignedVehicleId: d.assignedVehicleId ? String(d.assignedVehicleId) : null,
        assignedVehicleRegistration:
          car?.registrationNumber || bus?.registration || null,
        assignedOperatorName: op?.company || null,
        licenceAlert,
      };
    })
    .filter((d) =>
      !term
        ? true
        : [d.fullName, d.contactNumber, d.licenceNumber, d.role, d.assignedVehicleRegistration]
            .filter(Boolean)
            .some((v) => String(v).toLowerCase().includes(term)),
    );

  return { expiringLicencesCount, items };
}

export async function createOrUpdateOwnerDriver(
  ctx: AuthorizedOwnerContext,
  input: any,
  driverId?: string,
  requestId?: string,
) {
  requireOwnerPermission(ctx, "drivers:manage");
  if (!ctx.ownerProfileId) fail(400, "PROFILE_REQUIRED", "Owner profile required");

  const normLicence = input.licenceNumber?.trim()
    ? input.licenceNumber.trim().toUpperCase()
    : undefined;

  if (normLicence) {
    const duplicate = await M.OwnerDriverProfile.findOne({
      ownerProfileId: ctx.ownerProfileId,
      licenceNumber: normLicence,
      ...(driverId ? { _id: { $ne: driverId } } : {}),
    }).lean();
    if (duplicate) {
      fail(409, "DUPLICATE_LICENCE", "A staff profile with this licence number already exists");
    }
  }

  let doc: any;
  if (driverId) {
    doc = await M.OwnerDriverProfile.findOneAndUpdate(
      { _id: driverId, ownerProfileId: ctx.ownerProfileId },
      { $set: { ...input, ...(normLicence ? { licenceNumber: normLicence } : {}) } },
      { new: true },
    );
    if (!doc) fail(404, "DRIVER_NOT_FOUND", "Driver profile not found");
  } else {
    doc = await M.OwnerDriverProfile.create({
      ...input,
      licenceNumber: normLicence,
      ownerProfileId: ctx.ownerProfileId,
    });
  }

  await M.Audit.create({
    actorId: ctx.userId,
    action: driverId ? "owner.driver.update" : "owner.driver.create",
    resource: "OwnerDriverProfile",
    resourceId: String(doc._id),
    requestId,
    metadata: { ownerProfileId: String(ctx.ownerProfileId), role: doc.role },
  });

  return { id: String(doc._id), ...doc.toObject() };
}

export async function listDriverAssignments(ctx: AuthorizedOwnerContext) {
  requireOwnerPermission(ctx, "drivers:manage");
  if (!ctx.ownerProfileId) return { items: [] };
  const [lookups, assignments, drivers] = await Promise.all([
    loadOwnerLookups(ctx),
    M.OwnerDriverAssignment.find({ ownerProfileId: ctx.ownerProfileId })
      .sort({ startDate: -1, createdAt: -1 })
      .lean(),
    M.OwnerDriverProfile.find({ ownerProfileId: ctx.ownerProfileId }).lean(),
  ]);
  const drvMap = new Map(drivers.map((d: any) => [String(d._id), d]));
  return {
    items: (assignments as any[]).map((a) => {
      const drv: any = drvMap.get(String(a.driverId));
      const car = lookups.carMap.get(String(a.vehicleId));
      const bus = lookups.busMap.get(String(a.vehicleId));
      const op = a.operatorId ? lookups.operatorMap.get(String(a.operatorId)) : null;
      return {
        ...a,
        id: String(a._id),
        driverName: drv?.fullName || "Staff",
        driverRole: drv?.role || "Driver",
        vehicleRegistration: car?.registrationNumber || bus?.registration || "Vehicle",
        operatorName: op?.company || null,
      };
    }),
  };
}

export async function createDriverAssignment(
  ctx: AuthorizedOwnerContext,
  input: {
    driverId: string;
    vehicleId: string;
    operatorId?: string | null;
    startDate: string;
    endDate?: string | null;
    dutyShift?: string;
    status: "Scheduled" | "Active" | "Completed" | "Cancelled";
    notes?: string;
  },
  requestId?: string,
) {
  requireOwnerPermission(ctx, "drivers:manage");
  if (!ctx.ownerProfileId) fail(400, "PROFILE_REQUIRED", "Owner profile required");
  requireAuthorizedVehicle(ctx, input.vehicleId);

  const driver: any = await M.OwnerDriverProfile.findOne({
    _id: input.driverId,
    ownerProfileId: ctx.ownerProfileId,
  });
  if (!driver) fail(404, "DRIVER_NOT_FOUND", "Driver not found");
  if (await M.EmergencyReservation.exists({ activeDriverId: driver._id })) fail(409, "DRIVER_RESERVED", "Driver is reserved for emergency assistance");
  if (driver.availabilityStatus === "Inactive" || driver.employmentStatus === "Terminated") {
    fail(409, "DRIVER_INACTIVE", "Cannot assign an inactive or terminated staff member");
  }

  // Prevent overlapping duty periods for the same driver when assignment is Active or Scheduled
  if (["Active", "Scheduled"].includes(input.status)) {
    const newStart = input.startDate;
    const newEnd = input.endDate || "9999-12-31";
    const existingActive: any[] = await M.OwnerDriverAssignment.find({
      ownerProfileId: ctx.ownerProfileId,
      driverId: driver._id,
      status: { $in: ["Active", "Scheduled"] },
    }).lean();

    const overlap = existingActive.find((a) => {
      const aStart = a.startDate;
      const aEnd = a.endDate || "9999-12-31";
      return aStart <= newEnd && aEnd >= newStart;
    });
    if (overlap) {
      fail(
        409,
        "DRIVER_ASSIGNMENT_CONFLICT",
        `Driver already has an overlapping ${overlap.status} assignment from ${overlap.startDate}${overlap.endDate ? ` to ${overlap.endDate}` : ""}.`,
      );
    }
  }

  const created: any = await M.OwnerDriverAssignment.create({
    ...input,
    ownerProfileId: ctx.ownerProfileId,
    createdBy: ctx.userId,
  });

  if (input.status === "Active") {
    await M.OwnerDriverProfile.updateOne(
      { _id: driver._id },
      {
        $set: {
          assignedVehicleId: input.vehicleId,
          assignedOperatorId: input.operatorId || null,
          availabilityStatus: "Assigned",
        },
      },
    );
    await M.Car.updateOne(
      { _id: input.vehicleId },
      {
        $set: {
          assignedDriverName: driver.fullName,
          assignedDriverPhone: driver.contactNumber,
        },
      },
    );
  }

  await M.Audit.create({
    actorId: ctx.userId,
    action: "owner.driver.assign",
    resource: "OwnerDriverAssignment",
    resourceId: String(created._id),
    requestId,
    metadata: {
      ownerProfileId: String(ctx.ownerProfileId),
      driverId: input.driverId,
      vehicleId: input.vehicleId,
    },
  });

  return { id: String(created._id), ...created.toObject() };
}

export async function listStaffAttendance(
  ctx: AuthorizedOwnerContext,
  query: { staffId?: string; from?: string; to?: string },
) {
  requireOwnerPermission(ctx, "drivers:manage");
  if (!ctx.ownerProfileId) return { items: [] };
  const filter: Record<string, unknown> = { ownerProfileId: ctx.ownerProfileId };
  if (query.staffId) filter.staffId = new mongoose.Types.ObjectId(query.staffId);
  if (query.from || query.to) {
    const ad: Record<string, string> = {};
    if (query.from) ad.$gte = query.from;
    if (query.to) ad.$lte = query.to;
    filter.attendanceDate = ad;
  }
  const [rows, drivers] = await Promise.all([
    M.OwnerStaffAttendance.find(filter).sort({ attendanceDate: -1 }).limit(150).lean(),
    M.OwnerDriverProfile.find({ ownerProfileId: ctx.ownerProfileId }).lean(),
  ]);
  const drvMap = new Map(drivers.map((d: any) => [String(d._id), d]));
  return {
    items: (rows as any[]).map((r) => ({
      ...r,
      id: String(r._id),
      staffName: drvMap.get(String(r.staffId))?.fullName || "Staff",
      staffRole: drvMap.get(String(r.staffId))?.role || "Driver",
    })),
  };
}

export async function upsertStaffAttendance(
  ctx: AuthorizedOwnerContext,
  input: any,
) {
  requireOwnerPermission(ctx, "drivers:manage");
  if (!ctx.ownerProfileId) fail(400, "PROFILE_REQUIRED", "Owner profile required");
  if (input.vehicleId) requireAuthorizedVehicle(ctx, input.vehicleId);

  const staff = await M.OwnerDriverProfile.exists({
    _id: input.staffId,
    ownerProfileId: ctx.ownerProfileId,
  });
  if (!staff) fail(404, "STAFF_NOT_FOUND", "Staff profile not found");

  const doc: any = await M.OwnerStaffAttendance.findOneAndUpdate(
    {
      ownerProfileId: ctx.ownerProfileId,
      staffId: input.staffId,
      attendanceDate: input.attendanceDate,
    },
    { $set: input },
    { upsert: true, new: true },
  );

  if (input.status === "On Leave" && input.attendanceDate === istToday()) {
    await M.OwnerDriverProfile.updateOne(
      { _id: input.staffId },
      { $set: { availabilityStatus: "On Leave" } },
    );
  }
  return { id: String(doc._id), ...doc.toObject() };
}

export async function listStaffSalaryRecords(
  ctx: AuthorizedOwnerContext,
  salaryMonth?: string,
) {
  requireOwnerPermission(ctx, "drivers:manage");
  if (!ctx.ownerProfileId) return { items: [] };
  const filter: Record<string, unknown> = { ownerProfileId: ctx.ownerProfileId };
  if (salaryMonth) filter.salaryMonth = salaryMonth;

  const [lookups, rows, drivers] = await Promise.all([
    loadOwnerLookups(ctx),
    M.OwnerStaffSalaryRecord.find(filter).sort({ salaryMonth: -1, createdAt: -1 }).lean(),
    M.OwnerDriverProfile.find({ ownerProfileId: ctx.ownerProfileId }).lean(),
  ]);
  const drvMap = new Map(drivers.map((d: any) => [String(d._id), d]));
  return {
    items: (rows as any[]).map((r) => {
      const drv: any = drvMap.get(String(r.staffId));
      const car = r.vehicleId ? lookups.carMap.get(String(r.vehicleId)) : null;
      return {
        ...r,
        id: String(r._id),
        staffName: drv?.fullName || "Staff",
        staffRole: drv?.role || "Driver",
        vehicleRegistration: car?.registrationNumber || null,
      };
    }),
  };
}

export async function createStaffSalaryRecord(
  ctx: AuthorizedOwnerContext,
  input: any,
) {
  requireOwnerPermission(ctx, "drivers:manage");
  if (!ctx.ownerProfileId) fail(400, "PROFILE_REQUIRED", "Owner profile required");
  if (input.vehicleId) requireAuthorizedVehicle(ctx, input.vehicleId);

  const staff: any = await M.OwnerDriverProfile.findOne({
    _id: input.staffId,
    ownerProfileId: ctx.ownerProfileId,
  }).lean();
  if (!staff) fail(404, "STAFF_NOT_FOUND", "Staff profile not found");

  const netPayablePaise = Math.max(
    0,
    Math.round(input.baseAmountPaise) +
      Math.round(input.allowancesPaise || 0) -
      Math.round(input.deductionsPaise || 0),
  );
  const paidPaise = Math.min(Math.round(input.paidPaise || 0), netPayablePaise);
  const paymentStatus =
    paidPaise >= netPayablePaise && netPayablePaise > 0
      ? "Paid"
      : paidPaise > 0
        ? "Partially Paid"
        : "Pending";

  const created: any = await M.OwnerStaffSalaryRecord.create({
    ...input,
    ownerProfileId: ctx.ownerProfileId,
    netPayablePaise,
    paidPaise,
    paymentStatus,
    paidAt: paidPaise > 0 ? new Date() : null,
  });

  if (paidPaise > 0) {
    await M.VehicleExpense.updateOne(
      {
        ownerProfileId: ctx.ownerProfileId,
        sourceModule: "StaffSalary",
        sourceRecordId: String(created._id),
      },
      {
        $set: {
          vehicleId: created.vehicleId || staff.assignedVehicleId || null,
          category: staff.role === "Driver" ? "Driver Salary" : "Staff Salary",
          expenseType: "Operating",
          expenseDate: `${created.salaryMonth}-01`,
          amountPaise: paidPaise,
          paidBy: created.paidBy || "Owner",
          vendorDetails: staff.fullName,
          paymentMethod: "Bank Transfer",
          invoiceNumber: created.referenceNumber || undefined,
          approvalStatus: "Approved",
          notes: `Manual salary record (${created.salaryMonth}) for ${staff.fullName}`,
          updatedBy: ctx.userId,
        },
        $setOnInsert: { createdBy: ctx.userId },
      },
      { upsert: true },
    );
  }

  return { id: String(created._id), ...created.toObject() };
}
