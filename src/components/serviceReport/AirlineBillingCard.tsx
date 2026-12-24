import { Receipt } from "lucide-react";
import { CHARGED_CHECKIN_SYSTEM, CHECKIN_SYSTEMS, FLIGHT_TYPES, billedWheelchairs, defaultFlightType, effectiveCheckinSystem, flightCharge, type AirlineBilling, type HandlingTerms } from "@/lib/airlineHandlingBilling";

const inputCls = "text-sm border rounded px-2 py-1.5 bg-card text-foreground focus:outline-none focus:ring-1 focus:ring-primary w-full";
const money = (n: number) => n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="flex flex-col gap-1"><span className="text-xs font-medium text-muted-foreground">{label}</span>{children}</label>;
}

interface Props {
  airline: string;
  terms: HandlingTerms;
  value: AirlineBilling | undefined;
  onChange: (v: AirlineBilling) => void;
  flight: { station: string; date: string; handlingType: string; paxIn: number; paxOut: number };
  readOnly?: boolean;
  /** Entry fields only, without amounts (portals that must not see charges). */
  hideAmounts?: boolean;
}

/** What the airline is invoiced for this flight under its handling contract. */
export function AirlineBillingCard({ airline, terms, value, onChange, flight, readOnly, hideAmounts }: Props) {
  const v = value ?? {};
  const set = (p: Partial<AirlineBilling>) => onChange({ ...v, ...p });
  const paxIn = v.pax_in ?? flight.paxIn, paxOut = v.pax_out ?? flight.paxOut;
  const c = flightCharge(terms, { station: flight.station, date: flight.date, handlingType: flight.handlingType, paxIn, paxOut, billing: v });
  const numOrUndef = (s: string) => (s === "" ? undefined : Math.max(0, Number(s) || 0));
  // An older single wheelchair count is shown as arrivals until the two counts are entered.
  const wcIn = v.wheelchairs_in ?? v.wheelchairs;
  const checkin = effectiveCheckinSystem(terms, flight.station, v);

  return (
    <div className="rounded-xl border bg-card shadow-sm overflow-hidden mb-4" data-testid="airline-billing-card">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-b bg-muted/30">
        <h3 className="text-xs font-bold uppercase tracking-wider flex items-center gap-2 text-primary">
          <span className="h-6 w-6 rounded-md bg-primary/10 flex items-center justify-center"><Receipt size={14} /></span>
          {airline} {hideAmounts ? "contract details" : "invoice charge (contract)"}
        </h3>
        {!hideAmounts && <span className="text-sm font-bold text-success" data-testid="airline-billing-total">{terms.currency} {money(c.total)}</span>}
      </div>
      <div className="p-4 space-y-4">
        {c.missingRate && !hideAmounts && (
          <div className="rounded border border-warning/40 bg-warning/10 px-3 py-2 text-sm text-warning">
            The contract has no price for {c.station} on this date. Add it in the contract's handling price list.
          </div>
        )}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <Field label="Flight type">
            <select className={inputCls} disabled={readOnly} value={v.flight_type || defaultFlightType(flight.handlingType)} onChange={e => set({ flight_type: e.target.value })}>
              {FLIGHT_TYPES.map(t => <option key={t.name} value={t.name}>{t.name}</option>)}
            </select>
          </Field>
          <Field label="Late arrival (hours after STA)">
            <input type="number" min="0" step="0.5" className={inputCls} disabled={readOnly} value={v.delay_hours ?? ""} onChange={e => set({ delay_hours: numOrUndef(e.target.value) })} />
          </Field>
          <Field label="Wheelchairs-In">
            <input type="number" min="0" className={inputCls} disabled={readOnly} value={wcIn ?? ""} onChange={e => set({ wheelchairs_in: numOrUndef(e.target.value), wheelchairs: undefined })} />
          </Field>
          <Field label="Wheelchairs-Out">
            <input type="number" min="0" className={inputCls} disabled={readOnly} value={v.wheelchairs_out ?? ""} onChange={e => set({ wheelchairs_in: wcIn, wheelchairs_out: numOrUndef(e.target.value), wheelchairs: undefined })} />
          </Field>
          <Field label="Check-in System provider">
            <select className={inputCls} disabled={readOnly} value={checkin} onChange={e => set({ checkin_system: e.target.value })}>
              <option value="">Select system</option>
              {CHECKIN_SYSTEMS.map(s => <option key={s} value={s}>{s}</option>)}
            </select>
          </Field>
          <Field label="Signed charge note No.">
            <input className={inputCls} disabled={readOnly} value={v.charge_note_no ?? ""} onChange={e => set({ charge_note_no: e.target.value })} />
          </Field>
          <Field label="Passengers in">
            <input type="number" min="0" className={inputCls} disabled={readOnly} value={paxIn || ""} onChange={e => set({ pax_in: numOrUndef(e.target.value) })} />
          </Field>
          <Field label="Passengers out">
            <input type="number" min="0" className={inputCls} disabled={readOnly} value={paxOut || ""} onChange={e => set({ pax_out: numOrUndef(e.target.value) })} />
          </Field>
          <div className="col-span-2 flex flex-wrap items-end gap-x-5 gap-y-2 pb-1.5">
            {["Printing documents", "Security sealing"].map(label => (
              <label key={label} className="flex items-center gap-2 text-sm text-foreground">
                <input type="checkbox" disabled checked readOnly /> {label}
              </label>
            ))}
          </div>
        </div>
        {!hideAmounts && <>
        <div className="grid grid-cols-3 md:grid-cols-6 gap-2 text-sm">
          {([[`Basic${c.delayPct ? ` (+${c.delayPct}%)` : ""}`, c.basic], [`Wheelchairs (${billedWheelchairs(v)})`, c.wheelchairs], [`Check-in system${checkin ? ` (${checkin})` : ""}`, c.dcs], ["Printing docs", c.printing], ["Security sealing", c.sealing], ["Total", c.total]] as const).map(([l, n]) => (
            <div key={l} className="rounded border bg-muted/30 px-2.5 py-1.5">
              <div className="text-xs text-muted-foreground">{l}</div>
              <div className="font-mono font-semibold text-foreground">{money(n)}</div>
            </div>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">{CHARGED_CHECKIN_SYSTEM} is charged at {terms.currency} {money(terms.dcs.perPaxOut)} for each passenger out; the other check-in systems are not charged.</p>
        <p className="text-xs text-muted-foreground">This is what {airline} is invoiced for the flight at month end. The provider cost below is what we pay the handling company.</p>
        </>}
      </div>
    </div>
  );
}
