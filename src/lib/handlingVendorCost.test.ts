import { describe, it, expect } from "vitest";
import {
  canonicalAircraft, mtowKg, emaasIsNight, autoBasicClass, computeHandlingCost, unitAmount, seasonalAirportCharge,
  type VendorRate, type FlightCostContext,
} from "./handlingVendorCost";
import { emptyWorkOrder } from "./handlingWorkOrders";

let n = 0;
const r = (p: Partial<VendorRate>): VendorRate => ({
  id: String(++n), contract_id: "c", kind: "equipment", item_code: "", item: "", station_group: "ALL", scope: "", mtow_from: null, mtow_to: null,
  unit: "service", rate: 0, rate_night: null, rate_half_hour: null, tax_percent: 0, match_keys: [], notes: "", sort_order: n, ...p,
});
const ctx = (p: Partial<FlightCostContext> = {}): FlightCostContext => ({ station: "Cairo", aircraftType: "A320", mtow: "77 TON", handlingType: "Turn Around", arrivalDate: "2026-12-10", arrivalTime: "10:00", ...p });

// Egypt Air scale of charges, 01/07/2022
const EA: VendorRate[] = [
  r({ kind: "basic", item_code: "AC08", item: "A320", station_group: "CAI_LXR", scope: "Full", unit: "flight", rate: 1350, match_keys: ["A320", "B737-800"] }),
  r({ kind: "basic", item_code: "AC08", item: "A320", station_group: "CAI_LXR", scope: "Ramp", unit: "flight", rate: 1148, match_keys: ["A320", "B737-800"] }),
  r({ kind: "basic", item_code: "AC08", item: "A320", station_group: "DOMESTIC", scope: "Full", unit: "flight", rate: 2025, match_keys: ["A320", "B737-800"] }),
  r({ kind: "mtow", item_code: "MT00", item: "up to 20t", scope: "Flat", mtow_from: 0, mtow_to: 20000, unit: "flight", rate: 185 }),
  r({ kind: "mtow", item_code: "MT02", item: "30-40t", station_group: "CAI_LXR", scope: "Full", mtow_from: 30001, mtow_to: 40000, unit: "flight", rate: 870 }),
  r({ kind: "basic", item_code: "CARGO", item: "Cargo", scope: "Cargo", unit: "ton", rate: 130 }),
  r({ item_code: "GPU_90", item: "GPU 90", unit: "hour", rate: 130, rate_half_hour: 65, match_keys: ["hour_request:E1"] }),
  r({ item_code: "GPU_140", item: "GPU 140", unit: "hour", rate: 150, rate_half_hour: 75, match_keys: ["hour_request:E1"] }),
  r({ item_code: "PICKUP", item: "Pick up car", unit: "hour", rate: 45, rate_half_hour: 25, match_keys: ["hour_request:E3"] }),
  r({ item_code: "PUSH_N", item: "Push back", rate: 115, tax_percent: 25, match_keys: ["unit_request:R8"] }),
  r({ item_code: "CHOCKS", item: "Chocks", rate: 40, match_keys: ["unit:U1"] }),
];
// EMAAS Appendix A1 / B
const EM: VendorRate[] = [
  r({ kind: "basic", item_code: "AC05", item: "A320", scope: "Turnaround", unit: "flight", rate: 2203, rate_night: 2754, match_keys: ["A320"] }),
  r({ kind: "basic", item_code: "AC05", item: "A320", scope: "Transit", unit: "flight", rate: 1763, rate_night: 2204, match_keys: ["A320"] }),
  r({ item_code: "B10", item: "PASSENGER STEPS", unit: "hour", rate: 185, rate_night: 231, match_keys: ["hour:206"] }),
  r({ item_code: "B21", item: "TOILET SERVICE", rate: 155, rate_night: 194, match_keys: ["unit:103"] }),
];

describe("aircraft and weight matching", () => {
  it("maps operational codes to price-list families", () => {
    expect(canonicalAircraft("A20N")).toBe("A320");
    expect(canonicalAircraft("B738")).toBe("B737-800");
    expect(canonicalAircraft("Boeing 737-500")).toBe("B737");
    expect(canonicalAircraft("B77W")).toBe("B777");
  });
  it("reads report MTOW in tons as kg", () => {
    expect(mtowKg("77 TON")).toBe(77000);
    expect(mtowKg("35,000")).toBe(35000);
  });
  it("falls back to the MTOW band when the type is not listed", () => {
    expect(autoBasicClass(EA, { aircraftType: "CRJ9", mtow: "38 TON" })).toBe("MT02");
    expect(autoBasicClass(EA, { aircraftType: "B738", mtow: "" })).toBe("AC08");
  });
});

describe("EMAAS night basis", () => {
  it("winter: 18:00 to 06:00", () => {
    expect(emaasIsNight("2026-12-10", "18:00")).toBe(true);
    expect(emaasIsNight("2026-12-10", "06:00")).toBe(false);
    expect(emaasIsNight("2026-12-10", "17:59")).toBe(false);
  });
  it("summer: 19:00 to 07:00", () => {
    expect(emaasIsNight("2026-07-10", "18:30")).toBe(false);
    expect(emaasIsNight("2026-07-10", "06:30")).toBe(true);
  });
});

describe("Egypt Air basic handling", () => {
  const wo = (header: Record<string, string> = {}) => ({ ...emptyWorkOrder(), provider: "egyptair" as const, header });
  it("turnaround full handling at Cairo", () => {
    expect(computeHandlingCost(wo(), EA, ctx()).basic).toBe(1350);
  });
  it("domestic airports use the domestic column", () => {
    expect(computeHandlingCost(wo(), EA, ctx({ station: "Hurghada" })).basic).toBe(2025);
  });
  it("ramp handling", () => {
    expect(computeHandlingCost(wo({ handling_type: "Ramp Handling" }), EA, ctx()).basic).toBe(1148);
    expect(computeHandlingCost(wo(), EA, ctx({ handlingType: "Ramp Only" })).basic).toBe(1148);
  });
  it("transit is 80% of turnaround", () => {
    expect(computeHandlingCost(wo({ flight_situation: "Transit" }), EA, ctx()).basic).toBe(1080);
  });
  it("technical landing is 50% of the transit charge", () => {
    expect(computeHandlingCost(wo({ flight_situation: "Technical" }), EA, ctx()).basic).toBe(540);
    expect(computeHandlingCost(wo(), EA, ctx({ handlingType: "Technical Stop" })).basic).toBe(540);
  });
  it("ferry gets a 30% discount", () => {
    expect(computeHandlingCost(wo({ flight_situation: "Ferry (In / Out)" }), EA, ctx()).basic).toBe(945);
  });
  it("up to 20 tons is a flat USD 185", () => {
    expect(computeHandlingCost(wo({ flight_situation: "Transit" }), EA, ctx({ aircraftType: "C56X", mtow: "9 TON" })).basic).toBe(185);
  });
  it("freighter: USD 130 per ton rounded up to the next half ton, minimum the transit rate", () => {
    expect(computeHandlingCost(wo({ handling_type: "Cargo Handling", cargo_total_kgs: "12300" }), EA, ctx()).basic).toBe(1625); // 12.5 t
    expect(computeHandlingCost(wo({ handling_type: "Cargo Handling", cargo_total_kgs: "2000" }), EA, ctx()).basic).toBe(1080);
  });
});

describe("Egypt Air equipment", () => {
  const base = { ...emptyWorkOrder(), provider: "egyptair" as const };
  it("charges half hours at the half-hour price", () => {
    expect(unitAmount(EA[8], { from: "10:00", to: "11:20" }, false).amount).toBe(70); // 1h 45 + half 25
    expect(unitAmount(EA[6], { from: "10:00", to: "12:00" }, false).amount).toBe(260);
  });
  it("uses the chosen price line and adds airport tax", () => {
    const c = computeHandlingCost({ ...base, lines: {
      "hour_request:E1": { qty: "1", from: "10:00", to: "11:00", variant: "GPU_140" },
      "unit_request:R8": { qty: "1" },
    } }, EA, ctx());
    expect(c.amounts["hour_request:E1"]).toBe(150);
    expect(c.amounts["unit_request:R8"]).toBe(143.75);
    expect(c.total).toBe(1350 + 150 + 143.75);
  });
  it("services inside the basic charge are not charged unless marked", () => {
    expect(computeHandlingCost({ ...base, lines: { "unit:U1": { qty: "1" } } }, EA, ctx()).extras).toBe(0);
    expect(computeHandlingCost({ ...base, lines: { "unit:U1": { qty: "1", charge: true } } }, EA, ctx()).extras).toBe(40);
  });
});

describe("EMAAS", () => {
  const base = { ...emptyWorkOrder(), provider: "emaas" as const };
  it("basic charge by flight type and day / night", () => {
    expect(computeHandlingCost(base, EM, ctx({ station: "Marsa Alam" })).basic).toBe(2203);
    expect(computeHandlingCost(base, EM, ctx({ arrivalTime: "22:00" })).basic).toBe(2754);
    expect(computeHandlingCost({ ...base, header: { handling: "Transit (TR)", rate_basis: "Night" } }, EM, ctx()).basic).toBe(2204);
  });
  it("equipment per hour or fraction, minimum one hour, repeated rows priced too", () => {
    const c = computeHandlingCost({ ...base, lines: {
      "hour:206": { qty: "2", from: "10:00", to: "11:10" }, "hour:206-2": { qty: "1" }, "unit:103": { qty: "1" },
    } }, EM, ctx());
    expect(c.amounts["hour:206"]).toBe(740);
    expect(c.amounts["hour:206-2"]).toBe(185);
    expect(c.amounts["unit:103"]).toBe(155);
    expect(c.total).toBe(2203 + 740 + 185 + 155);
  });
  it("a provider without a price list is not priced", () => {
    expect(computeHandlingCost({ ...emptyWorkOrder(), provider: "eas" }, [], ctx()).priced).toBe(false);
  });
});

describe("Marsa Alam seasonal airport fees", () => {
  const AP: VendorRate[] = [
    r({ kind: "airport", item_code: "LANDING", mtow_from: 1, mtow_to: 25000, unit: "ton", rate: 1.82, rate_night: 2.28 }),
    r({ kind: "airport", item_code: "LANDING", mtow_from: 25001, mtow_to: 100000, unit: "ton", rate: 2.78, rate_night: 3.48 }),
    r({ kind: "airport", item_code: "LANDING_MIN", unit: "flight", rate: 33.06, rate_night: 39.68 }),
    r({ kind: "airport", item_code: "PARKING", mtow_from: 1, mtow_to: 25000, unit: "ton", rate: 0.35, rate_night: 0.44 }),
    r({ kind: "airport", item_code: "PARKING", mtow_from: 25001, mtow_to: 100000, unit: "ton", rate: 0.23, rate_night: 0.29 }),
    r({ kind: "airport", item_code: "PARKING_MIN", unit: "flight", rate: 19.84 }),
  ];
  const period = { start_date: "2026-11-04", end_date: "2027-03-31" };
  it("applies per-ton prices of the weight band inside the period", () => {
    const c = seasonalAirportCharge(AP, period, 77, "2026-12-10")!;
    expect(c.landing_day).toBe(214.06);
    expect(c.landing_night).toBe(267.96);
    expect(c.parking_day).toBe(17.71);
  });
  it("applies the minimum landing charge", () => {
    expect(seasonalAirportCharge(AP, period, 10, "2026-12-10")!.landing_day).toBe(33.06);
  });
  it("does not apply outside the period", () => {
    expect(seasonalAirportCharge(AP, period, 77, "2026-11-03")).toBeNull();
    expect(seasonalAirportCharge(AP, period, 77, "2027-04-01")).toBeNull();
  });
});

describe("EAS", () => {
  // EAS Appendix A-1 / A-2 / B
  const ES: VendorRate[] = [
    r({ kind: "basic", item_code: "AC08", item: "A320", station_group: "CAI_LXR", scope: "Turnaround", unit: "flight", rate: 1350, match_keys: ["A320"] }),
    r({ kind: "basic", item_code: "AC08", item: "A320", station_group: "CAI_LXR", scope: "Transit", unit: "flight", rate: 1080, match_keys: ["A320"] }),
    r({ kind: "basic", item_code: "AC08", item: "A320", station_group: "DOMESTIC", scope: "Turnaround", unit: "flight", rate: 2025, match_keys: ["A320"] }),
    r({ kind: "basic", item_code: "AC08", item: "A320", station_group: "DOMESTIC", scope: "Transit", unit: "flight", rate: 1620, match_keys: ["A320"] }),
    r({ item_code: "E35", item: "Passenger Steps", unit: "hour", rate: 170, rate_half_hour: 85, match_keys: ["hour:206", "hour:207"] }),
    r({ item_code: "E36", item: "Push-back normal", rate: 115, tax_percent: 25, match_keys: ["unit:109"] }),
    r({ item_code: "E31", item: "Mini Van", unit: "hour", rate: 45, rate_half_hour: 25, match_keys: ["hour:218", "hour:218D"] }),
  ];
  const base = { ...emptyWorkOrder(), provider: "eas" as const };
  it("basic charge by station group and flight type", () => {
    expect(computeHandlingCost(base, ES, ctx()).basic).toBe(1350);
    expect(computeHandlingCost({ ...base, header: { handling: "Transit (TR)" } }, ES, ctx()).basic).toBe(1080);
    expect(computeHandlingCost(base, ES, ctx({ station: "Hurghada" })).basic).toBe(2025);
    expect(computeHandlingCost(base, ES, ctx({ station: "Sharm El Sheikh", handlingType: "Transit" })).basic).toBe(1620);
  });
  it("equipment by half hours, push-back with 25% airport tax, and the departure mini van row", () => {
    const c = computeHandlingCost({ ...base, lines: {
      "hour:206": { qty: "1", from: "10:00", to: "11:20" }, "unit:109": { qty: "1" }, "hour:218D": { qty: "1", from: "10:00", to: "10:20" },
    } }, ES, ctx());
    expect(c.amounts["hour:206"]).toBe(255);
    expect(c.amounts["unit:109"]).toBe(143.75);
    expect(c.amounts["hour:218D"]).toBe(25);
  });
});
