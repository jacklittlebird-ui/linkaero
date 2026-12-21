/**
 * Security Irregularity Report: the single place that maps a saved report to
 *  - the printed form (Security Irregularity Report V.01, 14Jun2023), and
 *  - the AVSEC Occurrences Reporting System register (Excel).
 */

export type InvolvedStaff = { name: string; position: string };

export type IrregularityRow = {
  id: string;
  report_id: string;
  flight_no: string;
  airline: string;
  station: string;
  incident_date: string;
  severity: string;
  category: string;
  status: string;
  description: string;
  reported_by: string;
  assigned_to: string;
  resolution: string;
  resolved_at: string | null;
  created_at: string;
  registration: string;
  place_of_irregularity: string;
  incident_time: string;
  involved_staff: InvolvedStaff[] | null;
  reporting_date: string | null;
  reported_source: string;
  report_type: string;
  investigation_required: string;
  closed_by: string;
};

export const REPORT_SOURCES = ["Airline", "Staff", "Other"];
export const REPORT_TYPES = ["Report", "Complaint"];
export const YES_NO = ["Yes", "No"];
/** Names offered for "Closed by", as listed in the register's lookup sheet. */
export const CLOSED_BY_NAMES = ["Ahmed Kawy", "Ahmed Arafa", "Abdelrahman Ibrahim"];
/** The printed form always shows at least this many involved-staff lines. */
export const STAFF_LINES = 4;

export const REGISTER_SHEET = "Security Irregularity reporting";
export const REGISTER_HEADERS = [
  "Serial", "STN", "Date", "Flight No.", "Reporting Date ", "Airline/ Staff/ Other",
  "Report/ Complaint", "Description ", "Actions Taken ", "Investigation Required ", "Closed by",
] as const;

export function involvedStaff(r: Pick<IrregularityRow, "involved_staff">): InvolvedStaff[] {
  const list = Array.isArray(r.involved_staff) ? r.involved_staff : [];
  return list
    .map((s) => ({ name: String(s?.name ?? "").trim(), position: String(s?.position ?? "").trim() }))
    .filter((s) => s.name || s.position);
}

/** Staff lines for the form: the saved staff padded with blank lines up to the form's four. */
export function staffLines(r: Pick<IrregularityRow, "involved_staff">): InvolvedStaff[] {
  const list = involvedStaff(r);
  while (list.length < STAFF_LINES) list.push({ name: "", position: "" });
  return list;
}

/** Filters irregularity reports by inclusive incident_date range (YYYY-MM-DD). */
export function filterByDateRange<T extends Pick<IrregularityRow, "incident_date">>(
  rows: T[],
  fromDate: string,
  toDate: string,
): T[] {
  if (!fromDate && !toDate) return rows;
  return rows.filter((r) => {
    const d = String(r.incident_date || "").slice(0, 10);
    if (fromDate && (!d || d < fromDate)) return false;
    if (toDate && (!d || d > toDate)) return false;
    return true;
  });
}

const isoDay = (v?: string | null) => {
  const m = String(v ?? "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : "";
};

export type RegisterRow = {
  serial: number;
  station: string;
  date: string; // ISO day or ""
  flightNo: string;
  reportingDate: string; // ISO day or ""
  source: string;
  reportType: string;
  description: string;
  actionsTaken: string;
  investigationRequired: string;
  closedBy: string;
  report: IrregularityRow;
};

/** Register lines grouped by station, then reporting date, with a stable tie-breaker. */
export function registerRows(reports: IrregularityRow[]): RegisterRow[] {
  const sorted = [...reports].sort((a, b) => {
    return (a.station || "").localeCompare(b.station || "")
      || (isoDay(a.reporting_date) || isoDay(a.created_at)).localeCompare(isoDay(b.reporting_date) || isoDay(b.created_at))
      || String(a.created_at || "").localeCompare(String(b.created_at || ""))
      || a.report_id.localeCompare(b.report_id);
  });
  return sorted.map((r, i) => ({
    serial: i + 1,
    station: r.station || "",
    date: isoDay(r.incident_date),
    flightNo: r.flight_no || "",
    reportingDate: isoDay(r.reporting_date) || isoDay(r.created_at),
    source: r.reported_source || "",
    reportType: r.report_type || "",
    description: r.description || "",
    actionsTaken: r.resolution || "",
    investigationRequired: r.investigation_required || "",
    closedBy: r.closed_by || "",
    report: r,
  }));
}

const utcDate = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
};

/** Builds the register workbook with the same sheet, columns and formatting as the AVSEC file. */
export async function buildRegisterWorkbook(reports: IrregularityRow[]) {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(REGISTER_SHEET, {
    views: [{ state: "frozen", ySplit: 2, zoomScale: 130 }],
    pageSetup: { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  });
  const widths = [6.71, 15.71, 14.29, 12, 9.14, 10.71, 13.29, 31.29, 20.29, 135.71, 68.57, 30.71, 23.57];
  widths.forEach((w, i) => { ws.getColumn(i + 1).width = w; });

  const thin = { style: "thin" as const };
  const border = { top: thin, left: thin, bottom: thin, right: thin };
  const BLUE = "FF99CCFF";
  const GREEN = "FFCCFFCC";
  // Header cells: B..M, with "Flight No." spanning E:F.
  const headerCols = [2, 3, 4, 5, 7, 8, 9, 10, 11, 12, 13];
  const headerStyle: Record<number, { fill?: string; font: string; color?: string }> = {
    2: { fill: BLUE, font: "Verdana" }, 3: { fill: BLUE, font: "Verdana" }, 4: { fill: BLUE, font: "Verdana" },
    5: { fill: BLUE, font: "Verdana" }, 7: { fill: BLUE, font: "Verdana" },
    8: { fill: GREEN, font: "Verdana", color: "FFFF0000" }, 9: { fill: GREEN, font: "Verdana" }, 10: { fill: GREEN, font: "Verdana" },
    11: { font: "Arial" }, 12: { fill: "FFFFFFFF", font: "Arial" }, 13: { font: "Verdana" },
  };
  ws.getRow(1).height = 20.25;
  const head = ws.getRow(2);
  head.height = 28.35;
  ws.mergeCells("E2:F2");
  headerCols.forEach((col, i) => {
    const c = head.getCell(col);
    const st = headerStyle[col];
    c.value = REGISTER_HEADERS[i];
    c.font = { name: st.font, size: 10, bold: true, ...(st.color ? { color: { argb: st.color } } : {}) };
    c.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
    c.border = border;
    if (st.fill) c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: st.fill } };
  });
  head.getCell(6).border = border;
  const staffCount = Math.max(STAFF_LINES, ...reports.map(r => involvedStaff(r).length));
  const extraHeaders = ["Report ID", "Registration", "Airline", "Place of Irregularity", "Time (HH:MM)", "Severity", "Category", "Status", "Completed by", "Assigned To",
    ...Array.from({ length: staffCount }, (_, i) => [`Involved staff ${i + 1} name`, `Involved staff ${i + 1} position`]).flat()];
  extraHeaders.forEach((title, i) => {
    const col = 14 + i;
    ws.getColumn(col).width = 28;
    const c = head.getCell(col);
    c.value = title;
    c.font = { name: "Verdana", size: 10, bold: true };
    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: BLUE } };
    c.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
    c.border = border;
  });

  const rows = registerRows(reports);
  const DATE_FMT = "[$-409]d\\-mmm\\-yy;@";
  const lastRow = Math.max(101, rows.length + 2);
  for (let n = 3; n <= lastRow; n++) {
    const r = rows[n - 3];
    const row = ws.getRow(n);
    row.height = 78;
    if (r) {
      row.getCell(2).value = r.serial;
      row.getCell(3).value = r.station;
      row.getCell(4).value = r.date ? utcDate(r.date) : null;
      row.getCell(5).value = r.flightNo;
      row.getCell(7).value = r.reportingDate ? utcDate(r.reportingDate) : null;
      row.getCell(8).value = r.source;
      row.getCell(9).value = r.reportType;
      row.getCell(10).value = r.description;
      row.getCell(11).value = r.actionsTaken;
      row.getCell(12).value = r.investigationRequired;
      row.getCell(13).value = r.closedBy;
    }
    ws.mergeCells(n, 5, n, 6);
    for (let col = 2; col <= 13; col++) {
      const c = row.getCell(col);
      c.font = { name: "Verdana", size: col === 12 ? 10 : 9 };
      c.alignment = { horizontal: "center", vertical: "middle", wrapText: col === 10 || col === 11 };
      c.border = border;
    }
    if (r) {
      const d = r.report;
      const staff = involvedStaff(d);
      const values = [d.report_id, d.registration, d.airline, d.place_of_irregularity, d.incident_time, d.severity, d.category, d.status, d.reported_by, d.assigned_to,
        ...Array.from({ length: staffCount }, (_, i) => [staff[i]?.name || "", staff[i]?.position || ""]).flat()];
      values.forEach((value, i) => { row.getCell(14 + i).value = value || ""; });
    }
    for (let col = 14; col < 14 + extraHeaders.length; col++) {
      const c = row.getCell(col);
      c.font = { name: "Verdana", size: 9 };
      c.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
      c.border = border;
    }
    row.getCell(4).numFmt = DATE_FMT;
    row.getCell(7).numFmt = DATE_FMT;
    row.getCell(12).dataValidation = { type: "list", allowBlank: true, formulae: ["Sheet1!$B$2:$B$3"] };
    row.getCell(13).dataValidation = { type: "list", allowBlank: true, showErrorMessage: false, formulae: ["Sheet1!$C$2:$C$4"] };
  }
  ws.autoFilter = { from: "A2", to: { row: lastRow, column: 13 + extraHeaders.length } };

  // Lookup lists, as in the original file's Sheet1.
  const lists = wb.addWorksheet("Sheet1");
  lists.getColumn(3).width = 18.71;
  YES_NO.forEach((v, i) => { lists.getCell(2 + i, 2).value = v; });
  CLOSED_BY_NAMES.forEach((v, i) => { lists.getCell(2 + i, 3).value = v; });
  lists.eachRow((row) => row.eachCell((c) => { c.font = { name: "Arial", size: 10 }; }));

  return wb;
}

export const registerFileName = (year = new Date().getFullYear()) => `AVSEC_Occurrences_Reporting_System_${year}.xlsx`;
export const reportPdfFileName = (r: Pick<IrregularityRow, "report_id">) =>
  `Security_Irregularity_Report_${String(r.report_id || "report").replace(/[^\w.-]+/g, "_")}.pdf`;

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export async function downloadRegister(reports: IrregularityRow[]) {
  const wb = await buildRegisterWorkbook(reports);
  const buf = await wb.xlsx.writeBuffer();
  downloadBlob(
    new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }),
    registerFileName(),
  );
}
