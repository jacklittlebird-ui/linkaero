import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { Truck, CheckCircle, Download, Pencil, FileText, Plus } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useSupabaseTable } from "@/hooks/useSupabaseQuery";
import { useVendorContracts, vendorContractsKey } from "@/hooks/useVendorRates";
import type { VendorRate } from "@/lib/handlingVendorCost";
import { exportToExcel } from "@/lib/exportExcel";
import { GROUND_HANDLING, rateMatchKeys, vendorProviderKey, type VendorRateKind } from "@/lib/vendorContracts";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

const statusCfg: Record<string, string> = { Available: "bg-success/15 text-success", Limited: "bg-warning/15 text-warning", "On Request": "bg-info/15 text-info", Seasonal: "bg-muted text-muted-foreground" };
type Row = { id: string; equipment: string; vendor: string; rate: string; status: string };

const money = (n: number | null | undefined) => (n == null ? "—" : Number(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const dmy = (iso: string | null) => (iso ? iso.split("-").reverse().join("/") : "");
const GROUP_LABEL: Record<string, string> = { CAI_LXR: "CAI / LXR", DOMESTIC: "Other Egyptian airports", ALL: "" };
const inputCls = "w-full px-3 py-1.5 text-sm border rounded bg-card text-foreground focus:outline-none focus:ring-1 focus:ring-primary";
const th = "data-table-header px-3 py-2.5 text-start whitespace-nowrap";
const td = "px-3 py-2";

const KIND_LABEL: Record<VendorRateKind, string> = {
  basic: "Basic handling charge — by aircraft type", mtow: "Basic handling charge — by aircraft weight",
  equipment: "Equipment or service", airport: "Airport fee",
};
const emptyLine = (kind: VendorRateKind = "equipment") => ({
  kind, item: "", item_code: "", station_group: "ALL", scope: kind === "basic" || kind === "mtow" ? "Turnaround" : "", unit: kind === "basic" || kind === "mtow" ? "flight" : "service",
  mtow_from: "", mtow_to: "", rate: "", rate_night: "", rate_half_hour: "", tax_percent: "", links: "", notes: "",
});
function F({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return <label className={`flex flex-col gap-1 ${className || ""}`}><span className="text-xs font-medium text-muted-foreground">{label}</span>{children}</label>;
}

/** Basic handling prices as a grid: one row per aircraft class, one column per station group / handling type. */
function BasicGrid({ rows, title, onEdit }: { rows: VendorRate[]; title: string; onEdit: (r: VendorRate) => void }) {
  const cols = useMemo(() => {
    const seen: { key: string; label: string }[] = [];
    rows.forEach(r => {
      const key = `${r.station_group}|${r.scope}`;
      if (!seen.some(c => c.key === key)) seen.push({ key, label: [GROUP_LABEL[r.station_group] ?? r.station_group, r.scope].filter(Boolean).join(" — ") || "Price" });
    });
    return seen;
  }, [rows]);
  const classes = useMemo(() => {
    const m = new Map<string, { label: string; cells: Record<string, VendorRate> }>();
    rows.forEach(r => {
      if (!m.has(r.item_code)) m.set(r.item_code, { label: r.item, cells: {} });
      m.get(r.item_code)!.cells[`${r.station_group}|${r.scope}`] = r;
    });
    return [...m.values()];
  }, [rows]);
  const hasNight = rows.some(r => r.rate_night != null);
  if (!rows.length) return null;
  return (
    <section className="bg-card rounded-lg border overflow-hidden">
      <h2 className="px-4 py-3 border-b text-sm font-semibold">{title}</h2>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr><th className={th}>AIRCRAFT / WEIGHT</th>{cols.map(c => <th key={c.key} className={th}>{c.label.toUpperCase()}{hasNight ? " (DAY / NIGHT)" : ""}</th>)}</tr></thead>
          <tbody>
            {classes.map(c => (
              <tr key={c.label} className="data-table-row">
                <td className={td + " font-semibold text-foreground"}>{c.label}</td>
                {cols.map(col => {
                  const r = c.cells[col.key];
                  return (
                    <td key={col.key} className={td}>
                      {r ? (
                        <button type="button" onClick={() => onEdit(r)} className="tabular-nums hover:text-primary hover:underline" dir="ltr" title="Edit price">
                          {money(r.rate)}{r.rate_night != null ? ` / ${money(r.rate_night)}` : ""}
                        </button>
                      ) : "—"}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export default function VendorEquipmentPage() {
  const { data: gse, isLoading: gseLoading } = useSupabaseTable<Row>("vendor_equipment", { orderBy: "created_at", ascending: true });
  const { data: contracts = [], isLoading, error } = useVendorContracts();
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  const tab = params.get("provider") || contracts.find(c => c.rates.length)?.provider || "gse";
  const setTab = (p: string) => setParams(prev => { const n = new URLSearchParams(prev); n.set("provider", p); return n; });
  const contract = contracts.find(c => c.provider === tab);
  const rates = contract?.rates ?? [];
  const basic = rates.filter(r => r.kind === "basic" && r.scope !== "Cargo");
  const mtow = rates.filter(r => r.kind === "mtow");
  const list = rates.filter(r => r.kind === "equipment" || r.kind === "airport" || r.scope === "Cargo");
  const hasNight = list.some(r => r.rate_night != null);
  const hasHalf = list.some(r => r.rate_half_hour != null);

  const [edit, setEdit] = useState<VendorRate | null>(null);
  const [form, setForm] = useState({ rate: "", rate_night: "", rate_half_hour: "" });
  const [saving, setSaving] = useState(false);
  const openEdit = (r: VendorRate) => {
    setEdit(r);
    setForm({ rate: String(r.rate), rate_night: r.rate_night == null ? "" : String(r.rate_night), rate_half_hour: r.rate_half_hour == null ? "" : String(r.rate_half_hour) });
  };
  const num = (v: string) => (v.trim() === "" ? null : Number(v));
  const save = async () => {
    if (!edit) return;
    const rate = num(form.rate); const night = num(form.rate_night); const half = num(form.rate_half_hour);
    if (rate == null || [rate, night, half].some(v => v != null && (!isFinite(v) || v < 0))) return toast.error("Enter valid prices (zero or more).");
    setSaving(true);
    const { data, error: e } = await supabase.from("vendor_handling_rates")
      .update({ rate, rate_night: night, rate_half_hour: half, updated_at: new Date().toISOString() }).eq("id", edit.id).select("id");
    setSaving(false);
    if (e) return toast.error(e.message);
    if (!data?.length) return toast.error("Only admins and the contracts team can change vendor prices.");
    toast.success("Price updated");
    setEdit(null);
    queryClient.invalidateQueries({ queryKey: vendorContractsKey });
  };

  const [line, setLine] = useState<ReturnType<typeof emptyLine> | null>(null);
  const setL = (patch: Partial<ReturnType<typeof emptyLine>>) => setLine(prev => (prev ? { ...prev, ...patch } : prev));
  const dec = (v: string) => v.replace(/[^0-9.]/g, "");
  const addLine = async () => {
    if (!line || !contract) return;
    const item = line.item.trim();
    const isBasic = line.kind === "basic" || line.kind === "mtow";
    const rate = num(line.rate); const night = num(line.rate_night); const half = num(line.rate_half_hour);
    const tax = num(line.tax_percent) ?? 0; const from = num(line.mtow_from); const to = num(line.mtow_to);
    if (!item) return toast.error(isBasic ? "Enter the aircraft type or weight band." : "Enter the service name.");
    if (rate == null || [rate, night, half, tax, from, to].some(v => v != null && (!isFinite(v) || v < 0))) return toast.error("Enter valid numbers (zero or more).");
    if (line.kind === "mtow" && from == null && to == null) return toast.error("Enter the weight band in kilograms.");
    if (from != null && to != null && to < from) return toast.error("Weight to must not be less than weight from.");
    const code = line.item_code.trim() || (isBasic ? vendorProviderKey(item).toUpperCase() : "");
    setSaving(true);
    const { data, error: e } = await supabase.from("vendor_handling_rates").insert({
      contract_id: contract.id, kind: line.kind, item, item_code: code,
      station_group: isBasic ? line.station_group : "ALL", scope: isBasic ? line.scope : "", unit: line.unit,
      mtow_from: line.kind === "basic" ? null : from, mtow_to: line.kind === "basic" ? null : to,
      rate, rate_night: night, rate_half_hour: line.unit === "hour" ? half : null, tax_percent: tax,
      match_keys: rateMatchKeys(line.kind, line.unit, line.links || (line.kind === "equipment" ? code : item)),
      notes: line.notes.trim(), sort_order: rates.reduce((m, r) => Math.max(m, r.sort_order), 0) + 1,
    }).select("id");
    setSaving(false);
    if (e || !data?.length) return toast.error(!e || e.code === "42501" ? "Only admins and the contracts team can add vendor prices." : e.message);
    toast.success("Price added");
    setLine(emptyLine(line.kind));
    queryClient.invalidateQueries({ queryKey: vendorContractsKey });
  };
  const removeLine = async () => {
    if (!edit) return;
    setSaving(true);
    const { data, error: e } = await supabase.from("vendor_handling_rates").delete().eq("id", edit.id).select("id");
    setSaving(false);
    if (e) return toast.error(e.message);
    if (!data?.length) return toast.error("Only admins can delete a vendor price.");
    toast.success("Price deleted");
    setEdit(null);
    queryClient.invalidateQueries({ queryKey: vendorContractsKey });
  };

  const handleExport = () => {
    if (tab === "gse") return exportToExcel(gse.map(r => ({ Equipment: r.equipment, Vendor: r.vendor, Rate: r.rate, Status: r.status })), "Vendor Equipment", "Link_Vendor_Equipment.xlsx");
    exportToExcel(rates.map(r => ({
      Type: r.kind, Item: r.item, "Station group": GROUP_LABEL[r.station_group] ?? r.station_group, Scope: r.scope, Unit: r.unit,
      "Price (USD)": Number(r.rate), "Night price (USD)": r.rate_night == null ? "" : Number(r.rate_night),
      "Half-hour price (USD)": r.rate_half_hour == null ? "" : Number(r.rate_half_hour), "Tax %": Number(r.tax_percent), Notes: r.notes,
    })), "Vendor Prices", `Link_Vendor_Prices_${tab}.xlsx`);
  };

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-foreground flex items-center gap-2"><Truck size={22} className="text-primary" /> Vendor Prices</h1>
          <p className="text-muted-foreground text-sm mt-1">Handling providers' and airports' price lists, used to cost each flight in the service report</p>
        </div>
        <button onClick={handleExport} className="flex items-center gap-2 px-3 py-2 rounded-md border text-sm font-semibold hover:bg-muted transition-colors text-primary border-primary/30"><Download size={14} /> Export Excel</button>
      </div>

      <div className="flex items-center gap-1 overflow-x-auto pb-1 border-b">
        {[...contracts.map(c => ({ key: c.provider, label: c.vendor_name, count: c.rates.length })), { key: "gse", label: "Other equipment", count: gse.length }].map(t => (
          <button key={t.key} onClick={() => setTab(t.key)}
            className={`flex items-center gap-1.5 px-3 py-2 text-sm font-medium whitespace-nowrap border-b-2 transition-colors ${tab === t.key ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground hover:border-muted"}`}>
            {t.label}<span className="text-xs bg-muted px-1.5 py-0.5 rounded-full">{t.count}</span>
          </button>
        ))}
      </div>

      {tab === "gse" ? (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="stat-card"><div className="stat-card-icon bg-primary"><Truck size={20} /></div><div><div className="text-2xl font-bold text-foreground">{gse.length}</div><div className="text-xs text-muted-foreground">Equipment Types</div></div></div>
            <div className="stat-card"><div className="stat-card-icon bg-success"><CheckCircle size={20} /></div><div><div className="text-2xl font-bold text-foreground">{gse.filter(v => v.status === "Available").length}</div><div className="text-xs text-muted-foreground">Available</div></div></div>
          </div>
          <div className="bg-card rounded-lg border overflow-hidden"><div className="overflow-x-auto"><table className="w-full text-sm">
            <thead><tr>{["EQUIPMENT", "VENDOR", "RATE", "STATUS"].map(h => <th key={h} className="data-table-header px-4 py-3 text-left whitespace-nowrap">{h}</th>)}</tr></thead>
            <tbody>{gseLoading ? <tr><td colSpan={4} className="text-center py-16 text-muted-foreground">Loading…</td></tr> : gse.map(r => (
              <tr key={r.id} className="data-table-row"><td className="px-4 py-2.5 font-semibold text-foreground">{r.equipment}</td><td className="px-4 py-2.5 text-foreground">{r.vendor}</td><td className="px-4 py-2.5 font-semibold text-success">{r.rate}</td><td className="px-4 py-2.5"><span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${statusCfg[r.status] || ""}`}>{r.status}</span></td></tr>
            ))}</tbody></table></div></div>
        </>
      ) : isLoading ? (
        <div className="text-center py-16 text-muted-foreground">Loading…</div>
      ) : error || !contract ? (
        <div className="text-center py-16 text-muted-foreground">{error ? "Could not load vendor prices." : <>No contract for this vendor. Create it first in <Link to={`/contracts?tab=${encodeURIComponent(GROUND_HANDLING)}`} className="text-primary hover:underline">Contracts → Ground Handling</Link>.</>}</div>
      ) : (
        <>
          <div className="bg-card rounded-lg border p-4 flex flex-wrap items-center gap-x-8 gap-y-2 text-sm">
            <div><div className="text-xs text-muted-foreground">Price list</div><div className="font-semibold">{contract.title || contract.vendor_name}</div></div>
            <div><div className="text-xs text-muted-foreground">Contract no.</div><div className="font-medium">{contract.contract_no || "Not entered"}</div></div>
            <div><div className="text-xs text-muted-foreground">Valid</div><div className="font-medium" dir="ltr">{dmy(contract.start_date) || "—"} → {dmy(contract.end_date) || "open"}</div></div>
            <div><div className="text-xs text-muted-foreground">Stations</div><div className="font-medium">{contract.stations || "—"}</div></div>
            <div><div className="text-xs text-muted-foreground">Currency</div><div className="font-medium">{contract.currency}</div></div>
            <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${contract.status === "Active" ? "bg-success/15 text-success" : "bg-warning/15 text-warning"}`}>{contract.status}</span>
            <div className="ms-auto flex items-center gap-3">
              <Link to={`/contracts?tab=${encodeURIComponent(contract.service_category === GROUND_HANDLING ? GROUND_HANDLING : "vendors")}`} className="text-primary text-sm hover:underline flex items-center gap-1"><FileText size={14} /> Open contract</Link>
              <button type="button" onClick={() => setLine(emptyLine(contract.service_category === GROUND_HANDLING ? "equipment" : "airport"))} className="toolbar-btn-primary"><Plus size={14} /> Add price</button>
            </div>
          </div>

          {contract.status !== "Active" && <div className="bg-warning/10 border border-warning/30 rounded-lg p-3 text-sm text-foreground">This contract is {contract.status.toLowerCase()}, so its prices are not used in service reports. Set it to Active in Contracts to use them.</div>}
          {!rates.length && <div className="bg-card rounded-lg border p-10 text-center text-muted-foreground">The contract with {contract.vendor_name} has no prices yet. Use "Add price" to enter its price list.</div>}

          <BasicGrid rows={basic} title="Basic handling charge by aircraft type (USD per flight)" onEdit={openEdit} />
          <BasicGrid rows={mtow} title="Basic handling charge by maximum take-off weight (USD per flight)" onEdit={openEdit} />

          {list.length > 0 && (
            <section className="bg-card rounded-lg border overflow-hidden">
              <h2 className="px-4 py-3 border-b text-sm font-semibold">{rates.some(r => r.kind === "airport") ? "Airport fees (USD)" : "Ground equipment and services (USD)"}</h2>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead><tr>
                    <th className={th}>SERVICE</th><th className={th}>CHARGED PER</th><th className={th}>{hasNight ? "DAY PRICE" : "PRICE"}</th>
                    {hasNight && <th className={th}>NIGHT PRICE</th>}{hasHalf && <th className={th}>HALF HOUR</th>}
                    <th className={th}>NOTES</th><th className={th}>EDIT</th>
                  </tr></thead>
                  <tbody>
                    {list.map(r => (
                      <tr key={r.id} className="data-table-row">
                        <td className={td + " font-semibold text-foreground"}>{r.item}</td>
                        <td className={td + " text-muted-foreground"}>{r.unit}</td>
                        <td className={td + " tabular-nums font-semibold text-success"} dir="ltr">{money(r.rate)}</td>
                        {hasNight && <td className={td + " tabular-nums"} dir="ltr">{money(r.rate_night)}</td>}
                        {hasHalf && <td className={td + " tabular-nums"} dir="ltr">{money(r.rate_half_hour)}</td>}
                        <td className={td + " text-xs text-muted-foreground"}>{r.notes}</td>
                        <td className={td}><button type="button" aria-label={`Edit price of ${r.item}`} onClick={() => openEdit(r)} className="text-info hover:text-info/80"><Pencil size={13} /></button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </>
      )}

      <Dialog open={!!edit} onOpenChange={o => !o && setEdit(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>Edit price</DialogTitle></DialogHeader>
          {edit && (
            <div className="space-y-3">
              <p className="text-sm text-muted-foreground">{edit.item}{edit.scope ? ` — ${[GROUP_LABEL[edit.station_group], edit.scope].filter(Boolean).join(", ")}` : ""} (per {edit.unit})</p>
              <label className="flex flex-col gap-1"><span className="text-xs font-medium text-muted-foreground">Price (USD)</span>
                <input inputMode="decimal" className={inputCls} value={form.rate} onChange={e => setForm({ ...form, rate: e.target.value.replace(/[^0-9.]/g, "") })} /></label>
              <label className="flex flex-col gap-1"><span className="text-xs font-medium text-muted-foreground">Night price (USD) — empty if the same</span>
                <input inputMode="decimal" className={inputCls} value={form.rate_night} onChange={e => setForm({ ...form, rate_night: e.target.value.replace(/[^0-9.]/g, "") })} /></label>
              {edit.unit === "hour" && (
                <label className="flex flex-col gap-1"><span className="text-xs font-medium text-muted-foreground">Half-hour price (USD) — empty to charge full hours</span>
                  <input inputMode="decimal" className={inputCls} value={form.rate_half_hour} onChange={e => setForm({ ...form, rate_half_hour: e.target.value.replace(/[^0-9.]/g, "") })} /></label>
              )}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" className="me-auto text-destructive" onClick={removeLine} disabled={saving}>Delete price</Button>
            <Button variant="outline" onClick={() => setEdit(null)}>Cancel</Button>
            <Button onClick={save} disabled={saving}>{saving ? "Saving…" : "Save"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!line} onOpenChange={o => !o && setLine(null)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader><DialogTitle>Add price — {contract?.vendor_name}</DialogTitle></DialogHeader>
          {line && (() => {
            const isBasic = line.kind === "basic" || line.kind === "mtow";
            return (
              <div className="grid grid-cols-2 gap-3 max-h-[70vh] overflow-y-auto pe-1">
                <F label="Price type" className="col-span-2">
                  <select className={inputCls} value={line.kind} onChange={e => setLine({ ...emptyLine(e.target.value as VendorRateKind), item: line.item, rate: line.rate })}>
                    {(Object.keys(KIND_LABEL) as VendorRateKind[]).map(k => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
                  </select>
                </F>
                <F label={line.kind === "basic" ? "Aircraft type (as printed in the price list)" : line.kind === "mtow" ? "Weight band name" : "Service name"} className={isBasic ? "col-span-2" : ""}>
                  <input className={inputCls} value={line.item} onChange={e => setL({ item: e.target.value })} />
                </F>
                {!isBasic && <F label="Code in the price list / work order"><input className={inputCls} value={line.item_code} onChange={e => setL({ item_code: e.target.value })} /></F>}
                {isBasic && (
                  <>
                    <F label="Stations">
                      <select className={inputCls} value={line.station_group} onChange={e => setL({ station_group: e.target.value })}>
                        <option value="ALL">All stations</option><option value="CAI_LXR">CAI / LXR</option><option value="DOMESTIC">Other Egyptian airports</option>
                      </select>
                    </F>
                    <F label="Handling type">
                      <select className={inputCls} value={line.scope} onChange={e => setL({ scope: e.target.value })}>
                        <option>Turnaround</option><option>Transit</option><option>Full</option><option>Ramp</option>
                      </select>
                    </F>
                  </>
                )}
                {line.kind !== "basic" && line.kind !== "equipment" && (
                  <>
                    <F label="Weight from (kg)"><input inputMode="decimal" className={inputCls} value={line.mtow_from} onChange={e => setL({ mtow_from: dec(e.target.value) })} /></F>
                    <F label="Weight to (kg) — empty for no limit"><input inputMode="decimal" className={inputCls} value={line.mtow_to} onChange={e => setL({ mtow_to: dec(e.target.value) })} /></F>
                  </>
                )}
                {!isBasic && (
                  <F label="Charged per">
                    <select className={inputCls} value={line.unit} onChange={e => setL({ unit: e.target.value })}>
                      {["service", "hour", "flight", "pax", "ton", "day"].map(u => <option key={u}>{u}</option>)}
                    </select>
                  </F>
                )}
                <F label={`Price (${contract?.currency || "USD"})`}><input inputMode="decimal" className={inputCls} value={line.rate} onChange={e => setL({ rate: dec(e.target.value) })} /></F>
                <F label="Night price — empty if the same"><input inputMode="decimal" className={inputCls} value={line.rate_night} onChange={e => setL({ rate_night: dec(e.target.value) })} /></F>
                {line.unit === "hour" && <F label="Half-hour price — empty to charge full hours"><input inputMode="decimal" className={inputCls} value={line.rate_half_hour} onChange={e => setL({ rate_half_hour: dec(e.target.value) })} /></F>}
                {!isBasic && <F label="Tax added on top (%)"><input inputMode="decimal" className={inputCls} value={line.tax_percent} onChange={e => setL({ tax_percent: dec(e.target.value) })} /></F>}
                {(line.kind === "basic" || line.kind === "equipment") && (
                  <F label={line.kind === "basic" ? "Aircraft types this price applies to, separated by commas (empty = the name above)" : "Work-order line codes this price applies to, separated by commas (empty = the code above)"} className="col-span-2">
                    <input className={inputCls} value={line.links} onChange={e => setL({ links: e.target.value })} />
                  </F>
                )}
                <F label="Notes" className="col-span-2"><input className={inputCls} value={line.notes} onChange={e => setL({ notes: e.target.value })} /></F>
              </div>
            );
          })()}
          <DialogFooter>
            <Button variant="outline" onClick={() => setLine(null)}>Close</Button>
            <Button onClick={addLine} disabled={saving}>{saving ? "Saving…" : "Add price"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
