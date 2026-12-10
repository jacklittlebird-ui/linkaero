import { useEffect, useMemo } from "react";
import { toast } from "sonner";
import {
  HANDLING_PROVIDERS, allowedHandlingProviders, sectionsForTemplate, emptyWorkOrder,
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
  { key: "shift", label: "Shift" },
  { key: "terminal", label: "Terminal" },
  { key: "handling_type", label: "Type of Handling", options: ["Full Handling", "Ramp Handling", "Cargo Handling", "Ground Services"] },
  { key: "flight_situation", label: "Flight Situation", options: ["Turnaround", "Transit", "Night Stop", "Technical", "Ferry (In / Out)"] },
  { key: "payment", label: "Payment", options: ["Cash", "Debit"] },
  { key: "pax_arr", label: "Passengers No. (ARR)" },
  { key: "pax_dep", label: "Passengers No. (DEP)" },
  { key: "cargo_off_kgs", label: "Cargo Offloading (KGS)" },
  { key: "cargo_load_kgs", label: "Cargo Loading (KGS)" },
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
  { key: "position", label: "Position" },
  { key: "gate", label: "Gate" },
  { key: "pax_in", label: "Pax In" },
  { key: "pax_out", label: "Pax Out" },
  { key: "pax_transit", label: "Transit Pax" },
  { key: "remarks", label: "Remarks" },
  { key: "ramp_agent", label: `${company} Ramp Agent` },
  { key: "ramp_supervisor", label: `${company} Ramp Supervisor` },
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

  return (
    <div className="space-y-4">
      <div className="bg-card border rounded-lg p-4 grid grid-cols-1 md:grid-cols-3 gap-3">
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

          {sections.map(sec => {
            const others = wo.others.map((o, i) => ({ o, i })).filter(x => x.o.section === sec.key);
            return (
              <div key={sec.key} className="bg-card border rounded-lg p-4">
                <h3 className="text-sm font-semibold mb-3">{sec.title}</h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-xs text-muted-foreground border-b">
                        <th className="text-start py-1.5 w-16">Code</th>
                        <th className="text-start py-1.5">Service</th>
                        <th className="text-start py-1.5 w-20">Qty</th>
                        {sec.perHour && <><th className="text-start py-1.5 w-24">From</th><th className="text-start py-1.5 w-24">To</th></>}
                      </tr>
                    </thead>
                    <tbody>
                      {sec.items.map(item => {
                        const key = `${sec.key}:${item.code}`;
                        const line = wo.lines[key] || {};
                        const used = !!line.qty;
                        return (
                          <tr key={key} className={"border-b last:border-0 " + (used ? "bg-primary/5" : "")}>
                            <td className="py-1 text-muted-foreground" dir="ltr">{item.code.replace(/^[A-Z]/, "")}</td>
                            <td className="py-1">{item.name}</td>
                            <td className="py-1 pe-2"><input aria-label={`${item.name} quantity`} className={cls} readOnly={readOnly} inputMode="numeric" value={line.qty || ""} onChange={e => setLine(key, { qty: e.target.value.replace(/[^0-9.]/g, "") })} /></td>
                            {sec.perHour && <>
                              <td className="py-1 pe-2"><input aria-label={`${item.name} from`} dir="ltr" maxLength={5} className={cls} readOnly={readOnly} value={line.from || ""} onChange={e => setLine(key, { from: maskTime(e.target.value) })} /></td>
                              <td className="py-1"><input aria-label={`${item.name} to`} dir="ltr" maxLength={5} className={cls} readOnly={readOnly} value={line.to || ""} onChange={e => setLine(key, { to: maskTime(e.target.value) })} /></td>
                            </>}
                          </tr>
                        );
                      })}
                      {others.map(({ o, i }) => (
                        <tr key={`o${i}`} className="border-b last:border-0">
                          <td className="py-1 text-muted-foreground">Other</td>
                          <td className="py-1 pe-2"><input aria-label="Other service name" className={cls} readOnly={readOnly} value={o.name} onChange={e => setOther(i, { name: e.target.value })} /></td>
                          <td className="py-1 pe-2"><input aria-label="Other service quantity" className={cls} readOnly={readOnly} value={o.qty || ""} onChange={e => setOther(i, { qty: e.target.value.replace(/[^0-9.]/g, "") })} /></td>
                          {sec.perHour && <>
                            <td className="py-1 pe-2"><input aria-label="Other service from" dir="ltr" maxLength={5} className={cls} readOnly={readOnly} value={o.from || ""} onChange={e => setOther(i, { from: maskTime(e.target.value) })} /></td>
                            <td className="py-1"><input aria-label="Other service to" dir="ltr" maxLength={5} className={cls} readOnly={readOnly} value={o.to || ""} onChange={e => setOther(i, { to: maskTime(e.target.value) })} /></td>
                          </>}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {!readOnly && (
                  <button type="button" className="mt-2 text-xs text-primary hover:underline"
                    onClick={() => onChange({ ...wo, others: [...wo.others, { section: sec.key, name: "" }] })}>
                    + Add other service
                  </button>
                )}
              </div>
            );
          })}
        </>
      )}
    </div>
  );
}
