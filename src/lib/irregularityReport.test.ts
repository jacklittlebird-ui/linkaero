import { describe, expect, it } from "vitest";
import {
  buildRegisterWorkbook, filterByDateRange, registerRows, staffLines, REGISTER_SHEET, type IrregularityRow,
} from "./irregularityReport";

const base: IrregularityRow = {
  id: "1", report_id: "IRR-1", flight_no: "J9 501", airline: "Jazeera Airways", station: "CAI",
  incident_date: "2027-02-10", severity: "Low", category: "", status: "Open", description: "Unattended bag",
  reported_by: "Mona", assigned_to: "", resolution: "Bag screened", resolved_at: null, created_at: "2027-02-11T08:00:00Z",
  registration: "9K-CAA", place_of_irregularity: "Gate 5", incident_time: "14:30",
  involved_staff: [{ name: "Ali", position: "Agent" }], reporting_date: "2027-02-11",
  reported_source: "Staff", report_type: "Complaint", investigation_required: "Yes", closed_by: "Ahmed Kawy",
};

describe("irregularity register", () => {
  it("numbers occurrences from 1 in reporting-date order, and maps the register columns", () => {
    const later = { ...base, id: "2", incident_date: "2027-03-01", reporting_date: "2027-03-02", flight_no: "SM 10" };
    const rows = registerRows([later, base]);
    expect(rows.map((r) => [r.serial, r.flightNo])).toEqual([[1, "J9 501"], [2, "SM 10"]]);
    expect(rows[0]).toMatchObject({
      station: "CAI", date: "2027-02-10", reportingDate: "2027-02-11", source: "Staff", reportType: "Complaint",
      description: "Unattended bag", actionsTaken: "Bag screened", investigationRequired: "Yes", closedBy: "Ahmed Kawy",
    });
  });

  it("sorts by station before reporting date", () => {
    const rows = registerRows([
      { ...base, station: "RMF", reporting_date: "2027-01-01" },
      { ...base, station: "CAI", reporting_date: "2027-03-01", id: "2" },
      { ...base, station: "CAI", reporting_date: "2027-02-01", id: "3" },
    ]);
    expect(rows.map(r => [r.station, r.reportingDate])).toEqual([["CAI", "2027-02-01"], ["CAI", "2027-03-01"], ["RMF", "2027-01-01"]]);
  });

  it("exports every report form field and staff member", async () => {
    const report = { ...base, involved_staff: Array.from({ length: 5 }, (_, i) => ({ name: `Staff ${i + 1}`, position: "Agent" })) };
    const wb = await buildRegisterWorkbook([report]);
    const ws = wb.getWorksheet(REGISTER_SHEET)!;
    const headers = ws.getRow(2).values as string[];
    const values = ws.getRow(3).values as unknown[];
    for (const [title, value] of [["Report ID", "IRR-1"], ["Registration", "9K-CAA"], ["Airline", "Jazeera Airways"], ["Place of Irregularity", "Gate 5"], ["Time (HH:MM)", "14:30"], ["Severity", "Low"], ["Status", "Open"], ["Completed by", "Mona"], ["Involved staff 5 name", "Staff 5"], ["Involved staff 5 position", "Agent"]]) {
      expect(headers).toContain(title);
      expect(values[headers.indexOf(title)]).toBe(value);
    }
  });

  it("falls back to the day the report was entered when no reporting date is saved", () => {
    expect(registerRows([{ ...base, reporting_date: null }])[0].reportingDate).toBe("2027-02-11");
  });

  it("writes the AVSEC sheet with its header on row 2 and data from row 3", async () => {
    const wb = await buildRegisterWorkbook([base]);
    const ws = wb.getWorksheet(REGISTER_SHEET)!;
    const header = [2, 3, 4, 5, 7, 8, 9, 10, 11, 12, 13].map((c) => String(ws.getRow(2).getCell(c).value).trim());
    expect(header).toEqual([
      "Serial", "STN", "Date", "Flight No.", "Reporting Date", "Airline/ Staff/ Other",
      "Report/ Complaint", "Description", "Actions Taken", "Investigation Required", "Closed by",
    ]);
    const row = ws.getRow(3);
    expect(row.getCell(2).value).toBe(1);
    expect(row.getCell(5).value).toBe("J9 501");
    expect((row.getCell(4).value as Date).toISOString().slice(0, 10)).toBe("2027-02-10");
    expect(row.getCell(13).value).toBe("Ahmed Kawy");
    expect(wb.getWorksheet("Sheet1")!.getCell("C3").value).toBe("Ahmed Arafa");
  });
});

describe("irregularity form", () => {
  it("always prints four involved-staff lines and more when more staff are saved", () => {
    expect(staffLines(base)).toHaveLength(4);
    const five = Array.from({ length: 5 }, (_, i) => ({ name: `S${i}`, position: "" }));
    expect(staffLines({ involved_staff: five })).toHaveLength(5);
  });
});

describe("irregularity form text wrapping", () => {
  it("keeps line breaks and wraps words to the box width", async () => {
    const { wrapText } = await import("./irregularityReportPdf");
    const measure = (s: string) => s.length * 10;
    expect(wrapText(measure, "aaa bbb ccc\nddd", 70)).toEqual(["aaa bbb", "ccc", "ddd"]);
    expect(wrapText(measure, "abcdefghij", 40)).toEqual(["abcd", "efgh", "ij"]);
  });
});

describe("irregularity date range filter", () => {
  const items = [
    { ...base, id: "a", incident_date: "2026-12-01" },
    { ...base, id: "b", incident_date: "2026-12-15" },
    { ...base, id: "c", incident_date: "2026-12-31" },
  ];

  it("filters inclusively by fromDate and toDate", () => {
    expect(filterByDateRange(items, "2026-12-10", "2026-12-20").map((i) => i.id)).toEqual(["b"]);
    expect(filterByDateRange(items, "2026-12-15", "").map((i) => i.id)).toEqual(["b", "c"]);
    expect(filterByDateRange(items, "", "2026-12-15").map((i) => i.id)).toEqual(["a", "b"]);
    expect(filterByDateRange(items, "", "").map((i) => i.id)).toEqual(["a", "b", "c"]);
  });
});
