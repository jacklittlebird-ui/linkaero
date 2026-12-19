import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2, Eye, FilePlus2, AlertTriangle } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { DateInput } from "@/components/ui/date-input";
import { useAirportsRef } from "@/data/referenceData";
import type { AirlineHandlingContract } from "@/hooks/useAirlineHandlingTerms";
import { stationToIata } from "@/lib/handlingWorkOrders";
import {
  addDays, buildCreditDoc, buildEbtDoc, buildHandlingDoc, buildOverheadsDoc, flightCharge, increasedDiscountPct, parseAirlineBilling,
  parseBillingDoc, round2, SECTION_LABELS, serializeBillingDoc, summariseStations,
  type BillingDoc, type BillingFlight, type BillingLine, type DocContext, type LineSection,
} from "@/lib/airlineHandlingBilling";

const inputCls = "text-sm border rounded px-2 py-1.5 bg-card text-foreground focus:outline-none focus:ring-1 focus:ring-primary w-full";
const money = (n: number) => (Number(n) || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const today = () => new Date().toISOString().slice(0, 10);

function Field({ label, children, className = "" }: { label: string; children: React.ReactNode; className?: string }) {
  return <label className={`flex flex-col gap-1 ${className}`}><span className="text-xs font-medium text-muted-foreground">{label}</span>{children}</label>;
}

interface Props {
  contract: AirlineHandlingContract;
  month: string;
  /** Approved handling service reports of this airline and month. */
  reports: any[];
  invoices: any[];
  addInvoice: (row: any) => Promise<unknown>;
  onPreview: (printable: any) => void;
}

const SECTIONS: LineSection[] = ["at_cost", "transport", "hotac", "other", "ebt"];
const emptyLine = (section: LineSection, adminPct: number): BillingLine => ({
  section, line_date: null, station: "", flight_no: "", service: "", details: "", cost: 0, surcharge_pct: section === "other" ? adminPct : 0, cash: 0, pos: 0,
});

/** The four monthly documents of an airline billed from its handling contract. */
export function ContractHandlingBilling({ contract, month, reports, invoices, addInvoice, onPreview }: Props) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const { terms, airline } = contract;
  const { data: airports = [] } = useAirportsRef();
  const [issueDate, setIssueDate] = useState(today());
  const [customerRef, setCustomerRef] = useState("");
  const [manualRate, setManualRate] = useState("");
  const [avgIncrease, setAvgIncrease] = useState<Record<string, number>>({});
  const [section, setSection] = useState<LineSection>("at_cost");
  const [draft, setDraft] = useState<BillingLine>(emptyLine("at_cost", terms.adminPct));
  const [busy, setBusy] = useState("");

  const ids = useMemo(() => reports.map(r => r.id).sort(), [reports]);
  // Invoice inputs and passenger counts live on the report row, not on the flight view.
  const { data: extras = {}, isLoading: extrasLoading } = useQuery({
    queryKey: ["service_reports", "airline_billing", ids],
    enabled: ids.length > 0,
    queryFn: async () => {
      const out: Record<string, any> = {};
      for (let i = 0; i < ids.length; i += 200) {
        const { data, error } = await supabase.from("service_reports")
          .select("id,airline_billing,foreign_pax_in,infant_in,total_departing_pax").in("id", ids.slice(i, i + 200));
        if (error) throw error;
        (data || []).forEach(r => { out[r.id] = r; });
        // Aircraft type is flight identity, so it comes from the flight view.
        const { data: fl, error: e2 } = await (supabase as any).from("v_service_report_with_flight").select("id,aircraft_type").in("id", ids.slice(i, i + 200));
        if (e2) throw e2;
        (fl || []).forEach((r: any) => { if (out[r.id]) out[r.id].aircraft_type = r.aircraft_type; });
      }
      return out;
    },
  });

  const linesKey = ["airline_billing_lines", airline, month];
  const { data: lines = [] } = useQuery({
    queryKey: linesKey,
    queryFn: async () => {
      const { data, error } = await supabase.from("airline_billing_lines").select("*").eq("airline", airline).eq("billing_month", month).order("line_date").order("created_at").order("id");
      if (error) throw error;
      return (data || []) as unknown as BillingLine[];
    },
  });

  const { data: quote } = useQuery({
    queryKey: ["treasury_cbe_quote", "USD", issueDate],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("treasury_cbe_quote", { _currency: "USD", _date: issueDate });
      if (error) throw error;
      return data as { sell_rate: number | null; rate_date: string } | null;
    },
  });
  const cbeRate = Number(quote?.sell_rate) > 0 ? Number(quote!.sell_rate) : 0;
  const base = `LNK-${month.replace("-", "")}-${(contract.airline_iata || airline.replace(/\s+/g, "").slice(0, 4)).toUpperCase()}`;
  const numbers = { handling: `${base}-H`, overheads: `${base}-OH`, ebt: `${base}-EBT`, credit: `${base}-CN` };
  const existing = (no: string) => invoices.find(i => i.invoice_no === no && (i.status || "").toLowerCase() !== "cancelled");
  // Once the handling invoice exists, its rate is the rate of the month's credit note.
  const lockedRate = Number(parseBillingDoc(existing(numbers.handling)?.notes).doc?.egpRate) || 0;
  const egpRate = lockedRate || (Number(manualRate) > 0 ? Number(manualRate) : cbeRate);

  const flights: BillingFlight[] = useMemo(() => reports.map(r => {
    const x = extras[r.id] || {};
    const billing = parseAirlineBilling(x.airline_billing);
    return {
      station: r.station || "", date: (r.arrival_date || r.departure_date || "").slice(0, 10), flightNo: r.flight_no || "", reg: r.registration || "",
      aircraftType: x.aircraft_type || r.aircraft_type || "", route: r.route || "", handlingType: r.handling_type || "",
      paxIn: billing.pax_in ?? ((Number(x.foreign_pax_in) || 0) + (Number(x.infant_in) || 0)),
      paxOut: billing.pax_out ?? (Number(x.total_departing_pax) || 0),
      billing,
    };
  }), [reports, extras]);

  const stationName = (iata: string) => {
    const a = airports.find(p => (p.iata_code || "").toUpperCase() === iata);
    return (a?.city || a?.name || iata).replace(/\s+(International\s+)?Airport$/i, "").trim();
  };
  const stations = useMemo(() => summariseStations(terms, flights, egpRate), [terms, flights, egpRate]);
  const noRate = flights.filter(f => flightCharge(terms, f).missingRate);
  const noChargeNote = flights.filter(f => !f.billing.charge_note_no?.trim()).length;

  const ctx = (invoiceNo: string): DocContext => ({ airline, terms, month, issueDate, egpRate, invoiceNo, handlingInvoiceNo: numbers.handling, customerRef: customerRef.trim() || undefined, stationName });
  const bySection = (s: LineSection) => lines.filter(l => l.section === s);
  const docs: Record<BillingDoc["kind"], BillingDoc> = useMemo(() => ({
    handling: buildHandlingDoc(ctx(numbers.handling), flights, bySection("at_cost")),
    overheads: buildOverheadsDoc(ctx(numbers.overheads), lines),
    ebt: buildEbtDoc(ctx(numbers.ebt), lines),
    credit: buildCreditDoc(ctx(numbers.credit), flights, avgIncrease),
  }), [flights, lines, avgIncrease, egpRate, issueDate, customerRef, month, terms, airports]); // eslint-disable-line react-hooks/exhaustive-deps
  const net = round2(docs.handling.total + docs.overheads.total + docs.ebt.total - docs.credit.total);

  const { data: creditNotes = [] } = useQuery({
    queryKey: ["credit_notes", "by-no", numbers.credit],
    queryFn: async () => {
      const { data, error } = await supabase.from("credit_notes").select("id,note_no,status").eq("note_no", numbers.credit);
      if (error) throw error;
      return data || [];
    },
  });
  const created = (kind: BillingDoc["kind"]) => (kind === "credit" ? creditNotes.length > 0 : !!existing(numbers[kind]));

  const printable = (doc: BillingDoc, no: string) => ({
    invoiceNo: no, date: issueDate, dueDate: addDays(issueDate, terms.paymentDays), operator: airline, airlineIATA: contract.airline_iata || "",
    flightRef: "", description: "", civilAviation: 0, handling: doc.total, airportCharges: 0, catering: 0, other: 0,
    subtotal: doc.total, vat: 0, total: doc.total, currency: "EGP", status: "Draft", notes: serializeBillingDoc("", doc),
  });

  const blocked = (kind: BillingDoc["kind"]): string | null => {
    if (extrasLoading) return "Flight details are still loading.";
    if ((kind === "handling" || kind === "credit") && !(egpRate > 0)) return "Enter the CBE selling rate first.";
    if ((kind === "handling" || kind === "credit") && noRate.length) return `${noRate.length} flight(s) are at a station with no contract price.`;
    if (kind !== "handling" && !existing(numbers.handling)) return "Create the handling invoice first; the other documents refer to its number.";
    if (!(docs[kind].total > 0)) return "There is nothing to invoice on this document.";
    if (created(kind)) return `${numbers[kind]} already exists for this month.`;
    return null;
  };

  const create = async (kind: BillingDoc["kind"]) => {
    const why = blocked(kind);
    if (why) { toast({ title: "Not created", description: why, variant: "destructive" }); return; }
    const doc = docs[kind], no = numbers[kind];
    setBusy(kind);
    try {
      if (kind === "credit") {
        const { error } = await supabase.from("credit_notes").insert({
          note_no: no, invoice_id: existing(numbers.handling)?.id ?? null, airline_iata: contract.airline_iata, note_date: issueDate,
          currency: "EGP", amount: doc.total, tax: 0, total: doc.total,
          reason: `${airline} ${month}: increased-flight and incentive discounts, converted at ${egpRate} EGP per USD. Deducted from handling invoice ${numbers.handling}.`,
        });
        if (error) throw error;
        qc.invalidateQueries({ queryKey: ["credit_notes"] });
      } else {
        await addInvoice({
          invoice_no: no, date: issueDate, due_date: addDays(issueDate, terms.paymentDays), operator: airline, airline_iata: contract.airline_iata || "",
          station: "ALL", billing_period: month, service_type: "Handling",
          civil_aviation: 0, handling: kind === "handling" ? round2(stations.reduce((s, x) => s + x.amountEgp, 0)) : 0, airport_charges: 0, catering: 0,
          other: kind === "handling" ? round2(doc.total - stations.reduce((s, x) => s + x.amountEgp, 0)) : doc.total,
          vat: 0, subtotal: doc.total, total: doc.total, currency: "EGP", base_currency: "EGP", base_total: doc.total,
          status: "Draft", invoice_type: "Preliminary",
          description: `${airline} - ${doc.subtitle} - ${month}`,
          flight_ref: kind === "handling" ? `${flights.length} flights` : "",
          notes: serializeBillingDoc(`${doc.subtitle} invoice for ${airline}, ${month}.${kind === "handling" ? ` CBE selling rate ${egpRate}.` : ""}`, doc),
        });
      }
      toast({ title: `${doc.title === "CREDIT NOTE" ? "Credit note" : "Invoice"} ${no} created`, description: `EGP ${money(doc.total)}` });
    } catch (e: any) {
      toast({ title: "Not created", description: e?.message || String(e), variant: "destructive" });
    } finally { setBusy(""); }
  };

  const addLine = async () => {
    const isEbt = section === "ebt";
    if (isEbt ? !(draft.cash + draft.pos > 0) : !(draft.cost > 0)) { toast({ title: "Enter an amount", variant: "destructive" }); return; }
    const { error } = await supabase.from("airline_billing_lines").insert({ ...draft, section, airline, billing_month: month } as any);
    if (error) { toast({ title: "Line not saved", description: error.message, variant: "destructive" }); return; }
    setDraft(emptyLine(section, terms.adminPct));
    qc.invalidateQueries({ queryKey: linesKey });
  };
  const removeLine = async (id: string) => {
    const { data, error } = await supabase.from("airline_billing_lines").delete().eq("id", id).select("id");
    if (error || !data?.length) { toast({ title: "Line not deleted", description: error?.message || "Only an administrator can delete a line.", variant: "destructive" }); return; }
    qc.invalidateQueries({ queryKey: linesKey });
  };
  const pickSection = (s: LineSection) => { setSection(s); setDraft(emptyLine(s, terms.adminPct)); };
  const isEbt = section === "ebt";
  const increasedStations = stations.filter(s => s.increasedFlights > 0);

  const CARDS: { kind: BillingDoc["kind"]; label: string }[] = [
    { kind: "handling", label: "Handling invoice" }, { kind: "overheads", label: "Overheads invoice" },
    { kind: "ebt", label: "EBT invoice" }, { kind: "credit", label: "Credit note" },
  ];

  return (
    <div className="space-y-4" data-testid="contract-handling-billing">
      <div className="rounded-lg border bg-primary/5 px-3 py-2 text-sm text-foreground">
        {airline} is invoiced from contract <span className="font-mono font-semibold">{contract.contract_no}</span>: four documents each month, payable in EGP at the CBE selling rate.
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Field label="Issue date"><DateInput value={issueDate} onChange={e => setIssueDate(e.target.value || today())} /></Field>
        <Field label={`CBE selling rate (EGP per USD)${cbeRate ? ` - official ${cbeRate}` : ""}`}>
          <input type="number" step="0.0001" min="0" className={`${inputCls} ${lockedRate ? "bg-muted" : ""}`} readOnly={!!lockedRate} title={lockedRate ? "Rate of the handling invoice already created for this month" : undefined}
            value={lockedRate || manualRate || (cbeRate || "")} onChange={e => setManualRate(e.target.value)} />
        </Field>
        <Field label="Customer ref. / PO"><input className={inputCls} value={customerRef} onChange={e => setCustomerRef(e.target.value)} /></Field>
        <Field label="Due date"><input className={`${inputCls} bg-muted`} readOnly value={addDays(issueDate, terms.paymentDays).split("-").reverse().join("/")} /></Field>
      </div>

      {(noRate.length > 0 || noChargeNote > 0) && (
        <div className="rounded border border-warning/40 bg-warning/10 px-3 py-2 text-sm text-warning flex gap-2">
          <AlertTriangle size={16} className="shrink-0 mt-0.5" />
          <div>
            {noRate.length > 0 && <div>{noRate.length} flight(s) have no contract price for their station: {[...new Set(noRate.map(f => stationToIata(f.station)))].join(", ")}.</div>}
            {noChargeNote > 0 && <div>{noChargeNote} flight(s) have no signed charge note number. The contract only accepts flight charges with a signed charge note.</div>}
          </div>
        </div>
      )}

      <div className="border rounded-lg overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr>{["Station", "Flights", "Pax in", "Pax out", "Basic (USD)", "Pax & security handling (USD)", "Security extra (USD)", "Amount (EGP)"].map((h, i) => (
            <th key={h} className={`data-table-header px-3 py-2 whitespace-nowrap ${i ? "text-end" : "text-start"}`}>{h}</th>))}</tr></thead>
          <tbody>
            {stations.length === 0 && <tr><td colSpan={8} className="px-3 py-6 text-center text-muted-foreground">No approved service reports for {airline} in {month}.</td></tr>}
            {stations.map(s => (
              <tr key={s.station} className="data-table-row">
                <td className="px-3 py-1.5 font-semibold">{stationName(s.station)} ({s.station})</td>
                <td className="px-3 py-1.5 text-end font-mono">{s.flights}</td>
                <td className="px-3 py-1.5 text-end font-mono">{s.paxIn}</td>
                <td className="px-3 py-1.5 text-end font-mono">{s.paxOut}</td>
                <td className="px-3 py-1.5 text-end font-mono">{money(s.basic)}</td>
                <td className="px-3 py-1.5 text-end font-mono">{money(s.paxHandling)}</td>
                <td className="px-3 py-1.5 text-end font-mono">{money(s.securityExtra)}</td>
                <td className="px-3 py-1.5 text-end font-mono font-semibold">{money(s.amountEgp)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {increasedStations.length > 0 && (
        <div className="rounded-lg border p-3 space-y-2">
          <div className="text-sm font-semibold text-foreground">Increased flights - average monthly increase per station</div>
          <p className="text-xs text-muted-foreground">The discount % on the flights marked as increased follows the station's average monthly increase against the agreed schedule.</p>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {increasedStations.map(s => (
              <Field key={s.station} label={`${s.station}: ${s.increasedFlights} marked - discount ${increasedDiscountPct(terms, avgIncrease[s.station] ?? 0)}%`}>
                <input type="number" min="0" className={inputCls} value={avgIncrease[s.station] ?? ""} onChange={e => setAvgIncrease(a => ({ ...a, [s.station]: Number(e.target.value) || 0 }))} />
              </Field>
            ))}
          </div>
        </div>
      )}

      <div className="rounded-lg border overflow-hidden">
        <div className="flex flex-wrap gap-1 border-b bg-muted/30 px-2 pt-2">
          {SECTIONS.map(s => (
            <button key={s} type="button" onClick={() => pickSection(s)}
              className={`px-3 py-1.5 text-xs font-semibold border-b-2 -mb-px ${section === s ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground"}`}>
              {SECTION_LABELS[s]} <span className="font-mono opacity-70">({bySection(s).length})</span>
            </button>
          ))}
        </div>
        <div className="p-3 space-y-3">
          <p className="text-xs text-muted-foreground">
            {section === "at_cost" && "Airport authority charges passed on at cost, added to the handling invoice in EGP."}
            {(section === "transport" || section === "hotac") && `Supplier cost in EGP; ${terms.adminPct}% administration is added on the page total of the overheads invoice.`}
            {section === "other" && "Meal vouchers, landside transport, passenger hotels, mishandled baggage delivery, disbursements: supplier cost plus the surcharge % of each line."}
            {isEbt && `Excess baggage collections in EGP; ${terms.ebtCommissionPct}% commission is invoiced.`}
          </p>
          <div className="grid grid-cols-2 md:grid-cols-6 gap-2 items-end">
            <Field label="Date"><DateInput value={draft.line_date || ""} onChange={e => setDraft({ ...draft, line_date: e.target.value || null })} /></Field>
            <Field label="Station"><input className={inputCls} maxLength={4} value={draft.station} onChange={e => setDraft({ ...draft, station: e.target.value.toUpperCase() })} /></Field>
            {(section === "transport" || section === "hotac") && <Field label="Flight No."><input className={inputCls} value={draft.flight_no} onChange={e => setDraft({ ...draft, flight_no: e.target.value })} /></Field>}
            {(section === "at_cost" || section === "other") && <Field label="Service"><input className={inputCls} value={draft.service} onChange={e => setDraft({ ...draft, service: e.target.value })} /></Field>}
            <Field label={isEbt ? "Explanation" : "Details / supplier invoice No."} className={isEbt ? "md:col-span-2" : ""}><input className={inputCls} value={draft.details} onChange={e => setDraft({ ...draft, details: e.target.value })} /></Field>
            {isEbt ? (<>
              <Field label="Cash (EGP)"><input type="number" min="0" step="0.01" className={inputCls} value={draft.cash || ""} onChange={e => setDraft({ ...draft, cash: Number(e.target.value) || 0 })} /></Field>
              <Field label="POS (EGP)"><input type="number" min="0" step="0.01" className={inputCls} value={draft.pos || ""} onChange={e => setDraft({ ...draft, pos: Number(e.target.value) || 0 })} /></Field>
            </>) : (
              <Field label="Cost (EGP)"><input type="number" min="0" step="0.01" className={inputCls} value={draft.cost || ""} onChange={e => setDraft({ ...draft, cost: Number(e.target.value) || 0 })} /></Field>
            )}
            {section === "other" && <Field label="Surcharge %"><input type="number" min="0" step="0.1" className={inputCls} value={draft.surcharge_pct} onChange={e => setDraft({ ...draft, surcharge_pct: Number(e.target.value) || 0 })} /></Field>}
            <button type="button" onClick={addLine} className="toolbar-btn-outline justify-center"><Plus size={14} /> Add line</button>
          </div>
          {bySection(section).length > 0 && (
            <table className="w-full text-xs">
              <tbody>
                {bySection(section).map(l => (
                  <tr key={l.id} className="border-t">
                    <td className="py-1.5 pe-2 whitespace-nowrap">{(l.line_date || "").split("-").reverse().join("/")}</td>
                    <td className="py-1.5 pe-2 font-mono">{l.station}</td>
                    <td className="py-1.5 pe-2">{[l.flight_no, l.service, l.details].filter(Boolean).join(" - ")}</td>
                    <td className="py-1.5 pe-2 text-end font-mono">{isEbt ? `${money(l.cash)} cash + ${money(l.pos)} POS` : `${money(l.cost)}${section === "other" ? ` + ${l.surcharge_pct}%` : ""}`}</td>
                    <td className="py-1.5 text-end w-8"><button type="button" onClick={() => removeLine(l.id!)} className="text-destructive hover:text-destructive/80" title="Delete line"><Trash2 size={13} /></button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {CARDS.map(({ kind, label }) => (
          <div key={kind} className="rounded-lg border p-3 space-y-2" data-testid={`doc-${kind}`}>
            <div className="text-xs text-muted-foreground">{label}</div>
            <div className="text-lg font-bold text-foreground font-mono">{kind === "credit" && docs[kind].total > 0 ? "-" : ""}{money(docs[kind].total)}</div>
            <div className="text-[11px] font-mono text-muted-foreground">{numbers[kind]}{created(kind) ? " - created" : ""}</div>
            <div className="flex gap-1.5">
              <button type="button" onClick={() => onPreview(printable(docs[kind], numbers[kind]))} className="toolbar-btn-outline flex-1 justify-center"><Eye size={13} /> Preview</button>
              <button type="button" disabled={busy === kind || created(kind)} onClick={() => create(kind)} className="toolbar-btn-primary flex-1 justify-center disabled:opacity-50"><FilePlus2 size={13} /> Create</button>
            </div>
          </div>
        ))}
      </div>
      <div className="flex justify-end items-baseline gap-3 border-t pt-3">
        <span className="text-sm text-muted-foreground">Net payable (EGP)</span>
        <span className="text-xl font-bold text-foreground font-mono" data-testid="net-payable">{money(net)}</span>
      </div>
    </div>
  );
}
