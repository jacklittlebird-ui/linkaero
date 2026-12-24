// Vendor handling cost: prices live in vendor_handling_rates; the charging rules of each price list live here.
import {
  HANDLING_PROVIDERS, sectionsForTemplate, itemKey, stationToIata,
  type HandlingWorkOrder, type HandlingProviderId, type HandlingCostSnapshot, type WorkOrderLine,
} from "./handlingWorkOrders";

export interface VendorRate {
  id: string;
  contract_id: string;
  kind: "basic" | "mtow" | "equipment" | "airport";
  item_code: string;
  item: string;
  station_group: string;
  scope: string;
  mtow_from: number | null;
  mtow_to: number | null;
  unit: string;
  rate: number;
  rate_night: number | null;
  rate_half_hour: number | null;
  tax_percent: number;
  match_keys: string[];
  notes: string;
  sort_order: number;
}

export interface FlightCostContext {
  station: string;
  aircraftType: string;
  mtow: string;
  handlingType: string;
  arrivalDate: string;
  arrivalTime: string;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Tariff family of an aircraft type, as the price lists name it (A20N -> A320, B738 -> B737-800). */
export function canonicalAircraft(type: string | null | undefined): string | null {
  const s = (type || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!s) return null;
  const rules: [RegExp, string][] = [
    [/A318/, "A318"], [/A319|A19N/, "A319"], [/A320|A20N/, "A320"], [/A321|A21N/, "A321"], [/A22\d|BCS\d/, "A220"],
    [/A306|A3006/, "A300-600"], [/A30\d|A300/, "A300"], [/A310/, "A310"], [/A33\d/, "A330"], [/A34\d/, "A340"],
    [/A35\w/, "A350"], [/A38\d/, "A380"],
    [/B738|B38M|737800|7378\d\d/, "B737-800"], [/B739|B39M|737900|7379\d\d/, "B737-900"], [/B73\w|737/, "B737"],
    [/B72\d|727/, "B727"], [/B70\d|707/, "B707"], [/B75\d|757/, "B757"], [/B76\d|767/, "B767"], [/B77\w|777/, "B777"], [/B78\w|787/, "B787"], [/B74\w|747/, "B747"],
    [/E170|EMB170/, "E170"], [/E175|E75\w|EMB175/, "E175"], [/E190|EMB190/, "E190"], [/E195|EMB195/, "E195"],
    [/AT7\d|ATR72/, "ATR72"], [/BAC111|BA11/, "BAC111"],
    [/MD11/, "MD11"], [/MD81/, "MD81"], [/MD82/, "MD82"], [/MD83/, "MD83"], [/MD87/, "MD87"], [/MD90/, "MD90"], [/MD80/, "MD80"],
    [/DC10/, "DC10"], [/DC8/, "DC8"], [/DC9/, "DC9"],
    [/IL18/, "IL18"], [/IL7\d/, "IL76"], [/IL62/, "IL62"], [/IL86/, "IL86"],
    [/TU134|T134/, "TU134"], [/TU154|T154/, "TU154"], [/TU204|T204/, "TU204"], [/YAK42|YK42/, "YAK42"],
    [/L101/, "L1011"], [/C130/, "C130"], [/CL44/, "CL44"],
  ];
  for (const [re, name] of rules) if (re.test(s)) return name;
  return null;
}

/** MTOW in kg; the report stores tons (e.g. "77 TON"), price lists use kg. */
export function mtowKg(mtow: string | number | null | undefined): number | null {
  const m = String(mtow ?? "").replace(/,/g, "").match(/\d+(\.\d+)?/);
  if (!m) return null;
  const n = parseFloat(m[0]);
  if (!n) return null;
  return n < 1000 ? n * 1000 : n;
}

function toIso(date: string): string {
  const m = (date || "").match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : (date || "").slice(0, 10);
}

const toMin = (t: string | undefined): number | null => {
  const m = (t || "").match(/^(\d{1,2}):(\d{2})$/);
  return m ? +m[1] * 60 + +m[2] : null;
};

/** IATA summer season: last Sunday of March up to the last Saturday of October. */
function isSummerSeason(iso: string): boolean {
  const d = new Date(iso + "T12:00:00Z");
  if (isNaN(d.getTime())) return true;
  const lastSunday = (month: number) => {
    const x = new Date(Date.UTC(d.getUTCFullYear(), month + 1, 0, 12));
    x.setUTCDate(x.getUTCDate() - x.getUTCDay());
    return x;
  };
  return d >= lastSunday(2) && d < lastSunday(9);
}

/** EMAAS night basis: 19:00-07:00 in summer, 18:00-06:00 in winter. */
export function emaasIsNight(date: string, time: string): boolean {
  const t = toMin(time);
  if (t == null) return false;
  const summer = isSummerSeason(toIso(date));
  const start = (summer ? 19 : 18) * 60;
  const end = (summer ? 7 : 6) * 60;
  return t >= start || t < end;
}

export interface BasicClassOption { code: string; label: string; kind: "basic" | "mtow" }

export function basicClassOptions(rates: VendorRate[]): BasicClassOption[] {
  const seen = new Set<string>();
  const out: BasicClassOption[] = [];
  for (const r of [...rates].sort((a, b) => a.sort_order - b.sort_order)) {
    if ((r.kind !== "basic" && r.kind !== "mtow") || r.scope === "Cargo" || seen.has(r.item_code)) continue;
    seen.add(r.item_code);
    out.push({ code: r.item_code, label: r.item, kind: r.kind });
  }
  return out;
}

/** Tariff class for the flight: by aircraft type first, then by MTOW band. */
export function autoBasicClass(rates: VendorRate[], ctx: Pick<FlightCostContext, "aircraftType" | "mtow">): string {
  const fam = canonicalAircraft(ctx.aircraftType);
  if (fam) {
    const hit = rates.find(r => r.kind === "basic" && r.match_keys.includes(fam));
    if (hit) return hit.item_code;
  }
  const kg = mtowKg(ctx.mtow);
  if (kg != null) {
    const band = rates.find(r => r.kind === "mtow" && kg >= (r.mtow_from ?? 0) && (r.mtow_to == null || kg <= r.mtow_to));
    if (band) return band.item_code;
  }
  return "";
}

export function lineRateOptions(rates: VendorRate[], section: string, code: string): VendorRate[] {
  if (!code) return [];
  const k = `${section}:${code}`;
  return rates.filter(r => r.kind === "equipment" && r.match_keys.includes(k)).sort((a, b) => a.sort_order - b.sort_order);
}

/** Egypt Air includes the standard per-unit / per-hour services in the basic charge; everything else is charged. */
export function defaultLineCharge(provider: HandlingProviderId | "", section: string, wo: HandlingWorkOrder): boolean {
  if (provider !== "egyptair") return true;
  if (wo.header.handling_type === "Ground Services") return true;
  return section !== "unit" && section !== "hour";
}

function hoursUsed(line: WorkOrderLine): number | null {
  const a = toMin(line.from); const b = toMin(line.to);
  if (a == null || b == null) return null;
  let d = b - a;
  if (d < 0) d += 1440;
  return d;
}

/** Amount of one line before quantity. Per hour: EMAAS rounds up to full hours (min 1); Egypt Air to half hours. */
export function unitAmount(rate: VendorRate, line: WorkOrderLine, night: boolean): { amount: number; hours: number | null } {
  const price = night && rate.rate_night != null ? Number(rate.rate_night) : Number(rate.rate);
  const tax = 1 + Number(rate.tax_percent || 0) / 100;
  if (rate.unit !== "hour") return { amount: price * tax, hours: null };
  const min = hoursUsed(line);
  if (rate.rate_half_hour == null) {
    const hours = min == null ? 1 : Math.max(1, Math.ceil(min / 60));
    return { amount: price * hours * tax, hours };
  }
  const halves = min == null ? 2 : Math.max(1, Math.ceil(min / 30));
  const amount = Math.floor(halves / 2) * price + (halves % 2 ? Number(rate.rate_half_hour) : 0);
  return { amount: amount * tax, hours: halves / 2 };
}

const lineQty = (l: WorkOrderLine | undefined): number => {
  if (!l) return 0;
  const q = parseFloat(l.qty || "");
  if (q > 0) return q;
  return !l.qty && l.from && l.to ? 1 : 0;
};

function egyptAirBasic(wo: HandlingWorkOrder, rates: VendorRate[], ctx: FlightCostContext, classCode: string) {
  const ht = wo.header.handling_type || (ctx.handlingType === "Ramp Only" ? "Ramp Handling" : "Full Handling");
  if (ht === "Ground Services") return { basic: 0, note: "Ground services only: no basic handling charge" };
  const iata = stationToIata(ctx.station);
  const group = iata === "CAI" || iata === "LXR" ? "CAI_LXR" : "DOMESTIC";
  const find = (scope: string) => rates.find(r => r.item_code === classCode && (r.kind === "basic" || r.kind === "mtow")
    && (r.scope === "Flat" || (r.scope === scope && r.station_group === group)));
  const sit = wo.header.flight_situation
    || (ctx.handlingType === "Transit" ? "Transit" : (/^Technical/i.test(ctx.handlingType) || /^Fuel/i.test(ctx.handlingType)) ? "Technical"
      : /^Ferry/.test(ctx.handlingType) ? "Ferry (In / Out)" : ctx.handlingType === "Night Stop" ? "Night Stop" : "Turnaround");
  if (ht === "Cargo Handling") {
    const kgs = parseFloat(wo.header.cargo_total_kgs || "") || (parseFloat(wo.header.cargo_off_kgs || "") || 0) + (parseFloat(wo.header.cargo_load_kgs || "") || 0);
    const tons = Math.ceil(kgs / 500) / 2;
    const perTon = Number(rates.find(r => r.scope === "Cargo")?.rate ?? 0);
    const full = find("Full");
    const minimum = full && full.scope !== "Flat" ? Number(full.rate) * 0.8 : 0;
    const amount = Math.max(tons * perTon, minimum);
    return { basic: round2(amount), note: `Freighter: ${tons} ton x ${perTon}${amount === minimum && minimum > 0 ? " (minimum: transit rate)" : ""}` };
  }
  const scope = ht === "Ramp Handling" ? "Ramp" : "Full";
  const row = find(scope);
  if (!row) return { basic: 0, note: classCode ? "No price for this aircraft class" : "Choose the aircraft class" };
  if (row.scope === "Flat") return { basic: Number(row.rate), note: "Flat charge up to 20 tons" };
  const factor = sit === "Transit" ? 0.8 : sit === "Technical" ? 0.4 : sit.startsWith("Ferry") ? 0.7 : 1;
  const why = sit === "Transit" ? "transit 80%" : sit === "Technical" ? "technical landing 50% of transit" : sit.startsWith("Ferry") ? "ferry 30% discount" : sit.toLowerCase();
  return { basic: round2(Number(row.rate) * factor), note: `${scope} handling, ${group === "CAI_LXR" ? "CAI / LXR" : "domestic airports"}, ${why}` };
}

function emaasBasic(wo: HandlingWorkOrder, rates: VendorRate[], ctx: FlightCostContext, classCode: string, night: boolean) {
  const transit = wo.header.handling ? wo.header.handling.startsWith("Transit") : ctx.handlingType === "Transit";
  const scope = transit ? "Transit" : "Turnaround";
  const row = rates.find(r => r.kind === "basic" && r.item_code === classCode && r.scope === scope);
  if (!row) return { basic: 0, note: classCode ? "No price for this aircraft class" : "Choose the aircraft class (other types are priced on request)" };
  return { basic: Number(night && row.rate_night != null ? row.rate_night : row.rate), note: `${scope}, ${night ? "night" : "day"} rate` };
}

/** EAS: transit and turnaround / night-stop prices are both printed, per station group; small aircraft may use a flat ramp-only price. */
function easBasic(wo: HandlingWorkOrder, rates: VendorRate[], ctx: FlightCostContext, classCode: string) {
  const transit = wo.header.handling ? wo.header.handling.startsWith("Transit") : ctx.handlingType === "Transit";
  const scope = transit ? "Transit" : "Turnaround";
  const iata = stationToIata(ctx.station);
  const group = iata === "CAI" || iata === "LXR" ? "CAI_LXR" : "DOMESTIC";
  const row = rates.find(r => (r.kind === "basic" || r.kind === "mtow") && r.item_code === classCode
    && (r.scope === "Flat" || (r.scope === scope && r.station_group === group)));
  if (!row) return { basic: 0, note: classCode ? "No price for this aircraft class" : "Choose the aircraft class" };
  if (row.scope === "Flat") return { basic: Number(row.rate), note: "Flat ramp handling charge (non-scheduled flights)" };
  return { basic: Number(row.rate), note: `${scope === "Transit" ? "Transit" : "Turnaround / night-stop"}, ${group === "CAI_LXR" ? "CAI / LXR" : "HRG / SSH / HBE / ALY"}` };
}

export interface HandlingCostResult extends HandlingCostSnapshot {
  amounts: Record<string, number | null>; // line key -> amount; null when the line has no price
}

export function computeHandlingCost(wo: HandlingWorkOrder, rates: VendorRate[], ctx: FlightCostContext): HandlingCostResult {
  const provider = wo.provider;
  const priced = !!provider && rates.some(r => r.kind !== "airport");
  const night = provider === "emaas" && (wo.header.rate_basis ? wo.header.rate_basis === "Night" : emaasIsNight(ctx.arrivalDate, ctx.arrivalTime));
  const empty: HandlingCostResult = { priced, currency: "USD", basis: night ? "Night" : "Day", tariff_class: "", basic: 0, basic_note: "", extras: 0, total: 0, lines: [], amounts: {} };
  if (!provider || !priced) return empty;

  const classCode = wo.header.tariff_class || autoBasicClass(rates, ctx);
  const b = provider === "egyptair" ? egyptAirBasic(wo, rates, ctx, classCode)
    : provider === "emaas" ? emaasBasic(wo, rates, ctx, classCode, night)
    : easBasic(wo, rates, ctx, classCode);

  const lines: HandlingCostSnapshot["lines"] = [];
  const amounts: Record<string, number | null> = {};
  for (const sec of sectionsForTemplate(HANDLING_PROVIDERS[provider].template)) {
    for (const item of sec.items) {
      const key = `${sec.key}:${itemKey(item)}`;
      const line = wo.lines[key];
      const qty = lineQty(line);
      if (!qty) continue;
      const options = lineRateOptions(rates, sec.key, item.code || itemKey(item));
      const rate = options.find(o => o.item_code === line.variant) || options[0];
      if (!rate) { amounts[key] = null; continue; }
      const charged = line.charge ?? defaultLineCharge(provider, sec.key, wo);
      if (!charged) { amounts[key] = 0; continue; }
      const u = unitAmount(rate, line, night);
      const amount = round2(u.amount * qty);
      amounts[key] = amount;
      lines.push({ key, name: rate.item, qty, hours: u.hours, amount });
    }
  }
  wo.others.forEach((o, i) => {
    const qty = lineQty(o);
    const price = parseFloat(o.rate || "");
    if (!qty || !(price > 0)) return;
    const perHour = sectionsForTemplate(HANDLING_PROVIDERS[provider].template).find(s => s.key === o.section)?.perHour;
    const min = perHour ? hoursUsed(o) : null;
    const hours = perHour ? (min == null ? 1 : Math.max(1, Math.ceil(min / 60))) : null;
    const amount = round2(price * qty * (hours ?? 1));
    amounts[`other:${i}`] = amount;
    lines.push({ key: `other:${i}`, name: o.name || "Other service", qty, hours, amount });
  });

  const extras = round2(lines.reduce((s, l) => s + l.amount, 0));
  return {
    priced, currency: "USD", basis: night ? "Night" : "Day", tariff_class: classCode,
    basic: b.basic, basic_note: b.note, extras, total: round2(b.basic + extras), lines, amounts,
  };
}

export const costSnapshot = (c: HandlingCostResult): HandlingCostSnapshot => {
  const { amounts: _a, ...snap } = c;
  return snap;
};

/** Seasonal airport fees (per ton, by weight band, with minimum charges) valid on the flight date. */
export interface SeasonalAirportCharge {
  landing_day: number; landing_night: number; parking_day: number; parking_night: number; housing: number;
  parking_min: number; housing_min: number;
}

export function seasonalAirportCharge(
  rates: VendorRate[], period: { start_date: string | null; end_date: string | null } | null | undefined, ton: number, date: string,
): SeasonalAirportCharge | null {
  const iso = toIso(date);
  if (!period || !iso || !ton) return null;
  if ((period.start_date && iso < period.start_date) || (period.end_date && iso > period.end_date)) return null;
  const kg = ton * 1000;
  const band = (code: string) => rates.find(r => r.kind === "airport" && r.item_code === code && kg >= (r.mtow_from ?? 0) && (r.mtow_to == null || kg <= r.mtow_to));
  const min = (code: string) => rates.find(r => r.kind === "airport" && r.item_code === code);
  const land = band("LANDING"); const park = band("PARKING"); const house = band("HOUSING");
  if (!land || !park) return null;
  const lm = min("LANDING_MIN");
  const night = (r: VendorRate) => Number(r.rate_night ?? r.rate);
  return {
    landing_day: round2(Math.max(ton * Number(land.rate), Number(lm?.rate ?? 0))),
    landing_night: round2(Math.max(ton * night(land), Number(lm?.rate_night ?? lm?.rate ?? 0))),
    parking_day: round2(ton * Number(park.rate)),
    parking_night: round2(ton * night(park)),
    housing: house ? round2(ton * Number(house.rate)) : 0,
    parking_min: Number(min("PARKING_MIN")?.rate ?? 0),
    housing_min: Number(min("HOUSING_MIN")?.rate ?? 0),
  };
}
