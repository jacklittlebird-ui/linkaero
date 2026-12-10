// Handling work orders: provider rules and per-provider item catalogs (no costs yet).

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

export interface WorkOrderItem { code: string; name: string; perHour?: boolean }
export interface WorkOrderSection { key: string; title: string; perHour: boolean; items: WorkOrderItem[] }

const u = (code: string, name: string): WorkOrderItem => ({ code, name });

export const EGYPTAIR_SECTIONS: WorkOrderSection[] = [
  { key: "unit", title: "Services per Unit", perHour: false, items: [
    u("U1", "Chocks"), u("U2", "Marshalling"), u("U3", "Water Service"), u("U4", "Toilet Service"), u("U5", "Internal Cabin Cleaning"),
  ] },
  { key: "hour", title: "Services per Hour", perHour: true, items: [
    u("H1", "Passenger Steps"), u("H2", "Tractor"), u("H3", "Baggage Cart"), u("H4", "Belt Conveyor"),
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
  u("100", "Load Sheet"), u("101", "Air Starter - Normal Body"), u("102", "Air Starter - Wide Body"), u("103", "Toilet Service"),
  u("104", "Water Service"), u("105", "Chocks"), u("106", "Marshalling"), u("107", "Towing A/C - Normal Body"),
  u("108", "Towing A/C - Wide Body"), u("109", "Push Back - Normal Body"), u("110", "Push Back - Wide Body"),
  u("111", "Change of Head Rest up to 100 Pax"), u("112", "Change of Head Rest up to 200 Pax"), u("113", "Change of Head Rest over 200 Pax"),
  u("114", "Int. A/C Clean - up to 100 Pax"), u("115", "Int. A/C Clean - up to 200 Pax"), u("116", "Int. A/C Clean - over 200 Pax"),
  u("117", "Baggage ID - up to 100 Pax"), u("118", "Baggage ID - up to 200 Pax"), u("119", "Baggage ID - over 200 Pax"),
  u("120", "Passenger Transport per Trip"), u("121", "Crew/VIP/F. Class Transport"), u("123", "Start Up Communication with Head Set"),
  u("124", "Catering High-Lift"), u("126", "Cat. Change Belly / Cabin or V.V"), u("127", "Handicapped Vehicle"),
  u("128", "Prep./Del. ATC Flt Plan/Forecast/NOTAMs"), u("131", "Fire Brigade"), u("133", "Security Service"), u("135", "WCHR"),
  u("250", "Transp. from A/P to Hotel and V.V"),
];
const EAS_HOUR: WorkOrderItem[] = [
  u("201", "Loading Platform L. Deck"), u("202", "Loading Platform U. Deck"), u("203", "Air Conditioning Unit - Normal Body"),
  u("2031", "Air Conditioning Unit - Wide Body"), u("204", "Ground Power (N. Body)"), u("2041", "Ground Power (W. Body)"),
  u("205", "Conveyor Belt"), u("206", "Passenger Steps - Normal Body"), u("207", "Passenger Steps - Wide Body"),
  u("208", "Tractor (Arr.)"), u("2081", "Tractor (Dep.)"), u("209", "Forklift 3 Tons"), u("210", "Forklift 20 Tons"),
  u("211", "Pallet Dolly (Arr.)"), u("2111", "Pallet Dolly (Dep.)"), u("212", "Pallet Dolly 20 F (Arr.)"), u("2121", "Pallet Dolly 20 F (Dep.)"),
  u("213", "Container Dolly (Arr.)"), u("2131", "Container Dolly (Dep.)"), u("214", "Baggage Carts (Arr.)"), u("2141", "Baggage Carts (Dep.)"),
  u("215", "Employee"), u("216", "Skilled Worker"), u("217", "Semi Skilled Worker (Arr.)"), u("2171", "Semi Skilled Worker (Dep.)"),
  u("2172", "Semi Skilled Worker (Ramp)"), u("218", "Mini Van including Driver (Arr.)"), u("2181", "Mini Van including Driver (Dep.)"),
];
const EMAAS_UNIT: WorkOrderItem[] = [
  ...EAS_UNIT.filter(i => !["100", "131", "133", "135"].includes(i.code)),
  u("141", "Wheel Chair"), u("251", "ATC Flt Plan and Met Folder"),
];
const EMAAS_HOUR: WorkOrderItem[] = [
  u("201", "Loading Platform L. Deck"), u("202", "Loading Platform U. Deck"), u("203", "Air Conditioning Unit Normal Body"),
  u("2031", "Air Conditioning Unit Wide Body"), u("204", "Ground Power Unit"), u("205", "Conveyor Belt"), u("206", "Passenger Steps"),
  u("208", "Tractor"), u("209", "Forklift 3 Tons"), u("211", "Pallet Dolly"), u("213", "Container Dolly"), u("214", "Baggage Carts"),
  u("215", "Employee"), u("216", "Skilled Worker"), u("217", "Semi Skilled Worker"), u("218", "Mini Van including Driver"),
  u("253", "Maint. Steps"), u("254", "DCS & Departure Fees"),
];

export function sectionsForTemplate(t: WorkOrderTemplate): WorkOrderSection[] {
  if (t === "egyptair") return EGYPTAIR_SECTIONS;
  const emaas = t === "charge_note_emaas";
  return [
    { key: "unit", title: "Service Requested Per Unit", perHour: false, items: emaas ? EMAAS_UNIT : EAS_UNIT },
    { key: "hour", title: "Service Requested Per Hour", perHour: true, items: emaas ? EMAAS_HOUR : EAS_HOUR },
  ];
}

export interface WorkOrderLine { qty?: string; from?: string; to?: string }
export interface WorkOrderOtherLine extends WorkOrderLine { section: string; name: string }
export interface HandlingWorkOrder {
  provider: HandlingProviderId | "";
  header: Record<string, string>;
  lines: Record<string, WorkOrderLine>; // key: `${section}:${code}`
  others: WorkOrderOtherLine[];
}

export const emptyWorkOrder = (): HandlingWorkOrder => ({ provider: "", header: {}, lines: {}, others: [] });

export function parseWorkOrder(v: unknown): HandlingWorkOrder {
  if (!v || typeof v !== "object") return emptyWorkOrder();
  const o = v as Partial<HandlingWorkOrder>;
  return { provider: (o.provider as HandlingProviderId) || "", header: o.header || {}, lines: o.lines || {}, others: o.others || [] };
}
