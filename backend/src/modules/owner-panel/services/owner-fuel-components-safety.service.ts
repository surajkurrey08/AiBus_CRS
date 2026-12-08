import mongoose from "mongoose";
import * as M from "../../../models/index.js";
import { fail } from "../../../utils/core.js";
import {
  requireOwnerPermission,
  type AuthorizedOwnerContext,
} from "../middleware/owner-context.middleware.js";
import { requireAuthorizedVehicle } from "./owner-attachment.service.js";
import { istToday, loadOwnerLookups } from "./owner-shared.service.js";

export async function listFuelRecords(
  ctx: AuthorizedOwnerContext,
  query: { vehicleId?: string; from?: string; to?: string; fuelType?: string },
) {
  requireOwnerPermission(ctx, "fuel:manage");
  if (!ctx.ownerProfileId) {
    return {
      summary: {
        totalEntries: 0,
        totalQuantity: 0,
        totalCostPaise: 0,
        flaggedCount: 0,
        byVehicle: [],
      },
      items: [],
    };
  }

  const filter: Record<string, unknown> = { ownerProfileId: ctx.ownerProfileId };
  if (query.vehicleId) {
    requireAuthorizedVehicle(ctx, query.vehicleId);
    filter.vehicleId = new mongoose.Types.ObjectId(query.vehicleId);
  }
  if (query.fuelType) filter.fuelType = query.fuelType;
  if (query.from || query.to) {
    const ed: Record<string, string> = {};
    if (query.from) ed.$gte = query.from;
    if (query.to) ed.$lte = query.to;
    filter.entryDateIst = ed;
  }

  const [lookups, rows] = await Promise.all([
    loadOwnerLookups(ctx),
    M.VehicleFuelRecord.find(filter).sort({ odometerKm: 1, entryAt: 1 }).lean(),
  ]);

  // Compute reliable distance & mileage only per vehicle when >=2 non-anomalous full-tank refills exist
  const perVehicle = new Map<
    string,
    {
      vehicleId: string;
      registration: string;
      unit: string;
      entries: number;
      totalQuantity: number;
      totalCostPaise: number;
      distanceKm: number | null;
      mileage: number | null;
      costPerKmPaise: number | null;
      _records: any[];
    }
  >();

  let totalQuantity = 0;
  let totalCostPaise = 0;
  let flaggedCount = 0;

  for (const r of rows as any[]) {
    const vid = String(r.vehicleId);
    const car = lookups.carMap.get(vid);
    const bus = lookups.busMap.get(vid);
    const reg = car?.registrationNumber || bus?.registration || "Vehicle";
    if (r.anomalyFlagged) flaggedCount += 1;

    totalQuantity += Number(r.quantity || 0);
    totalCostPaise += Math.round(Number(r.totalCostPaise || 0));

    const cur = perVehicle.get(vid) || {
      vehicleId: vid,
      registration: reg,
      unit: r.unit || "L",
      entries: 0,
      totalQuantity: 0,
      totalCostPaise: 0,
      distanceKm: null as number | null,
      mileage: null as number | null,
      costPerKmPaise: null as number | null,
      _records: [] as any[],
    };
    cur.entries += 1;
    cur.totalQuantity += Number(r.quantity || 0);
    cur.totalCostPaise += Math.round(Number(r.totalCostPaise || 0));
    if (!r.anomalyFlagged) cur._records.push(r);
    perVehicle.set(vid, cur);
  }

  const byVehicle = [...perVehicle.values()].map((v) => {
    const validFull = v._records
      .filter((r) => r.fullTank && Number.isFinite(Number(r.odometerKm)))
      .sort((a, b) => Number(a.odometerKm) - Number(b.odometerKm));

    if (validFull.length >= 2) {
      const firstOdo = Number(validFull[0].odometerKm);
      const lastOdo = Number(validFull[validFull.length - 1].odometerKm);
      const dist = lastOdo - firstOdo;
      const fuelUsedAfterFirst = validFull
        .slice(1)
        .reduce((acc, r) => acc + Number(r.quantity || 0), 0);
      const costAfterFirst = validFull
        .slice(1)
        .reduce((acc, r) => acc + Number(r.totalCostPaise || 0), 0);

      if (dist > 0 && fuelUsedAfterFirst > 0) {
        v.distanceKm = Math.round(dist * 10) / 10;
        v.mileage = Math.round((dist / fuelUsedAfterFirst) * 100) / 100;
        v.costPerKmPaise = Math.round(costAfterFirst / dist);
      }
    }
    const { _records: _, ...clean } = v;
    return clean;
  });

  const items = [...rows]
    .sort((a: any, b: any) => Date.parse(b.entryAt) - Date.parse(a.entryAt))
    .map((r: any) => {
      const vid = String(r.vehicleId);
      const car = lookups.carMap.get(vid);
      const bus = lookups.busMap.get(vid);
      return {
        ...r,
        id: String(r._id),
        vehicleId: vid,
        vehicleRegistration: car?.registrationNumber || bus?.registration || "Vehicle",
      };
    });

  return {
    summary: {
      totalEntries: items.length,
      totalQuantity: Math.round(totalQuantity * 100) / 100,
      totalCostPaise,
      flaggedCount,
      byVehicle,
    },
    items,
  };
}

export async function createFuelRecord(
  ctx: AuthorizedOwnerContext,
  input: any,
  requestId?: string,
) {
  requireOwnerPermission(ctx, "fuel:manage");
  if (!ctx.ownerProfileId) fail(400, "PROFILE_REQUIRED", "Owner profile required");
  requireAuthorizedVehicle(ctx, input.vehicleId);

  const entryDateIst = input.entryDateIst || istToday();
  const totalCostPaise =
    input.totalCostPaise !== undefined
      ? Math.round(input.totalCostPaise)
      : Math.round(Number(input.quantity) * Number(input.unitPricePaise));

  // Detect suspicious duplicate receipt or backwards odometer without inventing corrected readings
  let anomalyFlagged = false;
  const anomalyReasons: string[] = [];

  const prevLatest: any = await M.VehicleFuelRecord.findOne({
    ownerProfileId: ctx.ownerProfileId,
    vehicleId: input.vehicleId,
  })
    .sort({ odometerKm: -1, entryAt: -1 })
    .lean();

  if (prevLatest && Number(input.odometerKm) < Number(prevLatest.odometerKm)) {
    anomalyFlagged = true;
    anomalyReasons.push(
      `Odometer (${input.odometerKm} km) is lower than previously recorded ${prevLatest.odometerKm} km`,
    );
  }
  if (input.receiptNumber) {
    const dupReceipt = await M.VehicleFuelRecord.exists({
      ownerProfileId: ctx.ownerProfileId,
      vehicleId: input.vehicleId,
      receiptNumber: input.receiptNumber,
    });
    if (dupReceipt) {
      anomalyFlagged = true;
      anomalyReasons.push(`Duplicate receipt number ${input.receiptNumber}`);
    }
  }

  const created: any = await M.VehicleFuelRecord.create({
    ...input,
    ownerProfileId: ctx.ownerProfileId,
    entryAt: new Date(`${entryDateIst}T12:00:00+05:30`),
    entryDateIst,
    totalCostPaise,
    anomalyFlagged,
    anomalyReason: anomalyReasons.join("; ") || undefined,
    enteredBy: ctx.userId,
  });

  if (totalCostPaise > 0) {
    await M.VehicleExpense.updateOne(
      {
        ownerProfileId: ctx.ownerProfileId,
        sourceModule: "Fuel",
        sourceRecordId: String(created._id),
      },
      {
        $set: {
          vehicleId: created.vehicleId,
          category: "Fuel",
          expenseType: "Operating",
          expenseDate: entryDateIst,
          amountPaise: totalCostPaise,
          paidBy: created.paidBy || "Owner",
          vendorDetails: created.stationName || undefined,
          paymentMethod: created.paymentMethod === "Cash" ? "Cash" : created.paymentMethod === "UPI" ? "UPI" : "Card",
          invoiceNumber: created.receiptNumber || undefined,
          invoiceAttachmentId: created.receiptAttachmentId || null,
          approvalStatus: "Approved",
          notes: `${created.fuelType}: ${created.quantity} ${created.unit} @ ${created.odometerKm} km`,
          updatedBy: ctx.userId,
        },
        $setOnInsert: { createdBy: ctx.userId },
      },
      { upsert: true },
    );
  }

  await M.Audit.create({
    actorId: ctx.userId,
    action: "owner.fuel.create",
    resource: "VehicleFuelRecord",
    resourceId: String(created._id),
    requestId,
    metadata: {
      ownerProfileId: String(ctx.ownerProfileId),
      vehicleId: input.vehicleId,
      anomalyFlagged,
    },
  });

  return { id: String(created._id), ...created.toObject() };
}

export async function listTyresAndBatteries(
  ctx: AuthorizedOwnerContext,
  vehicleId?: string,
) {
  requireOwnerPermission(ctx, "maintenance:view");
  if (!ctx.ownerProfileId) return { tyres: [], batteries: [] };
  const filter: Record<string, unknown> = { ownerProfileId: ctx.ownerProfileId };
  if (vehicleId) {
    requireAuthorizedVehicle(ctx, vehicleId);
    filter.vehicleId = new mongoose.Types.ObjectId(vehicleId);
  }
  const [lookups, tyres, batteries] = await Promise.all([
    loadOwnerLookups(ctx),
    M.VehicleTyreRecord.find(filter).sort({ installationDate: -1 }).lean(),
    M.VehicleBatteryRecord.find(filter).sort({ installationDate: -1 }).lean(),
  ]);

  const enrich = (r: any) => {
    const car = lookups.carMap.get(String(r.vehicleId));
    const bus = lookups.busMap.get(String(r.vehicleId));
    return {
      ...r,
      id: String(r._id),
      vehicleId: String(r.vehicleId),
      vehicleRegistration: car?.registrationNumber || bus?.registration || "Vehicle",
    };
  };
  return {
    tyres: (tyres as any[]).map(enrich),
    batteries: (batteries as any[]).map(enrich),
  };
}

export async function createTyreRecord(ctx: AuthorizedOwnerContext, input: any) {
  requireOwnerPermission(ctx, "maintenance:manage");
  if (!ctx.ownerProfileId) fail(400, "PROFILE_REQUIRED", "Owner profile required");
  requireAuthorizedVehicle(ctx, input.vehicleId);

  const created: any = await M.VehicleTyreRecord.create({
    ...input,
    ownerProfileId: ctx.ownerProfileId,
  });

  if (created.purchaseCostPaise > 0) {
    await M.VehicleExpense.updateOne(
      {
        ownerProfileId: ctx.ownerProfileId,
        sourceModule: "Tyre",
        sourceRecordId: String(created._id),
      },
      {
        $set: {
          vehicleId: created.vehicleId,
          category: "Tyres",
          expenseType: "Operating",
          expenseDate: created.installationDate,
          amountPaise: created.purchaseCostPaise,
          paidBy: created.paidBy || "Owner",
          vendorDetails: created.brand,
          approvalStatus: "Approved",
          notes: `${created.brand} (${created.size}) — ${created.installationPosition}`,
          updatedBy: ctx.userId,
        },
        $setOnInsert: { createdBy: ctx.userId },
      },
      { upsert: true },
    );
  }
  return { id: String(created._id), ...created.toObject() };
}

export async function createBatteryRecord(ctx: AuthorizedOwnerContext, input: any) {
  requireOwnerPermission(ctx, "maintenance:manage");
  if (!ctx.ownerProfileId) fail(400, "PROFILE_REQUIRED", "Owner profile required");
  requireAuthorizedVehicle(ctx, input.vehicleId);

  const created: any = await M.VehicleBatteryRecord.create({
    ...input,
    ownerProfileId: ctx.ownerProfileId,
  });

  if (created.purchaseCostPaise > 0) {
    await M.VehicleExpense.updateOne(
      {
        ownerProfileId: ctx.ownerProfileId,
        sourceModule: "Battery",
        sourceRecordId: String(created._id),
      },
      {
        $set: {
          vehicleId: created.vehicleId,
          category: "Battery",
          expenseType: "Operating",
          expenseDate: created.installationDate,
          amountPaise: created.purchaseCostPaise,
          paidBy: created.paidBy || "Owner",
          vendorDetails: created.brand,
          approvalStatus: "Approved",
          notes: `${created.batteryType} ${created.brand} (${created.serialNumber})`,
          updatedBy: ctx.userId,
        },
        $setOnInsert: { createdBy: ctx.userId },
      },
      { upsert: true },
    );
  }
  return { id: String(created._id), ...created.toObject() };
}

export async function listSafetyInspections(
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
    M.VehicleSafetyInspection.find(filter).sort({ inspectedAt: -1 }).limit(100).lean(),
  ]);
  return {
    items: (rows as any[]).map((r) => {
      const car = lookups.carMap.get(String(r.vehicleId));
      const bus = lookups.busMap.get(String(r.vehicleId));
      return {
        ...r,
        id: String(r._id),
        vehicleId: String(r.vehicleId),
        vehicleRegistration: car?.registrationNumber || bus?.registration || "Vehicle",
      };
    }),
  };
}

export async function createSafetyInspection(
  ctx: AuthorizedOwnerContext,
  input: any,
  requestId?: string,
) {
  requireOwnerPermission(ctx, "inspections:manage");
  if (!ctx.ownerProfileId) fail(400, "PROFILE_REQUIRED", "Owner profile required");
  requireAuthorizedVehicle(ctx, input.vehicleId);

  const inspectionDateIst = input.inspectionDateIst || istToday();
  const isCritical =
    input.severity === "Critical" ||
    (input.overallResult === "Failed" && input.severity === "High");
  const dispatchBlocked = isCritical;
  const approvalStatus = dispatchBlocked
    ? "Dispatch Restricted"
    : input.overallResult === "Failed" || input.overallResult === "Attention Required"
      ? "Pending Review"
      : "Approved";

  const created: any = await M.VehicleSafetyInspection.create({
    ...input,
    ownerProfileId: ctx.ownerProfileId,
    inspectionDateIst,
    dispatchBlocked,
    approvalStatus,
  });

  const lookups = await loadOwnerLookups(ctx);
  const car = lookups.carMap.get(input.vehicleId);
  const bus = lookups.busMap.get(input.vehicleId);
  const reg = car?.registrationNumber || bus?.registration || "Vehicle";
  const operatorId = car?.operatorId || bus?.operatorId;

  if (dispatchBlocked) {
    if (car) await M.Car.updateOne({ _id: car._id }, { $set: { status: "Under Maintenance" } });
    else if (bus) await M.Bus.updateOne({ _id: bus._id }, { $set: { status: "Under Maintenance" } });

    await M.OwnerNotification.create({
      ownerProfileId: ctx.ownerProfileId,
      operatorId: operatorId || undefined,
      category: "vehicle",
      title: `CRITICAL SAFETY HOLD: ${reg}`,
      message: `${input.defectsIdentified || "Critical safety check failed"}. Vehicle flagged not ready for dispatch; existing passenger bookings were preserved for operator handling.`,
    });

    if (operatorId) {
      const now = new Date();
      await M.OperationalIssue.updateOne(
        {
          operatorId,
          key: `owner-safety:${input.vehicleId}:${String(created._id)}`,
        },
        {
          $set: {
            code: "OWNER_SAFETY_CRITICAL",
            resourceId: input.vehicleId,
            category: "Inventory",
            status: "Open",
            lastSeenAt: now,
          },
          $setOnInsert: { firstSeenAt: now },
        },
        { upsert: true },
      );
    }
  }

  await M.Audit.create({
    actorId: ctx.userId,
    operatorId: operatorId || undefined,
    action: "owner.inspection.create",
    resource: "VehicleSafetyInspection",
    resourceId: String(created._id),
    requestId,
    metadata: {
      ownerProfileId: String(ctx.ownerProfileId),
      vehicleId: input.vehicleId,
      overallResult: input.overallResult,
      dispatchBlocked,
    },
  });

  return { id: String(created._id), ...created.toObject() };
}
