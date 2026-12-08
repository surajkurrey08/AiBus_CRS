import ExcelJS from "exceljs";
import PDFDocument from "pdfkit";
import {
  requireOwnerPermission,
  type AuthorizedOwnerContext,
} from "../middleware/owner-context.middleware.js";
import { getOwnerFleetOverview } from "./owner-fleet-overview.service.js";
import { listMaintenanceRecords, listMaintenanceSchedules } from "./owner-maintenance.service.js";
import {
  listChallans,
  listInsurancePolicies,
  listTolls,
  listVehicleDocuments,
} from "./owner-compliance.service.js";
import {
  listOwnerDrivers,
  listStaffAttendance,
  listStaffSalaryRecords,
} from "./owner-drivers-staff.service.js";
import {
  listFuelRecords,
  listSafetyInspections,
  listTyresAndBatteries,
} from "./owner-fuel-components-safety.service.js";
import {
  getVehicleProfitabilityReport,
  listVehicleExpenses,
} from "./owner-expenses-profitability.service.js";
import { istToday } from "./owner-shared.service.js";

const inr = (paise = 0) =>
  `INR ${(Math.round(Number(paise || 0)) / 100).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

function csvEscape(v: unknown) {
  const s = v == null ? "" : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export async function getPhase2FleetReport(
  ctx: AuthorizedOwnerContext,
  query: {
    reportType: string;
    from?: string;
    to?: string;
    vehicleId?: string;
    search: string;
    page: number;
    limit: number;
  },
) {
  requireOwnerPermission(ctx, "maintenance:view");

  let columns: { key: string; label: string; format?: "currency" | "integer" | "text" }[] = [];
  let rows: Record<string, any>[] = [];

  switch (query.reportType) {
    case "fleet-overview": {
      const ov = await getOwnerFleetOverview(ctx, { from: query.from, to: query.to });
      columns = [
        { key: "registration", label: "Vehicle" },
        { key: "earningsPaise", label: "Owner Earnings", format: "currency" },
        { key: "expensesPaise", label: "Recorded Operating Expenses", format: "currency" },
        { key: "estimatedProfitPaise", label: "Estimated Profit", format: "currency" },
      ];
      rows = ov.charts.vehicleWiseProfitability;
      break;
    }
    case "maintenance-history": {
      const m = await listMaintenanceRecords(ctx, { ...query, page: 1, limit: 1000 });
      columns = [
        { key: "serviceDate", label: "Service Date" },
        { key: "vehicleRegistration", label: "Vehicle" },
        { key: "category", label: "Category" },
        { key: "status", label: "Status" },
        { key: "odometerKm", label: "Odometer (km)" },
        { key: "totalCostPaise", label: "Total Cost", format: "currency" },
        { key: "garageName", label: "Garage / Workshop" },
      ];
      rows = m.items;
      break;
    }
    case "upcoming-service": {
      const s = await listMaintenanceSchedules(ctx, query.vehicleId);
      columns = [
        { key: "vehicleRegistration", label: "Vehicle" },
        { key: "title", label: "Schedule" },
        { key: "category", label: "Category" },
        { key: "nextDueDate", label: "Next Due Date" },
        { key: "nextDueOdometerKm", label: "Next Due Odometer" },
        { key: "dueState", label: "Due Status" },
      ];
      rows = s.items;
      break;
    }
    case "document-compliance":
    case "document-expiry": {
      const d = await listVehicleDocuments(ctx, query.vehicleId);
      columns = [
        { key: "vehicleRegistration", label: "Vehicle" },
        { key: "documentType", label: "Document Type" },
        { key: "documentNumber", label: "Number" },
        { key: "expiryDate", label: "Expiry Date" },
        { key: "verificationStatus", label: "Verification" },
        { key: "computedStatus", label: "Compliance Status" },
      ];
      rows =
        query.reportType === "document-expiry"
          ? d.items.filter((i: any) => ["Expired", "Expiring Soon"].includes(i.computedStatus))
          : d.items;
      break;
    }
    case "insurance-renewal": {
      const ins = await listInsurancePolicies(ctx, query.vehicleId);
      columns = [
        { key: "vehicleRegistration", label: "Vehicle" },
        { key: "insuranceCompany", label: "Insurer" },
        { key: "policyNumber", label: "Policy #" },
        { key: "insuranceType", label: "Type" },
        { key: "startDate", label: "Start" },
        { key: "expiryDate", label: "Expiry" },
        { key: "premiumPaise", label: "Premium", format: "currency" },
        { key: "computedStatus", label: "Status" },
      ];
      rows = ins.items;
      break;
    }
    case "driver-attendance": {
      const att = await listStaffAttendance(ctx, { from: query.from, to: query.to });
      columns = [
        { key: "attendanceDate", label: "Date" },
        { key: "staffName", label: "Staff Member" },
        { key: "staffRole", label: "Role" },
        { key: "status", label: "Status" },
        { key: "shiftHours", label: "Hours" },
      ];
      rows = att.items;
      break;
    }
    case "driver-salary": {
      const sal = await listStaffSalaryRecords(ctx);
      columns = [
        { key: "salaryMonth", label: "Month" },
        { key: "staffName", label: "Staff Member" },
        { key: "staffRole", label: "Role" },
        { key: "netPayablePaise", label: "Net Payable", format: "currency" },
        { key: "paidPaise", label: "Paid", format: "currency" },
        { key: "paymentStatus", label: "Status" },
      ];
      rows = sal.items;
      break;
    }
    case "driver-licence-expiry": {
      const drv = await listOwnerDrivers(ctx, {});
      columns = [
        { key: "fullName", label: "Driver Name" },
        { key: "role", label: "Role" },
        { key: "licenceNumber", label: "Licence #" },
        { key: "licenceExpiryDate", label: "Licence Expiry" },
        { key: "badgeExpiryDate", label: "Badge Expiry" },
        { key: "licenceAlert", label: "Licence Status" },
      ];
      rows = drv.items;
      break;
    }
    case "fuel-consumption": {
      const fl = await listFuelRecords(ctx, query);
      columns = [
        { key: "entryDateIst", label: "Date" },
        { key: "vehicleRegistration", label: "Vehicle" },
        { key: "fuelType", label: "Fuel Type" },
        { key: "quantity", label: "Quantity" },
        { key: "unit", label: "Unit" },
        { key: "odometerKm", label: "Odometer (km)" },
        { key: "totalCostPaise", label: "Total Cost", format: "currency" },
        { key: "anomalyFlagged", label: "Flagged" },
      ];
      rows = fl.items;
      break;
    }
    case "vehicle-mileage": {
      const fl = await listFuelRecords(ctx, query);
      columns = [
        { key: "registration", label: "Vehicle" },
        { key: "unit", label: "Unit" },
        { key: "entries", label: "Refills" },
        { key: "totalQuantity", label: "Total Quantity" },
        { key: "distanceKm", label: "Measured Distance (km)" },
        { key: "mileage", label: "Avg Mileage (km/unit)" },
        { key: "costPerKmPaise", label: "Fuel Cost/km", format: "currency" },
      ];
      rows = fl.summary.byVehicle;
      break;
    }
    case "tyre-battery": {
      const tb = await listTyresAndBatteries(ctx, query.vehicleId);
      columns = [
        { key: "type", label: "Component" },
        { key: "vehicleRegistration", label: "Vehicle" },
        { key: "brand", label: "Brand" },
        { key: "serialNumber", label: "Serial #" },
        { key: "installationDate", label: "Installed" },
        { key: "warrantyExpiryDate", label: "Warranty Expiry" },
        { key: "condition", label: "Condition" },
      ];
      rows = [
        ...tb.tyres.map((t: any) => ({ ...t, type: `Tyre (${t.installationPosition})` })),
        ...tb.batteries.map((b: any) => ({ ...b, type: `Battery (${b.batteryType})` })),
      ];
      break;
    }
    case "safety-inspection": {
      const ins = await listSafetyInspections(ctx, query.vehicleId);
      columns = [
        { key: "inspectionDateIst", label: "Date" },
        { key: "vehicleRegistration", label: "Vehicle" },
        { key: "inspectionType", label: "Type" },
        { key: "overallResult", label: "Result" },
        { key: "severity", label: "Severity" },
        { key: "dispatchBlocked", label: "Dispatch Blocked" },
      ];
      rows = ins.items;
      break;
    }
    case "vehicle-expense": {
      const ex = await listVehicleExpenses(ctx, { ...query, page: 1, limit: 1000 });
      columns = [
        { key: "expenseDate", label: "Date" },
        { key: "vehicleRegistration", label: "Vehicle" },
        { key: "category", label: "Category" },
        { key: "paidBy", label: "Paid By" },
        { key: "expenseType", label: "Type" },
        { key: "amountPaise", label: "Amount", format: "currency" },
        { key: "sourceModule", label: "Source" },
      ];
      rows = ex.items;
      break;
    }
    case "vehicle-profitability": {
      const prof = await getVehicleProfitabilityReport(ctx, {
        from: query.from,
        to: query.to,
        vehicleId: query.vehicleId,
      });
      columns = [
        { key: "registration", label: "Vehicle" },
        { key: "grossTicketRevenuePaise", label: "Gross Ticket Revenue", format: "currency" },
        { key: "ownerEarningsPaise", label: "Owner Earnings", format: "currency" },
        { key: "fuelExpensesPaise", label: "Fuel", format: "currency" },
        { key: "maintenanceExpensesPaise", label: "Maintenance", format: "currency" },
        { key: "driverStaffExpensesPaise", label: "Driver/Staff", format: "currency" },
        { key: "totalRecordedOperatingExpensesPaise", label: "Total Expenses", format: "currency" },
        { key: "estimatedOperatingProfitPaise", label: "Estimated Profit", format: "currency" },
      ];
      rows = prof.vehicles;
      break;
    }
    default: {
      // challan-toll
      const [ch, tl] = await Promise.all([
        listChallans(ctx, query.vehicleId),
        listTolls(ctx, query.vehicleId),
      ]);
      columns = [
        { key: "kind", label: "Type" },
        { key: "vehicleRegistration", label: "Vehicle" },
        { key: "date", label: "Date" },
        { key: "reference", label: "Challan # / Plaza" },
        { key: "amountPaise", label: "Amount", format: "currency" },
        { key: "status", label: "Status" },
      ];
      rows = [
        ...ch.items.map((c: any) => ({
          kind: "Traffic Challan",
          vehicleRegistration: c.vehicleRegistration,
          date: c.violationDate,
          reference: c.challanNumber,
          amountPaise: c.fineAmountPaise,
          status: c.paymentStatus,
        })),
        ...tl.items.map((t: any) => ({
          kind: "FASTag Toll",
          vehicleRegistration: t.vehicleRegistration,
          date: t.transactionDate,
          reference: t.tollPlaza,
          amountPaise: t.tollAmountPaise,
          status: t.paidBy,
        })),
      ];
      break;
    }
  }

  const term = query.search.trim().toLowerCase();
  const filtered = term
    ? rows.filter((r) =>
        Object.values(r).some((v) => String(v || "").toLowerCase().includes(term)),
      )
    : rows;

  const start = (query.page - 1) * query.limit;
  return {
    reportType: query.reportType,
    columns,
    rows: filtered.slice(start, start + query.limit),
    total: filtered.length,
    page: query.page,
    limit: query.limit,
  };
}

export async function exportPhase2ReportBuffer(
  ctx: AuthorizedOwnerContext,
  query: Parameters<typeof getPhase2FleetReport>[1] & { format: "xlsx" | "csv" | "pdf" },
): Promise<{ filename: string; contentType: string; buffer: Buffer }> {
  requireOwnerPermission(ctx, "reports:export");
  const report = await getPhase2FleetReport(ctx, { ...query, page: 1, limit: 5000 });
  const baseName = `owner-fleet-${query.reportType}-${istToday()}`;

  if (query.format === "csv") {
    const header = report.columns.map((c) => csvEscape(c.label)).join(",");
    const lines = report.rows.map((r) =>
      report.columns
        .map((c) => {
          const val = r[c.key];
          if (c.format === "currency") return csvEscape((Number(val || 0) / 100).toFixed(2));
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
    const ws = wb.addWorksheet("Fleet Report");
    ws.addRow([`CRS Owner Fleet Report — ${query.reportType}`]);
    ws.addRow([`Owner: ${ctx.profile?.name || ctx.user?.name || "Owner"}`]);
    ws.addRow([]);
    const hr = ws.addRow(report.columns.map((c) => c.label));
    hr.font = { bold: true };
    for (const r of report.rows) {
      ws.addRow(
        report.columns.map((c) => {
          const val = r[c.key];
          if (c.format === "currency") return Math.round(Number(val || 0)) / 100;
          return val ?? "";
        }),
      );
    }
    const out = await wb.xlsx.writeBuffer();
    return {
      filename: `${baseName}.xlsx`,
      contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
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
  doc.fontSize(15).fillColor("#0f2744").text(`CRS Owner Fleet Report — ${query.reportType}`);
  doc.fontSize(9).fillColor("#475569").text(`Owner: ${ctx.profile?.name || ctx.user?.name || "Owner"} | Generated ${istToday()}`);
  doc.moveDown(0.5);
  doc.fontSize(8).fillColor("#0f2744").text(report.columns.map((c) => c.label).join(" | "));
  doc.moveDown(0.2);
  for (const r of report.rows.slice(0, 200)) {
    const line = report.columns
      .map((c) => (c.format === "currency" ? inr(Number(r[c.key] || 0)) : String(r[c.key] ?? "—")))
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
