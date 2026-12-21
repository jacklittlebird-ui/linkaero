import { TablePagination, usePagination } from "@/components/ui/table-pagination";
import { useState, useMemo } from "react";
import { AlertTriangle, Search, Filter, X, Download, Trash2, Pencil, FileDown, Loader2 } from "lucide-react";
import { useSupabaseTable } from "@/hooks/useSupabaseQuery";
import { formatDateDMY } from "@/lib/utils";
import { toast } from "@/hooks/use-toast";
import { DateInput } from "@/components/ui/date-input";
import { MaskedTimeInput } from "@/components/ui/masked-time-input";
import {
  type IrregularityRow, type InvolvedStaff, CLOSED_BY_NAMES, REPORT_SOURCES, REPORT_TYPES, YES_NO,
  downloadBlob, downloadRegister, filterByDateRange, reportPdfFileName, staffLines,
} from "@/lib/irregularityReport";
import { useUserStation } from "@/contexts/UserStationContext";
import { buildIrregularityPdf } from "@/lib/irregularityReportPdf";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel,
  AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle
} from "@/components/ui/alert-dialog";

const SEVERITIES = ["Critical", "High", "Low", "Medium"];
const CATEGORIES = [
  "Baggage Incident", "Documentation Error", "Equipment Malfunction",
  "Ground Damage", "Operational Delay", "Other", "Passenger Complaint",
  "Safety Violation", "Security Breach", "Unauthorized Access"
];
const IR_STATUSES = ["Closed", "Open", "Resolved", "Under Investigation"];

const severityColors: Record<string, string> = {
  Low: "bg-muted text-muted-foreground",
  Medium: "bg-warning/15 text-warning",
  High: "bg-destructive/15 text-destructive",
  Critical: "bg-destructive text-destructive-foreground",
};

const statusColors: Record<string, string> = {
  Open: "bg-destructive/15 text-destructive border-destructive/30",
  "Under Investigation": "bg-warning/15 text-warning border-warning/30",
  Resolved: "bg-success/15 text-success border-success/30",
  Closed: "bg-muted text-muted-foreground border-border",
};

const inputCls = "text-sm border rounded px-2 py-1.5 bg-card text-foreground focus:outline-none focus:ring-1 focus:ring-primary placeholder:text-muted-foreground w-full";
const selectCls = "text-sm border rounded px-2 py-1.5 bg-card text-foreground focus:outline-none focus:ring-1 focus:ring-primary w-full";

const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const labelCls = "text-xs font-semibold text-muted-foreground uppercase";

const emptyReport = (): Partial<IrregularityRow> => ({
  report_id: "Assigned on saving",
  flight_no: "", airline: "", station: "",
  incident_date: today(), incident_time: "", registration: "", place_of_irregularity: "",
  severity: "Low", category: "", status: "Open",
  description: "", reported_by: "", assigned_to: "", resolution: "",
  reporting_date: today(), reported_source: "", report_type: "Report",
  investigation_required: "", closed_by: "",
  involved_staff: staffLines({ involved_staff: [] }),
});

export default function IrregularityReportsPage() {
  const { station, loading: stationLoading } = useUserStation();
  const { data: reports, isLoading, add, update, remove, isAdding } = useSupabaseTable<IrregularityRow>("irregularity_reports", { stationFilter: true });
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("All");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [showFilters, setShowFilters] = useState(false);
  const [showAdd, setShowAdd] = useState(false);
  const [newReport, setNewReport] = useState<Partial<IrregularityRow>>(emptyReport());
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [editId, setEditId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [pdfBusy, setPdfBusy] = useState<string | null>(null);
  const [excelBusy, setExcelBusy] = useState(false);

  const filtered = useMemo(() => {
    let r = reports;
    if (statusFilter !== "All") r = r.filter(i => i.status === statusFilter);
    if (fromDate || toDate) r = filterByDateRange(r, fromDate, toDate);
    if (search) {
      const s = search.toLowerCase();
      r = r.filter(i =>
        i.report_id.toLowerCase().includes(s) ||
        i.flight_no.toLowerCase().includes(s) ||
        i.airline.toLowerCase().includes(s) ||
        i.category.toLowerCase().includes(s)
      );
    }
    return r;
  }, [reports, statusFilter, fromDate, toDate, search]);
  const { pageRows, ...pag } = usePagination(filtered, { resetKey: [statusFilter, fromDate, toDate, search] });


  const openNew = () => { setEditId(null); setNewReport({ ...emptyReport(), station: station || "" }); setShowAdd(true); };
  const openEdit = (r: IrregularityRow) => {
    setEditId(r.id);
    setNewReport({ ...r, reporting_date: r.reporting_date || String(r.created_at || "").slice(0, 10), involved_staff: staffLines(r) });
    setShowAdd(true);
  };
  const setStaff = (i: number, patch: Partial<InvolvedStaff>) =>
    setNewReport(d => ({ ...d, involved_staff: (d.involved_staff || []).map((s, n) => (n === i ? { ...s, ...patch } : s)) }));

  const saveNew = async () => {
    if (!newReport.flight_no) {
      toast({ title: "Flight number is required", variant: "destructive" });
      return;
    }
    const { id: _id, created_at: _c, resolved_at: _r, ...fields } = newReport as any;
    delete fields.updated_at;
    delete fields.report_id;
    delete fields.station;
    delete fields.incident_date;
    delete fields.reporting_date;
    const payload = {
      ...fields,
      involved_staff: (newReport.involved_staff || []).filter(s => s.name?.trim() || s.position?.trim()),
    };
    setSaving(true);
    try {
      if (editId) await update({ id: editId, ...payload } as any);
      else await add(payload as any);
      setShowAdd(false);
      setNewReport(emptyReport());
      setEditId(null);
    } catch {
      /* the save error is already shown */
    } finally {
      setSaving(false);
    }
  };

  // The register: same sheet and columns as the AVSEC Occurrences Reporting System file.
  const handleExport = async () => {
    setExcelBusy(true);
    try {
      await downloadRegister(filtered);
    } catch (e: any) {
      toast({ title: "Excel download failed", description: e?.message, variant: "destructive" });
    } finally {
      setExcelBusy(false);
    }
  };

  // One report on the Security Irregularity Report form.
  const handlePdf = async (r: IrregularityRow) => {
    setPdfBusy(r.id);
    try {
      downloadBlob(await buildIrregularityPdf(r), reportPdfFileName(r));
    } catch (e: any) {
      toast({ title: "PDF download failed", description: e?.message, variant: "destructive" });
    } finally {
      setPdfBusy(null);
    }
  };

  if (isLoading) return <div className="flex items-center justify-center h-64"><div className="animate-spin h-8 w-8 border-4 border-primary border-t-transparent rounded-full" /></div>;

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl md:text-2xl font-bold text-foreground flex items-center gap-2">
            <AlertTriangle size={22} className="text-destructive" /> Irregularity Reports
          </h1>
          <p className="text-muted-foreground text-sm mt-1">Security incident tracking and management</p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={() => setShowFilters(f => !f)} className="toolbar-btn-outline">
            <Filter size={14} /> Filter
          </button>
          <button onClick={handleExport} disabled={excelBusy} className="toolbar-btn-outline">
            {excelBusy ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />} Download Excel
          </button>
          <button onClick={openNew} className="toolbar-btn-primary bg-destructive hover:bg-destructive/90 text-destructive-foreground">
            <AlertTriangle size={14} /> Report Incident
          </button>
        </div>
      </div>

      {/* Search & Filters */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex-1 min-w-[220px] max-w-md">
            <label htmlFor="ir-search" className={labelCls}>Search</label>
            <div className="relative mt-1">
              <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <input id="ir-search" type="text" value={search} onChange={e => setSearch(e.target.value)}
                className="pl-8 pr-3 h-10 text-sm border rounded-md bg-card text-foreground w-full focus:outline-none focus:ring-1 focus:ring-primary" />
            </div>
          </div>
          <div className="w-full sm:w-48">
            <label htmlFor="ir-from-date" className={labelCls}>From Date</label>
            <DateInput id="ir-from-date" value={fromDate} onChange={e => setFromDate(e.target.value)} className="mt-1 !flex-nowrap" />
          </div>
          <div className="w-full sm:w-48">
            <label htmlFor="ir-to-date" className={labelCls}>To Date</label>
            <DateInput id="ir-to-date" value={toDate} onChange={e => setToDate(e.target.value)} className="mt-1 !flex-nowrap" />
          </div>
          {(fromDate || toDate) && (
            <button type="button" onClick={() => { setFromDate(""); setToDate(""); }} className="toolbar-btn-outline h-10">
              <X size={14} /> Clear dates
            </button>
          )}
        </div>
        {showFilters && (
          <div className="flex gap-2">
            {["All", ...IR_STATUSES].map(s => (
              <button key={s} onClick={() => { setStatusFilter(s);  }}
                className={`text-xs px-3 py-1.5 rounded-full border font-medium transition-colors ${statusFilter === s ? "bg-primary text-primary-foreground border-primary" : "bg-card text-muted-foreground border-border hover:bg-muted"}`}>
                {s}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Table */}
      <div className="bg-card rounded-lg border overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr>
                {["ID", "Flight", "Airline", "Station", "Date", "Severity", "Category", "Status", ""].map(h => (
                  <th key={h} className="data-table-header px-4 py-3 text-left whitespace-nowrap">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {pageRows.length === 0 ? (
                <tr><td colSpan={9} className="text-center py-16">
                  <AlertTriangle size={40} className="mx-auto text-muted-foreground/30 mb-3" />
                  <p className="font-semibold text-foreground">No incidents found</p>
                </td></tr>
              ) : pageRows.map(r => (
                <tr key={r.id} className="data-table-row">
                  <td className="px-4 py-3 font-mono text-xs font-semibold text-foreground">{r.report_id}</td>
                  <td className="px-4 py-3 font-semibold text-foreground">{r.flight_no}</td>
                  <td className="px-4 py-3 text-muted-foreground">{r.airline}</td>
                  <td className="px-4 py-3">
                    <span className="text-xs font-mono font-bold bg-muted px-1.5 py-0.5 rounded">{r.station}</span>
                  </td>
                  <td className="px-4 py-3 text-muted-foreground">{formatDateDMY(r.incident_date)}</td>
                  <td className="px-4 py-3">
                    <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${severityColors[r.severity] || ""}`}>{r.severity}</span>
                  </td>
                  <td className="px-4 py-3 text-foreground">{r.category}</td>
                  <td className="px-4 py-3">
                    <span className={`text-xs font-medium px-2 py-0.5 rounded-full border ${statusColors[r.status] || ""}`}>{r.status}</span>
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    <button onClick={() => handlePdf(r)} disabled={pdfBusy === r.id} className="text-primary/80 hover:text-primary p-1 rounded hover:bg-primary/10" title="Download PDF" aria-label={`Download PDF ${r.report_id}`}>
                      {pdfBusy === r.id ? <Loader2 size={14} className="animate-spin" /> : <FileDown size={14} />}
                    </button>
                    <button onClick={() => openEdit(r)} className="text-muted-foreground hover:text-foreground p-1 rounded hover:bg-muted" title="Edit" aria-label={`Edit ${r.report_id}`}>
                      <Pencil size={14} />
                    </button>
                    <button onClick={() => setDeleteId(r.id)} className="text-destructive/70 hover:text-destructive p-1 rounded hover:bg-destructive/10" title="Delete">
                      <Trash2 size={14} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <TablePagination {...pag} />
      </div>

      {/* Add / edit incident */}
      {showAdd && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/40 backdrop-blur-sm">
          <div className="bg-card rounded-xl border shadow-2xl w-full max-w-3xl max-h-[92vh] overflow-y-auto m-4">
            <div className="sticky top-0 bg-card border-b px-6 py-4 flex items-center justify-between rounded-t-xl z-10">
              <h2 className="font-bold text-foreground text-lg flex items-center gap-2">
                <AlertTriangle size={18} className="text-destructive" /> {editId ? "Edit Irregularity Report" : "Report Incident"}
              </h2>
              <button onClick={() => setShowAdd(false)} aria-label="Close" className="p-1.5 hover:bg-muted rounded-full text-muted-foreground"><X size={18} /></button>
            </div>
            <div className="p-6 space-y-4">
              <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                <div><label htmlFor="irr-report_id" className={labelCls}>Report ID</label>
                  <input id="irr-report_id" className={inputCls} value={newReport.report_id || ""} readOnly /></div>
                <div><label htmlFor="irr-station" className={labelCls}>Station</label>
                  <input id="irr-station" className={inputCls} value={newReport.station || ""} readOnly /></div>
                <div><label htmlFor="irr-flight_no" className={labelCls}>Flight Number</label>
                  <input id="irr-flight_no" className={inputCls} value={(newReport as any).flight_no || ""} onChange={e => setNewReport(d => ({ ...d, flight_no: e.target.value }))} /></div>
                <div><label htmlFor="irr-registration" className={labelCls}>Registration</label>
                  <input id="irr-registration" className={inputCls} value={(newReport as any).registration || ""} onChange={e => setNewReport(d => ({ ...d, registration: e.target.value }))} /></div>
                <div><label htmlFor="irr-airline" className={labelCls}>Airline</label>
                  <input id="irr-airline" className={inputCls} value={(newReport as any).airline || ""} onChange={e => setNewReport(d => ({ ...d, airline: e.target.value }))} /></div>
                <div><label htmlFor="irr-place_of_irregularity" className={labelCls}>Place of Irregularity</label>
                  <input id="irr-place_of_irregularity" className={inputCls} value={(newReport as any).place_of_irregularity || ""} onChange={e => setNewReport(d => ({ ...d, place_of_irregularity: e.target.value }))} /></div>
                <div><label htmlFor="irr-date" className={labelCls}>Date</label>
                  <input id="irr-date" className={inputCls} value={formatDateDMY(newReport.incident_date || "")} readOnly /></div>
                <div><label htmlFor="irr-time" className={labelCls}>Time (HH:MM)</label>
                  <MaskedTimeInput id="irr-time" placeholder="" className={inputCls + " h-10"} value={newReport.incident_time || ""} onChange={v => setNewReport(d => ({ ...d, incident_time: v }))} /></div>
                <div><label htmlFor="irr-reporting-date" className={labelCls}>Reporting Date</label>
                  <input id="irr-reporting-date" className={inputCls} value={formatDateDMY(newReport.reporting_date || "")} readOnly /></div>
                <div><label htmlFor="irr-reported_source" className={labelCls}>Airline / Staff / Other</label>
                  <select id="irr-reported_source" className={selectCls} value={(newReport as any).reported_source || ""} onChange={e => setNewReport(d => ({ ...d, reported_source: e.target.value }))}>
                    <option value="">—</option>
                    {REPORT_SOURCES.map(o => <option key={o}>{o}</option>)}
                  </select></div>
                <div><label htmlFor="irr-report_type" className={labelCls}>Report / Complaint</label>
                  <select id="irr-report_type" className={selectCls} value={(newReport as any).report_type || ""} onChange={e => setNewReport(d => ({ ...d, report_type: e.target.value }))}>
                    
                    {REPORT_TYPES.map(o => <option key={o}>{o}</option>)}
                  </select></div>
                <div><label htmlFor="irr-severity" className={labelCls}>Severity</label>
                  <select id="irr-severity" className={selectCls} value={(newReport as any).severity || ""} onChange={e => setNewReport(d => ({ ...d, severity: e.target.value }))}>
                    
                    {SEVERITIES.map(o => <option key={o}>{o}</option>)}
                  </select></div>
                <div><label htmlFor="irr-category" className={labelCls}>Category</label>
                  <select id="irr-category" className={selectCls} value={(newReport as any).category || ""} onChange={e => setNewReport(d => ({ ...d, category: e.target.value }))}>
                    <option value="">—</option>
                    {CATEGORIES.map(o => <option key={o}>{o}</option>)}
                  </select></div>
                <div><label htmlFor="irr-status" className={labelCls}>Status</label>
                  <select id="irr-status" className={selectCls} value={(newReport as any).status || ""} onChange={e => setNewReport(d => ({ ...d, status: e.target.value }))}>
                    
                    {IR_STATUSES.map(o => <option key={o}>{o}</option>)}
                  </select></div>
              </div>
              <div><label htmlFor="irr-description" className={labelCls}>Description of Irregularity</label>
                <textarea id="irr-description" dir="auto" className={inputCls + " resize-y"} rows={5} value={newReport.description || ""} onChange={e => setNewReport(d => ({ ...d, description: e.target.value }))} /></div>

              <div>
                <p className={labelCls}>Involved Staff</p>
                <div className="mt-1 space-y-2">
                  {(newReport.involved_staff || []).map((s, i) => (
                    <div key={i} className="grid grid-cols-[1.5rem_1fr_1fr] items-center gap-2">
                      <span className="text-sm font-semibold text-muted-foreground">{i + 1}</span>
                      <input aria-label={`Involved staff ${i + 1} name`} className={inputCls} value={s.name} onChange={e => setStaff(i, { name: e.target.value })} />
                      <input aria-label={`Involved staff ${i + 1} position`} className={inputCls} value={s.position} onChange={e => setStaff(i, { position: e.target.value })} />
                    </div>
                  ))}
                  <div className="grid grid-cols-[1.5rem_1fr_1fr] gap-2 text-xs text-muted-foreground"><span /><span>Name</span><span>Position</span></div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div><label htmlFor="irr-reported_by" className={labelCls}>Completed by</label>
                  <input id="irr-reported_by" className={inputCls} value={(newReport as any).reported_by || ""} onChange={e => setNewReport(d => ({ ...d, reported_by: e.target.value }))} /></div>
                <div><label htmlFor="irr-assigned_to" className={labelCls}>Assigned To</label>
                  <input id="irr-assigned_to" className={inputCls} value={(newReport as any).assigned_to || ""} onChange={e => setNewReport(d => ({ ...d, assigned_to: e.target.value }))} /></div>
              </div>
              <div><label htmlFor="irr-resolution" className={labelCls}>Actions Taken</label>
                <textarea id="irr-resolution" dir="auto" className={inputCls + " resize-y"} rows={3} value={newReport.resolution || ""} onChange={e => setNewReport(d => ({ ...d, resolution: e.target.value }))} /></div>
              <div className="grid grid-cols-2 gap-4">
                <div><label htmlFor="irr-investigation_required" className={labelCls}>Investigation Required</label>
                  <select id="irr-investigation_required" className={selectCls} value={(newReport as any).investigation_required || ""} onChange={e => setNewReport(d => ({ ...d, investigation_required: e.target.value }))}>
                    <option value="">—</option>
                    {YES_NO.map(o => <option key={o}>{o}</option>)}
                  </select></div>
                <div><label htmlFor="irr-closed_by" className={labelCls}>Closed by</label>
                  <input id="irr-closed_by" className={inputCls} value={(newReport as any).closed_by || ""} onChange={e => setNewReport(d => ({ ...d, closed_by: e.target.value }))} list="irr-closed-by-names" /></div>
                <datalist id="irr-closed-by-names">{CLOSED_BY_NAMES.map(n => <option key={n} value={n} />)}</datalist>
              </div>
            </div>
            <div className="sticky bottom-0 bg-card border-t px-6 py-4 flex gap-3 justify-end rounded-b-xl">
              <button onClick={() => setShowAdd(false)} className="toolbar-btn-outline">Cancel</button>
              <button onClick={saveNew} disabled={saving || isAdding || stationLoading || (!editId && !station)} className="toolbar-btn-primary bg-destructive hover:bg-destructive/90 text-destructive-foreground">
                {saving ? "Saving…" : editId ? "Save Changes" : "Submit Report"}
              </button>
            </div>
          </div>
        </div>
      )}

      <AlertDialog open={!!deleteId} onOpenChange={open => !open && setDeleteId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Report</AlertDialogTitle>
            <AlertDialogDescription>This action cannot be undone.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={async () => { if (deleteId) { await remove(deleteId); setDeleteId(null); } }} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
