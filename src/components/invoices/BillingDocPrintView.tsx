import { X } from "lucide-react";
import * as XLSX from "xlsx";
import type { BillingDoc, Cell, DocTable } from "@/lib/airlineHandlingBilling";

const fmt = (c: Cell) => (c == null || c === "" ? "-" : typeof c === "number" ? (Number.isInteger(c) && Math.abs(c) < 100000 && !String(c).includes(".") ? String(c) : c.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })) : c);
const money = (n: number) => n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** Columns holding counts stay whole numbers; every other number is money. */
const COUNT_COLS = /^(S|NR|Flights|Increased flights|Pax In|Pax Out|Delay h)$/i;
const cell = (col: string, c: Cell) => (typeof c === "number" && !COUNT_COLS.test(col) ? money(c) : fmt(c));

function Table({ t, small }: { t: DocTable; small?: boolean }) {
  const pad = small ? "px-1 py-1" : "px-2 py-2";
  return (
    <table className={`w-full ${small ? "text-[9px]" : "text-sm"}`}>
      <thead>
        <tr className="border-b-2 border-gray-300">
          {t.columns.map((h, i) => <th key={i} className={`${pad} text-xs font-bold text-gray-500 uppercase ${small ? "text-[8px]" : ""} ${i === 0 ? "text-left" : "text-right"}`}>{h}</th>)}
        </tr>
      </thead>
      <tbody>
        {t.rows.map((r, i) => (
          <tr key={i} className="border-b border-gray-100">
            {r.map((c, k) => <td key={k} className={`${pad} ${k === 0 ? "text-left" : "text-right"} ${typeof c === "number" ? "font-mono" : ""} whitespace-nowrap`}>{cell(t.columns[k], c)}</td>)}
          </tr>
        ))}
        {(t.footer || []).map((r, i) => (
          <tr key={`f${i}`} className="border-t border-gray-400 bg-gray-50 font-bold">
            {r.map((c, k) => <td key={k} className={`${pad} ${k === 0 ? "text-left" : "text-right"} ${typeof c === "number" ? "font-mono" : ""} whitespace-nowrap`}>{c === "" || c == null ? "" : cell(t.columns[k], c)}</td>)}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function downloadExcel(doc: BillingDoc, no: string) {
  const wb = XLSX.utils.book_new();
  const sheet = (t: DocTable) => XLSX.utils.aoa_to_sheet([t.columns, ...t.rows, ...(t.footer || [])]);
  const first = XLSX.utils.aoa_to_sheet([[doc.title, doc.subtitle, no], ...doc.meta, [], doc.summary.columns, ...doc.summary.rows, [doc.totalLabel, doc.total]]);
  XLSX.utils.book_append_sheet(wb, first, doc.title === "CREDIT NOTE" ? "Credit note" : "Invoice");
  doc.annexes.forEach((a, i) => XLSX.utils.book_append_sheet(wb, sheet(a), (a.title || `Details ${i + 1}`).replace(/[\\/?*[\]:]/g, " ").slice(0, 31)));
  XLSX.writeFile(wb, `${no || "invoice"}.xlsx`);
}

/** Small-format invoice / credit note for airlines billed from a handling contract. */
export function BillingDocPrintView({ doc, invoiceNo, status, onClose }: { doc: BillingDoc; invoiceNo: string; status: string; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/40 backdrop-blur-sm print:static print:block print:bg-white">
      <style>{`@media print {
        body * { visibility: hidden !important; }
        #billing-doc-print, #billing-doc-print * { visibility: visible !important; }
        #billing-doc-print { position: absolute; left: 0; top: 0; width: 100%; padding: 0 !important; }
        #billing-doc-print .doc-annex { break-before: page; }
        #billing-doc-print thead { display: table-header-group; }
        #billing-doc-print tr { break-inside: avoid; }
        @page { margin: 10mm; }
      }`}</style>
      <div className="bg-white rounded-xl shadow-2xl w-full max-w-3xl max-h-[95vh] overflow-y-auto m-4 print:m-0 print:shadow-none print:rounded-none print:max-h-none print:overflow-visible print:max-w-none">
        <div className="flex items-center justify-between px-6 py-3 border-b print:hidden">
          <span className="text-sm font-semibold text-gray-600">{doc.title === "CREDIT NOTE" ? "Credit Note" : "Invoice"} Preview</span>
          <div className="flex gap-2">
            <button onClick={() => downloadExcel(doc, invoiceNo)} className="toolbar-btn-outline">Excel</button>
            <button onClick={() => window.print()} className="toolbar-btn-primary">🖨 Print / Save PDF</button>
            <button onClick={onClose} className="p-1.5 hover:bg-gray-100 rounded-full text-gray-500" aria-label="Close"><X size={18} /></button>
          </div>
        </div>

        <div className="p-8 text-gray-900" id="billing-doc-print">
          <div className="flex justify-between items-start mb-6">
            <div>
              <h1 className="text-2xl font-bold tracking-tight">✈ Link Aero</h1>
              <p className="text-sm text-gray-500 mt-1">Ground Handling & Aviation Services</p>
              <p className="text-xs text-gray-400 mt-0.5">Cairo, Egypt</p>
            </div>
            <div className="text-right">
              <h2 className="text-xl font-bold text-gray-800">{doc.title}</h2>
              <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">{doc.subtitle}</p>
              <p className="text-sm font-mono font-semibold mt-1">{invoiceNo}</p>
            </div>
          </div>

          <div className="mb-6 grid grid-cols-2 gap-4">
            <div className="p-4 bg-gray-50 rounded-lg">
              <p className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-1">Bill To</p>
              <p className="font-semibold text-lg">{doc.billTo[0]}</p>
              {doc.billTo.slice(1).filter(Boolean).map((l, i) => <p key={i} className="text-sm text-gray-600">{l}</p>)}
            </div>
            <div className="p-4 bg-gray-50 rounded-lg text-sm">
              {doc.meta.map(([k, v]) => (
                <div key={k} className="flex justify-between gap-3 py-0.5">
                  <span className="text-gray-500">{k}</span><span className="font-medium text-right">{v}</span>
                </div>
              ))}
            </div>
          </div>

          <Table t={doc.summary} />

          <div className="flex justify-end my-6">
            <div className="w-72 flex justify-between py-2.5 text-lg font-bold border-t-2 border-gray-900">
              <span>{doc.totalLabel}</span><span className="font-mono">{money(doc.total)}</span>
            </div>
          </div>

          <div className="mb-6 text-center print:hidden">
            <span className="inline-block px-4 py-1.5 rounded-full text-sm font-bold uppercase tracking-wider bg-gray-100 text-gray-600">{status}</span>
          </div>

          <div className="mb-6 p-3 bg-gray-50 rounded text-xs text-gray-600 space-y-1">
            <p className="font-semibold uppercase tracking-wider text-gray-400">{doc.kind === "credit" ? "Terms" : "Payment terms"}</p>
            {doc.terms.map((t, i) => <p key={i}>{t}</p>)}
          </div>

          <div className="grid grid-cols-2 gap-12 mt-10 pt-4">
            <div><div className="border-b border-gray-300 mb-2 h-12" /><p className="text-xs text-gray-500">Authorized Signature (Link Aero)</p></div>
            <div><div className="border-b border-gray-300 mb-2 h-12" /><p className="text-xs text-gray-500">Client Signature / Stamp</p></div>
          </div>

          {doc.annexes.map((a, i) => (
            <div key={i} className="doc-annex mt-10 pt-6 border-t-2 border-gray-300">
              <h3 className="text-base font-bold text-gray-800 mb-1">{a.title}</h3>
              <p className="text-xs text-gray-500 mb-3">{invoiceNo} · {doc.billTo[0]}</p>
              <div className="overflow-x-auto print:overflow-visible"><Table t={a} small={a.columns.length > 8} /></div>
              {a.note && <p className="text-xs text-gray-600 mt-2">{a.note}</p>}
            </div>
          ))}

          <div className="mt-8 pt-4 border-t border-gray-200 text-center text-xs text-gray-400">
            <p>Link Aero · Aviation Ground Handling Services · Cairo, Egypt</p>
          </div>
        </div>
      </div>
    </div>
  );
}
