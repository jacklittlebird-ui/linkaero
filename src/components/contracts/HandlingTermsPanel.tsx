import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2, Save } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { DateInput } from "@/components/ui/date-input";
import { airlineHandlingTermsKey } from "@/hooks/useAirlineHandlingTerms";
import { emptyHandlingTerms, parseHandlingTerms, RATE_COLUMNS, FLIGHT_TYPES, type HandlingTerms, type RateKey } from "@/lib/airlineHandlingBilling";

const inputCls = "text-sm border rounded px-2 py-1 bg-card text-foreground focus:outline-none focus:ring-1 focus:ring-primary w-full";
const numCls = `${inputCls} text-right font-mono`;

function Field({ label, children, className = "" }: { label: string; children: React.ReactNode; className?: string }) {
  return <label className={`flex flex-col gap-1 ${className}`}><span className="text-xs font-medium text-muted-foreground">{label}</span>{children}</label>;
}
const Num = ({ value, onChange, label }: { value: number; onChange: (n: number) => void; label?: string }) => (
  <input type="number" step="0.01" min="0" aria-label={label} className={numCls} value={Number.isFinite(value) ? value : 0} onChange={e => onChange(Number(e.target.value) || 0)} />
);

/** Handling price list and invoice rules of one airline contract. */
export function HandlingTermsPanel({ contract }: { contract: { id: string; start_date: string; end_date: string; stations: string | null; handling_terms?: unknown } }) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [terms, setTerms] = useState<HandlingTerms | null>(() => parseHandlingTerms(contract.handling_terms));
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [newStation, setNewStation] = useState("");

  const patch = (p: Partial<HandlingTerms>) => { setTerms(t => (t ? { ...t, ...p } : t)); setDirty(true); };
  const start = () => {
    const stations = (contract.stations || "").split(",").map(s => s.trim().toUpperCase()).filter(Boolean);
    setTerms({ ...emptyHandlingTerms(), periods: [{ from: contract.start_date, to: contract.end_date, rates: Object.fromEntries(stations.map(s => [s, {}])) }] });
    setDirty(true);
  };
  const save = async () => {
    if (!terms) return;
    setSaving(true);
    const { data: saved, error } = await supabase.from("contracts").update({ handling_terms: terms as any }).eq("id", contract.id).select("id");
    setSaving(false);
    if (error || !saved?.length) { toast({ title: "Price list not saved", description: error?.message || "You need contract rights to edit the price list.", variant: "destructive" }); return; }
    setDirty(false);
    qc.invalidateQueries({ queryKey: airlineHandlingTermsKey });
    qc.invalidateQueries({ queryKey: ["contracts"] });
    toast({ title: "Handling price list saved" });
  };

  if (!terms) {
    return (
      <div className="rounded-lg border border-dashed p-4 flex items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">This contract has no handling price list yet. Add one to calculate the airline's monthly handling invoice from it.</p>
        <button onClick={start} className="toolbar-btn-primary whitespace-nowrap"><Plus size={14} /> Add handling price list</button>
      </div>
    );
  }

  const setPeriod = (i: number, p: Partial<HandlingTerms["periods"][number]>) => patch({ periods: terms.periods.map((x, k) => (k === i ? { ...x, ...p } : x)) });
  const setRate = (i: number, station: string, key: RateKey, v: number) =>
    setPeriod(i, { rates: { ...terms.periods[i].rates, [station]: { ...terms.periods[i].rates[station], [key]: v } } });
  const stations = [...new Set(terms.periods.flatMap(p => Object.keys(p.rates)))];
  const addStation = () => {
    const code = newStation.trim().toUpperCase();
    if (!/^[A-Z]{3,4}$/.test(code) || stations.includes(code)) return;
    patch({ periods: terms.periods.map(p => ({ ...p, rates: { ...p.rates, [code]: {} } })) });
    setNewStation("");
  };
  const removeStation = (code: string) => patch({ periods: terms.periods.map(p => { const r = { ...p.rates }; delete r[code]; return { ...p, rates: r }; }) });
  const addPeriod = () => {
    const last = terms.periods[terms.periods.length - 1];
    patch({ periods: [...terms.periods, { from: "", to: "", rates: JSON.parse(JSON.stringify(last?.rates ?? {})) }] });
  };

  return (
    <div className="space-y-5" data-testid="handling-terms-panel">
      {terms.periods.map((p, i) => (
        <div key={i} className="rounded-lg border overflow-hidden">
          <div className="flex flex-wrap items-end gap-3 px-3 py-2 bg-muted/30 border-b">
            <span className="text-sm font-semibold text-foreground me-auto">Station rates per flight ({terms.currency})</span>
            <Field label="From"><DateInput value={p.from} onChange={e => setPeriod(i, { from: e.target.value })} /></Field>
            <Field label="To"><DateInput value={p.to} onChange={e => setPeriod(i, { to: e.target.value })} /></Field>
            {terms.periods.length > 1 && (
              <button onClick={() => patch({ periods: terms.periods.filter((_, k) => k !== i) })} className="text-destructive hover:text-destructive/80 p-1.5" title="Remove this period"><Trash2 size={14} /></button>
            )}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr>
                <th className="data-table-header px-3 py-2 text-start">Station</th>
                {RATE_COLUMNS.map(c => <th key={c.key} className="data-table-header px-3 py-2 text-end whitespace-nowrap">{c.label}</th>)}
                <th className="data-table-header px-2 py-2" />
              </tr></thead>
              <tbody>
                {stations.map(st => (
                  <tr key={st} className="data-table-row">
                    <td className="px-3 py-1.5 font-mono font-semibold">{st}</td>
                    {RATE_COLUMNS.map(c => (
                      <td key={c.key} className="px-2 py-1 w-36"><Num label={`${st} ${c.label}`} value={Number(p.rates[st]?.[c.key] ?? 0)} onChange={v => setRate(i, st, c.key, v)} /></td>
                    ))}
                    <td className="px-2 py-1 text-end">
                      {i === 0 && <button onClick={() => removeStation(st)} className="text-destructive hover:text-destructive/80" title={`Remove ${st}`}><Trash2 size={13} /></button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ))}
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Add station (IATA code)" className="w-44"><input className={inputCls} value={newStation} maxLength={4} onChange={e => setNewStation(e.target.value)} /></Field>
        <button onClick={addStation} className="toolbar-btn-outline"><Plus size={14} /> Add station</button>
        <button onClick={addPeriod} className="toolbar-btn-outline"><Plus size={14} /> Add rate period</button>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Field label="DCS per departing passenger"><Num value={terms.dcs.perPaxOut} onChange={v => patch({ dcs: { ...terms.dcs, perPaxOut: v } })} /></Field>
        <Field label="DCS charged at stations"><input className={inputCls} value={terms.dcs.stations.join(", ")} onChange={e => patch({ dcs: { ...terms.dcs, stations: e.target.value.split(",").map(s => s.trim().toUpperCase()).filter(Boolean) } })} /></Field>
        <Field label="Printing documents per flight"><Num value={terms.printingDocs} onChange={v => patch({ printingDocs: v })} /></Field>
        <Field label="Security sealing per flight"><Num value={terms.securitySealing} onChange={v => patch({ securitySealing: v })} /></Field>
        <Field label="Free wheelchairs per flight"><Num value={terms.wheelchairFree} onChange={v => patch({ wheelchairFree: v })} /></Field>
        <Field label="Each extra wheelchair"><Num value={terms.wheelchairRate} onChange={v => patch({ wheelchairRate: v })} /></Field>
        <Field label="Overheads administration %"><Num value={terms.adminPct} onChange={v => patch({ adminPct: v })} /></Field>
        <Field label="EBT commission %"><Num value={terms.ebtCommissionPct} onChange={v => patch({ ebtCommissionPct: v })} /></Field>
      </div>

      <div className="grid md:grid-cols-2 gap-4">
        <div className="rounded-lg border p-3 space-y-2">
          <div className="text-sm font-semibold text-foreground">Late arrival surcharge % (on the basic rate)</div>
          <div className="grid grid-cols-4 gap-2">
            {["Under 3 h", "3 to 5 h", "6 to 8 h", "Over 8 h"].map((l, i) => (
              <Field key={l} label={l}><Num value={terms.delayPct[i]} onChange={v => patch({ delayPct: terms.delayPct.map((x, k) => (k === i ? v : x)) as HandlingTerms["delayPct"] })} /></Field>
            ))}
          </div>
        </div>
        <div className="rounded-lg border p-3 space-y-2">
          <div className="text-sm font-semibold text-foreground">Incentive discount (credit note)</div>
          <div className="grid grid-cols-3 gap-2">
            <Field label="Discount %"><Num value={terms.incentive.pct} onChange={v => patch({ incentive: { ...terms.incentive, pct: v } })} /></Field>
            <Field label="From"><DateInput value={terms.incentive.from} onChange={e => patch({ incentive: { ...terms.incentive, from: e.target.value } })} /></Field>
            <Field label="To"><DateInput value={terms.incentive.to} onChange={e => patch({ incentive: { ...terms.incentive, to: e.target.value } })} /></Field>
          </div>
        </div>
        <div className="rounded-lg border p-3 space-y-2">
          <div className="flex items-center justify-between">
            <div className="text-sm font-semibold text-foreground">Increased-flight discount (credit note)</div>
            <button onClick={() => patch({ increasedBands: [...terms.increasedBands, { from: 0, to: 0, pct: 0 }] })} className="text-xs text-primary hover:underline">+ Add step</button>
          </div>
          {terms.increasedBands.map((b, i) => (
            <div key={i} className="grid grid-cols-[1fr_1fr_1fr_auto] gap-2 items-end">
              <Field label="From flights"><Num value={b.from} onChange={v => patch({ increasedBands: terms.increasedBands.map((x, k) => (k === i ? { ...x, from: v } : x)) })} /></Field>
              <Field label="To flights"><Num value={b.to} onChange={v => patch({ increasedBands: terms.increasedBands.map((x, k) => (k === i ? { ...x, to: v } : x)) })} /></Field>
              <Field label="Discount %"><Num value={b.pct} onChange={v => patch({ increasedBands: terms.increasedBands.map((x, k) => (k === i ? { ...x, pct: v } : x)) })} /></Field>
              <button onClick={() => patch({ increasedBands: terms.increasedBands.filter((_, k) => k !== i) })} className="text-destructive p-1.5" title="Remove step"><Trash2 size={13} /></button>
            </div>
          ))}
        </div>
        <div className="rounded-lg border p-3 space-y-2">
          <div className="text-sm font-semibold text-foreground">Invoice details</div>
          <div className="grid grid-cols-3 gap-2">
            <Field label="Payment days"><Num value={terms.paymentDays} onChange={v => patch({ paymentDays: Math.round(v) })} /></Field>
            <Field label="Bill-to address (one line each)" className="col-span-2">
              <textarea rows={3} className={inputCls} value={terms.billTo.join("\n")} onChange={e => patch({ billTo: e.target.value.split("\n") })} />
            </Field>
          </div>
        </div>
      </div>

      <div className="rounded-lg border p-3">
        <div className="text-sm font-semibold text-foreground mb-2">Flight types (fixed rules)</div>
        <div className="grid grid-cols-2 md:grid-cols-3 gap-x-6 gap-y-1 text-xs text-muted-foreground">
          {FLIGHT_TYPES.map(t => <div key={t.name} className="flex justify-between gap-2"><span>{t.name}</span><span className="font-mono text-foreground">{t.pct}% · {RATE_COLUMNS.find(c => c.key === t.rate)?.label}</span></div>)}
        </div>
      </div>

      <div className="flex justify-end">
        <button onClick={save} disabled={!dirty || saving} className="toolbar-btn-primary disabled:opacity-50"><Save size={14} /> {saving ? "Saving…" : "Save price list"}</button>
      </div>
    </div>
  );
}
