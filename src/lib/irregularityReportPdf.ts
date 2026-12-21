import logoAsset from "@/assets/link-aero-irregularity-logo.png.asset.json";
import { formatDateDMY } from "@/lib/utils";
import { type IrregularityRow, reportPdfFileName, staffLines } from "@/lib/irregularityReport";

/**
 * The Security Irregularity Report form (V.01, 14Jun2023) on a US Letter page.
 * Sizes are taken from the Word form (1 px = 1/96 in). The form is drawn as a page
 * image so Arabic text in the description prints correctly.
 */
const PAGE_W = 816;
const PAGE_H = 1056;
const HEAD_FILL = "#C5D9F0";

const esc = (v: unknown) =>
  String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string));

const CELL = "border:1px solid #000;padding:2px 6px;vertical-align:middle;";
const th = (label: string, width: number, colspan = 1, align = "center") =>
  `<td colspan="${colspan}" style="${CELL}background:${HEAD_FILL};font-weight:bold;font-size:16px;height:24px;width:${width}px;text-align:${align};">${label}</td>`;
const td = (value: unknown, colspan = 1, extra = "") =>
  `<td colspan="${colspan}" dir="auto" style="${CELL}font-size:14px;height:29px;text-align:center;word-break:break-word;${extra}">${esc(value)}</td>`;

export function irregularityFormHtml(r: IrregularityRow, logoUrl: string | null, descFont = 15): string {
  const staff = staffLines(r)
    .map((s, i) => `<tr>
      <td style="${CELL}font-weight:bold;font-size:16px;height:29px;width:24px;">${i + 1}</td>
      ${td(s.name, 1, "text-align:start;")}${td("")}${td(s.position)}</tr>`)
    .join("");
  return `
  <div style="width:${PAGE_W}px;min-height:${PAGE_H}px;box-sizing:border-box;padding:16px 47px 40px 41px;background:#fff;color:#000;font-family:Cambria,'Times New Roman',Georgia,serif;line-height:1.25;">
    <div style="height:101px;">${logoUrl ? `<img src="${logoUrl}" style="width:69px;height:101px;display:block;" />` : ""}</div>
    <div style="text-align:center;font-weight:bold;font-size:24px;margin:4px 0 6px;">Security Irregularity Report</div>
    <table style="width:728px;border-collapse:collapse;table-layout:fixed;">
      <tr>${th("Station", 103)}${th("Flight Number", 103)}${th("Registration", 88)}${th("Place of Irregularity", 270)}${th("Date", 77)}${th("Time", 87)}</tr>
      <tr>${td(r.station)}${td(r.flight_no)}${td(r.registration)}${td(r.place_of_irregularity)}${td(formatDateDMY(r.incident_date))}${td(r.incident_time)}</tr>
      <tr>${th("Description of Irregularity", 728, 6, "left")}</tr>
      <tr><td colspan="6" dir="auto" data-desc style="${CELL}height:419px;vertical-align:top;padding:6px 8px;font-size:${descFont}px;white-space:pre-wrap;word-break:break-word;">${esc(r.description)}</td></tr>
    </table>
    <table style="width:728px;border-collapse:collapse;table-layout:fixed;margin-top:-1px;">
      <tr>${th("Involved Staff", 317, 2)}${th("Signature", 201)}${th("Position", 210)}</tr>
      ${staff}
      <tr>${th("Completed by:", 728, 4, "left")}</tr>
      <tr>${td(r.reported_by, 4, "text-align:start;")}</tr>
    </table>
    <div style="display:flex;justify-content:space-between;font-size:12px;margin-top:2px;width:728px;">
      <span>Security Irregularity Report</span><span>V.01&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;14Jun2023</span>
    </div>
  </div>`;
}

async function loadLogo(): Promise<string | null> {
  try {
    const img = new Image();
    img.src = logoAsset.url;
    await img.decode();
    const c = document.createElement("canvas");
    c.width = img.naturalWidth; c.height = img.naturalHeight;
    c.getContext("2d")!.drawImage(img, 0, 0);
    return c.toDataURL("image/png");
  } catch {
    return null; // the form still prints without the logo
  }
}

export async function buildIrregularityPdf(r: IrregularityRow): Promise<Blob> {
  const [{ default: html2canvas }, { default: jsPDF }, logo] = await Promise.all([
    import("html2canvas"), import("jspdf"), loadLogo(),
  ]);
  const host = document.createElement("div");
  host.style.cssText = `position:fixed;left:-10000px;top:0;width:${PAGE_W}px;background:#fff;`;
  document.body.appendChild(host);
  try {
    // A long description first shrinks its text to stay on one page, then runs onto more pages.
    let font = 15;
    host.innerHTML = irregularityFormHtml(r, logo, font);
    while (host.scrollHeight > PAGE_H && font > 9) {
      font -= 1;
      host.innerHTML = irregularityFormHtml(r, logo, font);
    }
    const node = host.firstElementChild as HTMLElement;
    const canvas = await html2canvas(node, { scale: 2, backgroundColor: "#ffffff", useCORS: true, logging: false });
    const pdf = new jsPDF({ unit: "pt", format: "letter", orientation: "portrait" });
    const pageW = 612, pageH = 792;
    const imgH = (canvas.height / canvas.width) * pageW;
    const data = canvas.toDataURL("image/jpeg", 0.95);
    const pages = Math.max(1, Math.ceil((imgH - 1) / pageH));
    for (let p = 0; p < pages; p++) {
      if (p > 0) pdf.addPage();
      pdf.addImage(data, "JPEG", 0, -p * pageH, pageW, imgH);
    }
    return pdf.output("blob");
  } finally {
    host.remove();
  }
}

export const irregularityPdfName = reportPdfFileName;
