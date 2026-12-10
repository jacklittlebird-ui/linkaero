import { useEffect, useMemo, useState } from "react";
import { ChevronDown } from "lucide-react";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Switch } from "@/components/ui/switch";
import { toast } from "sonner";
import {
  HANDLING_PROVIDERS, allowedHandlingProviders, sectionsForTemplate, emptyWorkOrder, itemKey,
  type HandlingWorkOrder, type HandlingProviderId, type WorkOrderLine,
} from "@/lib/handlingWorkOrders";

const inputCls = "text-sm border rounded px-2 py-1.5 bg-card text-foreground focus:outline-none focus:ring-1 focus:ring-primary w-full";
const readOnlyCls = "text-sm border rounded px-2 py-1.5 bg-muted text-foreground w-full";

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}

function maskTime(v: string): string {
  let s = v.replace(/[^0-9]/g, "").slice(0, 4);
  if (s.length > 2) s = s.slice(0, 2) + ":" + s.slice(2);
  return s;
}

interface Props {
  value: HandlingWorkOrder | undefined;
  onChange: (v: HandlingWorkOrder) => void;
  station: string;
  isMilitaryFlight: boolean;
  readOnly?: boolean;
}

const EGYPTAIR_HEADER: { key: string; label: string; options?: string[] }[] = [
  { key: "wo_no", label: "Work Order No." },
  { key: "cn", label: "C.N." },
  { key: "shift", label: "Shift" },
  { key: "terminal", label: "Terminal" },
  { key: "customer_name", label: "Customer Name" },
  { key: "agent", label: "Agent" },
  { key: "handling_type", label: "Type of Handling", options: ["Full Handling", "Ramp Handling", "Cargo Handling", "Ground Services"] },
  { key: "flight_situation", label: "Flight Situation", options: ["Turnaround", "Transit", "Night Stop", "Technical", "Ferry (In / Out)"] },
  { key: "payment", label: "Payment", options: ["Cash", "Debit"] },
  { key: "pax_arr", label: "Passengers No. (ARR)" },
  { key: "pax_dep", label: "Passengers No. (DEP)" },
  { key: "cargo_off_kgs", label: "Cargo Offloading (KGS)" },
  { key: "cargo_load_kgs", label: "Cargo Loading (KGS)" },
  { key: "cargo_total_kgs", label: "Total Weight (KGS)" },
  { key: "notes", label: "Operation Notes" },
  { key: "customer_open", label: "Customer — Open / Name" },
  { key: "customer_close", label: "Customer — Close / Name" },
  { key: "provider_open", label: "Egypt Air — Open / Name" },
  { key: "provider_close", label: "Egypt Air — Close / Name" },
];

const chargeNoteHeader = (company: string) => [
  { key: "wo_no", label: "Charge Note No." },
  { key: "handling", label: "Handling", options: ["Turnaround (TA)", "Transit (TR)"] },
  { key: "ramp_officer", label: "Ramp Officer" },
  { key: "head_loader", label: "Head Loader" },
  { key: "del", label: "Del." },
  { key: "position", label: "Position" },
  { key: "gate", label: "Gate" },
  { key: "pax_in", label: "Pax In" },
  { key: "pax_out", label: "Pax Out" },
  { key: "pax_transit", label: "Transit Pax" },
  { key: "remarks", label: "Remarks" },
  { key: "ramp_agent", label: `Signature of ${company} Ramp Agent` },
  { key: "ramp_supervisor", label: `Signature of ${company} Ramp Supervisor` },
  { key: "airline_rep", label: "Airline Rep." },
] as { key: string; label: string; options?: string[] }[];

export default function HandlingWorkOrderTab({ value, onChange, station, isMilitaryFlight, readOnly }: Props) {
  const wo = value || emptyWorkOrder();
  const allowed = useMemo(() => allowedHandlingProviders({ station, isMilitaryFlight }), [station, isMilitaryFlight]);

  useEffect(() => {
    if (readOnly) return;
    if (wo.provider && !allowed.includes(wo.provider as HandlingProviderId)) {
      toast.info(`${HANDLING_PROVIDERS[wo.provider as HandlingProviderId].name} does not handle this flight; please choose the provider again.`);
      onChange({ ...emptyWorkOrder(), provider: allowed.length === 1 ? allowed[0] : "" });
    } else if (!wo.provider && allowed.length === 1) {
      onChange({ ...wo, provider: allowed[0] });
    }
  }, [allowed, wo.provider, readOnly]); // eslint-disable-line react-hooks/exhaustive-deps

  const provider = wo.provider ? HANDLING_PROVIDERS[wo.provider as HandlingProviderId] : null;
  const sections = provider ? sectionsForTemplate(provider.template) : [];
  const header = provider ? (provider.template === "egyptair" ? EGYPTAIR_HEADER : chargeNoteHeader(provider.name)) : [];

  const setHeader = (k: string, v: string) => onChange({ ...wo, header: { ...wo.header, [k]: v } });
  const setLine = (key: string, patch: Partial<WorkOrderLine>) =>
    onChange({ ...wo, lines: { ...wo.lines, [key]: { ...wo.lines[key], ...patch } } });
  const setOther = (i: number, patch: Partial<HandlingWorkOrder["others"][number]>) =>
    onChange({ ...wo, others: wo.others.map((o, j) => (j === i ? { ...o, ...patch } : o)) });

  const cls = readOnly ? readOnlyCls : inputCls;

  const [usedOnly, setUsedOnly] = useState(false);
  const lineCells = (key: string, name: string, perHour: boolean, td = "py-1 pe-2") => {
    const line = wo.lines[key] || {};
    return (
      <>
        <td className={td}><input aria-label={`${name} quantity`} className={cls} readOnly={readOnly} inputMode="numeric" value={line.qty || ""} onChange={e => setLine(key, { qty: e.target.value.replace(/[^0-9.]/g, "") })} /></td>
        {perHour && <>
          <td className={td}><input aria-label={`${name} from`} dir="ltr" maxLength={5} className={cls} readOnly={readOnly} value={line.from || ""} onChange={e => setLine(key, { from: maskTime(e.target.value) })} /></td>
          <td className={td}><input aria-label={`${name} to`} dir="ltr" maxLength={5} className={cls} readOnly={readOnly} value={line.to || ""} onChange={e => setLine(key, { to: maskTime(e.target.value) })} /></td>
        </>}
      </>
    );
  };
  const otherCells = (o: HandlingWorkOrder["others"][number], i: number, perHour: boolean, td = "py-1 pe-2") => (
    <>
      <td className={td + " text-muted-foreground"}>Other</td>
      <td className={td}><input aria-label="Other service name" className={cls} readOnly={readOnly} value={o.name} onChange={e => setOther(i, { name: e.target.value })} /></td>
      <td className={td}><input aria-label="Other service quantity" className={cls} readOnly={readOnly} value={o.qty || ""} onChange={e => setOther(i, { qty: e.target.value.replace(/[^0-9.]/g, "") })} /></td>
      {perHour && <>
        <td className={td}><input aria-label="Other service from" dir="ltr" maxLength={5} className={cls} readOnly={readOnly} value={o.from || ""} onChange={e => setOther(i, { from: maskTime(e.target.value) })} /></td>
        <td className={td}><input aria-label="Other service to" dir="ltr" maxLength={5} className={cls} readOnly={readOnly} value={o.to || ""} onChange={e => setOther(i, { to: maskTime(e.target.value) })} /></td>
      </>}
    </>
  );
  const otherRow = (o: HandlingWorkOrder["others"][number], i: number, perHour: boolean) => (
    <tr key={`o${i}`} className="border-b last:border-0">
      <td className="py-1 pe-2"><input aria-label="Other service name" className={cls} readOnly={readOnly} value={o.name} onChange={e => setOther(i, { name: e.target.value })} /></td>
      <td className="py-1 pe-2"><input aria-label="Other service quantity" className={cls} readOnly={readOnly} value={o.qty || ""} onChange={e => setOther(i, { qty: e.target.value.replace(/[^0-9.]/g, "") })} /></td>
      {perHour && <>
        <td className="py-1 pe-2"><input aria-label="Other service from" dir="ltr" maxLength={5} className={cls} readOnly={readOnly} value={o.from || ""} onChange={e => setOther(i, { from: maskTime(e.target.value) })} /></td>
        <td className="py-1"><input aria-label="Other service to" dir="ltr" maxLength={5} className={cls} readOnly={readOnly} value={o.to || ""} onChange={e => setOther(i, { to: maskTime(e.target.value) })} /></td>
      </>}
    </tr>
  );
  const addOther = (section: string, label = "+ Add other service") => readOnly ? null : (
    <button type="button" className="mt-2 text-xs text-primary hover:underline"
      onClick={() => onChange({ ...wo, others: [...wo.others, { section, name: "" }] })}>{label}</button>
  );

  return (
    <div className="space-y-4">
      <div className="sticky -top-6 z-10 bg-card border rounded-lg p-4 grid grid-cols-1 md:grid-cols-4 gap-3 shadow-sm">
        <Field label="Service Provider">
          <select
            className={cls}
            disabled={readOnly || allowed.length === 1}
            value={wo.provider}
            onChange={e => onChange({ ...emptyWorkOrder(), provider: e.target.value as HandlingProviderId })}
          >
            <option value="">Select provider</option>
            {allowed.map(id => <option key={id} value={id}>{HANDLING_PROVIDERS[id].name}</option>)}
          </select>
        </Field>
        <Field label="Station"><input className={readOnlyCls} value={station || ""} readOnly /></Field>
        <div className="text-xs text-muted-foreground self-end pb-2">
          {allowed.length === 1 && allowed[0] === "emaas" ? "Marsa Alam flights are handled by EMAAS." : "Costs will be added at a later stage."}
        </div>
        {provider && (
          <label className="flex items-center gap-2 text-sm self-end pb-2">
            <Switch checked={usedOnly} onCheckedChange={setUsedOnly} aria-label="Show used only" />
            Show used only
          </label>
        )}
      </div>

      {provider && (
        <>
          <div className="bg-card border rounded-lg p-4">
            <h3 className="text-sm font-semibold mb-3">
              {provider.template === "egyptair" ? "Aircraft Handling Work Order" : "Ground Handling Charge Note"} — {provider.name}
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {header.map(h => (
                <Field key={h.key} label={h.label}>
                  {h.options ? (
                    <select className={cls} disabled={readOnly} value={wo.header[h.key] || ""} onChange={e => setHeader(h.key, e.target.value)}>
                      <option value="">—</option>
                      {h.options.map(o => <option key={o}>{o}</option>)}
                    </select>
                  ) : (
                    <input className={cls} readOnly={readOnly} value={wo.header[h.key] || ""} onChange={e => setHeader(h.key, e.target.value)} />
                  )}
                </Field>
              ))}
            </div>
          </div>

          {provider.template === "egyptair" ? sections.map((sec, si) => {
            const others = wo.others.map((o, i) => ({ o, i })).filter(x => x.o.section === sec.key);
            const items = sec.items.filter(it => !usedOnly || !!wo.lines[`${sec.key}:${itemKey(it)}`]?.qty);
            return (
              <Collapsible key={sec.key} defaultOpen={si === 0} className="bg-card border rounded-lg">
                <CollapsibleTrigger className="w-full flex items-center justify-between p-4 text-sm font-semibold group">
                  {sec.title}
                  <ChevronDown size={16} className="transition-transform group-data-[state=open]:rotate-180" />
                </CollapsibleTrigger>
                <CollapsibleContent className="px-4 pb-4">
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="text-xs text-muted-foreground border-b">
                          <th className="text-start py-1.5">Service</th>
                          <th className="text-start py-1.5 w-20">Qty</th>
                          {sec.perHour && <><th className="text-start py-1.5 w-24">From</th><th className="text-start py-1.5 w-24">To</th></>}
                        </tr>
                      </thead>
                      <tbody>
                        {items.map(item => {
                          const key = `${sec.key}:${itemKey(item)}`;
                          return <tr key={key} className="border-b last:border-0"><td className="py-1">{item.name}</td>{lineCells(key, item.name, sec.perHour)}</tr>;
                        })}
                        {others.map(({ o, i }) => otherRow(o, i, sec.perHour))}
                      </tbody>
                    </table>
                  </div>
                  {addOther(sec.key)}
                </CollapsibleContent>
              </Collapsible>
            );
          }) : (() => {
            const [unitSec, hourSec] = sections;
            const unitItems = unitSec.items.filter(it => !usedOnly || !!wo.lines[`unit:${itemKey(it)}`]?.qty);
            const hourItems = hourSec.items.filter(it => !usedOnly || !!wo.lines[`hour:${itemKey(it)}`]?.qty);
            const rows = Math.max(unitItems.length, hourItems.length);
            const unitOthers = wo.others.map((o, i) => ({ o, i })).filter(x => x.o.section === "unit");
            const hourOthers = wo.others.map((o, i) => ({ o, i })).filter(x => x.o.section === "hour");
            const otherRows = Math.max(unitOthers.length, hourOthers.length);
            const th = "border px-2 py-1.5 text-xs font-semibold text-start";
            const td = "border px-2 py-1";
            return (
              <div className="bg-card border rounded-lg p-4">
                <div className="overflow-x-auto">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr><th colSpan={3} className={th}>Service Requested Per Unit</th><th colSpan={5} className={th}>Service Requested Per Hour</th></tr>
                      <tr>
                        <th className={th + " w-14"}>Code</th><th className={th}>Service Name</th><th className={th + " w-16"}>QTY.</th>
                        <th className={th + " w-14"}>Code</th><th className={th}>Service Name</th><th className={th + " w-16"}>QTY.</th><th className={th + " w-20"}>From</th><th className={th + " w-20"}>To</th>
                      </tr>
                    </thead>
                    <tbody>
                      {Array.from({ length: rows }).map((_, r) => {
                        const a = unitItems[r]; const b = hourItems[r];
                        return (
                          <tr key={r}>
                            {a ? <><td className={td} dir="ltr">{a.code}</td><td className={td}>{a.name}</td>{lineCells(`unit:${itemKey(a)}`, a.name, false, td)}</> : <td colSpan={3} className={td} />}
                            {b ? <><td className={td} dir="ltr">{b.code}</td><td className={td}>{b.name}</td>{lineCells(`hour:${itemKey(b)}`, b.name || b.code, true, td)}</> : <td colSpan={5} className={td} />}
                          </tr>
                        );
                      })}
                      {Array.from({ length: otherRows }).map((_, r) => {
                        const a = unitOthers[r]; const b = hourOthers[r];
                        return (
                          <tr key={`o${r}`}>
                            {a ? otherCells(a.o, a.i, false, td) : <td colSpan={3} className={td} />}
                            {b ? otherCells(b.o, b.i, true, td) : <td colSpan={5} className={td} />}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <div className="flex gap-4">{addOther("unit", "+ Add other per-unit service")}{addOther("hour", "+ Add other per-hour service")}</div>
              </div>
            );
          })()}
        </>
      )}
    </div>
  );
}
