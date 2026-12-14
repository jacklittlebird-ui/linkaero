import linkAeroLogo from "@/assets/linkaero-logo.png";

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c] ?? c));
export type PrintSection = { title: string; head: string[]; body: (string | number)[][]; footer?: (string | number)[] };
const sectionHtml = (s: PrintSection) => `<section><h2>${esc(s.title)}</h2><table><thead><tr>${s.head.map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead><tbody>${s.body.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join("")}</tr>`).join("")}</tbody>${s.footer ? `<tfoot><tr>${s.footer.map((c) => `<td>${esc(c)}</td>`).join("")}</tr></tfoot>` : ""}</table></section>`;

/** Opens an Arabic (RTL) printable report; the browser print dialog also saves it as PDF.
 * signatures: one row repeated at the bottom of every printed page.
 * pageGroups: section indexes per page (page 1 always holds the main table); applied only when everything does not fit on one A4 page. */
export function printRtlReport(opts: { title: string; subtitle?: string; summary?: [string, string][]; head: string[]; body: (string | number)[][]; footer?: (string | number)[]; sections?: PrintSection[]; signatures?: string[]; pageGroups?: number[][]; orientation?: "portrait" | "landscape" }) {
  const w = window.open("", "_blank", "width=1000,height=900");
  if (!w) return;
  const summary = (opts.summary ?? []).map(([k, v]) => `<div class="s"><div>${esc(k)}</div><b>${esc(v)}</b></div>`).join("");
  const sections = opts.sections ?? [];
  const groups = opts.pageGroups;
  const sectionsHtml = groups
    ? groups.map((g) => `<div class="pg">${g.map((i) => sections[i] ? sectionHtml(sections[i]) : "").join("")}</div>`).join("")
    : sections.map(sectionHtml).join("");
  const sig = opts.signatures?.length;
  const land = opts.orientation === "landscape";
  const sigHtml = sig ? `<div class="sig">${opts.signatures!.map((n) => `<div><span></span>${esc(n)}</div>`).join("")}</div>` : "";
  w.document.write(`<html dir="rtl"><head><title>${esc(opts.title)}</title><style>
    body{font-family:Arial,Tahoma,sans-serif;padding:${sig ? "0 3mm" : "24px"};margin:0;color:#000}
    .head{display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid #000;padding-bottom:8px;margin-bottom:10px}
    .head img{height:50px} h1{margin:0;font-size:18px}
    .sum{display:flex;gap:6px;flex-wrap:wrap;margin:8px 0}.s{flex:1;border:1px solid #000;border-radius:4px;padding:6px;text-align:center;font-size:12px}
    table{width:100%;border-collapse:collapse;font-size:11px}th,td{border:1px solid #555;padding:5px;text-align:right}
    th{background:#eee;color:#000}tfoot td{font-weight:bold;background:#f5f5f5}
    h2{font-size:15px;margin:10px 0 6px} section{margin-top:14px} thead{display:table-header-group} tr{break-inside:avoid}
    .sig{display:flex;justify-content:space-between;gap:12px;font-size:13px;font-weight:bold;background:#fff}
    .sig div{flex:1;text-align:center}.sig span{display:block;border-bottom:1px solid #000;height:28px;margin:0 6px 4px}
    @page{size:A4 ${land ? "landscape" : "portrait"};margin:${sig ? "0 0 20mm" : "0"}}
    @media print{*{-webkit-print-color-adjust:exact;print-color-adjust:exact}
      ${sig ? ".sig{position:fixed;bottom:-17mm;left:3mm;right:3mm}" : ""}
      body.multi .pg{break-before:page}}
  </style></head><body>
  <div class="head"><div><h1>${esc(opts.title)}</h1><div>${esc(opts.subtitle ?? "")}</div></div><img src="${window.location.origin}${linkAeroLogo}" /></div>
  <div class="sum">${summary}</div>
  <table><thead><tr>${opts.head.map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead>
  <tbody>${opts.body.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join("")}</tr>`).join("")}</tbody>
  ${opts.footer ? `<tfoot><tr>${opts.footer.map((c) => `<td>${esc(c)}</td>`).join("")}</tr></tfoot>` : ""}</table>
  ${sectionsHtml}
  ${sigHtml}
  <script>
    // Printable height = page height minus the 20mm signature band; 1mm = 96/25.4 px.
    const fits=()=>{const h=[...document.body.children].filter(e=>!e.matches('.sig,script')).reduce((a,e)=>a+e.getBoundingClientRect().height,0);return h<=${(land ? 210 : 297) - (sig ? 20 : 0)}*96/25.4-10;};
    const i=document.querySelector('img');
    const p=()=>setTimeout(()=>{document.body.style.width='${land ? 291 : 204}mm';${groups ? "if(!fits())document.body.classList.add('multi');" : ""}window.print();},200);
    i&&!i.complete?i.onload=i.onerror=p:p();
  </script>
  </body></html>`);
  w.document.close();
}
