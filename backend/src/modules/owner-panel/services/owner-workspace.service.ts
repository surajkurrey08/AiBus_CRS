import { ownerPhotoSources } from "./owner-photos.js";
import ExcelJS from "exceljs";
import PDFDocument from "pdfkit";
import * as M from "../../../models/index.js";
import { fail } from "../../../utils/core.js";
import type { AuthorizedOwnerContext } from "../middleware/owner-context.middleware.js";
import { computeDocumentStatus } from "./owner-compliance.service.js";
import { addDaysIst, findOwnerTrips, istToday, loadOwnerLookups } from "./owner-shared.service.js";

export async function workspaceExport(title: string, rows: Record<string, unknown>[], format: string) {
  const keys = Object.keys(rows[0] || { message: "" });
  if (format === "csv") {
    const quote = (v: unknown) => `"${String(v ?? "").replace(/^[=+\-@\t\r]/, "'$&").replace(/"/g, '""')}"`;
    return { buffer: Buffer.from("\ufeff" + [keys, ...rows.map(row => keys.map(k => row[k]))].map(row => row.map(quote).join(",")).join("\r\n")), mime: "text/csv; charset=utf-8" };
  }
  if (format === "xlsx") {
    const workbook = new ExcelJS.Workbook(); const sheet = workbook.addWorksheet("Report");
    sheet.columns = keys.map(key => ({ header: key, key, width: 24 }));
    rows.forEach(row => sheet.addRow(Object.fromEntries(keys.map(key => [key, row[key] ?? ""]))));
    sheet.getRow(1).font = { bold: true }; sheet.views = [{ state: "frozen", ySplit: 1 }];
    return { buffer: Buffer.from(await workbook.xlsx.writeBuffer()), mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" };
  }
  const buffer = await new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", margin: 42 }); const chunks: Buffer[] = [];
    doc.on("data", chunk => chunks.push(chunk)); doc.on("end", () => resolve(Buffer.concat(chunks))); doc.on("error", reject);
    doc.fontSize(18).text(title); doc.fontSize(9).text(`Generated ${new Date().toISOString()} | CRS Owner Portal`); doc.moveDown();
    if (!rows.length) doc.text("No recorded entries for this period.");
    rows.forEach(row => { if (doc.y > 640) doc.addPage(); doc.fontSize(10); keys.forEach(key => doc.text(`${key}: ${row[key] ?? "—"}`)); doc.moveDown(); }); doc.end();
  });
  return { buffer, mime: "application/pdf" };
}

export async function ownerFleetSafety(ctx: AuthorizedOwnerContext, search = "", filter = "All") {
  const lookups = await loadOwnerLookups(ctx);
  const docs: any[] = ctx.ownerProfileId ? await M.OwnerVehicleDocument.find({ ownerProfileId: ctx.ownerProfileId }).lean() : [];
  const required = ["Registration Certificate (RC)", "Vehicle Insurance", "Fitness Certificate", "Commercial Vehicle Permit", "Pollution Under Control Certificate (PUC)"];
  const vehicles = [...lookups.carMap.values(), ...lookups.busMap.values()].map(v => {
    const documents = docs.filter(d => String(d.vehicleId) === String(v._id)).map(d => ({ id: String(d._id), type: d.documentType, number: d.documentNumber, expiryDate: d.expiryDate, status: computeDocumentStatus(d) }));
    const missing = required.filter(type => !documents.some(d => d.type === type));
    const expired = documents.some(d => d.status === "Expired" || d.status === "Rejected");
    const expiring = documents.some(d => d.status === "Expiring Soon");
    const incomplete = missing.length > 0 || documents.some(d => ["Missing", "Pending Verification"].includes(d.status));
    return { id: String(v._id), registration: v.registrationNumber || v.registration, name: v.vehicleName || (v.make ? `${v.make} ${v.model}` : v.name), status: v.status, photos: ownerPhotoSources(v), panoramaUrl: v.panoramaUrl || null, documents, missing, expired, expiring, incomplete, allClear: !expired && !expiring && !incomplete };
  });
  const summary = { totalVehicles: vehicles.length, documentsAvailable: vehicles.filter(v => v.allClear).length, documentsExpiring: vehicles.filter(v => v.expiring).length, documentsExpired: vehicles.filter(v => v.expired).length, missing: vehicles.filter(v => v.incomplete).length, noPhotos: vehicles.filter(v => !v.photos.length).length, photos: vehicles.filter(v => v.photos.length).length };
  const items = vehicles.filter(v => (!search || `${v.registration} ${v.name}`.toLowerCase().includes(search.toLowerCase())) && (filter === "All" || filter === "Expiring" && v.expiring || filter === "Expired" && v.expired || filter === "Missing" && v.incomplete || filter === "All Clear" && v.allClear || filter === "Photos" && v.photos.length > 0));
  return { summary, vehicles: items, asOf: istToday() };
}

export async function ownerStatements(ctx: AuthorizedOwnerContext, category: string, from: string, to: string) {
  if (!ctx.permissions.has("finance:view")) fail(403, "FORBIDDEN", "Finance permission required");
  const records: any[] = ctx.ownerProfileId ? await M.OwnerStatementEntry.find({ ownerProfileId: ctx.ownerProfileId, category, published: true, periodFrom: { $lte: to }, periodTo: { $gte: from } }).sort({ invoiceDate: -1 }).lean() : [];
  const settlements: any[] = category === "invoice" && ctx.ownerProfileId ? await M.OwnerSettlement.find({ ownerProfileId: ctx.ownerProfileId, periodFrom: { $lte: to }, periodTo: { $gte: from } }).sort({ createdAt: -1 }).lean() : [];
  const entries = records.map(r => ({ id: String(r._id), reference: r.reference, category: r.category, periodFrom: r.periodFrom, periodTo: r.periodTo, invoiceDate: r.invoiceDate, paymentDate: r.paymentDate || null, transactionReference: r.transactionReference || null, bookedSeats: r.bookedSeats, cancelledSeats: r.cancelledSeats, amountPaise: r.amountPaise, featuredDeductionPaise: r.featuredDeductionPaise, sponsorshipDeductionPaise: r.sponsorshipDeductionPaise, otherDeductionPaise: r.otherDeductionPaise, source: r.source, notes: r.notes || "", updatedAt: r.updatedAt }));
  for (const s of settlements) {
    if (entries.some(e => e.reference === s.settlementNumber)) continue;
    const trips: any[] = await findOwnerTrips(ctx, { operatorId: s.operatorId, journeyDate: { $gte: s.periodFrom, $lte: s.periodTo }, ...(s.vehicleIds?.length ? { $or: [{ carId: { $in: s.vehicleIds } }, { busId: { $in: s.vehicleIds } }] } : {}) });
    const bookings: any[] = await M.Booking.find({ tripId: { $in: trips.map(t => t._id) }, status: { $in: ["Confirmed", "Cancelled"] } }).select("status passengers").lean();
    entries.push({ id: `settlement-${s._id}`, reference: s.settlementNumber, category: "invoice", periodFrom: s.periodFrom, periodTo: s.periodTo, invoiceDate: s.createdAt?.toISOString().slice(0, 10), paymentDate: s.settledAt?.toISOString().slice(0, 10) || null, transactionReference: s.transactionReference || null, bookedSeats: bookings.filter(b => b.status === "Confirmed").reduce((sum, b) => sum + (b.passengers?.length || 0), 0), cancelledSeats: bookings.filter(b => b.status === "Cancelled").reduce((sum, b) => sum + (b.passengers?.length || 0), 0), amountPaise: s.netPayablePaise, featuredDeductionPaise: 0, sponsorshipDeductionPaise: 0, otherDeductionPaise: s.deductionsPaise, source: "CRS recorded owner settlement", notes: s.notes || "", updatedAt: s.updatedAt });
  }
  return { entries, summary: { bookedSeats: entries.reduce((sum, e) => sum + e.bookedSeats, 0), cancelledSeats: entries.reduce((sum, e) => sum + e.cancelledSeats, 0), amountPaise: entries.reduce((sum, e) => sum + e.amountPaise, 0) }, lastUpdated: entries.reduce<string | null>((value, e) => !value || new Date(e.updatedAt).toISOString() > value ? new Date(e.updatedAt).toISOString() : value, null) };
}

export async function ownerServices(ctx: AuthorizedOwnerContext, query: { source?: string; destination?: string; via: boolean; from: string; days: number }) {
  const connections: any[] = ctx.ownerProfileId ? await M.OwnerOperatorConnection.find({ ownerProfileId: ctx.ownerProfileId, status: "Connected" }).lean() : [];
  const routeRows: any[] = await M.Route.find({ operatorId: { $in: connections.map(c => c.operatorId) }, status: "Active" }).select("source destination viaStops operatorId").lean();
  const routes = routeRows.filter(r => {
    const stops = [r.source, ...(query.via ? (r.viaStops || []).map((s: any) => s.city) : []), r.destination];
    const start = query.source ? stops.findIndex(s => s?.toLowerCase() === query.source!.toLowerCase()) : 0;
    const end = query.destination ? stops.findIndex(s => s?.toLowerCase() === query.destination!.toLowerCase()) : stops.length - 1;
    return start >= 0 && end > start;
  });
  const to = addDaysIst(query.from, query.days - 1);
  const trips: any[] = await findOwnerTrips(ctx, { journeyDate: { $gte: query.from, $lte: to }, routeId: { $in: routes.map(r => r._id) }, status: { $ne: "Cancelled" } });
  const caches: any[] = ctx.ownerProfileId ? await M.OwnerServiceCache.find({ ownerProfileId: ctx.ownerProfileId, routeId: { $in: routes.map(r => r._id) } }).lean() : [];
  const days = Array.from({ length: query.days }, (_, i) => { const date = addDaysIst(query.from, i); return { date, services: trips.filter(t => t.journeyDate === date).length }; });
  const activeDays = days.filter(d => d.services > 0).length;
  return { source: "CRS saved trips", routes: routes.map(r => ({ id: String(r._id), operatorId: String(r.operatorId), name: `${r.source} → ${r.destination}` })), cities: [...new Set(routeRows.flatMap(r => [r.source, ...(r.viaStops || []).map((v: any) => v.city), r.destination]))].filter(Boolean).sort(), summary: { totalServices: trips.length, activeDays, inactiveDays: query.days - activeDays, averageServices: activeDays ? Number((trips.length / activeDays).toFixed(2)) : 0 }, days, trips: trips.map(t => ({ id: String(t._id), date: t.journeyDate, routeId: String(t.routeId), route: t.routeName, number: t.tripNumber, status: t.status })), cache: caches.map(c => ({ routeId: String(c.routeId), from: c.from, to: c.to, refreshedAt: c.refreshedAt })), requests: ctx.ownerProfileId ? await M.OwnerOperationRequest.find({ ownerProfileId: ctx.ownerProfileId, kind: "CACHE_REFRESH" }).sort({ createdAt: -1 }).limit(30).lean() : [] };
}

export async function ownerAssignmentOverview(ctx: AuthorizedOwnerContext, date: string) {
  const trips: any[] = await findOwnerTrips(ctx, { journeyDate: date });
  const lookups = await loadOwnerLookups(ctx);
  const routeRows: any[] = await M.Route.find({ _id: { $in: trips.map(t => t.routeId) }, operatorId: { $in: ctx.operatorIds } }).select("source destination").lean();
  const crewRows: any[] = await M.CrewMember.find({ _id: { $in: trips.flatMap(t => t.crewIds || []) }, operatorId: { $in: ctx.operatorIds }, role: "Driver" }).select("name phone").lean();
  const drivers: any[] = ctx.ownerProfileId ? await M.OwnerDriverProfile.find({ ownerProfileId: ctx.ownerProfileId, role: "Driver", employmentStatus: "Active" }).select("fullName contactNumber licenceExpiryDate verificationStatus availabilityStatus").lean() : [];
  const locations: any[] = ctx.ownerProfileId ? await M.VehicleLatestLocation.find({ ownerProfileId: ctx.ownerProfileId, vehicleId: { $in: ctx.activeVehicleIds } }).lean() : [];
  const assignments: any[] = ctx.ownerProfileId ? await M.OwnerDriverAssignment.find({ ownerProfileId: ctx.ownerProfileId, status: { $in: ["Active", "Scheduled"] }, startDate: { $lte: date }, $or: [{ endDate: null }, { endDate: { $gte: date } }] }).lean() : [];
  return { trips: trips.map(t => {
    const vid = String(t.carId || t.busId); const vehicle = lookups.carMap.get(vid) || lookups.busMap.get(vid);
    const duty = assignments.find(a => String(a.vehicleId) === vid); const driver = drivers.find(d => String(d._id) === String(duty?.driverId || t.ownerDriverId));
    const crew = crewRows.find(c => (t.crewIds || []).some((id: any) => String(id) === String(c._id)));
    const route = routeRows.find(r => String(r._id) === String(t.routeId));
    const location = locations.find(l => String(l.vehicleId) === vid); const live = Boolean(location && Date.now() - new Date(location.deviceAt).getTime() < 5 * 60000 && (!location.expiresAt || location.expiresAt > new Date()));
    return { id: String(t._id), operatorId: String(t.operatorId), route: t.routeName || (route ? `${route.source} to ${route.destination}` : "Route"), source: route?.source || "", destination: route?.destination || "", number: t.tripNumber || String(t._id), vehicleId: vid, registration: vehicle?.registrationNumber || vehicle?.registration || "Unassigned", vehicleName: vehicle?.vehicleName || vehicle?.name, driver: driver ? { id: String(driver._id), name: driver.fullName, mobile: driver.contactNumber } : crew ? { id: String(crew._id), name: crew.name, mobile: crew.phone } : null, status: t.status, departureAt: t.departureAt, arrivalAt: t.arrivalAt, version: t.__v || 0, location: location ? { latitude: location.latitude, longitude: location.longitude, at: location.deviceAt, live } : null };
  }), drivers: drivers.map(d => ({ id: String(d._id), name: d.fullName, licenceExpiryDate: d.licenceExpiryDate, verificationStatus: d.verificationStatus })), requests: ctx.ownerProfileId ? await M.OwnerOperationRequest.find({ ownerProfileId: ctx.ownerProfileId, kind: "ASSIGNMENT" }).sort({ createdAt: -1 }).limit(30).lean() : [] };
}
