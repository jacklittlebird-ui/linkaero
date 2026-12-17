import { useState, useMemo, useRef, useCallback } from "react";
import { TablePagination, usePagination } from "@/components/ui/table-pagination";
import {
  Search, Plus, Download, Upload, FileText, ChevronLeft, ChevronRight,
  Pencil, Trash2, AlertTriangle, CheckCircle, Clock, Calendar, Eye, X, Shield
} from "lucide-react";
import * as XLSX from "xlsx";
import { useSupabaseTable } from "@/hooks/useSupabaseQuery";
import { useAirlinesRef } from "@/data/referenceData";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel,
  AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle
} from "@/components/ui/alert-dialog";
import type { ContractRow, ContractStatus } from "@/components/contracts/ContractTypes";
import { daysUntilExpiry, emptyContract, STATUSES, CONTRACT_TYPES, SERVICE_CATEGORIES } from "@/components/contracts/ContractTypes";
import { ContractStatusBadge, ContractTypeBadge } from "@/components/contracts/ContractStatusBadge";
import { ContractForm } from "@/components/contracts/ContractForm";
import { ContractDetailModal } from "@/components/contracts/ContractDetailModal";
import { ContractRatesAuditPanel } from "@/components/contracts/ContractRatesAuditPanel";
import { VendorContractsPanel } from "@/components/contracts/VendorContractsPanel";
import { Handshake } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { useVendorContracts } from "@/hooks/useVendorRates";
import { GROUND_HANDLING } from "@/lib/vendorContracts";

const PAGE_SIZE = 15;

const SERVICE_TABS = [
  { key: "all", label: "All Contracts", icon: <FileText size={14} /> },
  { key: "Ground Handling", label: "Ground Handling", icon: <FileText size={14} /> },
  { key: "Security", label: "Security", icon: <Shield size={14} /> },
  { key: "Catering", label: "Catering", icon: <FileText size={14} /> },
  { key: "Fuel", label: "Fuel", icon: <FileText size={14} /> },
  { key: "Cargo", label: "Cargo", icon: <FileText size={14} /> },
  { key: "Passenger", label: "Passenger Services", icon: <FileText size={14} /> },
  { key: "Lounge", label: "Lounge & VVIP", icon: <FileText size={14} /> },
  { key: "Hotel", label: "Hotel Accommodation", icon: <FileText size={14} /> },
  { key: "Transportation", label: "Transportation", icon: <FileText size={14} /> },
  { key: "vendors", label: "Airports & Other Vendors", icon: <Handshake size={14} /> },
];

// const SERVICE_SCOPES = ["Ad-Hoc", "Arrival Only", "Departure Only", "Full Service", "Maintenance", "Supervision Only", "Turnaround"];

type ServiceRate = {
  id?: string;
  service_type: string;
  rate: number;
  staff_count: number;
  duration_hours: number;
};

export default function ContractsPage() {
  const { data: contracts, isLoading, add, update, remove, bulkInsert, isAdding, isUpdating } = useSupabaseTable<ContractRow>("contracts");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("All");
  const [params, setParams] = useSearchParams();
  const activeTab = SERVICE_TABS.some(t => t.key === params.get("tab")) ? params.get("tab")! : "all";
  const setActiveTab = (key: string) => setParams(prev => { const n = new URLSearchParams(prev); n.set("tab", key); return n; });
  const { data: vendorContracts = [] } = useVendorContracts();
  const vendorCount = (key: string) => key === "vendors"
    ? vendorContracts.filter(v => v.service_category !== GROUND_HANDLING).length
    : key === GROUND_HANDLING ? vendorContracts.filter(v => v.service_category === GROUND_HANDLING).length : 0;
  const [showAdd, setShowAdd] = useState(false);
  const [newContract, setNewContract] = useState<Partial<ContractRow>>(emptyContract());
  const [editId, setEditId] = useState<string | null>(null);
  const [editData, setEditData] = useState<Partial<ContractRow>>({});
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [viewContract, setViewContract] = useState<ContractRow | null>(null);
  const [newServiceRates, setNewServiceRates] = useState<ServiceRate[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const filtered = useMemo(() => {
    let r = contracts;
    if (activeTab !== "all") r = r.filter(c => (c.services || "").toLowerCase().includes(activeTab.toLowerCase()) || c.contract_type === activeTab);
    if (statusFilter !== "All") r = r.filter(c => c.status === statusFilter);
    if (search) {
      const s = search.toLowerCase();
      r = r.filter(c =>
        c.airline.toLowerCase().includes(s) ||
        c.contract_no.toLowerCase().includes(s) ||
        (c.services || "").toLowerCase().includes(s) ||
        (c.contact_person || "").toLowerCase().includes(s) ||
        (c.sgha_ref || "").toLowerCase().includes(s)
      );
    }
    return r;
  }, [contracts, activeTab, statusFilter, search]);

  const { pageRows: pageData, ...pag } = usePagination(filtered, { resetKey: [search, statusFilter, activeTab] });
  const expiringCount = contracts.filter(c => c.status === "Active" && daysUntilExpiry(c.end_date) <= 90 && daysUntilExpiry(c.end_date) > 0).length;
  const activeValue = contracts.filter(c => c.status === "Active").reduce((s, c) => s + c.annual_value, 0);

  const saveNew = async () => {
    if (!newContract.airline) return;
    await add(newContract as any);
    setShowAdd(false); setNewContract(emptyContract()); setNewServiceRates([]);
  };
  const startEdit = (c: ContractRow) => { setEditId(c.id); setEditData({ ...c }); };
  const saveEdit = async () => {
    if (!editId) return;
    const { id, ...rest } = editData;
    await update({ id: editId, ...rest } as any);
    setEditId(null);
  };
  const confirmDelete = async () => {
    if (!deleteId) return;
    await remove(deleteId);
    setDeleteId(null);
  };

  const handleExport = () => {
    const ws = XLSX.utils.json_to_sheet(filtered.map(c => ({
      "Contract No": c.contract_no, "Type": c.contract_type, "SGHA Ref": c.sgha_ref,
      "Airline": c.airline, "IATA": c.airline_iata || "",
      "Contact Person": c.contact_person, "Contact Email": c.contact_email,
      "Start Date": c.start_date, "End Date": c.end_date,
      "Services": c.services || "", "Stations": c.stations || "",
      "Currency": c.currency, "Annual Value": c.annual_value,
      "Payment Terms": c.payment_terms, "Billing Frequency": c.billing_frequency,
      "Status": c.status, "Auto-Renew": c.auto_renew ? "Yes" : "No", "Notes": c.notes || "",
    })));
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, "Contracts"); XLSX.writeFile(wb, "Link_Contracts_Export.xlsx");
  };

  const handleUpload = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]; if (!file) return;
    const reader = new FileReader();
    reader.onload = async (evt) => {
      const wb = XLSX.read(evt.target?.result, { type: "binary" });
      const json = XLSX.utils.sheet_to_json<any>(wb.Sheets[wb.SheetNames[0]]);
      const rows = json.map((row: any) => ({
        contract_no: row["Contract No"] || "", contract_type: row["Type"] || "Schedule",
        sgha_ref: row["SGHA Ref"] || "", airline: row["Airline"] || "",
        airline_iata: row["IATA"] || "", contact_person: row["Contact Person"] || "",
        contact_email: row["Contact Email"] || "",
        start_date: row["Start Date"] || "", end_date: row["End Date"] || "",
        services: row["Services"] || "", stations: row["Stations"] || "",
        currency: row["Currency"] || "USD", annual_value: Number(row["Annual Value"] || 0),
        payment_terms: row["Payment Terms"] || "Net 30",
        billing_frequency: row["Billing Frequency"] || "Monthly",
        status: row["Status"] || "Pending", auto_renew: row["Auto-Renew"] === "Yes",
        notes: row["Notes"] || "",
      }));
      await bulkInsert(rows);
      
    };
    reader.readAsBinaryString(file); e.target.value = "";
  }, [bulkInsert]);

  const openNewContractForm = (serviceType?: string) => {
    const nc = emptyContract();
    if (serviceType && serviceType !== "all") {
      nc.services = serviceType;
      nc.contract_type = "Schedule";
      (nc as any).service_category = serviceType === "Security" ? "Security" : "Full Handling";
    }
    setNewContract(nc);
    setNewServiceRates([]);
    setShowAdd(true);
  };

  if (isLoading) return <div className="flex items-center justify-center h-64"><div className="animate-spin h-8 w-8 border-4 border-primary border-t-transparent rounded-full" /></div>;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl md:text-2xl font-bold text-foreground flex items-center gap-2"><FileText size={22} className="text-primary" /> Contracts</h1>
        <p className="text-muted-foreground text-sm mt-1">SGHA-compliant airline service agreements & contract management</p>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="stat-card"><div className="stat-card-icon bg-primary"><FileText size={20} /></div><div><div className="text-xl md:text-2xl font-bold text-foreground">{contracts.length}</div><div className="text-xs text-muted-foreground">Total Contracts</div></div></div>
        <div className="stat-card"><div className="stat-card-icon bg-success"><CheckCircle size={20} /></div><div><div className="text-xl md:text-2xl font-bold text-foreground">{contracts.filter(c => c.status === "Active").length}</div><div className="text-xs text-muted-foreground">Active</div></div></div>
        <div className="stat-card"><div className="stat-card-icon bg-warning"><AlertTriangle size={20} /></div><div><div className="text-xl md:text-2xl font-bold text-foreground">{expiringCount}</div><div className="text-xs text-muted-foreground">Expiring ≤90d</div></div></div>
        <div className="stat-card"><div className="stat-card-icon bg-info"><Calendar size={20} /></div><div><div className="text-xl md:text-2xl font-bold text-foreground">${activeValue.toLocaleString()}</div><div className="text-xs text-muted-foreground">Active Annual Value</div></div></div>
        <div className="stat-card"><div className="stat-card-icon bg-muted"><Clock size={20} /></div><div><div className="text-xl md:text-2xl font-bold text-foreground">{contracts.filter(c => c.status === "Pending").length}</div><div className="text-xs text-muted-foreground">Pending Approval</div></div></div>
      </div>

      {/* Service Type Tabs */}
      <div className="flex items-center gap-1 overflow-x-auto pb-1 border-b">
        {SERVICE_TABS.map(tab => (
          <button
            key={tab.key}
            onClick={() => setActiveTab(tab.key)}
            className={`flex items-center gap-1.5 px-3 py-2 text-sm font-medium whitespace-nowrap border-b-2 transition-colors ${
              activeTab === tab.key
                ? "border-primary text-primary"
                : "border-transparent text-muted-foreground hover:text-foreground hover:border-muted"
            }`}
          >
            {tab.icon} {tab.label}
            {tab.key !== "all" && (
              <span className="text-xs bg-muted px-1.5 py-0.5 rounded-full ms-1">
                {contracts.filter(c => (c.services || "").toLowerCase().includes(tab.key.toLowerCase()) || c.contract_type === tab.key).length + vendorCount(tab.key)}
              </span>
            )}
          </button>
        ))}
      </div>

      {activeTab === "vendors" && <VendorContractsPanel exclude={GROUND_HANDLING} />}
      {activeTab === GROUND_HANDLING && <VendorContractsPanel category={GROUND_HANDLING} />}

      <div className={activeTab === "vendors" ? "hidden" : "space-y-5"}>
      {/* Renewal Alerts */}
      {expiringCount > 0 && (
        <div className="bg-warning/10 border border-warning/30 rounded-lg p-4">
          <h3 className="text-sm font-bold text-warning flex items-center gap-2 mb-2"><AlertTriangle size={14} /> Renewal Alerts</h3>
          <div className="space-y-1">
            {contracts.filter(c => c.status === "Active" && daysUntilExpiry(c.end_date) <= 90 && daysUntilExpiry(c.end_date) > 0).map(c => (
              <p key={c.id} className="text-sm text-foreground">
                <span className="font-semibold">{c.airline}</span> ({c.contract_no}) — <span className="font-bold text-warning">{daysUntilExpiry(c.end_date)} days</span>
                {c.contact_person && <span className="text-muted-foreground ml-2">• Contact: {c.contact_person}</span>}
              </p>
            ))}
          </div>
        </div>
      )}

      {/* Contract Rates Audit — surfaces missing Arrival/Departure Security pairs */}
      <ContractRatesAuditPanel />

      {/* Table */}
      <div className="bg-card rounded-lg border overflow-hidden">
        <div className="p-4 border-b flex flex-wrap items-center gap-3">
          <h2 className="text-base font-semibold text-foreground mr-auto">
            {activeTab === "all" ? "All Contracts" : activeTab === GROUND_HANDLING ? "Airline contracts (customers)" : `${SERVICE_TABS.find(t => t.key === activeTab)?.label} Contracts`}
          </h2>
          <div className="relative">
            <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <input type="text" placeholder="Search contracts…" value={search} onChange={e => setSearch(e.target.value)}
              className="pl-8 pr-3 py-1.5 text-sm border rounded bg-card text-foreground placeholder:text-muted-foreground w-52 focus:outline-none focus:ring-1 focus:ring-primary" />
          </div>
          <select value={statusFilter} onChange={e => setStatusFilter(e.target.value)} className="text-sm border rounded px-2 py-1.5 bg-card text-foreground">
            <option>All</option>{STATUSES.map(s => <option key={s}>{s}</option>)}
          </select>
          <button onClick={() => openNewContractForm(activeTab)} className="toolbar-btn-primary"><Plus size={14} /> New Contract</button>
          <button onClick={() => fileInputRef.current?.click()} className="toolbar-btn-success"><Upload size={14} /> Upload</button>
          <button onClick={handleExport} className="toolbar-btn-outline"><Download size={14} /> Export</button>
          <input ref={fileInputRef} type="file" accept=".xlsx,.xls" className="hidden" onChange={handleUpload} />
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr>{["#","CONTRACT NO","TYPE","AIRLINE","STATIONS","START DATE","END DATE","DURATION","VALUE","BILLING","PAYMENT","STATUS","RENEW","ACTIONS"].map(h => (
              <th key={h} className="data-table-header px-3 py-3 text-left whitespace-nowrap">{h}</th>
            ))}</tr></thead>
            <tbody>
              {pageData.length === 0 ? (
                <tr><td colSpan={14} className="text-center py-16"><FileText size={40} className="mx-auto text-muted-foreground/30 mb-3" /><p className="font-semibold text-foreground">No Contracts Found</p></td></tr>
              ) : pageData.map((c, i) => {
                const days = daysUntilExpiry(c.end_date);
                const expiringSoon = c.status === "Active" && days <= 90 && days > 0;
                return (
                  <tr key={c.id} className={`data-table-row ${expiringSoon ? "bg-warning/5" : ""}`}>
                    <td className="px-3 py-2.5 text-muted-foreground text-xs">{pag.page * pag.pageSize + i + 1}</td>
                    <td className="px-3 py-2.5">
                      <button onClick={() => setViewContract(c)} className="font-mono text-xs font-semibold text-primary hover:underline cursor-pointer">{c.contract_no}</button>
                      {expiringSoon && <span className="ml-1 text-warning text-xs font-bold">⚠ {days}d</span>}
                    </td>
                    <td className="px-3 py-2.5"><ContractTypeBadge type={c.contract_type} /></td>
                    <td className="px-3 py-2.5">
                      <div className="font-semibold text-foreground">{c.airline}</div>
                      {c.airline_iata && <div className="text-xs text-muted-foreground">{c.airline_iata}</div>}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-xs text-muted-foreground">{c.stations || "—"}</td>
                    <td className="px-3 py-2.5 text-xs whitespace-nowrap">{fmtDMY(c.start_date)}</td>
                    <td className="px-3 py-2.5 text-xs whitespace-nowrap">{fmtDMY(c.end_date)}</td>
                    <td className="px-3 py-2.5 text-xs whitespace-nowrap text-muted-foreground">{contractDuration(c.start_date, c.end_date)}</td>
                    <td className="px-3 py-2.5 font-semibold text-success">{c.currency} {c.annual_value.toLocaleString()}</td>
                    <td className="px-3 py-2.5 text-xs text-muted-foreground">{c.billing_frequency}</td>
                    <td className="px-3 py-2.5 text-xs text-muted-foreground">{c.payment_terms}</td>
                    <td className="px-3 py-2.5"><ContractStatusBadge status={c.status} /></td>
                    <td className="px-3 py-2.5 text-xs text-muted-foreground">{c.auto_renew ? "✔️" : "—"}</td>
                    <td className="px-3 py-2.5 flex gap-1.5">
                      <button onClick={() => setViewContract(c)} className="text-primary hover:text-primary/80" title="View"><Eye size={13} /></button>
                      <button onClick={() => startEdit(c)} className="text-info hover:text-info/80" title="Edit"><Pencil size={13} /></button>
                      <button onClick={() => setDeleteId(c.id)} className="text-destructive hover:text-destructive/80" title="Delete"><Trash2 size={13} /></button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <TablePagination {...pag} />
      </div>
      </div>

      {showAdd && (
        <ContractFormModal
          title="New Contract"
          data={newContract}
          onChange={setNewContract}
          onCancel={() => setShowAdd(false)}
          onSave={saveNew}
          isSaving={isAdding}
          serviceRates={newServiceRates}
          onServiceRatesChange={setNewServiceRates}
        />
      )}

      {editId && (
        <ContractFormModal
          title="Edit Contract"
          data={editData}
          onChange={setEditData}
          onCancel={() => setEditId(null)}
          onSave={saveEdit}
          isSaving={isUpdating}
          serviceRates={[]}
          onServiceRatesChange={() => {}}
        />
      )}

      {viewContract && (
        <ContractDetailModal
          contract={viewContract}
          onClose={() => setViewContract(null)}
        />
      )}


      <AlertDialog open={!!deleteId} onOpenChange={() => setDeleteId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Are you sure?</AlertDialogTitle>
            <AlertDialogDescription>This will permanently delete the contract and all associated rates.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={confirmDelete} className="bg-destructive text-destructive-foreground">Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

const inputCls = "w-full px-3 py-1.5 text-sm border rounded bg-card text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary";
const selectCls = "w-full px-3 py-1.5 text-sm border rounded bg-card text-foreground focus:outline-none focus:ring-1 focus:ring-primary";
const RATE_SERVICE_TYPES = ["Arrival", "Departure", "Turnaround", "Night Stop", "ADHOC", "Overtime", "Staffing", "Cargo", "UN"];
const SERVICE_SCOPES_LIST = ["All Security Types", "Ad-Hoc", "Arrival Only", "Departure Only", "Full Service", "Maintenance", "Supervision Only", "Turnaround"];

const ContractFormModal = ({ data, onChange, onCancel, onSave, isSaving, title, serviceRates: serviceRatesProp, onServiceRatesChange }: any) => {
  const serviceRates: any[] = Array.isArray(serviceRatesProp) ? serviceRatesProp : [];
  const set = (key: string, val: any) => onChange({ ...data, [key]: val });
  const { data: airlinesData } = useAirlinesRef();
  const airlines = airlinesData ?? [];

  const addRate = () => {
    onServiceRatesChange([...serviceRates, { service_type: "", rate: 0, staff_count: 0, duration_hours: 0 }]);
  };

  const updateRate = (idx: number, key: string, val: any) => {
    const updated = [...serviceRates];
    (updated[idx] as any)[key] = val;
    onServiceRatesChange(updated);
  };

  const removeRate = (idx: number) => {
    onServiceRatesChange(serviceRates.filter((_, i) => i !== idx));
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/40 backdrop-blur-sm">
      <div className="bg-card rounded-xl border shadow-2xl w-full max-w-5xl max-h-[92vh] overflow-y-auto m-4">
        <div className="sticky top-0 bg-card border-b px-6 py-4 flex items-center justify-between rounded-t-xl z-10">
          <h2 className="font-bold text-foreground text-lg">{title}</h2>
          <button onClick={onCancel} className="p-1.5 hover:bg-muted rounded-full text-muted-foreground"><X size={18} /></button>
        </div>

        <div className="p-6 space-y-5">
          {/* Airline & Station & Contract Type */}
          <div className="grid grid-cols-3 gap-4">
            <div>
              <label className="text-sm font-semibold text-foreground">Airline</label>
              <select
                className={selectCls}
                value={data.airline || ""}
                onChange={e => {
                  const a = airlines.find(x => x.name === e.target.value);
                  onChange({ ...data, airline: e.target.value, airline_iata: a?.iata_code || "" });
                }}
              >
                <option value="">Select airline</option>
                {airlines.map(a => <option key={a.id} value={a.name}>{a.name}{a.iata_code ? ` (${a.iata_code})` : ""}</option>)}
              </select>
            </div>
            <div>
              <label className="text-sm font-semibold text-foreground">Station (Airport)</label>
              <input className={inputCls} value={data.stations || ""} onChange={e => set("stations", e.target.value)} placeholder="Select station" />
            </div>
            <div>
              <label className="text-sm font-semibold text-foreground">Contract Type</label>
              <select className={selectCls} value={data.contract_type || "Schedule"} onChange={e => set("contract_type", e.target.value)}>
                {CONTRACT_TYPES.map(t => <option key={t}>{t}</option>)}
              </select>
            </div>
          </div>

          {/* Service Category & Scope */}
          <div className="grid grid-cols-3 gap-4">
            <div>
              <label className="text-sm font-semibold text-foreground">Service Category</label>
              <select className={selectCls} value={(data as any).service_category || "Full Handling"} onChange={e => set("service_category", e.target.value)}>
                {SERVICE_CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <div>
              <label className="text-sm font-semibold text-foreground">Service Scope</label>
              <select className={selectCls} value={(data as any).service_scope || ""} onChange={e => set("service_scope", e.target.value)}>
                <option value="">Select scope</option>
                {SERVICE_SCOPES_LIST.map(s => <option key={s}>{s}</option>)}
              </select>
            </div>
            <div>
              <label className="text-sm font-semibold text-foreground">Default Team Size</label>
              <input className={inputCls} value={(data as any).default_team_size || ""} onChange={e => set("default_team_size", e.target.value)} placeholder="e.g. 3-person, 5 staff" />
            </div>
          </div>
          {((data as any).service_category === "Security" || (data as any).service_category === "Both") && (
            <div className="text-xs text-muted-foreground bg-primary/5 border border-primary/20 rounded p-2">
              💡 After saving, open the contract to add per-airport security rates (Turnaround, Night Stop, ADHOC, Manpower, Ramp Vehicle) using the Security Rates editor.
            </div>
          )}

          {/* Financial */}
          <div className="grid grid-cols-3 gap-4">
            <div>
              <label className="text-sm font-semibold text-foreground">Base Flat Fee ($)</label>
              <input type="number" className={inputCls} value={(data as any).base_flat_fee || ""} onChange={e => set("base_flat_fee", +e.target.value)} placeholder="Optional" />
            </div>
            <div>
              <label className="text-sm font-semibold text-foreground">Overtime $/hr/staff</label>
              <input type="number" className={inputCls} value={(data as any).overtime_rate || 0} onChange={e => set("overtime_rate", +e.target.value)} />
            </div>
            <div>
              <label className="text-sm font-semibold text-foreground">Status</label>
              <select className={selectCls} value={data.status || "Pending"} onChange={e => set("status", e.target.value)}>
                {["Draft", ...STATUSES].map(s => <option key={s}>{s}</option>)}
              </select>
            </div>
          </div>

          {/* Dates */}
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="text-sm font-semibold text-foreground">Effective Date</label>
              <input type="date" className={inputCls} value={data.start_date || ""} onChange={e => set("start_date", e.target.value)} />
            </div>
            <div>
              <label className="text-sm font-semibold text-foreground">Expiry Date</label>
              <input type="date" className={inputCls} value={data.end_date || ""} onChange={e => set("end_date", e.target.value)} />
            </div>
          </div>

          {/* Service Type Rates */}
          <div className="border-t pt-4">
            <div className="flex items-center justify-between mb-3">
              <div>
                <h3 className="text-sm font-bold text-foreground">Service Type Rates</h3>
                <p className="text-xs text-muted-foreground">Define rate, staff & duration per service type</p>
              </div>
              <button onClick={addRate} className="toolbar-btn-outline text-xs">+ Add Rate</button>
            </div>
            {serviceRates.length === 0 ? (
              <div className="bg-muted/50 rounded-lg p-4 text-center text-sm text-muted-foreground">
                No service rates defined. Add rates for each service type (Arrival, Departure, etc.)
              </div>
            ) : (
              <div className="space-y-2">
                {serviceRates.map((r, i) => (
                  <div key={i} className="grid grid-cols-5 gap-2 items-end">
                    <div>
                      <label className="text-xs text-muted-foreground">Service Type</label>
                      <select className={selectCls} value={r.service_type} onChange={e => updateRate(i, "service_type", e.target.value)}>
                        <option value="">Select</option>
                        {RATE_SERVICE_TYPES.map(t => <option key={t}>{t}</option>)}
                      </select>
                    </div>
                    <div>
                      <label className="text-xs text-muted-foreground">Rate ($)</label>
                      <input type="number" className={inputCls} value={r.rate} onChange={e => updateRate(i, "rate", +e.target.value)} />
                    </div>
                    <div>
                      <label className="text-xs text-muted-foreground">Staff</label>
                      <input type="number" className={inputCls} value={r.staff_count} onChange={e => updateRate(i, "staff_count", +e.target.value)} />
                    </div>
                    <div>
                      <label className="text-xs text-muted-foreground">Hours</label>
                      <input type="number" className={inputCls} value={r.duration_hours} onChange={e => updateRate(i, "duration_hours", +e.target.value)} />
                    </div>
                    <button onClick={() => removeRate(i)} className="p-1.5 text-destructive hover:bg-destructive/10 rounded mb-0.5"><Trash2 size={14} /></button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Notes */}
          <div>
            <label className="text-sm font-semibold text-foreground">Notes</label>
            <textarea className={inputCls + " resize-none"} rows={3} value={data.notes || ""} onChange={e => set("notes", e.target.value)} placeholder="Additional terms or notes..." />
          </div>
        </div>

        <div className="sticky bottom-0 bg-card border-t px-6 py-4 flex gap-3 justify-end rounded-b-xl">
          <button onClick={onCancel} className="toolbar-btn-outline">Cancel</button>
          <button onClick={onSave} disabled={isSaving} className="toolbar-btn-primary">
            {isSaving ? "Saving…" : "Create Contract"}
          </button>
        </div>
      </div>
    </div>
  );
}
function fmtDMY(d?: string) {
  if (!d) return "—";
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : d;
}

function contractDuration(start?: string, end?: string) {
  if (!start || !end) return "—";
  const s = new Date(start), e = new Date(end);
  if (isNaN(s.getTime()) || isNaN(e.getTime()) || e < s) return "—";
  const days = Math.round((e.getTime() - s.getTime()) / 86400000) + 1;
  let months = (e.getFullYear() - s.getFullYear()) * 12 + (e.getMonth() - s.getMonth());
  if (e.getDate() + 1 < s.getDate()) months--;
  if (months < 1) return `${days} day${days === 1 ? "" : "s"}`;
  const y = Math.floor(months / 12), mo = months % 12;
  return [y ? `${y} yr${y > 1 ? "s" : ""}` : "", mo ? `${mo} mo` : ""].filter(Boolean).join(" ");
}
