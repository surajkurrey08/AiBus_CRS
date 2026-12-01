import { Types } from "mongoose";
import { z } from "zod";
import {
  Booking,
  Bus,
  Route,
  SalesPartner,
  Trip,
  User,
} from "../models/index.js";
import { dateOnly } from "../validators/common.schemas.js";
import { effectiveBookingCommissionPaise } from "./commission.service.js";

const reportQuery = z
  .object({
    from: dateOnly.optional(),
    to: dateOnly.optional(),
    page: z.coerce.number().int().min(1).max(10000).default(1),
    q: z.string().trim().max(120).optional(),
  })
  .strict()
  .refine(
    ({ from, to }) => (!from && !to) || (!!from && !!to && from <= to),
    "Provide both dates with end date following start date",
  );

export async function bookingActors(operatorId: string, bookings: any[]) {
  const actors = bookings
    .map((booking) => booking.createdByUserId)
    .filter(Boolean);
  if (!actors.length)
    return new Map<string, { name?: string; role?: string }>();
  const rows = await User.find({ operatorId, _id: { $in: actors } })
    .select("name role")
    .lean();
  return new Map(
    rows.map((row) => [
      String(row._id),
      {
        name: typeof row.name === "string" ? row.name : undefined,
        role: typeof row.role === "string" ? row.role : undefined,
      },
    ]),
  );
}

export function describeBookingActor(
  booking: any,
  actor?: { name?: string; role?: string },
) {
  const channel =
    booking.agentId ||
    booking.source === "agent" ||
    (booking.source === "operator" &&
      ["agent", "booking_staff"].includes(actor?.role || ""))
      ? "agent"
      : booking.bookedByVehicleOwner ||
          (booking.source === "operator" && actor?.role === "vehicle_owner")
        ? "owner"
        : booking.source || "operator";
  const label =
    channel === "owner"
      ? "Vehicle Owner"
      : channel === "agent"
        ? "Travel Agent"
        : channel === "external"
          ? "External API"
          : channel === "customer"
            ? "Customer App"
            : "Operator";
  return {
    channel,
    label,
    name:
      channel === "external" || channel === "customer"
        ? undefined
        : actor?.name || booking.commissionSnapshot?.partnerName,
  };
}

export async function bookingRecords(
  operatorId: string,
  rawQuery: unknown,
  scope:
    | { ownerId: string; ownerUserId?: string }
    | { agentId?: string }
    | { staffUserId: string },
  showCommission: boolean,
) {
  const { from, to, page, q } = reportQuery.parse(rawQuery);
  const tenantId = new Types.ObjectId(operatorId);
  const filter: Record<string, unknown> = {
    operatorId: tenantId,
  };
  if (q) {
    const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    filter.$and = [
      {
        $or: [
          "pnr",
          "reference",
          "passengers.name",
          "passengers.phone",
          "contact.phone",
          "passengers.seat",
        ].map((field) => ({ [field]: { $regex: escaped, $options: "i" } })),
      },
    ];
  }
  if (from && to) {
    const end = new Date(`${to}T00:00:00+05:30`);
    end.setTime(end.getTime() + 86_400_000);
    filter.createdAt = { $gte: new Date(`${from}T00:00:00+05:30`), $lt: end };
  }
  if ("ownerId" in scope) {
    const tripIds = await Trip.distinct("_id", {
      operatorId: tenantId,
      fleetOwnerId: scope.ownerId,
    });
    filter.tripId = { $in: tripIds };
  } else if ("staffUserId" in scope) {
    filter.createdByUserId = new Types.ObjectId(scope.staffUserId);
  } else {
    const agentId = scope.agentId
      ? new Types.ObjectId(scope.agentId)
      : { $exists: true, $ne: null };
    filter.$or = [
      { agentId },
      {
        agentId: { $exists: false },
        "commissionSnapshot.partnerKind": "Agent",
        salesPartnerId: agentId,
      },
    ];
  }
  const staffUser: any =
    "staffUserId" in scope
      ? await User.findOne({ _id: scope.staffUserId, operatorId: tenantId })
          .select("commissionType commissionRate salesPartnerId")
          .lean()
      : null;
  const staffRule =
    staffUser && !staffUser.salesPartnerId
      ? {
          commissionType:
            typeof staffUser.commissionType === "string"
              ? staffUser.commissionType
              : undefined,
          commissionRate:
            typeof staffUser.commissionRate === "number"
              ? staffUser.commissionRate
              : undefined,
        }
      : undefined;

  const [bookings, totals, staffPaidBookings] = await Promise.all([
    Booking.find(filter)
      .select(
        "agentId salesPartnerId source createdByUserId bookedByVehicleOwner commissionSnapshot commissionPaise grossPaise discountPaise tripId pnr reference passengers.name passengers.seat totalPaise status paymentStatus createdAt",
      )
      .sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * 25)
      .limit(25)
      .lean(),
    Booking.aggregate([
      { $match: filter },
      ...("ownerId" in scope
        ? [
            {
              $lookup: {
                from: Trip.collection.name,
                localField: "tripId",
                foreignField: "_id",
                as: "ownedTrip",
              },
            },
            { $unwind: "$ownedTrip" },
          ]
        : []),
      {
        $group: {
          _id:
            "ownerId" in scope
              ? { $ifNull: ["$ownedTrip.carId", "$ownedTrip.busId", "$tripId"] }
              : "staffUserId" in scope
                ? null
                : { $ifNull: ["$agentId", "$salesPartnerId"] },
          name: {
            $max:
              "ownerId" in scope
                ? "$ownedTrip.carRegistration"
                : "$commissionSnapshot.partnerName",
          },
          count: { $sum: 1 },
          confirmed: {
            $sum: { $cond: [{ $eq: ["$status", "Confirmed"] }, 1, 0] },
          },
          amountPaise: {
            $sum: {
              $cond: [{ $eq: ["$status", "Confirmed"] }, "$totalPaise", 0],
            },
          },
          commissionPaise: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $eq: ["$status", "Confirmed"] },
                    { $eq: ["$paymentStatus", "Paid"] },
                  ],
                },
                "$commissionPaise",
                0,
              ],
            },
          },
        },
      },
      { $sort: { count: -1, _id: 1 } },
    ]),
    showCommission && staffRule && Number(staffRule.commissionRate || 0) > 0
      ? Booking.find({
          ...filter,
          status: "Confirmed",
          paymentStatus: "Paid",
        })
          .select(
            "commissionPaise commissionSnapshot grossPaise discountPaise totalPaise status paymentStatus source",
          )
          .lean()
      : Promise.resolve([]),
  ]);
  const [actors, trips] = await Promise.all([
    bookingActors(operatorId, bookings),
    Trip.find({
      operatorId: tenantId,
      _id: { $in: bookings.map((booking) => booking.tripId) },
    })
      .select("routeName routeId carRegistration busId journeyDate tripNumber")
      .lean(),
  ]);
  const groupedIds = totals.map((row) => row._id).filter(Boolean);
  const agencyIds = "ownerId" in scope ? [] : groupedIds;
  const [agencies, routes, buses] = await Promise.all([
    agencyIds.length
      ? SalesPartner.find({
          operatorId: tenantId,
          kind: "Agent",
          _id: { $in: agencyIds },
        })
          .select("name")
          .lean()
      : [],
    Route.find({
      operatorId: tenantId,
      _id: {
        $in: trips
          .filter((trip) => !trip.routeName)
          .map((trip) => trip.routeId),
      },
    })
      .select("source destination")
      .lean(),
    Bus.find({
      operatorId: tenantId,
      _id: {
        $in: [
          ...trips.map((trip) => trip.busId).filter(Boolean),
          ...("ownerId" in scope ? groupedIds : []),
        ],
      },
    })
      .select("registration")
      .lean(),
  ]);
  const agencyNames = new Map(
    agencies.map((agency) => [String(agency._id), agency.name]),
  );
  const routeNames = new Map(
    routes.map((route) => [
      String(route._id),
      [route.source, route.destination].filter(Boolean).join(" → "),
    ]),
  );
  const busRegistrations = new Map(
    buses.map((bus) => [String(bus._id), bus.registration]),
  );
  const tripMap = new Map(
    trips.map((trip) => [
      String(trip._id),
      {
        routeName: trip.routeName || routeNames.get(String(trip.routeId)),
        carRegistration:
          trip.carRegistration || busRegistrations.get(String(trip.busId)),
        journeyDate: trip.journeyDate,
        tripNumber: trip.tripNumber,
      },
    ]),
  );
  const staffComputedCommissionPaise = staffPaidBookings.length
    ? staffPaidBookings.reduce(
        (sum, b: any) => sum + effectiveBookingCommissionPaise(b, staffRule),
        0,
      )
    : undefined;

  return {
    page,
    pages: Math.max(
      1,
      Math.ceil(totals.reduce((sum, row) => sum + row.count, 0) / 25),
    ),
    totals: totals.map(({ commissionPaise, ...row }) => {
      const effectiveTotalCommission =
        staffComputedCommissionPaise !== undefined
          ? staffComputedCommissionPaise
          : commissionPaise;
      return {
        ...row,
        name:
          agencyNames.get(String(row._id)) ||
          row.name ||
          busRegistrations.get(String(row._id)),
        ...(showCommission
          ? {
              commissionPaise: effectiveTotalCommission,
              netPayablePaise: Math.max(
                0,
                Number(row.amountPaise || 0) -
                  Number(effectiveTotalCommission || 0),
              ),
            }
          : {}),
      };
    }),
    bookings: bookings.map((booking) => {
      const {
        _id,
        agentId,
        reference,
        pnr,
        passengers,
        totalPaise,
        status,
        paymentStatus,
        createdAt,
      } = booking;
      const effectiveRowCommission = effectiveBookingCommissionPaise(
        booking as any,
        staffRule,
      );
      return {
        id: _id,
        agentId,
        reference,
        pnr,
        passengers,
        totalPaise,
        status,
        paymentStatus,
        createdAt,
        agency:
          agencyNames.get(String(agentId ?? booking.salesPartnerId)) ||
          (booking.commissionSnapshot as { partnerName?: string } | undefined)
            ?.partnerName,
        actor: describeBookingActor(
          booking,
          actors.get(String(booking.createdByUserId)),
        ),
        trip: tripMap.get(String(booking.tripId)),
        canCancel:
          "ownerId" in scope
            ? Boolean(
                booking.bookedByVehicleOwner &&
                (!scope.ownerUserId ||
                  String(booking.createdByUserId) === scope.ownerUserId),
              )
            : "staffUserId" in scope
              ? Boolean(
                  !booking.bookedByVehicleOwner &&
                  String(booking.createdByUserId || "") === scope.staffUserId,
                )
              : true,
        ...(showCommission ? { commissionPaise: effectiveRowCommission } : {}),
      };
    }),
  };
}
