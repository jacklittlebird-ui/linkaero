import logoAsset from "@/assets/link-aero-irregularity-logo.png.asset.json";
import { formatDateDMY } from "@/lib/utils";
import { type IrregularityRow, staffLines } from "@/lib/irregularityReport";

/**
 * The Security Irregularity Report form (V.01, 14Jun2023) on US Letter pages.
 * Sizes come from the Word form (1 px = 1/96 in). Each page is painted on a canvas so
 * Arabic text is shaped and ordered by the browser, then placed in the PDF as an image.
 */
const PAGE_W = 816;
const PAGE_H = 1056;
const LEFT = 41;
const TABLE_W = 728;
const BOTTOM = PAGE_H - 48;
const HEAD_FILL = "#C5D9F0";
const FAMILY = `Cambria, "Times New Roman", "Liberation Serif", "DejaVu Serif", Georgia, "Noto Serif", serif`;
const SCALE = 2;

const HEAD_H = 32;
const ROW_H = 32;
const DESC_MIN_H = 419;
const TOP_COLS = [76, 130, 124, 212, 108, 78];
const STAFF_COLS = [24, 293, 201, 210];

const isRtl = (s: string) => /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/.test(s);
const font = (size: number, bold = false) => `${bold ? "bold " : ""}${size}px ${FAMILY}`;

type Ctx = CanvasRenderingContext2D;

/** Greedy word wrap; a word wider than the box is broken by characters. */
export function wrapText(measure: (s: string) => number, text: string, maxW: number): string[] {
  const out: string[] = [];
  for (const para of String(text ?? "").replace(/\r/g, "").split("\n")) {
    let line = "";
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (measure(next) <= maxW) { line = next; continue; }
      if (line) out.push(line);
      line = "";
      let piece = "";
      for (const ch of word) {
        if (piece && measure(piece + ch) > maxW) { out.push(piece); piece = ch; } else piece += ch;
      }
      line = piece;
    }
    out.push(line);
  }
  return out;
}

function newPage() {
  const canvas = document.createElement("canvas");
  canvas.width = PAGE_W * SCALE;
  canvas.height = PAGE_H * SCALE;
  const ctx = canvas.getContext("2d")!;
  ctx.scale(SCALE, SCALE);
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, PAGE_W, PAGE_H);
  ctx.textBaseline = "alphabetic";
  ctx.lineWidth = 1;
  ctx.strokeStyle = "#000";
  return { canvas, ctx };
}

function box(ctx: Ctx, x: number, y: number, w: number, h: number, fill?: string) {
  if (fill) { ctx.fillStyle = fill; ctx.fillRect(x, y, w, h); }
  ctx.strokeRect(Math.round(x) + 0.5, Math.round(y) + 0.5, Math.round(w), Math.round(h));
}

function line(ctx: Ctx, text: string, x: number, w: number, yMid: number, align: "left" | "center" | "start") {
  if (!text) return;
  const rtl = isRtl(text);
  ctx.direction = rtl ? "rtl" : "ltr";
  ctx.fillStyle = "#000";
  const pad = 6;
  const m = ctx.measureText(rtl ? "أغ" : "Hg");
  const ascent = m.actualBoundingBoxAscent || 9;
  const descent = m.actualBoundingBoxDescent || 2;
  const baselineY = yMid + (ascent - descent) / 2;
  if (align === "center") { ctx.textAlign = "center"; ctx.fillText(text, x + w / 2, baselineY); }
  else if (align === "start" && rtl) { ctx.textAlign = "right"; ctx.fillText(text, x + w - pad, baselineY); }
  else { ctx.textAlign = "left"; ctx.fillText(text, x + pad, baselineY); }
}

const cellLines = (ctx: Ctx, text: string, w: number, size: number, bold = false) => {
  ctx.font = font(size, bold);
  return wrapText((s) => ctx.measureText(s).width, text, w - 12);
};

/** Draws one table row; returns its height (grows when a value wraps). */
function row(
  ctx: Ctx, y: number, widths: number[], texts: string[],
  o: { head?: boolean; minH: number; size: number; align?: ("left" | "center" | "start")[] },
) {
  const lh = o.size + 5;
  const wrapped = texts.map((t, i) => cellLines(ctx, t, widths[i], o.size, o.head));
  const h = Math.max(o.minH, ...wrapped.map((l) => l.length * lh + 14));
  let x = LEFT;
  wrapped.forEach((lines, i) => {
    box(ctx, x, y, widths[i], h, o.head ? HEAD_FILL : undefined);
    ctx.save();
    ctx.beginPath();
    ctx.rect(x + 1, y + 1, widths[i] - 2, h - 2);
    ctx.clip();
    ctx.font = font(o.size, o.head);
    const start = y + h / 2 - ((lines.length - 1) * lh) / 2;
    lines.forEach((t, n) => line(ctx, t, x, widths[i], start + n * lh, o.align?.[i] ?? "center"));
    ctx.restore();
    x += widths[i];
  });
  return h;
}

function footer(ctx: Ctx, y: number) {
  ctx.font = font(12);
  ctx.direction = "ltr";
  ctx.fillStyle = "#000";
  ctx.textAlign = "left";
  ctx.fillText("Security Irregularity Report", LEFT, y);
  ctx.textAlign = "right";
  ctx.fillText("V.01     14Jun2023", LEFT + TABLE_W, y);
}

async function loadLogo(): Promise<HTMLImageElement | null> {
  try {
    const img = new Image();
    img.src = logoAsset.url;
    await img.decode();
    return img;
  } catch {
    return null; // the form still prints without the logo
  }
}

export function renderIrregularityPages(r: IrregularityRow, logo: HTMLImageElement | null): HTMLCanvasElement[] {
  const pages: HTMLCanvasElement[] = [];
  let { canvas, ctx } = newPage();
  pages.push(canvas);

  // Header: logo, title and the flight line.
  if (logo) ctx.drawImage(logo, LEFT, 16, 69, 101);
  ctx.font = font(24, true);
  ctx.textAlign = "center";
  ctx.direction = "ltr";
  ctx.fillStyle = "#000";
  ctx.fillText("Security Irregularity Report", PAGE_W / 2, 130);
  let y = 152;
  y += row(ctx, y, TOP_COLS, ["Station", "Flight Number", "Registration", "Place of Irregularity", "Date", "Time"], { head: true, minH: HEAD_H, size: 14 });
  y += row(ctx, y, TOP_COLS, [r.station, r.flight_no, r.registration, r.place_of_irregularity, formatDateDMY(r.incident_date), r.incident_time].map((v) => String(v ?? "")), { minH: ROW_H, size: 13 });

  // Closing block: involved staff, completed by and the form's version line.
  const staff = staffLines(r);
  const closingH = HEAD_H + staff.length * ROW_H + HEAD_H + ROW_H + 26;

  // Description: shrink the text to keep one page; a very long one continues on further pages.
  const descTop = y + HEAD_H;
  const fitH = BOTTOM - closingH - descTop;
  let size = 15;
  let lines = cellLines(ctx, r.description || "", TABLE_W - 4, size);
  while (lines.length * (size + 4) + 20 > fitH && size > 10) {
    size -= 1;
    lines = cellLines(ctx, r.description || "", TABLE_W - 4, size);
  }
  const lh = size + 4;
  const drawDesc = (top: number, h: number, part: string[]) => {
    box(ctx, LEFT, top, TABLE_W, h);
    ctx.save();
    ctx.beginPath();
    ctx.rect(LEFT + 1, top + 1, TABLE_W - 2, h - 2);
    ctx.clip();
    ctx.font = font(size);
    part.forEach((t, n) => line(ctx, t, LEFT + 2, TABLE_W - 4, top + 12 + lh / 2 + n * lh, "start"));
    ctx.restore();
  };
  y += row(ctx, y, [TABLE_W], ["Description of Irregularity"], { head: true, minH: HEAD_H, size: 14, align: ["left"] });
  const needed = lines.length * lh + 20;
  if (needed <= fitH) {
    const h = Math.max(Math.min(DESC_MIN_H, fitH), needed);
    drawDesc(y, h, lines);
    y += h;
  } else {
    let rest = lines;
    for (;;) {
      const room = BOTTOM - y;
      const take = Math.max(1, Math.floor((room - 20) / lh));
      const part = rest.slice(0, take);
      rest = rest.slice(take);
      const h = rest.length ? room : part.length * lh + 20;
      drawDesc(y, h, part);
      y += h;
      if (!rest.length) break;
      ({ canvas, ctx } = newPage());
      pages.push(canvas);
      y = 48;
      y += row(ctx, y, [TABLE_W], ["Description of Irregularity (continued)"], { head: true, minH: HEAD_H, size: 14, align: ["left"] });
    }
    if (y + closingH > BOTTOM) {
      ({ canvas, ctx } = newPage());
      pages.push(canvas);
      y = 48;
    }
  }

  y += row(ctx, y, [STAFF_COLS[0] + STAFF_COLS[1], STAFF_COLS[2], STAFF_COLS[3]], ["Involved Staff", "Signature", "Position"], { head: true, minH: HEAD_H, size: 14 });
  staff.forEach((s, i) => {
    y += row(ctx, y, STAFF_COLS, [String(i + 1), s.name, "", s.position], { minH: ROW_H, size: 13, align: ["center", "start", "center", "center"] });
  });
  y += row(ctx, y, [TABLE_W], ["Completed by:"], { head: true, minH: HEAD_H, size: 14, align: ["left"] });
  y += row(ctx, y, [TABLE_W], [r.reported_by || ""], { minH: ROW_H, size: 13, align: ["start"] });
  footer(ctx, y + 22);
  return pages;
}

export async function buildIrregularityPdf(r: IrregularityRow): Promise<Blob> {
  const [{ default: jsPDF }, logo] = await Promise.all([import("jspdf"), loadLogo()]);
  const pages = renderIrregularityPages(r, logo);
  const pdf = new jsPDF({ unit: "pt", format: "letter", orientation: "portrait" });
  pages.forEach((c, i) => {
    if (i > 0) pdf.addPage();
    pdf.addImage(c.toDataURL("image/jpeg", 0.95), "JPEG", 0, 0, 612, 792);
  });
  return pdf.output("blob");
}
