import ExcelJS from "exceljs";
import PDFDocument from "pdfkit";
import type {
  ReportBookingDetailRow,
  ReportSummaryBucket,
} from "./booking-income-report.service.js";

export type ExportScope = "summary" | "details" | "agents" | "api-partners";
export type ExportFormat = "xlsx" | "pdf";

const inr = (paise = 0) =>
  `INR ${(Number(paise || 0) / 100).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

const inrNumber = (paise = 0) => Math.round(Number(paise || 0)) / 100;

const BORDER_THIN: Partial<ExcelJS.Borders> = {
  top: { style: "thin", color: { argb: "FFE4D4D4" } },
  left: { style: "thin", color: { argb: "FFE4D4D4" } },
  bottom: { style: "thin", color: { argb: "FFE4D4D4" } },
  right: { style: "thin", color: { argb: "FFE4D4D4" } },
};

const BORDER_TOTAL: Partial<ExcelJS.Borders> = {
  top: { style: "thin", color: { argb: "FF8F1419" } },
  left: { style: "thin", color: { argb: "FFE4D4D4" } },
  bottom: { style: "double", color: { argb: "FF8F1419" } },
  right: { style: "thin", color: { argb: "FFE4D4D4" } },
};

const INR_FORMAT = "₹#,##0.00";
const INT_FORMAT = "#,##0";

function periodLabel(report: any): string {
  const f = report.appliedFilters || {};
  if (!f.from || f.from === "All history") return "All History (IST)";
  return f.from === f.to ? f.from : `${f.from} to ${f.to}`;
}

function formatFiltersLines(
  report: any,
  scope?: ExportScope,
): [string, string][] {
  const f = report.appliedFilters || {};
  const lines: [string, string][] = [
    [
      "Report Panel",
      report.mode === "admin"
        ? "Admin Platform Report"
        : `Operator Report${f.operatorName ? ` — ${f.operatorName}` : ""}`,
    ],
    [
      "Reporting Period (IST)",
      `${f.dateBasis === "journey" ? "Journey Date" : "Booking Date"}: ${f.from} to ${f.to}${f.month ? ` (Month ${f.month})` : ""}`,
    ],
  ];
  const active: string[] = [];
  if (scope === "agents") active.push("Scope: Agents Only");
  else if (scope === "api-partners") active.push("Scope: API Partners Only");
  if (f.operatorId && f.operatorName) active.push(`Operator: ${f.operatorName}`);
  else if (f.operatorId) active.push(`Operator: ${f.operatorId}`);
  if (f.channel) active.push(`Channel: ${f.channel}`);
  if (f.agentId) active.push(`Agent: ${f.agentId}`);
  if (f.partnerId) active.push(`API Partner: ${f.partnerId}`);
  if (f.vehicleId) active.push(`Vehicle: ${f.vehicleId}`);
  if (f.routeId) active.push(`Route: ${f.routeId}`);
  if (f.status) active.push(`Status: ${f.status}`);
  if (f.search) active.push(`Search: ${f.search}`);
  lines.push([
    "Applied Filters",
    active.length ? active.join("  |  ") : "None (All authorized records)",
  ]);
  lines.push([
    "Generated At (IST)",
    new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }),
  ]);
  return lines;
}

function sumBucketTotals(rows: ReportSummaryBucket[]): ReportSummaryBucket {
  return rows.reduce(
    (acc, r) => {
      acc.bookingCount += r.bookingCount;
      acc.confirmedBookings += r.confirmedBookings;
      acc.pendingBookings += r.pendingBookings;
      acc.failedBookings += r.failedBookings;
      acc.cancelledBookings += r.cancelledBookings;
      acc.seatsBooked += r.seatsBooked;
      acc.confirmedAmountPaise += r.confirmedAmountPaise || 0;
      acc.retainedCancellationPaise += r.retainedCancellationPaise || 0;
      acc.effectiveGrossPaise += r.effectiveGrossPaise || 0;
      acc.commissionPaise += r.commissionPaise || 0;
      acc.commissionReversedPaise += r.commissionReversedPaise || 0;
      acc.netPayablePaise += r.netPayablePaise || 0;
      acc.platformIncomePaise += r.platformIncomePaise || 0;
      return acc;
    },
    {
      id: "total",
      name: "TOTAL",
      bookingCount: 0,
      confirmedBookings: 0,
      pendingBookings: 0,
      failedBookings: 0,
      cancelledBookings: 0,
      seatsBooked: 0,
      confirmedAmountPaise: 0,
      retainedCancellationPaise: 0,
      effectiveGrossPaise: 0,
      commissionPaise: 0,
      commissionReversedPaise: 0,
      refundAmountPaise: 0,
      netPayablePaise: 0,
      platformIncomePaise: 0,
      pendingAmountPaise: 0,
      failedAmountPaise: 0,
    } satisfies ReportSummaryBucket,
  );
}

function colLetter(n: number): string {
  let s = "";
  let num = n;
  while (num > 0) {
    const rem = (num - 1) % 26;
    s = String.fromCharCode(65 + rem) + s;
    num = Math.floor((num - 1) / 26);
  }
  return s;
}

function attachProfessionalHeader(
  ws: ExcelJS.Worksheet,
  sheetTitle: string,
  colCount: number,
  report: any,
  scope?: ExportScope,
) {
  const span = Math.max(colCount, 9);
  const endCol = colLetter(span);
  const titleRow = ws.addRow([sheetTitle]);
  titleRow.height = 30;
  ws.mergeCells(`A${titleRow.number}:${endCol}${titleRow.number}`);
  const titleCell = titleRow.getCell(1);
  titleCell.font = {
    name: "Calibri",
    size: 14,
    bold: true,
    color: { argb: "FFFFFFFF" },
  };
  titleCell.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FF8F1419" },
  };
  titleCell.alignment = { vertical: "middle", horizontal: "left", indent: 1 };

  const metaLines: [string, string][] = [
    ...formatFiltersLines(report, scope),
    ["Note", report.disclaimer],
  ];

  for (const [k, v] of metaLines) {
    const row = ws.addRow([k, v]);
    const isNote = k === "Note";
    row.height = isNote ? 30 : 20;
    ws.mergeCells(`B${row.number}:${endCol}${row.number}`);
    const keyCell = row.getCell(1);
    keyCell.font = {
      name: "Calibri",
      size: 10,
      bold: true,
      color: { argb: "FF4B3838" },
    };
    keyCell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FFFAF4F4" },
    };
    keyCell.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
    keyCell.border = BORDER_THIN;

    for (let c = 2; c <= span; c++) {
      row.getCell(c).border = BORDER_THIN;
    }
    const valCell = row.getCell(2);
    valCell.font = {
      name: "Calibri",
      size: isNote ? 9.5 : 10,
      italic: isNote,
      color: { argb: isNote ? "FF594A48" : "FF1F1717" },
    };
    valCell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FFFFFFFF" },
    };
    valCell.alignment = {
      vertical: "middle",
      horizontal: "left",
      wrapText: true,
    };
  }

  ws.addRow([]);
}

function addSummarySheetTable(
  ws: ExcelJS.Worksheet,
  title: string,
  buckets: ReportSummaryBucket[],
  includeFinance: boolean,
  includePlatformIncome: boolean,
  dateWindow: string,
  totals?: ReportSummaryBucket,
  firstColumnLabel = "Name",
) {
  const headers = [
    firstColumnLabel,
    "Type",
    "Date Period (IST)",
    "Confirmed",
    "Seats",
    "Pend / Fail / Canc",
    ...(includeFinance
      ? [
          "Booking Amount (INR)",
          "Commission (INR)",
          "Net Amount (INR)",
          ...(includePlatformIncome ? ["CRS Platform Fee (INR)"] : []),
        ]
      : []),
  ];
  const colCount = headers.length;
  const endCol = colLetter(colCount);

  const secRow = ws.addRow([title]);
  secRow.height = 24;
  ws.mergeCells(`A${secRow.number}:${endCol}${secRow.number}`);
  const secCell = secRow.getCell(1);
  secCell.font = {
    name: "Calibri",
    size: 11.5,
    bold: true,
    color: { argb: "FF8F1419" },
  };
  secCell.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FFFDF2F2" },
  };
  secCell.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
  for (let c = 1; c <= colCount; c++) {
    secRow.getCell(c).border = {
      top: { style: "thin", color: { argb: "FFE4B4B5" } },
      bottom: { style: "medium", color: { argb: "FFA41015" } },
      left: { style: "thin", color: { argb: "FFE4B4B5" } },
      right: { style: "thin", color: { argb: "FFE4B4B5" } },
    };
  }

  const headerRow = ws.addRow(headers);
  headerRow.height = 30;
  headerRow.eachCell((cell, colNumber) => {
    const isNumeric = colNumber === 4 || colNumber === 5 || colNumber >= 7;
    cell.font = {
      name: "Calibri",
      size: 10,
      bold: true,
      color: { argb: "FFFFFFFF" },
    };
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FF4B3838" },
    };
    cell.alignment = {
      vertical: "middle",
      horizontal: isNumeric ? "right" : "left",
      wrapText: true,
    };
    cell.border = BORDER_THIN;
  });

  const amountCol = includeFinance ? 7 : -1;
  const commCol = includeFinance ? 8 : -1;
  const netCol = includeFinance ? 9 : -1;

  const pushBucket = (b: ReportSummaryBucket, idx: number, isTotal = false) => {
    const statusText = `${b.pendingBookings}P / ${b.failedBookings}F / ${b.cancelledBookings}C`;
    const row = ws.addRow([
      b.name,
      isTotal ? "-" : b.subtitle || b.channel || "-",
      dateWindow,
      b.confirmedBookings,
      b.seatsBooked,
      statusText,
      ...(includeFinance
        ? [
            inrNumber(b.effectiveGrossPaise ?? b.confirmedAmountPaise),
            inrNumber(b.commissionPaise),
            inrNumber(b.netPayablePaise),
            ...(includePlatformIncome ? [inrNumber(b.platformIncomePaise)] : []),
          ]
        : []),
    ]);
    row.height = isTotal ? 23 : 21;
    const bgColor = isTotal
      ? "FFFDF0F0"
      : idx % 2 === 1
        ? "FFFCF8F8"
        : "FFFFFFFF";

    row.eachCell((cell, colNumber) => {
      const isCount = colNumber === 4 || colNumber === 5;
      const isMoney = includeFinance && colNumber >= amountCol;
      let fontColor = "FF1F1717";
      let bold = isTotal || colNumber === 1;
      if (colNumber === commCol) fontColor = "FF991B1B";
      if (colNumber === netCol) {
        fontColor = "FF065F46";
        bold = true;
      }

      cell.font = {
        name: "Calibri",
        size: isTotal ? 10.5 : 10,
        bold,
        color: { argb: fontColor },
      };
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: bgColor },
      };
      cell.border = isTotal ? BORDER_TOTAL : BORDER_THIN;
      cell.alignment = {
        vertical: "middle",
        horizontal: isCount || isMoney ? "right" : "left",
      };
      if (isCount) cell.numFmt = INT_FORMAT;
      if (isMoney) cell.numFmt = INR_FORMAT;
    });
  };

  if (!buckets.length) {
    const emptyRow = ws.addRow(["No matching records found for this section."]);
    ws.mergeCells(`A${emptyRow.number}:${endCol}${emptyRow.number}`);
    emptyRow.height = 20;
    emptyRow.getCell(1).font = {
      name: "Calibri",
      size: 10,
      italic: true,
      color: { argb: "FF6B5B59" },
    };
    emptyRow.getCell(1).border = BORDER_THIN;
  } else {
    buckets.forEach((b, idx) => pushBucket(b, idx));
    if (totals) pushBucket({ ...totals, name: "TOTAL" }, buckets.length, true);
  }

  ws.addRow([]);
  return headerRow.number;
}

function addLineByLineBookingsTable(
  ws: ExcelJS.Worksheet,
  report: any,
  includeFinance: boolean,
  includePlatformIncome: boolean,
  sectionTitle?: string,
  overrideBookings?: ReportBookingDetailRow[],
  overrideTotals?: ReportSummaryBucket | null,
) {
  const isAdmin = report.mode === "admin";
  const headers = [
    "Date (IST)",
    "Agent / Actor Name",
    ...(isAdmin ? ["Operator"] : []),
    "Channel",
    "PNR / Booking Ref",
    "Journey Date & Route",
    "Seats",
    "Status",
    ...(includeFinance
      ? [
          "Amount (INR)",
          "Commission (INR)",
          "Net Amount (INR)",
          ...(includePlatformIncome ? ["CRS Fee (INR)"] : []),
        ]
      : []),
  ];
  const colCount = headers.length;
  const endCol = colLetter(colCount);

  if (sectionTitle) {
    const secRow = ws.addRow([sectionTitle]);
    secRow.height = 24;
    ws.mergeCells(`A${secRow.number}:${endCol}${secRow.number}`);
    const secCell = secRow.getCell(1);
    secCell.font = {
      name: "Calibri",
      size: 11.5,
      bold: true,
      color: { argb: "FF8F1419" },
    };
    secCell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FFFDF2F2" },
    };
    secCell.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
    for (let c = 1; c <= colCount; c++) {
      secRow.getCell(c).border = {
        top: { style: "thin", color: { argb: "FFE4B4B5" } },
        bottom: { style: "medium", color: { argb: "FFA41015" } },
        left: { style: "thin", color: { argb: "FFE4B4B5" } },
        right: { style: "thin", color: { argb: "FFE4B4B5" } },
      };
    }
  }

  const headerRow = ws.addRow(headers);
  headerRow.height = 30;
  headerRow.eachCell((cell, colNumber) => {
    const isMoney = headers[colNumber - 1].includes("(INR)");
    cell.font = {
      name: "Calibri",
      size: 10,
      bold: true,
      color: { argb: "FFFFFFFF" },
    };
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FF4B3838" },
    };
    cell.alignment = {
      vertical: "middle",
      horizontal: isMoney ? "right" : "left",
      wrapText: true,
    };
    cell.border = BORDER_THIN;
  });

  const amountIdx = headers.indexOf("Amount (INR)") + 1;
  const commIdx = headers.indexOf("Commission (INR)") + 1;
  const netIdx = headers.indexOf("Net Amount (INR)") + 1;

  const bookings: ReportBookingDetailRow[] =
    overrideBookings ?? (report.bookings || []);
  if (!bookings.length) {
    const emptyRow = ws.addRow(["No matching bookings found for this period."]);
    ws.mergeCells(`A${emptyRow.number}:${endCol}${emptyRow.number}`);
    emptyRow.height = 20;
    emptyRow.getCell(1).font = {
      name: "Calibri",
      size: 10,
      italic: true,
      color: { argb: "FF6B5B59" },
    };
    emptyRow.getCell(1).border = BORDER_THIN;
  } else {
    bookings.forEach((b, idx) => {
      const pnrRef =
        b.pnr && b.pnr !== "Not issued"
          ? `${b.pnr} (${b.reference})`
          : b.reference;
      const journeyRoute = `${b.journeyDateIst} · ${b.vehicleRegistration} · ${b.routeName}`;
      const seatsText = `${b.seatCount} (${b.seats.join(", ")})`;
      const row = ws.addRow([
        b.bookingDateIst,
        b.agentName || b.partnerName || b.actorName,
        ...(isAdmin ? [b.operatorName] : []),
        b.channelLabel,
        pnrRef,
        journeyRoute,
        seatsText,
        b.status,
        ...(includeFinance
          ? [
              inrNumber(
                b.status === "Cancelled" && b.retainedCancellationPaise
                  ? b.retainedCancellationPaise
                  : b.bookingAmountPaise,
              ),
              inrNumber(b.commissionPaise),
              inrNumber(b.netAmountPaise),
              ...(includePlatformIncome
                ? [inrNumber(b.platformIncomePaise)]
                : []),
            ]
          : []),
      ]);
      row.height = 21;
      const bgColor = idx % 2 === 1 ? "FFFCF8F8" : "FFFFFFFF";
      row.eachCell((cell, colNumber) => {
        const isMoney = amountIdx > 0 && colNumber >= amountIdx;
        let fontColor = "FF1F1717";
        let bold = colNumber === 2;
        if (colNumber === commIdx) fontColor = "FF991B1B";
        if (colNumber === netIdx) {
          fontColor = "FF065F46";
          bold = true;
        }
        cell.font = {
          name: "Calibri",
          size: 10,
          bold,
          color: { argb: fontColor },
        };
        cell.fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: bgColor },
        };
        cell.border = BORDER_THIN;
        cell.alignment = {
          vertical: "middle",
          horizontal: isMoney ? "right" : "left",
        };
        if (isMoney) cell.numFmt = INR_FORMAT;
      });
    });

    const t = overrideTotals !== undefined ? overrideTotals : report.totals;
    if (t) {
      const totalRow = ws.addRow([
        "TOTAL",
        `${bookings.length} bookings`,
        ...(isAdmin ? [""] : []),
        "",
        "",
        "",
        `${t.seatsBooked} seats`,
        `Conf: ${t.confirmedBookings}`,
        ...(includeFinance
          ? [
              inrNumber(t.effectiveGrossPaise ?? t.confirmedAmountPaise),
              inrNumber(t.commissionPaise),
              inrNumber(t.netPayablePaise),
              ...(includePlatformIncome
                ? [inrNumber(t.platformIncomePaise)]
                : []),
            ]
          : []),
      ]);
      totalRow.height = 23;
      totalRow.eachCell((cell, colNumber) => {
        const isMoney = amountIdx > 0 && colNumber >= amountIdx;
        cell.font = {
          name: "Calibri",
          size: 10.5,
          bold: true,
          color: { argb: colNumber === netIdx ? "FF065F46" : "FF1F1717" },
        };
        cell.fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: "FFFDF0F0" },
        };
        cell.border = BORDER_TOTAL;
        cell.alignment = {
          vertical: "middle",
          horizontal: isMoney ? "right" : "left",
        };
        if (isMoney) cell.numFmt = INR_FORMAT;
      });
    }
  }

  ws.addRow([]);
  return headerRow.number;
}

function finalizeSheetLayout(ws: ExcelJS.Worksheet) {
  ws.pageSetup = {
    orientation: "landscape",
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    paperSize: 9,
  };

  ws.columns.forEach((col, index) => {
    let maxLen = index <= 1 ? 18 : 12;
    col.eachCell?.({ includeEmpty: false }, (cell) => {
      if (cell.isMerged) return;
      const raw = cell.value;
      const text =
        typeof raw === "number"
          ? cell.numFmt === INR_FORMAT
            ? `₹${raw.toLocaleString("en-IN", { minimumFractionDigits: 2 })}`
            : String(raw)
          : String(raw ?? "");
      if (text.length > maxLen) {
        maxLen = Math.min(text.length + 3, 36);
      }
    });
    col.width = Math.max(maxLen, 12);
  });
}

export async function exportReportWorkbook(
  report: any,
  scope: ExportScope,
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "AIBUS CRS";
  wb.created = new Date();
  const includeFinance = !report.financeRestricted;
  const includePlatformIncome = includeFinance && report.mode === "admin";
  const dateWindow = periodLabel(report);
  const summaryCols = includeFinance ? (includePlatformIncome ? 10 : 9) : 6;
  const detailsCols = includeFinance
    ? includePlatformIncome
      ? 12
      : 10
    : 8;

  if (scope === "summary") {
    const ws = wb.addWorksheet("Summary");
    attachProfessionalHeader(
      ws,
      "CRS Booking & Income Report — Summary & Line-by-Line Statement",
      Math.max(summaryCols, detailsCols),
      report,
    );

    const agentRows: ReportSummaryBucket[] = report.byAgent || [];
    addSummarySheetTable(
      ws,
      "Agent-wise Line-by-Line Summary (Name, Date Period, Commission & Net Amount)",
      agentRows,
      includeFinance,
      includePlatformIncome,
      dateWindow,
      sumBucketTotals(agentRows),
      "Agent Name",
    );

    addLineByLineBookingsTable(
      ws,
      report,
      includeFinance,
      includePlatformIncome,
      "Bookings Line-by-Line (Date, Name, Amount, Commission & Net Amount)",
    );

    addSummarySheetTable(
      ws,
      "Channel-wise Summary",
      report.byChannel || [],
      includeFinance,
      includePlatformIncome,
      dateWindow,
      report.totals,
      "Channel",
    );

    if (report.byOperator) {
      addSummarySheetTable(
        ws,
        "Operator-wise Summary",
        report.byOperator,
        includeFinance,
        includePlatformIncome,
        dateWindow,
        undefined,
        "Operator",
      );
    }

    const partnerRows: ReportSummaryBucket[] = report.byApiPartner || [];
    if (partnerRows.length) {
      addSummarySheetTable(
        ws,
        "API Partner Summary",
        partnerRows,
        includeFinance,
        includePlatformIncome,
        dateWindow,
        sumBucketTotals(partnerRows),
        "API Partner",
      );
    }

    addSummarySheetTable(
      ws,
      "Vehicle-wise Summary",
      report.byVehicle || [],
      includeFinance,
      includePlatformIncome,
      dateWindow,
      undefined,
      "Vehicle",
    );

    addSummarySheetTable(
      ws,
      "Route-wise Summary",
      report.byRoute || [],
      includeFinance,
      includePlatformIncome,
      dateWindow,
      undefined,
      "Route",
    );

    const agentSheet = wb.addWorksheet("Agent-wise Report");
    attachProfessionalHeader(
      agentSheet,
      "CRS Agent-wise Bookings, Commission & Net Payable",
      summaryCols,
      report,
    );
    const agentHdr = addSummarySheetTable(
      agentSheet,
      "Agent Line-by-Line Summary",
      agentRows,
      includeFinance,
      includePlatformIncome,
      dateWindow,
      sumBucketTotals(agentRows),
      "Agent Name",
    );
    agentSheet.views = [
      { state: "frozen", ySplit: agentHdr, showGridLines: true },
    ];

    const detailsSheet = wb.addWorksheet("Booking Details");
    attachProfessionalHeader(
      detailsSheet,
      "CRS Line-by-Line Booking Statement",
      detailsCols,
      report,
    );
    const detHdr = addLineByLineBookingsTable(
      detailsSheet,
      report,
      includeFinance,
      includePlatformIncome,
    );
    detailsSheet.views = [
      { state: "frozen", ySplit: detHdr, showGridLines: true },
    ];
  } else if (scope === "agents") {
    const ws = wb.addWorksheet("Agent-wise Report");
    attachProfessionalHeader(
      ws,
      "CRS Agent-wise Booking & Commission Report",
      Math.max(summaryCols, detailsCols),
      report,
      scope,
    );
    const rows: ReportSummaryBucket[] = report.byAgent || [];
    const agentTotals = sumBucketTotals(rows);
    const hdr = addSummarySheetTable(
      ws,
      "Agent Line-by-Line Summary",
      rows,
      includeFinance,
      includePlatformIncome,
      dateWindow,
      agentTotals,
      "Agent Name",
    );
    const agentBookings: ReportBookingDetailRow[] = (
      report.bookings || []
    ).filter((b: ReportBookingDetailRow) => b.channel === "agent");
    addLineByLineBookingsTable(
      ws,
      report,
      includeFinance,
      includePlatformIncome,
      "Agent Bookings Line-by-Line (Date, Agent Name, Amount, Commission & Net Amount)",
      agentBookings,
      agentTotals,
    );
    ws.views = [{ state: "frozen", ySplit: hdr, showGridLines: true }];
  } else if (scope === "api-partners") {
    const ws = wb.addWorksheet("API Partner Report");
    attachProfessionalHeader(
      ws,
      "CRS API Partner Booking & Income Report",
      Math.max(summaryCols, detailsCols),
      report,
      scope,
    );
    const rows: ReportSummaryBucket[] = report.byApiPartner || [];
    const partnerTotals = sumBucketTotals(rows);
    const hdr = addSummarySheetTable(
      ws,
      "API Partner Line-by-Line Summary",
      rows,
      includeFinance,
      includePlatformIncome,
      dateWindow,
      partnerTotals,
      "API Partner",
    );
    const partnerBookings: ReportBookingDetailRow[] = (
      report.bookings || []
    ).filter((b: ReportBookingDetailRow) => b.channel === "api_partner");
    addLineByLineBookingsTable(
      ws,
      report,
      includeFinance,
      includePlatformIncome,
      "API Partner Bookings Line-by-Line (Date, Partner Name, Amount, Commission & Net Amount)",
      partnerBookings,
      partnerTotals,
    );
    ws.views = [{ state: "frozen", ySplit: hdr, showGridLines: true }];
  } else {
    const ws = wb.addWorksheet("Booking Details");
    attachProfessionalHeader(
      ws,
      "CRS Line-by-Line Booking & Income Statement",
      detailsCols,
      report,
      scope,
    );
    const hdr = addLineByLineBookingsTable(
      ws,
      report,
      includeFinance,
      includePlatformIncome,
    );
    ws.views = [{ state: "frozen", ySplit: hdr, showGridLines: true }];
  }

  for (const sheet of wb.worksheets) {
    finalizeSheetLayout(sheet);
  }

  const arrayBuffer = await wb.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}

export async function exportReportPdf(
  report: any,
  scope: ExportScope,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: "A4",
      layout: "landscape",
      margin: 30,
      bufferPages: true,
    });
    const chunks: Buffer[] = [];
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    const includeFinance = !report.financeRestricted;
    const includePlatform = includeFinance && report.mode === "admin";
    const pageWidth = doc.page.width - 60;

    const titleMap: Record<ExportScope, string> = {
      summary: "Booking & Income Summary Report",
      details: "Detailed Booking & Income Report",
      agents: "Agent-wise Booking & Commission Report",
      "api-partners": "API Partner Booking & Income Report",
    };

    doc
      .fontSize(15)
      .fillColor("#8f1419")
      .text(`CRS Central Reservation System — ${titleMap[scope]}`);
    doc.moveDown(0.3);
    doc.fontSize(8.5).fillColor("#333333");
    for (const [label, value] of formatFiltersLines(report)) {
      doc.text(`${label}: ${value}`);
    }
    doc.fontSize(8).fillColor("#555555").text(report.disclaimer);
    if (includePlatform) {
      doc.text(report.platformIncomeDisclaimer);
    }
    doc.moveDown(0.5);

    const totals: ReportSummaryBucket = report.totals;
    if (totals) {
      doc.fontSize(9).fillColor("#111111");
      const kpiText = [
        `Bookings: ${totals.bookingCount} (Confirmed: ${totals.confirmedBookings}, Pending: ${totals.pendingBookings}, Failed: ${totals.failedBookings}, Cancelled: ${totals.cancelledBookings})`,
        `Seats Booked: ${totals.seatsBooked}`,
        ...(includeFinance
          ? [
              `Confirmed Sales: ${inr(totals.confirmedAmountPaise)}`,
              `Commission: ${inr(totals.commissionPaise)}`,
              `Net Payable (Calc.): ${inr(totals.netPayablePaise)}`,
              ...(includePlatform
                ? [`CRS Platform Income: ${inr(totals.platformIncomePaise)}`]
                : []),
            ]
          : ["Financial amounts restricted"]),
      ].join("  |  ");
      doc.text(kpiText);
      doc.moveDown(0.6);
    }

    const drawTable = (
      sectionTitle: string,
      cols: { label: string; width: number }[],
      rows: string[][],
    ) => {
      if (doc.y > doc.page.height - 90) doc.addPage();
      doc.fontSize(10.5).fillColor("#8f1419").text(sectionTitle);
      doc.moveDown(0.25);

      const drawHeader = () => {
        const y = doc.y;
        doc.rect(30, y, pageWidth, 16).fill("#fdf5f5");
        doc.fillColor("#1f1717").fontSize(7.8);
        let x = 32;
        for (const col of cols) {
          doc.text(col.label, x, y + 4, {
            width: col.width - 4,
            ellipsis: true,
          });
          x += col.width;
        }
        doc.y = y + 18;
      };

      drawHeader();
      doc.fontSize(7.6).fillColor("#222222");
      if (!rows.length) {
        doc.text("No matching records.", 32, doc.y + 3);
        doc.moveDown(1);
        return;
      }

      for (const cells of rows) {
        if (doc.y > doc.page.height - 52) {
          doc.addPage();
          drawHeader();
          doc.fontSize(7.6).fillColor("#222222");
        }
        const y = doc.y;
        let x = 32;
        for (let i = 0; i < cols.length; i++) {
          doc.text(cells[i] ?? "", x, y + 2, {
            width: cols[i].width - 4,
            height: 12,
            ellipsis: true,
          });
          x += cols[i].width;
        }
        doc.y = y + 14;
        doc
          .moveTo(30, doc.y)
          .lineTo(30 + pageWidth, doc.y)
          .strokeColor("#eadada")
          .lineWidth(0.5)
          .stroke();
      }
      doc.moveDown(0.8);
    };

    const summaryCols = [
      { label: "Name", width: 170 },
      { label: "Bookings", width: 55 },
      { label: "Conf.", width: 45 },
      { label: "Pend.", width: 45 },
      { label: "Fail", width: 40 },
      { label: "Canc.", width: 45 },
      { label: "Seats", width: 45 },
      ...(includeFinance
        ? [
            { label: "Confirmed Sales", width: 92 },
            { label: "Commission", width: 82 },
            { label: "Net Payable", width: 92 },
            ...(includePlatform
              ? [{ label: "Platform Income", width: 70 }]
              : []),
          ]
        : []),
    ];

    const mapBucketRow = (b: ReportSummaryBucket): string[] => [
      b.name,
      String(b.bookingCount),
      String(b.confirmedBookings),
      String(b.pendingBookings),
      String(b.failedBookings),
      String(b.cancelledBookings),
      String(b.seatsBooked),
      ...(includeFinance
        ? [
            inr(b.confirmedAmountPaise),
            inr(b.commissionPaise),
            inr(b.netPayablePaise),
            ...(includePlatform ? [inr(b.platformIncomePaise)] : []),
          ]
        : []),
    ];

    const detailCols = [
      { label: "Ref / PNR", width: 105 },
      ...(report.mode === "admin" ? [{ label: "Operator", width: 80 }] : []),
      { label: "Book Date", width: 58 },
      { label: "Journey", width: 58 },
      { label: "Vehicle", width: 65 },
      { label: "Route", width: 95 },
      { label: "Seats", width: 42 },
      { label: "Channel / Actor", width: 92 },
      { label: "Status", width: 58 },
      ...(includeFinance
        ? [
            { label: "Amount", width: 60 },
            { label: "Comm.", width: 54 },
            { label: "Net", width: 60 },
          ]
        : []),
    ];
    const drawDetailTable = (title: string, rows: ReportBookingDetailRow[]) =>
      drawTable(
        title,
        detailCols,
        rows.map((b: ReportBookingDetailRow) => [
          `${b.pnr !== "Not issued" ? b.pnr : b.reference}`,
          ...(report.mode === "admin" ? [b.operatorName] : []),
          b.bookingDateIst,
          b.journeyDateIst,
          b.vehicleRegistration,
          b.routeName,
          b.seats.join(","),
          `${b.channelLabel}: ${b.actorName}`,
          b.status,
          ...(includeFinance
            ? [
                inr(
                  b.status === "Cancelled" && b.retainedCancellationPaise
                    ? b.retainedCancellationPaise
                    : b.bookingAmountPaise,
                ),
                inr(b.commissionPaise),
                inr(b.netAmountPaise),
              ]
            : []),
        ]),
      );

    if (scope === "summary") {
      drawTable(
        "Agent-wise Summary",
        summaryCols,
        (report.byAgent || []).map(mapBucketRow),
      );
      drawTable(
        "Channel-wise Summary",
        summaryCols,
        (report.byChannel || []).map(mapBucketRow),
      );
      if (report.byOperator) {
        drawTable(
          "Operator-wise Summary",
          summaryCols,
          report.byOperator.map(mapBucketRow),
        );
      }
      drawTable(
        "API Partner Summary",
        summaryCols,
        (report.byApiPartner || []).map(mapBucketRow),
      );
      drawTable(
        "Vehicle-wise Summary",
        summaryCols,
        (report.byVehicle || []).map(mapBucketRow),
      );
      drawTable(
        "Route-wise Summary",
        summaryCols,
        (report.byRoute || []).map(mapBucketRow),
      );
    } else if (scope === "agents") {
      drawTable(
        "Agent-wise Report (Net Payable After Commission & Cancellations)",
        summaryCols,
        (report.byAgent || []).map(mapBucketRow),
      );
      drawDetailTable(
        "Agent Booking Details",
        (report.bookings || []).filter(
          (b: ReportBookingDetailRow) => b.channel === "agent",
        ),
      );
    } else if (scope === "api-partners") {
      drawTable(
        "API Partner-wise Report",
        summaryCols,
        (report.byApiPartner || []).map(mapBucketRow),
      );
      drawDetailTable(
        "API Partner Booking Details",
        (report.bookings || []).filter(
          (b: ReportBookingDetailRow) => b.channel === "api_partner",
        ),
      );
    } else {
      drawDetailTable("Booking Details", report.bookings || []);
    }

    doc.end();
  });
}
