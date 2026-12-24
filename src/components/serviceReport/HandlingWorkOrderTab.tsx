import { useEffect, useMemo, useState } from "react";
import { ChevronDown } from "lucide-react";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Switch } from "@/components/ui/switch";
import { toast } from "sonner";
import { Link } from "react-router-dom";
import { useVendorRates } from "@/hooks/useVendorRates";
import {
  computeHandlingCost, costSnapshot, basicClassOptions, autoBasicClass, lineRateOptions, defaultLineCharge,
  type FlightCostContext, type VendorRate,
} from "@/lib/handlingVendorCost";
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
  /** Flight details the provider price list depends on. */
  flight: FlightCostContext;
  readOnly?: boolean;
  /** The provider stays visible but cannot be changed (airlines billed only through their contract). */
  providerLocked?: boolean;
  /** Work order only, without prices or the provider cost (portals that must not see charges). */
  hideCosts?: boolean;
}

const money = (n: number) => n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const priceLabel = (r: VendorRate, night: boolean) =>
  `${money(Number(night && r.rate_night != null ? r.rate_night : r.rate))} / ${r.unit}${Number(r.tax_percent) ? ` + ${Number(r.tax_percent)}% tax` : ""}`;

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

export default function HandlingWorkOrderTab({ value, onChange, station, isMilitaryFlight, flight, readOnly, providerLocked, hideCosts }: Props) {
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

  const { rates, contract, isLoading: ratesLoading } = useVendorRates(wo.provider || null);
  const cost = computeHandlingCost(wo, rates, flight);
  const night = cost.basis === "Night";
  const showPrices = cost.priced && !hideCosts;
  const classes = cost.priced ? basicClassOptions(rates) : [];
  const autoClass = classes.find(c => c.code === autoBasicClass(rates, flight));
  // Keep the saved cost in step with the price list and the flight details.
  const snapJson = JSON.stringify(costSnapshot(cost));
  useEffect(() => {
    // Portals without charges do not maintain the provider cost; Accounts does.
    if (readOnly || hideCosts || !wo.provider || ratesLoading) return;
    if (!cost.priced && !wo.cost) return;
    const saved = wo.cost;
    const same = !!saved && saved.total === cost.total && saved.basic === cost.basic && saved.extras === cost.extras
      && saved.priced === cost.priced && saved.basis === cost.basis && saved.tariff_class === cost.tariff_class
      && saved.basic_note === cost.basic_note && (saved.lines?.length ?? 0) === cost.lines.length;
    if (!same) onChange({ ...wo, cost: costSnapshot(cost) });
  }, [snapJson, readOnly, hideCosts, wo.provider, ratesLoading]); // eslint-disable-line react-hooks/exhaustive-deps

  const setHeader = (k: string, v: string) => onChange({ ...wo, header: { ...wo.header, [k]: v } });
  const setLine = (key: string, patch: Partial<WorkOrderLine>) =>
    onChange({ ...wo, lines: { ...wo.lines, [key]: { ...wo.lines[key], ...patch } } });
  const setOther = (i: number, patch: Partial<HandlingWorkOrder["others"][number]>) =>
    onChange({ ...wo, others: wo.others.map((o, j) => (j === i ? { ...o, ...patch } : o)) });

  const cls = readOnly ? readOnlyCls : inputCls;

  const [usedOnly, setUsedOnly] = useState(false);
  const priceCell = (key: string, name: string, code: string, td: string) => {
    if (!showPrices) return null;
    const section = key.split(":")[0];
    const line = wo.lines[key] || {};
    const options = lineRateOptions(rates, section, code);
    if (!options.length) return <td className={td + " text-xs text-muted-foreground whitespace-nowrap"}>No price</td>;
    const charged = line.charge ?? defaultLineCharge(wo.provider, section, wo);
    const amount = cost.amounts[key];
    return (
      <td className={td}>
        <div className="flex items-center gap-1.5 min-w-[11rem]">
          <input type="checkbox" aria-label={`Charge ${name}`} checked={charged} disabled={readOnly} onChange={e => setLine(key, { charge: e.target.checked })} />
          {options.length > 1 ? (
            <select aria-label={`${name} price`} className={cls + " !py-1 !px-1 text-xs"} disabled={readOnly} value={line.variant || options[0].item_code} onChange={e => setLine(key, { variant: e.target.value })}>
              {options.map(o => <option key={o.item_code} value={o.item_code}>{o.item} — {priceLabel(o, night)}</option>)}
            </select>
          ) : <span className="text-xs text-muted-foreground whitespace-nowrap" dir="ltr">{priceLabel(options[0], night)}</span>}
          <span className="ms-auto font-semibold tabular-nums whitespace-nowrap" dir="ltr">{!charged ? "Incl." : amount != null ? money(amount) : "—"}</span>
        </div>
      </td>
    );
  };
  const otherPriceCell = (o: HandlingWorkOrder["others"][number], i: number, td: string) => showPrices ? (
    <td className={td}>
      <div className="flex items-center gap-1.5 min-w-[11rem]">
        <input aria-label="Other service price" inputMode="decimal" className={cls + " !py-1 w-24"} readOnly={readOnly} value={o.rate || ""} onChange={e => setOther(i, { rate: e.target.value.replace(/[^0-9.]/g, "") })} />
        <span className="ms-auto font-semibold tabular-nums whitespace-nowrap" dir="ltr">{cost.amounts[`other:${i}`] != null ? money(cost.amounts[`other:${i}`]!) : "—"}</span>
      </div>
    </td>
  ) : null;
  const lineCells = (key: string, name: string, perHour: boolean, td = "py-1 pe-2", code = "") => {
    const line = wo.lines[key] || {};
    return (
      <>
        <td className={td}><input aria-label={`${name} quantity`} className={cls} readOnly={readOnly} inputMode="numeric" value={line.qty || ""} onChange={e => setLine(key, { qty: e.target.value.replace(/[^0-9.]/g, "") })} /></td>
        {perHour && <>
          <td className={td}><input aria-label={`${name} from`} dir="ltr" maxLength={5} className={cls} readOnly={readOnly} value={line.from || ""} onChange={e => setLine(key, { from: maskTime(e.target.value) })} /></td>
          <td className={td}><input aria-label={`${name} to`} dir="ltr" maxLength={5} className={cls} readOnly={readOnly} value={line.to || ""} onChange={e => setLine(key, { to: maskTime(e.target.value) })} /></td>
        </>}
        {priceCell(key, name, code, td)}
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
      {otherPriceCell(o, i, td)}
    </>
  );
  const otherRow = (o: HandlingWorkOrder["others"][number], i: number, perHour: boolean) => (
    <tr key={`o${i}`} className="border-b last:border-0">
      <td className="py-1 pe-2"><input aria-label="Other service name" className={cls} readOnly={readOnly} value={o.name} onChange={e => setOther(i, { name: e.target.value })} /></td>
      <td className="py-1 pe-2"><input aria-label="Other service quantity" className={cls} readOnly={readOnly} value={o.qty || ""} onChange={e => setOther(i, { qty: e.target.value.replace(/[^0-9.]/g, "") })} /></td>
      {perHour && <>
        <td className="py-1 pe-2"><input aria-label="Other service from" dir="ltr" maxLength={5} className={cls} readOnly={readOnly} value={o.from || ""} onChange={e => setOther(i, { from: maskTime(e.target.value) })} /></td>
        <td className="py-1 pe-2"><input aria-label="Other service to" dir="ltr" maxLength={5} className={cls} readOnly={readOnly} value={o.to || ""} onChange={e => setOther(i, { to: maskTime(e.target.value) })} /></td>
      </>}
      {otherPriceCell(o, i, "py-1")}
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
            className={providerLocked ? readOnlyCls : cls}
            disabled={readOnly || providerLocked || allowed.length === 1}
            value={wo.provider}
            onChange={e => onChange({ ...emptyWorkOrder(), provider: e.target.value as HandlingProviderId })}
          >
            <option value="">Select provider</option>
            {allowed.map(id => <option key={id} value={id}>{HANDLING_PROVIDERS[id].name}</option>)}
          </select>
        </Field>
        <Field label="Station"><input className={readOnlyCls} value={station || ""} readOnly /></Field>
        <div className="text-xs text-muted-foreground self-end pb-2">
          {allowed.length === 1 && allowed[0] === "emaas" ? "Marsa Alam flights are handled by EMAAS." : hideCosts ? "" : "The cost follows the provider's price list."}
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

          {!hideCosts && <div className="bg-card border rounded-lg p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <h3 className="text-sm font-semibold">Provider cost — {contract?.vendor_name || provider.name}</h3>
              <Link to={`/vendor-equipment?provider=${wo.provider}`} className="text-xs text-primary hover:underline">View price list</Link>
            </div>
            {ratesLoading ? <p className="text-sm text-muted-foreground">Loading prices…</p> : !cost.priced ? (
              <p className="text-sm text-muted-foreground">No price list is saved for {provider.name} yet, so no cost is calculated and the Handling Fee stays as entered.</p>
            ) : (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
                  <div className="lg:col-span-2">
                    <Field label="Aircraft price class">
                      <select className={cls} disabled={readOnly} value={wo.header.tariff_class || ""} onChange={e => setHeader("tariff_class", e.target.value)}>
                        <option value="">Automatic — {autoClass ? autoClass.label : "not found for this aircraft"}</option>
                        {classes.map(c => <option key={c.code} value={c.code}>{c.label}</option>)}
                      </select>
                    </Field>
                  </div>
                  {wo.provider === "emaas" && (
                    <Field label="Day / night rate">
                      <select className={cls} disabled={readOnly} value={wo.header.rate_basis || ""} onChange={e => setHeader("rate_basis", e.target.value)}>
                        <option value="">Automatic — {cost.basis}</option>
                        <option>Day</option>
                        <option>Night</option>
                      </select>
                    </Field>
                  )}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-3">
                  <div className="border rounded-md p-3">
                    <div className="text-xs text-muted-foreground">Basic handling</div>
                    <div className="text-lg font-bold tabular-nums" dir="ltr">USD {money(cost.basic)}</div>
                    <div className="text-xs text-muted-foreground mt-0.5">{cost.basic_note}</div>
                  </div>
                  <div className="border rounded-md p-3">
                    <div className="text-xs text-muted-foreground">Extra equipment and services</div>
                    <div className="text-lg font-bold tabular-nums" dir="ltr">USD {money(cost.extras)}</div>
                    <div className="text-xs text-muted-foreground mt-0.5">{cost.lines.length} charged line{cost.lines.length === 1 ? "" : "s"}</div>
                  </div>
                  <div className="border rounded-md p-3 bg-primary/5 border-primary/30">
                    <div className="text-xs text-muted-foreground">Total provider cost</div>
                    <div className="text-lg font-bold text-primary tabular-nums" dir="ltr" data-testid="provider-total">USD {money(cost.total)}</div>
                    <div className="text-xs text-muted-foreground mt-0.5">Copied to the report's Handling Fee</div>
                  </div>
                </div>
              </>
            )}
          </div>}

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
                          {showPrices && <th className="text-start py-1.5">Charge / price (USD)</th>}
                        </tr>
                      </thead>
                      <tbody>
                        {items.map(item => {
                          const key = `${sec.key}:${itemKey(item)}`;
                          return <tr key={key} className="border-b last:border-0"><td className="py-1">{item.name}</td>{lineCells(key, item.name, sec.perHour, "py-1 pe-2", item.code)}</tr>;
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
            const unitCols = showPrices ? 4 : 3;
            const hourCols = showPrices ? 6 : 5;
            return (
              <div className="bg-card border rounded-lg p-4">
                <div className="overflow-x-auto">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr><th colSpan={unitCols} className={th}>Service Requested Per Unit</th><th colSpan={hourCols} className={th}>Service Requested Per Hour</th></tr>
                      <tr>
                        <th className={th + " w-14"}>Code</th><th className={th}>Service Name</th><th className={th + " w-16"}>QTY.</th>{showPrices && <th className={th}>Charge / price (USD)</th>}
                        <th className={th + " w-14"}>Code</th><th className={th}>Service Name</th><th className={th + " w-16"}>QTY.</th><th className={th + " w-20"}>From</th><th className={th + " w-20"}>To</th>{showPrices && <th className={th}>Charge / price (USD)</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {Array.from({ length: rows }).map((_, r) => {
                        const a = unitItems[r]; const b = hourItems[r];
                        return (
                          <tr key={r}>
                            {a ? <><td className={td} dir="ltr">{a.code}</td><td className={td}>{a.name}</td>{lineCells(`unit:${itemKey(a)}`, a.name, false, td, a.code)}</> : <td colSpan={unitCols} className={td} />}
                            {b ? <><td className={td} dir="ltr">{b.code}</td><td className={td}>{b.name}</td>{lineCells(`hour:${itemKey(b)}`, b.name || b.code, true, td, b.code || itemKey(b))}</> : <td colSpan={hourCols} className={td} />}
                          </tr>
                        );
                      })}
                      {Array.from({ length: otherRows }).map((_, r) => {
                        const a = unitOthers[r]; const b = hourOthers[r];
                        return (
                          <tr key={`o${r}`}>
                            {a ? otherCells(a.o, a.i, false, td) : <td colSpan={unitCols} className={td} />}
                            {b ? otherCells(b.o, b.i, true, td) : <td colSpan={hourCols} className={td} />}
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
