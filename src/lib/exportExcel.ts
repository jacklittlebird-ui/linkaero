import * as XLSX from "xlsx";

export function exportToExcel(data: Record<string, any>[], sheetName: string, fileName: string) {
  const ws = XLSX.utils.json_to_sheet(data);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName);
  XLSX.writeFile(wb, fileName);
}

export type WorkbookSheet = { name: string; title: string; summary?: [string, string][]; head: string[]; body: (string | number)[][] };

/** Professional RTL workbook: company header, title, period, optional summary, then a table per sheet. */
export function exportTreasuryWorkbook(fileName: string, period: string, sheets: WorkbookSheet[]) {
  const wb = XLSX.utils.book_new();
  wb.Workbook = { Views: [{ RTL: true }] } as any;
  for (const s of sheets) {
    const aoa: (string | number)[][] = [["Link Aero Trading Agency"], [s.title], [period], []];
    if (s.summary?.length) { aoa.push(s.summary.map(([k]) => k), s.summary.map(([, v]) => v), []); }
    aoa.push(s.head, ...s.body);
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws["!cols"] = s.head.map((h, i) => ({ wch: Math.min(60, Math.max(h.length + 4, ...s.body.map((r) => String(r[i] ?? "").length + 2), 12)) }));
    ws["!merges"] = [0, 1, 2].map((r) => ({ s: { r, c: 0 }, e: { r, c: Math.max(0, s.head.length - 1) } }));
    (ws as any)["!views"] = [{ RTL: true }];
    XLSX.utils.book_append_sheet(wb, ws, s.name.slice(0, 31));
  }
  XLSX.writeFile(wb, fileName);
}
