// Handling work orders: provider rules and per-provider item catalogs. Prices: handlingVendorCost.ts.

export type HandlingProviderId = "egyptair" | "eas" | "emaas" | "zas";
export type WorkOrderTemplate = "egyptair" | "charge_note_eas" | "charge_note_emaas";

export interface HandlingProvider {
  id: HandlingProviderId;
  name: string;
  template: WorkOrderTemplate;
}

export const HANDLING_PROVIDERS: Record<HandlingProviderId, HandlingProvider> = {
  egyptair: { id: "egyptair", name: "Egypt Air Ground Services", template: "egyptair" },
  eas: { id: "eas", name: "EAS", template: "charge_note_eas" },
  emaas: { id: "emaas", name: "EMAAS", template: "charge_note_emaas" },
  // No ZAS form provided yet: uses the EAS charge-note layout.
  zas: { id: "zas", name: "ZAS", template: "charge_note_eas" },
};

/** IATA codes of military airports. Empty until the owner marks them. */
export const MILITARY_AIRPORTS: string[] = [];

const STATION_IATA: Record<string, string> = {
  Cairo: "CAI", Alexandria: "ALY", Hurghada: "HRG", "Sharm El Sheikh": "SSH",
  Luxor: "LXR", Aswan: "ASW", Asyut: "ATZ", "Marsa Alam": "RMF", Sohag: "HMB",
  Assiut: "ATZ", Sphinx: "SPX", "Borg El Arab": "ALY", "New Capital": "CCE", "El Alamein": "DBB",
};

export function stationToIata(station: string | null | undefined): string {
  const s = (station || "").trim();
  if (/^[A-Z]{3}$/.test(s)) return s;
  return STATION_IATA[s] || s.toUpperCase();
}

export function allowedHandlingProviders(opts: {
  station: string | null | undefined;
  isMilitaryFlight: boolean;
  militaryAirports?: string[];
}): HandlingProviderId[] {
  const iata = stationToIata(opts.station);
  if (iata === "RMF") return ["emaas"];
  const military = (opts.militaryAirports ?? MILITARY_AIRPORTS).includes(iata);
  if (military && opts.isMilitaryFlight) return ["zas"];
  return ["egyptair", "eas"];
}

export interface WorkOrderItem { code: string; name: string; key?: string }
export const itemKey = (i: WorkOrderItem) => i.key || i.code;
export interface WorkOrderSection { key: string; title: string; perHour: boolean; items: WorkOrderItem[] }

const u = (code: string, name: string): WorkOrderItem => ({ code, name });

export const EGYPTAIR_SECTIONS: WorkOrderSection[] = [
  { key: "unit", title: "Services per Unit", perHour: false, items: [
    u("U1", "Chocks"), u("U2", "Marshalling"), u("U3", "Water Service"), u("U4", "Toilet Service"), u("U5", "Internal Cabin Cleaning"),
  ] },
  { key: "hour", title: "Services per Hour", perHour: true, items: [
    u("H1", "Passenger Steps"), { code: "H1", key: "H1-2", name: "Passenger Steps" }, u("H2", "Tractor"), u("H3", "Baggage Cart"), u("H4", "Belt Conveyor"),
    u("H5", "Semi Skilled Worker (Labourers)"), u("H6", "Loading Platform"), u("H7", "Single Container Dolly"),
    u("H8", "Double Container Dolly"), u("H9", "Pallet Dolly 10 ft"), u("H10", "Pallet Dolly 20 ft"),
    u("H11", "Upper Deck Loading Platform"), u("H12", "Transporter"), u("H13", "Fork Lift up to 20 ton"),
  ] },
  { key: "unit_request", title: "Services per Unit (Request)", perHour: false, items: [
    u("R1", "Passenger Bus (Capacity 70 Pax)"), u("R2", "VIP Microbus (Capacity 10 Pax)"), u("R3", "Crew Microbus (Capacity 10 Person)"),
    u("R4", "Handicapped Vehicle"), u("R5", "Catering High Lift"), u("R6", "Catering Change (Belly to Cabin)"),
    u("R7", "Cargo Transportation"), u("R8", "Push Back (N/W)"), u("R9", "Towing Tractor (N/W)"), u("R10", "Dispatching"),
    u("R11", "Air Starter Unit (N/W)"), u("R12", "Security Service"), u("R13", "Baggage Identification"),
    u("R14", "Change Head Rests A/C"), u("R15", "Galley Cleaning"), u("R16", "Fold and Stow Blankets (N/W)"),
    u("R17", "Change Pillow Covers (N/W)"), u("R18", "Ballast Bags"), u("R19", "Fire Extinguisher"),
    u("R20", "Horse Kit"), u("R21", "Live Animal Kit"), u("R22", "Pallet (per day) (20F - 10F)"),
    u("R23", "Container (per day)"), u("R24", "Igloo (per day)"),
  ] },
  { key: "hour_request", title: "Services per Hour (Request & Excess)", perHour: true, items: [
    u("E1", "G.P.U (90/140) kva"), u("E2", "Air Condition Unit (N/W)"), u("E3", "Pick Up Car / Ramp Car"), u("E4", "Maintenance Steps"),
  ] },
];

const EAS_UNIT: WorkOrderItem[] = [
  u("100", "LOAD SHEET."), u("101", "AIR STARTER - NORMAL BODY-"), u("102", "AIR STARTER - WIDE BODY-"), u("103", "TOILET SERVICE"),
  u("104", "WATER SERVICE"), u("105", "CHOCKS"), u("106", "MARSHALLING"), u("107", "TOWING A/C - NORMAL BODY-"),
  u("108", "TOWING A/C - WIDE BODY-"), u("109", "PUSH BACK - NORMAL BODY-"), u("110", "PUSH BACK - WIDE BODY-"),
  u("111", "CHNGE OF HEAD REST UP To 100 PAX."), u("112", "CHNGE OF HEAD REST UP To 200 PAX."), u("113", "CHNGE OF HEAD REST OVER 200 PAX."),
  u("114", "INT. A/C CLEAN - UP To 100 PAX."), u("115", "INT. A/C CLEAN - UP To 200 PAX."), u("116", "INT. A/C CLEAN - OVER 200 PAX."),
  u("117", "BAGGAGE ID - UP TO 100 PAX."), u("118", "BAGGAGE ID - UP TO 200 PAX."), u("119", "BAGGAGE ID - OVER 200 PAX."),
  u("120", "PASSENGER TRANSPO PER TRIP"), u("121", "CREW/VIP/F. CLASS TRANSPO."), u("123", "START UP COMMUNICATION WITH HEAD SET"),
  u("124", "CATERING HIGH-LIFT"), u("126", "CAT. CHNGE BELLY / CABIN OR V.V"), u("127", "HANDICAPPED VEHICLE"),
  u("128", "PREP. /DEL. ATC FLT PLN./FORECAST/NOTAMS"), u("131", "FIRE BRIGADE"), u("133", "SECURITY SERVICE"), u("135", "WCHR."),
  u("250", "TRANSP. FROM A/P TO HTL AND V.V"),
];
const EAS_HOUR: WorkOrderItem[] = [
  u("201", "LOADING PLATFORM L. DECK"), u("202", "LOADING PLATFORM U. DECK"), u("203", "AIR CONDITIONING UNIT - NORMAL BODY"),
  u("2031", "AIR CONDITIONING UNIT - WIDE BODY"), u("204", "GROUND POWER (N. BODY)"), u("2041", "GROUND POWER (W. BODY)"),
  u("205", "CONVEYOR BELT"), u("206", "PASSENGER STEPS - NORMAL BODY"), u("2061", ""), u("207", "PASSENGER STEPS - WIDE BODY"), u("2071", ""),
  u("208", "TRACTOR (ARR.)"), u("2081", "TRACTOR (DEP.)"), u("209", "FORKLIFT 3 TONS"), u("210", "FORKLIFT 20 TONS"),
  u("211", "PALLET DOLLY (ARR.)"), u("2111", "PALLET DOLLY (DEP.)"), u("212", "PALLET DOLLY 20 F (ARR.)"), u("2121", "PALLET DOLLY 20 F (DEP.)"),
  u("213", "CONTAINER DOLLY (ARR.)"), u("2131", "CONTAINER DOLLY (DEP.)"), u("214", "BAGGAGE CARTS (ARR.)"), u("2141", "BAGGAGE CARTS (DEP.)"),
  u("215", "EMPLOYEE"), u("216", "SKILLED WORKER"), u("217", "SEMI SKILLED WORKER (ARR.)"), u("2171", "SEMI SKILLED WORKER (DEP.)"),
  u("2172", "SEMI SKILLED WORKER (RAMP.)"), u("218", "MINI VAN INCLUDING DRIVER (ARR.)"), { code: "", key: "218D", name: "MINI VAN INCLUDING DRIVER (DEP.)" },
];
// EMAAS charge note (RMF): rows exactly as printed; repeated rows get their own key.
const rep = (rows: [string, string][]): WorkOrderItem[] => {
  const seen: Record<string, number> = {};
  return rows.map(([code, name]) => {
    const n = (seen[code] = (seen[code] || 0) + 1);
    return n === 1 ? u(code, name) : { code, key: `${code}-${n}`, name };
  });
};
const EMAAS_UNIT: WorkOrderItem[] = rep([
  ["101", "AIR STARTER- NORMAL BODY-"], ["102", "AIR STARTER -WIDE BODY-"], ["103", "TOILET SERVICE"], ["104", "WATER SERVICE"],
  ["105", "CHOCKS"], ["106", "MARSHALLING"], ["107", "TOWING A/C -NORMAL BODY-"], ["108", "TOWING A/C - WIDE BODY-"],
  ["109", "PUSH BACK - NORMAL BODY-"], ["110", "PUSH BACK - WIDE BODY-"], ["111", "CHNGE OF HEAD REST UP 100 PAX."],
  ["112", "CHNGE OF HEAD REST UP 200 PAX."], ["113", "CHNGE OF HEAD REST OVER 200 PAX."], ["114", "INT. A/C CLEAN- UP 100 PAX."],
  ["115", "INT. A/C CLEAN- UP 200 PAX."], ["116", "INT. A/C CLEAN- OVER 200 PAX"], ["117", "BAGGAGE ID - UP TO 100 PAX -"],
  ["118", "BAGGAGE ID - UP TO 200 PAX -"], ["119", "BAGGAGE ID - OVER 200 PAX -"], ["120", "PASSENGER TRANSP O PER TRIP"],
  ["120", "PASSENGER TRANSP O PER TRIP"], ["120", "PASSENGER TRANSP O PER TRIP"],
  ["121", "CREW/VIP/F.CLASS TRANSP."], ["123", "START UP COMMUNICATION WITH HEAD SET"], ["124", "CATERING HIGH-LIFT"],
  ["126", "CAT. CHNGE BELLY / CABIN OR V.V"], ["127", "HANDICAPPED VEHICLE"], ["128", "PREP./DEL.ATC FLT PLN./FORECAST/NOTAMS"],
  ["141", "WHEEL CHAIR"], ["250", "TRANSP.FROM A/P TO HTL AND V.V"], ["251", "ATC FLT PLAN AND MET FOLDER"],
]);
const EMAAS_HOUR: WorkOrderItem[] = rep([
  ["201", "LOADING PLATFORM L. DECK"], ["202", "LOADING PLATFORM U. DECK"], ["203", "AIRCONDITIONING UNIT NORMAL BODY"],
  ["2031", "AIRCONDITIONING UNIT WIDE BODY"],
  ["204", "GROUND POWER UNIT"], ["204", "GROUND POWER UNIT"], ["204", "GROUND POWER UNIT"], ["204", "GROUND POWER UNIT"],
  ["205", "CONVEYOR BELT"], ["205", "CONVEYOR BELT"], ["205", "CONVEYOR BELT"],
  ["206", "PASSENGER STEPS"], ["206", "PASSENGER STEPS"], ["206", "PASSENGER STEPS"], ["206", "PASSENGER STEPS"],
  ["208", "TRACTOR"], ["208", "TRACTOR"], ["209", "FORKLIFT 3 TONS"], ["211", "PALLET DOLLY"], ["211", "PALLET DOLLY"],
  ["213", "CONTAINER DOLLY"], ["214", "BAGGAGE CARTS"], ["214", "BAGGAGE CARTS"], ["215", "EMPLOYEE"], ["216", "SKILLED WORKER"],
  ["217", "SEMI SKILLED WORKER"], ["217", "SEMI SKILLED WORKER"], ["218", "MINI VAN INCLUDING DRIVER"],
  ["253", "MAINT. STEPS"], ["254", "DCS & Departure fees"], ["254", "DCS & Departure fees"],
]);

export function sectionsForTemplate(t: WorkOrderTemplate): WorkOrderSection[] {
  if (t === "egyptair") return EGYPTAIR_SECTIONS;
  const emaas = t === "charge_note_emaas";
  return [
    { key: "unit", title: "Service Requested Per Unit", perHour: false, items: emaas ? EMAAS_UNIT : EAS_UNIT },
    { key: "hour", title: "Service Requested Per Hour", perHour: true, items: emaas ? EMAAS_HOUR : EAS_HOUR },
  ];
}

/** variant: chosen price line (item_code) when a service has several; charge: overrides the default "charged / included". */
export interface WorkOrderLine { qty?: string; from?: string; to?: string; variant?: string; charge?: boolean }
export interface WorkOrderOtherLine extends WorkOrderLine { section: string; name: string; rate?: string }
/** Provider cost as calculated from the vendor price list when the work order was last edited. */
export interface HandlingCostSnapshot {
  priced: boolean;
  currency: string;
  basis: "Day" | "Night";
  tariff_class: string;
  basic: number;
  basic_note: string;
  extras: number;
  total: number;
  lines: { key: string; name: string; qty: number; hours: number | null; amount: number }[];
}
export interface HandlingWorkOrder {
  provider: HandlingProviderId | "";
  header: Record<string, string>;
  lines: Record<string, WorkOrderLine>; // key: `${section}:${code}`
  others: WorkOrderOtherLine[];
  cost?: HandlingCostSnapshot;
}

export const emptyWorkOrder = (): HandlingWorkOrder => ({ provider: "", header: {}, lines: {}, others: [] });

export function parseWorkOrder(v: unknown): HandlingWorkOrder {
  if (!v || typeof v !== "object") return emptyWorkOrder();
  const o = v as Partial<HandlingWorkOrder>;
  return { provider: (o.provider as HandlingProviderId) || "", header: o.header || {}, lines: o.lines || {}, others: o.others || [], ...(o.cost ? { cost: o.cost } : {}) };
}
