import { ownerPhotoSources } from "./owner-photos.js";
import mongoose from "mongoose";
import * as M from "../../../models/index.js";
import { fail } from "../../../utils/core.js";
import {
  requireOwnerPermission,
  type AuthorizedOwnerContext,
} from "../middleware/owner-context.middleware.js";
import {
  findOwnerTrips,
  loadOwnerLookups,
  resolveEffectiveAgreement,
  resolveVehicleObjectId,
} from "./owner-shared.service.js";

function mapVehicleProfile(
  raw: any,
  kind: "Car" | "Bus",
  lookups: Awaited<ReturnType<typeof loadOwnerLookups>>,
  assignmentByVehicle: Map<string, any>,
  activeTripByVehicle: Map<string, any>,
  ownerDisplay: { id: string; name: string; email?: string; phone?: string },
) {
  const id = String(raw._id);
  const assign = assignmentByVehicle.get(id);
  const operatorId = assign ? String(assign.operatorId) : String(raw.operatorId);
  const operator = lookups.operatorMap.get(operatorId);
  const trip = activeTripByVehicle.get(id);

  return {
    id,
    vehicleKind: kind,
    registrationNumber: raw.registrationNumber || raw.registration,
    vehicleName:
      raw.vehicleName || (kind === "Car" ? `${raw.make} ${raw.model}` : raw.name),
    brand: raw.make || raw.name,
    model: raw.model || raw.type,
    category: kind === "Car" ? raw.vehicleCategory : raw.type,
    manufacturingYear: raw.year || null,
    seatingCapacity:
      kind === "Car" ? raw.bookablePassengerCapacity : raw.capacity,
    totalPhysicalSeats:
      kind === "Car" ? raw.totalPhysicalSeats : (raw.capacity || 0) + 1,
    fuelType: raw.fuelType || "Not specified",
    photos: ownerPhotoSources(raw),
    panoramaUrl: raw.panoramaUrl || "",
    ownerDetails: ownerDisplay,
    assignedOperator: operator
      ? { id: operatorId, name: operator.company, email: operator.email, phone: operator.phone }
      : { id: raw.operatorId ? operatorId : "", name: raw.operatorId ? "Assigned Operator" : "Not assigned" },
    assignedDriver: raw.assignedDriverName
      ? { name: raw.assignedDriverName, phone: raw.assignedDriverPhone || "" }
      : null,
    assignedRoute: trip?.routeName || null,
    status: raw.status || "Active",
    approvalStatus: raw.approvalStatus || "Approved",
    registrationDate: raw.registrationDate || null,
    createdAt: raw.createdAt,
    updatedAt: raw.updatedAt,
    assignmentStatus: assign?.status || (raw.operatorId ? "Active" : "Unassigned"),
    assignmentStartDate: assign?.startDate || raw.createdAt,
  };
}

export async function listOwnerVehicles(
  ctx: AuthorizedOwnerContext,
  query: {
    search: string;
    category?: string;
    status?: string;
    operatorId?: string;
    sortBy: string;
    sortDir: "asc" | "desc";
    page: number;
    limit: number;
  },
) {
  const [lookups, trips, submissions] = await Promise.all([
    loadOwnerLookups(ctx),
    findOwnerTrips(ctx, { status: { $in: ["Scheduled", "Boarding", "On Road"] } }),
    ctx.ownerProfileId
      ? M.OwnerVehicleSubmission.find({ ownerProfileId: ctx.ownerProfileId })
          .sort({ createdAt: -1 })
          .limit(30)
          .lean()
      : [],
  ]);

  const activeTripByVehicle = new Map<string, any>();
  for (const trip of trips as any[]) {
    const vId = resolveVehicleObjectId(trip);
    if (vId && !activeTripByVehicle.has(vId)) {
      activeTripByVehicle.set(vId, trip);
    }
  }

  const assignmentByVehicle = new Map<string, any>();
  for (const assign of ctx.assignments) {
    const vId = String(assign.vehicleId);
    if (!assignmentByVehicle.has(vId) || assign.status === "Active") {
      assignmentByVehicle.set(vId, assign);
    }
  }

  const ownerDisplay = {
    id: String(ctx.ownerProfileId || ctx.userId),
    name: ctx.profile?.name || ctx.user.name,
    email: ctx.profile?.email || ctx.user.email,
    phone: ctx.profile?.phone || ctx.user.phone,
  };

  let items = [
    ...Array.from(lookups.carMap.values()).map((c) =>
      mapVehicleProfile(
        c,
        "Car",
        lookups,
        assignmentByVehicle,
        activeTripByVehicle,
        ownerDisplay,
      ),
    ),
    ...Array.from(lookups.busMap.values()).map((b) =>
      mapVehicleProfile(
        b,
        "Bus",
        lookups,
        assignmentByVehicle,
        activeTripByVehicle,
        ownerDisplay,
      ),
    ),
  ];

  if (query.category) {
    const cat = query.category.toLowerCase();
    items = items.filter((v) => String(v.category || "").toLowerCase() === cat);
  }
  if (query.status) {
    const st = query.status.toLowerCase();
    items = items.filter((v) => String(v.status || "").toLowerCase() === st);
  }
  if (query.operatorId) {
    items = items.filter((v) => v.assignedOperator.id === query.operatorId);
  }
  if (query.search.trim()) {
    const term = query.search.trim().toLowerCase();
    items = items.filter((v) =>
      [
        v.registrationNumber,
        v.vehicleName,
        v.brand,
        v.model,
        v.category,
        v.assignedOperator.name,
      ]
        .filter(Boolean)
        .some((f) => String(f).toLowerCase().includes(term)),
    );
  }

  const dir = query.sortDir === "asc" ? 1 : -1;
  items.sort((a: any, b: any) => {
    if (query.sortBy === "capacity") {
      return (a.seatingCapacity - b.seatingCapacity) * dir;
    }
    if (query.sortBy === "createdAt") {
      return (Date.parse(String(a.createdAt || 0)) - Date.parse(String(b.createdAt || 0))) * dir;
    }
    const key =
      query.sortBy === "registration"
        ? "registrationNumber"
        : query.sortBy;
    return String(a[key] || "").localeCompare(String(b[key] || "")) * dir;
  });

  const total = items.length;
  const pages = Math.max(1, Math.ceil(total / query.limit));
  const offset = (query.page - 1) * query.limit;

  return {
    vehicles: items.slice(offset, offset + query.limit),
    submissions,
    pagination: { page: query.page, limit: query.limit, total, pages },
    filterOptions: {
      operators: Array.from(lookups.operatorMap.entries()).map(([id, o]) => ({
        id,
        name: o.company,
      })),
    },
  };
}

export async function getOwnerVehicleDetail(
  ctx: AuthorizedOwnerContext,
  vehicleId: string,
) {
  if (!mongoose.isValidObjectId(vehicleId)) {
    fail(400, "INVALID_ID", "Invalid vehicle id");
  }
  const allowed = ctx.historicalVehicleIds.some((id) => String(id) === vehicleId);
  if (!allowed) {
    fail(404, "NOT_FOUND", "Vehicle not found in your authorized fleet");
  }

  const lookups = await loadOwnerLookups(ctx);
  const car = lookups.carMap.get(vehicleId);
  const bus = lookups.busMap.get(vehicleId);
  const raw = car || bus;
  if (!raw) fail(404, "NOT_FOUND", "Vehicle record not found");

  const kind: "Car" | "Bus" = car ? "Car" : "Bus";
  const vid = new mongoose.Types.ObjectId(vehicleId);
  const trips = await findOwnerTrips(ctx, {
    $or: [{ carId: vid }, { busId: vid }],
  });

  const assignmentHistory = ctx.assignments
    .filter((a) => String(a.vehicleId) === vehicleId)
    .map((a) => ({
      id: String(a._id),
      operatorId: String(a.operatorId),
      operatorName:
        lookups.operatorMap.get(String(a.operatorId))?.company || "Operator",
      startDate: a.startDate,
      endDate: a.endDate,
      status: a.status,
      notes: a.notes || "",
    }));

  const assignmentByVehicle = new Map<string, any>();
  for (const a of ctx.assignments) {
    if (String(a.vehicleId) === vehicleId && (!assignmentByVehicle.has(vehicleId) || a.status === "Active")) {
      assignmentByVehicle.set(vehicleId, a);
    }
  }
  const activeTripByVehicle = new Map<string, any>();
  for (const t of trips as any[]) {
    if (["Scheduled", "Boarding", "On Road"].includes(t.status)) {
      activeTripByVehicle.set(vehicleId, t);
      break;
    }
  }

  const ownerDisplay = {
    id: String(ctx.ownerProfileId || ctx.userId),
    name: ctx.profile?.name || ctx.user.name,
    email: ctx.profile?.email || ctx.user.email,
    phone: ctx.profile?.phone || ctx.user.phone,
  };

  const vehicle = mapVehicleProfile(
    raw,
    kind,
    lookups,
    assignmentByVehicle,
    activeTripByVehicle,
    ownerDisplay,
  );

  const agreement = resolveEffectiveAgreement(
    lookups.agreements,
    vehicle.assignedOperator.id,
    vehicleId,
    new Date(),
  );

  return {
    vehicle,
    assignmentHistory,
    agreement,
    recentTripsCount: trips.length,
  };
}

export async function submitOwnerVehicleRequest(
  ctx: AuthorizedOwnerContext,
  input: any,
  requestId?: string,
) {
  requireOwnerPermission(
    ctx,
    input.action === "UPDATE" ? "vehicles:edit" : "vehicles:submit",
  );
  if (!ctx.ownerProfileId) {
    fail(
      400,
      "PROFILE_REQUIRED",
      "Independent owner profile is required before submitting vehicles",
    );
  }
  if (input.action === "UPDATE") {
    if (!input.vehicleId) {
      fail(400, "VEHICLE_ID_REQUIRED", "Select a vehicle to update");
    }
    const owned = ctx.historicalVehicleIds.some(
      (id) => String(id) === input.vehicleId,
    );
    if (!owned) {
      fail(403, "FORBIDDEN", "You can only update your own authorized vehicles");
    }
  }
  if (input.operatorId) fail(400, "OWNER_SHARING_REQUIRED", "Add the vehicle first, then share it from Operator Connections");
  const registration = String(input.registrationNumber || "").toUpperCase().replace(/[\s-]/g, "");
  if (input.action === "CREATE" && (await M.Car.exists({ registration }) || await M.Bus.exists({ registration }))) fail(409, "DUPLICATE_REGISTRATION", "Vehicle already exists. Ask the administrator to review ownership.");
  const submission = await M.OwnerVehicleSubmission.create({
    ownerProfileId: ctx.ownerProfileId,
    operatorId: input.operatorId || undefined,
    vehicleId: input.vehicleId || null,
    action: input.action,
    payload: input,
    status: "Pending",
  });

  const { reviewAdminVehicleSubmission } = await import("./owner-admin.service.js");
  try {
    await reviewAdminVehicleSubmission({ userId: ctx.userId }, String(submission._id), {
      decision: "Approved", reviewReason: "Saved automatically; Admin approval is not required",
    }, requestId || "", true);
  } catch (error) {
    await M.OwnerVehicleSubmission.deleteOne({ _id: submission._id, status: "Pending" });
    throw error;
  }

  await M.Audit.create({
    operatorId: input.operatorId || undefined,
    actorId: ctx.userId,
    action: `owner.vehicle.submission.${input.action.toLowerCase()}`,
    resource: "OwnerVehicleSubmission",
    resourceId: String(submission._id),
    requestId,
  });

  const saved = await M.OwnerVehicleSubmission.findById(submission._id);
  if (!saved) return fail(409, "VEHICLE_SAVE_CHANGED", "Vehicle save record changed; refresh and retry");
  return saved;
}

export async function listOwnerOperators(ctx: AuthorizedOwnerContext) {
  const lookups = await loadOwnerLookups(ctx);
  const byOperator = new Map<
    string,
    {
      operatorId: string;
      operatorName: string;
      email?: string;
      phone?: string;
      address?: string;
      status: string;
      activeVehicles: any[];
      historicalAssignments: any[];
      agreements: any[];
    }
  >();

  for (const [opId, op] of lookups.operatorMap.entries()) {
    byOperator.set(opId, {
      operatorId: opId,
      operatorName: op.company,
      email: op.email,
      phone: op.phone,
      address: op.address,
      status: op.status || "approved",
      activeVehicles: [],
      historicalAssignments: [],
      agreements: [],
    });
  }

  for (const a of ctx.assignments) {
    const opId = String(a.operatorId);
    const entry = byOperator.get(opId);
    if (!entry) continue;
    const vId = String(a.vehicleId);
    const v = lookups.carMap.get(vId) || lookups.busMap.get(vId);
    const record = {
      assignmentId: String(a._id),
      vehicleId: vId,
      registration: v?.registrationNumber || v?.registration || a.vehicleRegistration,
      vehicleName: v?.vehicleName || (v?.make ? `${v.make} ${v.model}` : v?.name || "Vehicle"),
      category: v?.vehicleCategory || v?.type || a.vehicleKind,
      startDate: a.startDate,
      endDate: a.endDate,
      status: a.status,
      notes: a.notes || "",
    };
    if (a.status === "Active") entry.activeVehicles.push(record);
    entry.historicalAssignments.push(record);
  }

  for (const ag of lookups.agreements as any[]) {
    const entry = byOperator.get(String(ag.operatorId));
    if (entry) {
      entry.agreements.push({
        id: String(ag._id),
        modelType: ag.modelType,
        ownerShareBps: ag.ownerShareBps,
        operatorCommissionBps: ag.operatorCommissionBps,
        platformFeeBps: ag.platformFeeBps,
        taxRateBps: ag.taxRateBps,
        fixedRentalPaise: ag.fixedRentalPaise,
        rentalPeriod: ag.rentalPeriod,
        perTripPaise: ag.perTripPaise,
        vehicleId: ag.vehicleId ? String(ag.vehicleId) : null,
        effectiveFrom: ag.effectiveFrom,
        effectiveTo: ag.effectiveTo,
        status: ag.status,
      });
    }
  }

  return {
    operators: Array.from(byOperator.values()),
  };
}
