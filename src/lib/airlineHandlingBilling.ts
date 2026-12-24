/**
 * Airline ground-handling contract billing.
 * Prices and percentages live on the contract (contracts.handling_terms) and stay editable;
 * the charging rules (flight types, delay steps, rounding, document layout) live here.
 */
import { stationToIata } from "@/lib/handlingWorkOrders";

export type RateKey = "turn" | "ferryFerry" | "liveFerry" | "ferryLive";
export const RATE_COLUMNS: { key: RateKey; label: string }[] = [
  { key: "turn", label: "Turn rate" },
  { key: "ferryFerry", label: "Ferry in / ferry out" },
  { key: "liveFerry", label: "Live in / ferry out" },
  { key: "ferryLive", label: "Ferry in / live out" },
];

export interface HandlingTermsPeriod { from: string; to: string; rates: Record<string, Partial<Record<RateKey, number>>> }
export interface HandlingTerms {
  currency: string;
  billTo: string[];
  periods: HandlingTermsPeriod[];
  dcs: { perPaxOut: number; stations: string[] };
  printingDocs: number;
  securitySealing: number;
  wheelchairFree: number;
  wheelchairRate: number;
  /** Late arrival surcharge %: under 3 h, 3 to 5 h, 6 to 8 h, more than 8 h. */
  delayPct: [number, number, number, number];
  /** Increased-flight discount % by the station's average monthly increase. */
  increasedBands: { from: number; to: number; pct: number }[];
  incentive: { pct: number; from: string; to: string };
  adminPct: number;
  ebtCommissionPct: number;
  paymentDays: number;
}

export const emptyHandlingTerms = (): HandlingTerms => ({
  currency: "USD", billTo: [], periods: [], dcs: { perPaxOut: 0, stations: [] },
  printingDocs: 0, securitySealing: 0, wheelchairFree: 0, wheelchairRate: 0,
  delayPct: [0, 0, 0, 0], increasedBands: [], incentive: { pct: 0, from: "", to: "" },
  adminPct: 0, ebtCommissionPct: 0, paymentDays: 30,
});

export function parseHandlingTerms(raw: unknown): HandlingTerms | null {
  if (!raw || typeof raw !== "object" || !Array.isArray((raw as any).periods)) return null;
  const e = emptyHandlingTerms();
  const r = raw as any;
  return {
    ...e, ...r,
    dcs: { ...e.dcs, ...(r.dcs || {}) },
    incentive: { ...e.incentive, ...(r.incentive || {}) },
    delayPct: Array.isArray(r.delayPct) && r.delayPct.length === 4 ? r.delayPct : e.delayPct,
    increasedBands: Array.isArray(r.increasedBands) ? r.increasedBands : [],
    billTo: Array.isArray(r.billTo) ? r.billTo : [],
  };
}

/** Flight types of the contract: % of the station rate and which rate column is used. */
export const FLIGHT_TYPES: { name: string; pct: number; rate: RateKey }[] = [
  { name: "Turnaround", pct: 100, rate: "turn" },
  { name: "Technical stop", pct: 100, rate: "ferryFerry" },
  { name: "Live in / ferry out", pct: 100, rate: "liveFerry" },
  { name: "Ferry in / live out", pct: 100, rate: "ferryLive" },
  { name: "Non-scheduled flight", pct: 100, rate: "turn" },
  { name: "RTR, load change", pct: 50, rate: "turn" },
  { name: "RTR, no load change", pct: 0, rate: "turn" },
  { name: "Cancelled < 6 h", pct: 50, rate: "turn" },
  { name: "Cancelled > 24 h", pct: 0, rate: "turn" },
  { name: "Diverted, no return", pct: 50, rate: "turn" },
  { name: "Diverted, returned", pct: 150, rate: "turn" },
];

/** Flight type suggested from the report's handling type until the user picks one. */
export function defaultFlightType(handlingType: string | null | undefined): string {
  const h = (handlingType || "").toLowerCase();
  if (h.includes("technical") || h.includes("fuel stop") || h.includes("fuel only") || h.includes("touch & go")) return "Technical stop";
  if (h.includes("ferry in")) return "Ferry in / live out";
  if (h.includes("ferry out")) return "Live in / ferry out";
  if (h.includes("diversion")) return "Diverted, no return";
  return "Turnaround";
}

export const round2 = (n: number) => Math.round((Number(n) || 0) * 100 + Number.EPSILON) / 100;
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);

export function delaySurchargePct(terms: HandlingTerms, hours: number): number {
  const h = num(hours);
  if (h <= 0) return 0;
  if (h < 3) return terms.delayPct[0];
  if (h < 6) return terms.delayPct[1];
  if (h <= 8) return terms.delayPct[2];
  return terms.delayPct[3];
}

export function stationRates(terms: HandlingTerms, station: string, date: string) {
  const iata = stationToIata(station);
  const d = (date || "").slice(0, 10);
  // A report without a date yet is priced at the first period so the form can show a figure.
  const period = d ? terms.periods.find(p => (!p.from || d >= p.from) && (!p.to || d <= p.to)) : terms.periods[0];
  return period?.rates?.[iata] ?? null;
}

/** What the user records on a flight for the airline invoice. */
export interface AirlineBilling {
  flight_type?: string;
  delay_hours?: number;
  increased?: boolean;
  /** Older reports hold one wheelchair count; new ones record arrivals and departures apart. */
  wheelchairs?: number;
  wheelchairs_in?: number;
  wheelchairs_out?: number;
  /** Check-in system used for the flight; only the charged one adds the per-passenger fee. */
  checkin_system?: string;
  printing_docs?: boolean;
  security_sealing?: boolean;
  charge_note_no?: string;
  /** Passenger counts for the invoice when they differ from the report's own counts. */
  pax_in?: number;
  pax_out?: number;
}
export const parseAirlineBilling = (raw: unknown): AirlineBilling => (raw && typeof raw === "object" ? (raw as AirlineBilling) : {});

/** A changed service type must not retain the previous flight's pricing override. */
export function billingForServiceTypeChange(billing: AirlineBilling | undefined): AirlineBilling {
  const { flight_type: _previous, ...rest } = billing ?? {};
  return rest;
}

export const CHECKIN_SYSTEMS = ["IPORT", "GONOW", "LOCAL DCS"] as const;
/** The check-in system we provide, charged per departing passenger. */
export const CHARGED_CHECKIN_SYSTEM = "IPORT";

/** Wheelchairs on the flight: arrivals plus departures, or the older single count. */
export function billedWheelchairs(b: AirlineBilling): number {
  if (b.wheelchairs_in != null || b.wheelchairs_out != null) return num(b.wheelchairs_in) + num(b.wheelchairs_out);
  return num(b.wheelchairs);
}

/** The chosen check-in system; until one is chosen, the contract's DCS stations count as the charged system. */
export function effectiveCheckinSystem(terms: HandlingTerms, station: string, b: AirlineBilling): string {
  if (b.checkin_system != null) return b.checkin_system;
  return terms.dcs.stations.includes(stationToIata(station)) ? CHARGED_CHECKIN_SYSTEM : "";
}

/** Airlines billed only through their handling contract: no civil aviation or passenger-fee estimates on their reports. */
export const isContractOnlyAirline = (airline: string | null | undefined) => /jazeera/i.test(airline || "");

/** Report figures that feed civil aviation and passenger-fee billing. */
export const AUTHORITY_CHARGE_FIELDS = [
  "estimatedForeignBill", "estimatedLocalBill", "intDeparturePaxTax", "developingSecSysCharge", "sitaCute",
  "stateResourceDevFee", "policeServiceFee", "landingCharge", "parkingCharge", "housingCharge", "housingDays",
  "parkingDayHours", "parkingNightHours", "totalParkingHours", "civilAviationFee", "airportCharge",
] as const;
export function clearAuthorityCharges(report: Record<string, any>) {
  for (const k of AUTHORITY_CHARGE_FIELDS) report[k] = 0;
}

export interface BillingFlight {
  station: string; date: string; flightNo?: string; reg?: string; aircraftType?: string; route?: string;
  handlingType?: string; paxIn: number; paxOut: number; billing: AirlineBilling;
}
export interface FlightCharge {
  station: string; flightType: string; delayPct: number; missingRate: boolean;
  basic: number; wheelchairs: number; dcs: number; printing: number; sealing: number;
  paxHandling: number; total: number;
}

export function flightCharge(terms: HandlingTerms, f: BillingFlight): FlightCharge {
  const station = stationToIata(f.station);
  const flightType = f.billing.flight_type || defaultFlightType(f.handlingType);
  const type = FLIGHT_TYPES.find(t => t.name === flightType) ?? FLIGHT_TYPES[0];
  const rate = stationRates(terms, station, f.date)?.[type.rate];
  const delayPct = delaySurchargePct(terms, num(f.billing.delay_hours));
  const basic = round2(num(rate) * (type.pct / 100) * (1 + delayPct / 100));
  const wheelchairs = round2(Math.max(0, billedWheelchairs(f.billing) - terms.wheelchairFree) * terms.wheelchairRate);
  const dcs = effectiveCheckinSystem(terms, station, f.billing) === CHARGED_CHECKIN_SYSTEM ? round2(num(f.paxOut) * terms.dcs.perPaxOut) : 0;
  // Printing documents and security sealing are part of every handled flight; a flight billed at 0% carries neither.
  const printing = type.pct > 0 ? terms.printingDocs : 0;
  const sealing = type.pct > 0 ? terms.securitySealing : 0;
  const paxHandling = round2(basic + wheelchairs + dcs + printing);
  return { station, flightType: type.name, delayPct, missingRate: rate == null, basic, wheelchairs, dcs, printing, sealing, paxHandling, total: round2(paxHandling + sealing) };
}

export interface StationSummary {
  station: string; flights: number; paxIn: number; paxOut: number;
  basic: number; dcs: number; paxHandling: number; securityExtra: number; totalUsd: number; amountEgp: number;
  increasedFlights: number; increasedBasic: number;
}

export function summariseStations(terms: HandlingTerms, flights: BillingFlight[], egpRate: number): StationSummary[] {
  const map = new Map<string, StationSummary>();
  for (const f of flights) {
    const c = flightCharge(terms, f);
    const s = map.get(c.station) ?? { station: c.station, flights: 0, paxIn: 0, paxOut: 0, basic: 0, dcs: 0, paxHandling: 0, securityExtra: 0, totalUsd: 0, amountEgp: 0, increasedFlights: 0, increasedBasic: 0 };
    s.flights++; s.paxIn += num(f.paxIn); s.paxOut += num(f.paxOut);
    s.basic += c.basic; s.dcs += c.dcs; s.paxHandling += c.paxHandling; s.securityExtra += c.sealing;
    if (f.billing.increased) { s.increasedFlights++; s.increasedBasic += c.basic; }
    map.set(c.station, s);
  }
  return [...map.values()].map(s => {
    const paxHandling = round2(s.paxHandling), securityExtra = round2(s.securityExtra);
    const totalUsd = round2(paxHandling + securityExtra);
    return { ...s, basic: round2(s.basic), dcs: round2(s.dcs), increasedBasic: round2(s.increasedBasic), paxHandling, securityExtra, totalUsd, amountEgp: round2(totalUsd * egpRate) };
  }).sort((a, b) => a.station.localeCompare(b.station));
}

export function increasedDiscountPct(terms: HandlingTerms, averageIncrease: number): number {
  const n = num(averageIncrease);
  return terms.increasedBands.find(b => n >= b.from && n <= b.to)?.pct ?? 0;
}

export interface CreditLine {
  station: string; flights: number; increasedFlights: number; basic: number; discountPct: number;
  increasedDiscount: number; basicAfter: number; incentive: number; totalUsd: number; creditEgp: number;
}

/** averageIncrease: the station's average monthly increase in flights against the agreed schedule. */
export function creditNoteLines(terms: HandlingTerms, stations: StationSummary[], averageIncrease: Record<string, number>, month: string, egpRate: number): CreditLine[] {
  const inIncentive = terms.incentive.pct > 0 && (!terms.incentive.from || month >= terms.incentive.from.slice(0, 7)) && (!terms.incentive.to || month <= terms.incentive.to.slice(0, 7));
  return stations.map(s => {
    const discountPct = s.increasedFlights > 0 ? increasedDiscountPct(terms, averageIncrease[s.station] ?? 0) : 0;
    const increasedDiscount = round2(s.increasedBasic * discountPct / 100);
    const basicAfter = round2(s.basic - increasedDiscount);
    const incentive = inIncentive ? round2(basicAfter * terms.incentive.pct / 100) : 0;
    const totalUsd = round2(increasedDiscount + incentive);
    return { station: s.station, flights: s.flights, increasedFlights: s.increasedFlights, basic: s.basic, discountPct, increasedDiscount, basicAfter, incentive, totalUsd, creditEgp: round2(totalUsd * egpRate) };
  });
}

export type LineSection = "at_cost" | "transport" | "hotac" | "other" | "ebt";
export interface BillingLine {
  id?: string; section: LineSection; line_date: string | null; station: string; flight_no: string;
  service: string; details: string; cost: number; surcharge_pct: number; cash: number; pos: number;
}
export const SECTION_LABELS: Record<LineSection, string> = {
  at_cost: "Other services at cost", transport: "Crew transportation", hotac: "HOTAC", other: "Other services", ebt: "Excess baggage (EBT) collections",
};

/** Transport and HOTAC take the administration charge on the page total; other services take it per line. */
export function overheadsSummary(lines: BillingLine[], adminPct: number) {
  const page = (section: LineSection) => {
    const cost = round2(lines.filter(l => l.section === section).reduce((s, l) => s + num(l.cost), 0));
    const admin = round2(cost * adminPct / 100);
    return { cost, admin, amount: round2(cost + admin) };
  };
  const others = lines.filter(l => l.section === "other");
  const other = {
    cost: round2(others.reduce((s, l) => s + num(l.cost), 0)),
    admin: round2(others.reduce((s, l) => s + round2(num(l.cost) * num(l.surcharge_pct) / 100), 0)),
    amount: 0,
  };
  other.amount = round2(other.cost + other.admin);
  const transport = page("transport"), hotac = page("hotac");
  return { transport, hotac, other, total: round2(transport.amount + hotac.amount + other.amount) };
}

export function ebtSummary(lines: BillingLine[], commissionPct: number) {
  const rows = lines.filter(l => l.section === "ebt").map(l => {
    const total = round2(num(l.cash) + num(l.pos));
    return { ...l, total, commission: round2(total * commissionPct / 100) };
  });
  const byStation = new Map<string, { station: string; cash: number; pos: number; commission: number }>();
  for (const r of rows) {
    const k = stationToIata(r.station) || "—";
    const s = byStation.get(k) ?? { station: k, cash: 0, pos: 0, commission: 0 };
    s.cash = round2(s.cash + num(r.cash)); s.pos = round2(s.pos + num(r.pos)); s.commission = round2(s.commission + r.commission);
    byStation.set(k, s);
  }
  return { rows, stations: [...byStation.values()], total: round2(rows.reduce((s, r) => s + r.commission, 0)) };
}

/* ---------- Printable document (kept inside the invoice notes) ---------- */

export type Cell = string | number | null;
export interface DocTable { title?: string; columns: string[]; rows: Cell[][]; footer?: Cell[][]; note?: string }
export interface BillingDoc {
  kind: "handling" | "overheads" | "ebt" | "credit";
  /** CBE selling rate of the handling invoice; the credit note of the month must use the same one. */
  egpRate?: number;
  title: string;
  subtitle: string;
  billTo: string[];
  meta: [string, string][];
  summary: DocTable;
  totalLabel: string;
  total: number;
  terms: string[];
  annexes: DocTable[];
}

const DOC_MARKER = "__BILLDOC__:";
/** True for an invoice created from an airline handling contract (its notes carry the printable document). */
export const isContractBillingDoc = (notes: string | null | undefined) => (notes || "").includes(DOC_MARKER);
export const serializeBillingDoc = (text: string, doc: BillingDoc) => `${text}\n${DOC_MARKER}${JSON.stringify(doc)}`;
export function parseBillingDoc(notes: string | null | undefined): { doc: BillingDoc | null; text: string } {
  const raw = notes || "";
  const i = raw.indexOf(DOC_MARKER);
  if (i === -1) return { doc: null, text: raw };
  try { return { doc: JSON.parse(raw.slice(i + DOC_MARKER.length)) as BillingDoc, text: raw.slice(0, i).trim() }; }
  catch { return { doc: null, text: raw.slice(0, i).trim() }; }
}

const fmtD = (d: string | null | undefined) => { const s = (d || "").slice(0, 10); return s ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : ""; };
export const monthBounds = (month: string) => {
  const [y, m] = month.split("-").map(Number);
  return { from: `${month}-01`, to: `${month}-${String(new Date(y, m, 0).getDate()).padStart(2, "0")}` };
};
export const addDays = (date: string, days: number) => { const d = new Date(`${date}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10); };

export interface DocContext {
  airline: string; terms: HandlingTerms; month: string; issueDate: string; egpRate: number;
  invoiceNo: string; handlingInvoiceNo: string; customerRef?: string; stationName: (iata: string) => string;
}
const baseMeta = (c: DocContext): [string, string][] => {
  const b = monthBounds(c.month);
  return [["Issued On", fmtD(c.issueDate)], ["Period", `${fmtD(b.from)} - ${fmtD(b.to)}`], ...(c.customerRef ? [["Customer Ref. / PO", c.customerRef] as [string, string]] : [])];
};
const dueMeta = (c: DocContext): [string, string] => ["Due Date", fmtD(addDays(c.issueDate, c.terms.paymentDays))];
const rateMeta = (c: DocContext): [string, string] => ["CBE Selling Rate", `${c.egpRate} EGP per USD`];
const payTerms = (c: DocContext) => [
  `Payment is due in EGP at the CBE selling rate by the Due Date: ${c.terms.paymentDays} days from the issue date, which is the date of receipt.`,
  "Any dispute must be notified within 10 calendar days of the invoice date, stating the reason.",
];
const sumCol = (rows: Cell[][], i: number) => round2(rows.reduce((s, r) => s + num(r[i]), 0));

export function buildHandlingDoc(c: DocContext, flights: BillingFlight[], atCost: BillingLine[]): BillingDoc {
  const stations = summariseStations(c.terms, flights, c.egpRate);
  const atCostTotal = round2(atCost.reduce((s, l) => s + num(l.cost), 0));
  const rows: Cell[][] = stations.map(s => [`${c.stationName(s.station)} (${s.station})`, s.flights, s.paxHandling, s.securityExtra, s.amountEgp]);
  if (atCostTotal > 0) rows.push([SECTION_LABELS.at_cost, null, null, null, atCostTotal]);
  const annexes: DocTable[] = stations.map(s => {
    const list = flights.filter(f => stationToIata(f.station) === s.station).sort((a, b) => (a.date + (a.flightNo || "")).localeCompare(b.date + (b.flightNo || "")));
    const r: Cell[][] = list.map((f, i) => {
      const ch = flightCharge(c.terms, f);
      return [i + 1, fmtD(f.date), f.flightNo || "", f.reg || "", f.aircraftType || "", f.route || "", f.paxIn || null, f.paxOut || null, ch.flightType,
        num(f.billing.delay_hours) || null, f.billing.increased ? "Y" : "", ch.basic, ch.wheelchairs, ch.dcs, ch.printing, ch.sealing, ch.total, f.billing.charge_note_no || ""];
    });
    return {
      title: `${c.stationName(s.station)} (${s.station}) - Passenger & Security Handling (USD)`,
      columns: ["S", "Date", "Flt No.", "Reg", "A/C", "Route", "Pax In", "Pax Out", "Flight type", "Delay h", "Incr.", "Basic", "W/chairs", "DCS", "Print docs", "Sealing", "Total", "Charge note"],
      rows: r,
      footer: [["", "", "", "", "", "", s.paxIn, s.paxOut, "Total", "", "", s.basic, sumCol(r, 12), s.dcs, sumCol(r, 14), s.securityExtra, s.totalUsd, ""]],
      note: `Passenger and Security Handling ${s.paxHandling.toFixed(2)} + Security Extra Charges ${s.securityExtra.toFixed(2)} = USD ${s.totalUsd.toFixed(2)}`,
    };
  });
  if (atCost.length) annexes.push({
    title: "Other services at cost (EGP)",
    columns: ["NR", "Date", "Service", "Details / supplier invoice No.", "Cost (EGP)"],
    rows: atCost.map((l, i) => [i + 1, fmtD(l.line_date), l.service, [l.station, l.details].filter(Boolean).join(", "), num(l.cost)]),
    footer: [["", "", "", "Total", atCostTotal]],
    note: "Airport authority charges, passed on at cost without surcharge. Original receipts attached.",
  });
  const total = round2(stations.reduce((s, x) => s + x.amountEgp, 0) + atCostTotal);
  const paxIn = stations.reduce((s, x) => s + x.paxIn, 0), paxOut = stations.reduce((s, x) => s + x.paxOut, 0);
  return {
    kind: "handling", egpRate: c.egpRate, title: "INVOICE", subtitle: "Handling", billTo: [c.airline, ...c.terms.billTo],
    meta: [...baseMeta(c), ["Flights / Pax In / Pax Out", `${flights.length} / ${paxIn.toLocaleString()} / ${paxOut.toLocaleString()}`], rateMeta(c), dueMeta(c)],
    summary: { columns: ["Details", "Flights", "Passenger and Security Handling (USD)", "Security Extra Charges (USD)", "Amount (EGP)"], rows },
    totalLabel: "TOTAL EGP", total,
    terms: [...payTerms(c), "Handling rates include VAT and taxes. Overheads and EBT are invoiced separately; discounts are given on a credit note.", "Charges levied by the Carrier's bank are for the Carrier's account."],
    annexes,
  };
}

export function buildOverheadsDoc(c: DocContext, lines: BillingLine[]): BillingDoc {
  const o = overheadsSummary(lines, c.terms.adminPct);
  const pageAnnex = (section: LineSection): DocTable | null => {
    const list = lines.filter(l => l.section === section);
    if (!list.length) return null;
    const sum = section === "transport" ? o.transport : o.hotac;
    return {
      title: `${SECTION_LABELS[section]} (EGP)`, columns: ["NR", "Date", "Flt No.", "Explanation", "Amount (EGP)"],
      rows: list.map((l, i) => [i + 1, fmtD(l.line_date), l.flight_no, [l.station, l.service, l.details].filter(Boolean).join(", "), num(l.cost)]),
      footer: [["", "", "", "Total", sum.cost], ["", "", "", `Administration Charges ${c.terms.adminPct}%`, sum.admin], ["", "", "", "Grand Total", sum.amount]],
    };
  };
  const others = lines.filter(l => l.section === "other");
  const otherAnnex: DocTable | null = others.length ? {
    title: "Other services (EGP)", columns: ["NR", "Date", "Service", "Details / supplier invoice No.", "Cost", "Surcharge %", "Surcharge", "Amount"],
    rows: others.map((l, i) => { const s = round2(num(l.cost) * num(l.surcharge_pct) / 100); return [i + 1, fmtD(l.line_date), l.service, [l.station, l.details].filter(Boolean).join(", "), num(l.cost), `${num(l.surcharge_pct)}%`, s, round2(num(l.cost) + s)]; }),
    footer: [["", "", "", "Total", o.other.cost, "", o.other.admin, o.other.amount]],
  } : null;
  const rows: Cell[][] = ([["Crew transportation", o.transport], ["HOTAC", o.hotac], ["Other services", o.other]] as const)
    .filter(([, v]) => v.amount > 0).map(([label, v]) => [label, v.cost, v.admin, v.amount]);
  return {
    kind: "overheads", title: "INVOICE", subtitle: "Overheads", billTo: [c.airline, ...c.terms.billTo],
    meta: [...baseMeta(c), ["Handling Invoice No.", c.handlingInvoiceNo], dueMeta(c)],
    summary: { columns: ["Details", "Supplier cost (EGP)", `Administration ${c.terms.adminPct}% (EGP)`, "Amount (EGP)"], rows },
    totalLabel: "TOTAL EGP", total: o.total,
    terms: [...payTerms(c), `Services at supplier cost + ${c.terms.adminPct}% administration charge, with the Carrier's approval. Original supplier invoices attached.`, "Charges levied by the Carrier's bank are for the Carrier's account."],
    annexes: [pageAnnex("transport"), pageAnnex("hotac"), otherAnnex].filter(Boolean) as DocTable[],
  };
}

export function buildEbtDoc(c: DocContext, lines: BillingLine[]): BillingDoc {
  const e = ebtSummary(lines, c.terms.ebtCommissionPct);
  return {
    kind: "ebt", title: "INVOICE", subtitle: "Excess Baggage (EBT)", billTo: [c.airline, ...c.terms.billTo],
    meta: [...baseMeta(c), ["Handling Invoice No.", c.handlingInvoiceNo], dueMeta(c)],
    summary: { columns: ["Details", "Cash collections (EGP)", "POS collections (EGP)", "Amount (EGP)"], rows: e.stations.map(s => [`${c.stationName(s.station)} (${s.station})`, s.cash, s.pos, s.commission]) },
    totalLabel: "TOTAL EGP", total: e.total,
    terms: [...payTerms(c), `${c.terms.ebtCommissionPct}% commission on all EBT collections, cash and POS. Breakdown of cash and POS collections attached.`, "EBT collections are remitted to the Carrier within 3 calendar days and are never set off against this invoice."],
    annexes: [{
      title: "Excess baggage (EBT) commission", columns: ["NR", "Date", "Station", "Explanation", "Cash (EGP)", "POS (EGP)", "Total (EGP)", `Commission ${c.terms.ebtCommissionPct}%`],
      rows: e.rows.map((r, i) => [i + 1, fmtD(r.line_date), stationToIata(r.station), r.details || r.service, num(r.cash), num(r.pos), r.total, r.commission]),
      footer: [["", "", "", "Total", sumCol(e.rows.map(r => [num(r.cash)]), 0), sumCol(e.rows.map(r => [num(r.pos)]), 0), sumCol(e.rows.map(r => [r.total]), 0), e.total]],
    }],
  };
}

export function buildCreditDoc(c: DocContext, flights: BillingFlight[], averageIncrease: Record<string, number>): BillingDoc {
  const lines = creditNoteLines(c.terms, summariseStations(c.terms, flights, c.egpRate), averageIncrease, c.month, c.egpRate).filter(l => l.totalUsd > 0);
  const total = round2(lines.reduce((s, l) => s + l.creditEgp, 0));
  const name = (s: string) => `${c.stationName(s)} (${s})`;
  return {
    kind: "credit", title: "CREDIT NOTE", subtitle: "Discounts", billTo: [c.airline, ...c.terms.billTo],
    meta: [...baseMeta(c), ["Handling Invoice No.", c.handlingInvoiceNo], rateMeta(c)],
    summary: { columns: ["Details", "Increased-flight discount (USD)", "Incentive discount (USD)", "Amount (EGP)"], rows: lines.map(l => [name(l.station), l.increasedDiscount, l.incentive, l.creditEgp]) },
    totalLabel: "TOTAL CREDIT EGP", total,
    terms: [
      `This credit note is deducted from the payment of handling invoice No. ${c.handlingInvoiceNo}.`,
      "Increased-flight discount: on the flights marked as increased, at the rate for the station's average monthly increase.",
      `Incentive discount: ${c.terms.incentive.pct}% of the basic handling after the increased-flight discount, ${fmtD(c.terms.incentive.from)} to ${fmtD(c.terms.incentive.to)}.`,
      "USD amounts are converted at the CBE selling rate of the handling invoice. Details per station attached.",
    ],
    annexes: [{
      title: "Credit note details", columns: ["Station", "Flights", "Increased flights", "Basic handling (USD)", "Discount %", "Increased-flight discount (USD)", "Basic after discount (USD)", "Incentive discount (USD)", "Total credit (USD)", "Credit (EGP)"],
      rows: lines.map(l => [name(l.station), l.flights, l.increasedFlights || null, l.basic, l.discountPct ? `${l.discountPct}%` : "", l.increasedDiscount, l.basicAfter, l.incentive, l.totalUsd, l.creditEgp]),
      footer: [["Total", sumCol(lines.map(l => [l.flights]), 0), sumCol(lines.map(l => [l.increasedFlights]), 0), sumCol(lines.map(l => [l.basic]), 0), "", sumCol(lines.map(l => [l.increasedDiscount]), 0), sumCol(lines.map(l => [l.basicAfter]), 0), sumCol(lines.map(l => [l.incentive]), 0), sumCol(lines.map(l => [l.totalUsd]), 0), total]],
    }],
  };
}
