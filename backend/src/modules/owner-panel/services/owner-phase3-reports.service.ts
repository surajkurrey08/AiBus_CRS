import ExcelJS from "exceljs";
import PDFDocument from "pdfkit";
import * as M from "../../../models/index.js";
import { fail } from "../../../utils/core.js";
import {
  requireOwnerPermission,
  type AuthorizedOwnerContext,
} from "../middleware/owner-context.middleware.js";
import { requireAuthorizedVehicle } from "./owner-attachment.service.js";
import {
  istToday,
  loadOwnerLookups,
  resolveDatePreset,
} from "./owner-shared.service.js";

const inr = (paise = 0) =>
  `INR ${(Math.round(Number(paise || 0)) / 100).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

function csvEscape(v: unknown) {
  const s = v == null ? "" : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

// Privacy guard for exported reports: coarsens exact GPS coordinates to 2 decimals (~1km)
const coarseCoord = (val: unknown) =>
  typeof val === "number" ? val.toFixed(2) : "—";

export async function getPhase3EmergencyReport(
  ctx: AuthorizedOwnerContext,
  query: {
    reportType: string;
    preset?: string;
    from?: string;
    to?: string;
    vehicleId?: string;
    operatorId?: string;
    incidentType?: string;
    severity?: string;
    status?: string;
    page: number;
    limit: number;
  },
) {
  requireOwnerPermission(ctx, "emergency:view");
  if (query.reportType === "location-history")
    requireOwnerPermission(ctx, "tracking:view");
  if (query.reportType === "insurance-claims")
    requireOwnerPermission(ctx, "claims:manage");
  if (query.reportType === "emergency-expenses")
    requireOwnerPermission(ctx, "finance:view");
  const range = resolveDatePreset(
    query.preset || "thisMonth",
    query.from,
    query.to,
  );
  if (query.vehicleId) requireAuthorizedVehicle(ctx, query.vehicleId);

  const incidentIds = await M.EmergencyIncident.find({
    ownerProfileId: ctx.ownerProfileId,
    ...(query.vehicleId ? { vehicleId: query.vehicleId } : {}),
    ...(query.operatorId ? { operatorId: query.operatorId } : {}),
    ...(query.incidentType ? { incidentType: query.incidentType } : {}),
    ...(query.severity ? { severity: query.severity } : {}),
  }).distinct("_id");
  const commonFilter = (
    dateField: string,
    statusField = "status",
    vehicleField = "vehicleId",
  ): Record<string, any> => ({
    ownerProfileId: ctx.ownerProfileId,
    ...(query.vehicleId ? { [vehicleField]: query.vehicleId } : {}),
    ...(query.status ? { [statusField]: query.status } : {}),
    ...(query.operatorId || query.incidentType || query.severity
      ? { incidentId: { $in: incidentIds } }
      : {}),
    [dateField]:
      dateField === "submissionDate" || dateField === "expenseDate"
        ? { $gte: range.from, $lte: range.to }
        : {
            $gte: new Date(`${range.from}T00:00:00+05:30`),
            $lte: new Date(`${range.to}T23:59:59.999+05:30`),
          },
  });

  const lookups = await loadOwnerLookups(ctx);
  const regOf = (vid: any) =>
    vid
      ? lookups.carMap.get(String(vid))?.registrationNumber ||
        lookups.busMap.get(String(vid))?.registration ||
        "Vehicle"
      : "—";

  let columns: { key: string; label: string; format?: "currency" | "text" }[] =
    [];
  let rows: Record<string, any>[] = [];

  if (query.reportType === "location-history") {
    if (query.incidentType || query.severity || query.status) return fail(400, "UNSUPPORTED_LOCATION_FILTER", "Location history supports date, vehicle and historical operator filters; incident filters are not location states");
    const filter: Record<string, unknown> = {
      ownerProfileId: ctx.ownerProfileId,
      deviceAt: {
        $gte: new Date(`${range.from}T00:00:00+05:30`),
        $lte: new Date(`${range.to}T23:59:59+05:30`),
      },
      ...(query.vehicleId ? { vehicleId: query.vehicleId } : {}),
      ...(query.operatorId ? { operatorId: query.operatorId } : {}),
    };
    const events: any[] = await M.VehicleLocationEvent.find(filter)
      .sort({ deviceAt: -1 })
      .lean();
    columns = [
      { key: "registration", label: "Vehicle" },
      { key: "deviceAt", label: "Device Timestamp" },
      { key: "latCoarse", label: "Lat (Approx)" },
      { key: "lngCoarse", label: "Lng (Approx)" },
      { key: "speedKmh", label: "Speed (km/h)" },
      { key: "locationSource", label: "Source" },
    ];
    rows = events.map((e) => ({
      registration: regOf(e.vehicleId),
      deviceAt: new Date(e.deviceAt).toISOString(),
      latCoarse: coarseCoord(e.latitude),
      lngCoarse: coarseCoord(e.longitude),
      speedKmh: e.speedKmh,
      locationSource: e.locationSource,
    }));
  } else if (
    [
      "emergency-incidents",
      "sos-history",
      "response-times",
      "resolution-times",
    ].includes(query.reportType)
  ) {
    const incFilter: Record<string, unknown> = {
      ownerProfileId: ctx.ownerProfileId,
      reportedDateIst: { $gte: range.from, $lte: range.to },
      ...(query.vehicleId ? { vehicleId: query.vehicleId } : {}),
      ...(query.operatorId ? { operatorId: query.operatorId } : {}),
      ...(query.incidentType ? { incidentType: query.incidentType } : {}),
      ...(query.severity ? { severity: query.severity } : {}),
      ...(query.status ? { status: query.status } : {}),
    };
    const list: any[] = await M.EmergencyIncident.find(incFilter)
      .sort({ reportedAt: -1 })
      .lean();
    columns = [
      { key: "sosReference", label: "SOS Reference" },
      { key: "reportedDateIst", label: "Date (IST)" },
      { key: "registration", label: "Vehicle" },
      { key: "incidentType", label: "Type" },
      { key: "severity", label: "Severity" },
      { key: "status", label: "Status" },
      { key: "responseMin", label: "Response (min)" },
      { key: "resolutionMin", label: "Resolution (min)" },
    ];
    rows = list.map((i) => ({
      sosReference: i.sosReference,
      reportedDateIst: i.reportedDateIst,
      registration: regOf(i.vehicleId),
      incidentType: i.incidentType,
      severity: i.severity,
      status: i.status,
      responseMin:
        i.responseSeconds != null ? Math.round(i.responseSeconds / 60) : "—",
      resolutionMin:
        i.resolutionSeconds != null
          ? Math.round(i.resolutionSeconds / 60)
          : "—",
    }));
  } else if (query.reportType === "vehicle-breakdown") {
    const list: any[] = await M.BreakdownRecord.find(
      commonFilter("breakdownAt", "resolutionStatus"),
    )
      .sort({ breakdownAt: -1 })
      .lean();
    columns = [
      { key: "sosReference", label: "SOS Ref" },
      { key: "registration", label: "Vehicle" },
      { key: "category", label: "Category" },
      { key: "mobilityStatus", label: "Mobility" },
      { key: "resolutionStatus", label: "Status" },
      { key: "repairCostPaise", label: "Repair Cost", format: "currency" },
    ];
    rows = list.map((b) => ({ ...b, registration: regOf(b.vehicleId) }));
  } else if (query.reportType === "provider-performance") {
    const [mechanics, towing] = await Promise.all([M.MechanicAssistance.find(commonFilter("assignedAt")).lean(), M.TowingRequest.find(commonFilter("assignedAt")).lean()]);
    const grouped = new Map<string, any>();
    for (const [kind, jobs] of [["Mechanic", mechanics], ["Towing", towing]] as const) for (const job of jobs as any[]) {
      const name = job.mechanicName || job.towingProviderName;
      const key = `${kind}:${job.providerId || name}`;
      const row = grouped.get(key) || { provider: name, service: kind, jobs: 0, confirmed: 0, completed: 0, recordedCostPaise: 0, arrivalMinutesTotal: 0, arrivals: 0 };
      row.jobs++; if (job.confirmedByProvider) row.confirmed++; if (job.status === "Completed") row.completed++;
      row.recordedCostPaise += job.finalCostPaise || job.finalPaise || 0;
      if (job.actualArrivalAt) { row.arrivalMinutesTotal += Math.max(0, (new Date(job.actualArrivalAt).getTime()-new Date(job.assignedAt).getTime())/60000); row.arrivals++; }
      grouped.set(key,row);
    }
    columns = [{ key:"provider",label:"Provider" },{ key:"service",label:"Service" },{ key:"jobs",label:"Jobs" },{ key:"confirmed",label:"Confirmed" },{ key:"completed",label:"Completed" },{key:"averageArrivalMinutes",label:"Average recorded arrival (min)"},{key:"recordedCostPaise",label:"Recorded cost",format:"currency"}];
    rows = [...grouped.values()].map((r)=>({...r,averageArrivalMinutes:r.arrivals?Math.round(r.arrivalMinutesTotal/r.arrivals):null}));
  } else if (query.reportType === "mechanic-assistance") {
    const list: any[] = await M.MechanicAssistance.find(
      commonFilter("assignedAt"),
    )
      .sort({ assignedAt: -1 })
      .lean();
    columns = [
      { key: "registration", label: "Vehicle" },
      { key: "mechanicName", label: "Mechanic / Provider" },
      { key: "confirmedByProvider", label: "Confirmed" },
      { key: "status", label: "Status" },
      { key: "finalCostPaise", label: "Cost", format: "currency" },
    ];
    rows = list.map((m) => ({ ...m, registration: regOf(m.vehicleId) }));
  } else if (query.reportType === "towing-assistance") {
    const list: any[] = await M.TowingRequest.find(commonFilter("assignedAt"))
      .sort({ assignedAt: -1 })
      .lean();
    columns = [
      { key: "registration", label: "Vehicle" },
      { key: "towingProviderName", label: "Towing Provider" },
      { key: "destinationGarage", label: "Destination Garage" },
      { key: "status", label: "Status" },
      { key: "finalPaise", label: "Final Cost", format: "currency" },
    ];
    rows = list.map((t) => ({ ...t, registration: regOf(t.vehicleId) }));
  } else if (query.reportType === "replacement-vehicles") {
    const list: any[] = await M.ReplacementVehicleRequest.find(
      commonFilter("createdAt", "transferStatus", "originalVehicleId"),
    )
      .sort({ createdAt: -1 })
      .lean();
    columns = [
      { key: "originalReg", label: "Original Vehicle" },
      { key: "replacementReg", label: "Replacement Vehicle" },
      { key: "passengerCount", label: "Passengers" },
      { key: "approvalStatus", label: "Approval" },
      { key: "transferStatus", label: "Transfer Status" },
      {
        key: "additionalCostPaise",
        label: "Additional Cost",
        format: "currency",
      },
    ];
    rows = list.map((r) => ({
      ...r,
      originalReg: regOf(r.originalVehicleId),
      replacementReg: regOf(r.replacementVehicleId),
    }));
  } else if (query.reportType === "passenger-transfers") {
    const list: any[] = await M.PassengerTransferRecord.find({
      ownerProfileId: ctx.ownerProfileId,
      incidentId: { $in: incidentIds },
      createdAt: commonFilter("createdAt").createdAt,
      ...(query.status ? { transferStatus: query.status } : {}),
    })
      .sort({ createdAt: -1 })
      .lean();
    columns = [
      { key: "affectedPassengerCount", label: "Passengers Affected" },
      { key: "bookingCount", label: "PNRs Linked" },
      { key: "transferStatus", label: "Transfer Status" },
      { key: "communicationStatus", label: "Notice Status" },
    ];
    rows = list.map((t) => ({
      ...t,
      bookingCount: (t.bookingReferences || []).length,
    }));
  } else if (query.reportType === "accident-history") {
    const list: any[] = await M.AccidentRecord.find(commonFilter("accidentAt"))
      .sort({ accidentAt: -1 })
      .lean();
    columns = [
      { key: "registration", label: "Vehicle" },
      { key: "location", label: "Location" },
      { key: "policeReportRef", label: "Police Ref" },
      { key: "status", label: "Status" },
      {
        key: "repairEstimatePaise",
        label: "Repair Estimate",
        format: "currency",
      },
    ];
    rows = list.map((a) => ({ ...a, registration: regOf(a.vehicleId) }));
  } else if (query.reportType === "insurance-claims") {
    const list: any[] = await M.InsuranceClaim.find(
      commonFilter("submissionDate"),
    )
      .sort({ submissionDate: -1 })
      .lean();
    columns = [
      { key: "claimReferenceNumber", label: "Claim Ref" },
      { key: "registration", label: "Vehicle" },
      { key: "insuranceCompany", label: "Insurer" },
      { key: "status", label: "Status" },
      { key: "claimAmountPaise", label: "Claimed", format: "currency" },
      { key: "settlementAmountPaise", label: "Settled", format: "currency" },
    ];
    rows = list.map((c) => ({ ...c, registration: regOf(c.vehicleId) }));
  } else if (query.reportType === "vehicle-downtime") {
    const list: any[] = await M.VehicleDowntimeRecord.find(
      commonFilter("breakdownStartAt"),
    )
      .sort({ breakdownStartAt: -1 })
      .lean();
    columns = [
      { key: "registration", label: "Vehicle" },
      { key: "totalDowntimeMinutes", label: "Downtime (min)" },
      { key: "unavailableDays", label: "Unavailable Days" },
      { key: "tripsAffectedCount", label: "Trips Affected" },
      { key: "maintenanceCompleted", label: "Maintenance Done" },
    ];
    rows = list.map((d) => ({ ...d, registration: regOf(d.vehicleId) }));
  } else {
    // emergency-expenses
    const list: any[] = await M.VehicleExpense.find({
      ...commonFilter("expenseDate", "approvalStatus"),
      incidentId: { $ne: null },
      expenseDate: { $gte: range.from, $lte: range.to },
    })
      .sort({ expenseDate: -1 })
      .lean();
    columns = [
      { key: "expenseDate", label: "Date" },
      { key: "registration", label: "Vehicle" },
      { key: "category", label: "Category" },
      { key: "paidBy", label: "Paid By" },
      { key: "amountPaise", label: "Amount", format: "currency" },
      { key: "sourceModule", label: "Source" },
    ];
    rows = list.map((e) => ({ ...e, registration: regOf(e.vehicleId) }));
  }

  const start = (query.page - 1) * query.limit;
  return {
    reportType: query.reportType,
    period: range,
    columns,
    rows: rows.slice(start, start + query.limit),
    total: rows.length,
    page: query.page,
    limit: query.limit,
  };
}

export async function exportPhase3EmergencyReportBuffer(
  ctx: AuthorizedOwnerContext,
  query: Parameters<typeof getPhase3EmergencyReport>[1] & {
    format: "xlsx" | "csv" | "pdf";
  },
): Promise<{ filename: string; contentType: string; buffer: Buffer }> {
  requireOwnerPermission(ctx, "reports:export");
  const report = await getPhase3EmergencyReport(ctx, {
    ...query,
    page: 1,
    limit: Number.MAX_SAFE_INTEGER,
  });
  const baseName = `owner-emergency-${query.reportType}-${istToday()}`;

  if (query.format === "csv") {
    const header = report.columns.map((c) => csvEscape(c.label)).join(",");
    const lines = report.rows.map((r) =>
      report.columns
        .map((c) => {
          const val = r[c.key];
          if (c.format === "currency")
            return csvEscape((Number(val || 0) / 100).toFixed(2));
          return csvEscape(val ?? "");
        })
        .join(","),
    );
    return {
      filename: `${baseName}.csv`,
      contentType: "text/csv; charset=utf-8",
      buffer: Buffer.from([header, ...lines].join("\r\n"), "utf8"),
    };
  }

  if (query.format === "xlsx") {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Emergency Report");
    ws.addRow([`CRS Owner Emergency Report — ${query.reportType}`]);
    ws.addRow([`Period (IST): ${report.period.from} to ${report.period.to}`]);
    ws.addRow([]);
    const hr = ws.addRow(report.columns.map((c) => c.label));
    hr.font = { bold: true };
    for (const r of report.rows) {
      ws.addRow(
        report.columns.map((c) => {
          const val = r[c.key];
          if (c.format === "currency")
            return Math.round(Number(val || 0)) / 100;
          return val ?? "";
        }),
      );
    }
    const out = await wb.xlsx.writeBuffer();
    return {
      filename: `${baseName}.xlsx`,
      contentType:
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      buffer: Buffer.from(out),
    };
  }

  const doc = new PDFDocument({ margin: 36, size: "A4", layout: "landscape" });
  const chunks: Buffer[] = [];
  doc.on("data", (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });
  doc
    .fontSize(15)
    .fillColor("#0f2744")
    .text(`CRS Emergency Report — ${query.reportType}`);
  doc
    .fontSize(9)
    .fillColor("#475569")
    .text(`Period (IST): ${report.period.from} to ${report.period.to}`);
  doc.moveDown(0.5);
  doc
    .fontSize(8)
    .fillColor("#0f2744")
    .text(report.columns.map((c) => c.label).join(" | "));
  doc.moveDown(0.2);
  for (const r of report.rows) {
    const line = report.columns
      .map((c) =>
        c.format === "currency"
          ? inr(Number(r[c.key] || 0))
          : String(r[c.key] ?? "—"),
      )
      .join(" | ");
    doc.fontSize(8).fillColor("#1e293b").text(line);
  }
  doc.end();
  return {
    filename: `${baseName}.pdf`,
    contentType: "application/pdf",
    buffer: await done,
  };
}
