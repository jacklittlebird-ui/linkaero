import { describe, it, expect } from "vitest";
import {
  billingForServiceTypeChange, CHECKIN_SYSTEMS, parseHandlingTerms, flightCharge, summariseStations, creditNoteLines, overheadsSummary, ebtSummary,
  buildHandlingDoc, parseBillingDoc, serializeBillingDoc, defaultFlightType, isContractOnlyAirline, clearAuthorityCharges, type BillingFlight, type BillingLine,
} from "./airlineHandlingBilling";

// Jazeera Airways contract terms, as in the invoice guide.
const terms = parseHandlingTerms({"currency": "USD", "billTo": ["P.O. Box 29288", "Safat 13153", "State of Kuwait"], "periods": [{"from": "2027-01-01", "to": "2027-12-31", "rates": {"CAI": {"turn": 49.8, "ferryFerry": 30, "liveFerry": 42, "ferryLive": 49.8}, "HRG": {"turn": 56.6, "ferryFerry": 30, "liveFerry": 42, "ferryLive": 56.6}, "LXR": {"turn": 49.8, "ferryFerry": 30, "liveFerry": 42, "ferryLive": 49.8}, "SSH": {"turn": 56.6, "ferryFerry": 30, "liveFerry": 42, "ferryLive": 56.6}, "HMB": {"turn": 54.7, "ferryFerry": 33, "liveFerry": 46, "ferryLive": 54.7}, "ATZ": {"turn": 54.7, "ferryFerry": 33, "liveFerry": 46, "ferryLive": 54.7}, "SPX": {"turn": 49.8, "ferryFerry": 30, "liveFerry": 42, "ferryLive": 49.8}, "ALY": {"turn": 54.7, "ferryFerry": 33, "liveFerry": 46, "ferryLive": 54.7}, "ASW": {"turn": 63.55, "ferryFerry": 33, "liveFerry": 46, "ferryLive": 63.55}, "CCE": {"turn": 56.6, "ferryFerry": 30, "liveFerry": 42, "ferryLive": 56.6}, "DBB": {"turn": 82.15, "ferryFerry": 43, "liveFerry": 60, "ferryLive": 82.15}}}, {"from": "2028-01-01", "to": "2028-12-31", "rates": {"CAI": {"turn": 51, "ferryFerry": 30, "liveFerry": 42, "ferryLive": 51}, "HRG": {"turn": 59, "ferryFerry": 30, "liveFerry": 42, "ferryLive": 59}, "LXR": {"turn": 51, "ferryFerry": 30, "liveFerry": 42, "ferryLive": 51}, "SSH": {"turn": 59, "ferryFerry": 30, "liveFerry": 42, "ferryLive": 59}, "HMB": {"turn": 57, "ferryFerry": 33, "liveFerry": 46, "ferryLive": 57}, "ATZ": {"turn": 57, "ferryFerry": 33, "liveFerry": 46, "ferryLive": 57}, "SPX": {"turn": 51, "ferryFerry": 30, "liveFerry": 42, "ferryLive": 51}, "ALY": {"turn": 57, "ferryFerry": 33, "liveFerry": 46, "ferryLive": 57}, "ASW": {"turn": 66, "ferryFerry": 33, "liveFerry": 46, "ferryLive": 66}, "CCE": {"turn": 59, "ferryFerry": 30, "liveFerry": 42, "ferryLive": 59}, "DBB": {"turn": 86, "ferryFerry": 43, "liveFerry": 60, "ferryLive": 86}}}], "dcs": {"perPaxOut": 0.4, "stations": ["HRG", "SSH"]}, "printingDocs": 2, "securitySealing": 1.65, "wheelchairFree": 2, "wheelchairRate": 3, "delayPct": [25, 50, 75, 100], "increasedBands": [{"from": 10, "to": 15, "pct": 5}, {"from": 16, "to": 30, "pct": 10}, {"from": 31, "to": 60, "pct": 15}], "incentive": {"pct": 4, "from": "2027-01-01", "to": "2027-12-31"}, "adminPct": 3.5, "ebtCommissionPct": 5, "paymentDays": 30})!;
const f = (p: Partial<BillingFlight> & { billing?: BillingFlight["billing"] }): BillingFlight =>
  ({ station: "CAI", date: "2027-01-05", paxIn: 0, paxOut: 0, billing: {}, ...p });
const line = (p: Partial<BillingLine>): BillingLine =>
  ({ section: "other", line_date: "2027-01-04", station: "", flight_no: "", service: "", details: "", cost: 0, surcharge_pct: 0, cash: 0, pos: 0, ...p });

describe("basic handling per flight", () => {
  it("changes a saved pricing override to the selected service type without losing extras", () => {
    const billing = billingForServiceTypeChange({ flight_type: "Diverted, returned", checkin_system: "IPORT", wheelchairs_in: 3 });
    expect(billing).toEqual({ checkin_system: "IPORT", wheelchairs_in: 3 });
    expect(flightCharge(terms, f({ handlingType: "Technical Stop", billing })).basic).toBe(30);
    expect(flightCharge(terms, f({ handlingType: "Ferry Out", billing })).basic).toBe(42);
  });
  it("charges the station turn rate for a turnaround", () => {
    expect(flightCharge(terms, f({})).basic).toBe(49.8);
    expect(flightCharge(terms, f({ station: "Sharm El Sheikh" })).basic).toBe(56.6);
  });
  it("uses the second-year rate in 2028", () => {
    expect(flightCharge(terms, f({ date: "2028-03-01" })).basic).toBe(51);
  });
  it("uses the rate column of the flight type", () => {
    expect(flightCharge(terms, f({ station: "HRG", billing: { flight_type: "Technical stop" } })).basic).toBe(30);
    expect(flightCharge(terms, f({ station: "HRG", billing: { flight_type: "Live in / ferry out" } })).basic).toBe(42);
  });
  it("applies the flight type percentage", () => {
    expect(flightCharge(terms, f({ station: "HRG", billing: { flight_type: "RTR, load change" } })).basic).toBe(28.3);
    expect(flightCharge(terms, f({ station: "HRG", billing: { flight_type: "RTR, no load change" } })).basic).toBe(0);
    expect(flightCharge(terms, f({ station: "HRG", billing: { flight_type: "Diverted, returned" } })).basic).toBe(84.9);
  });
  it("adds the late arrival surcharge by hours", () => {
    expect(flightCharge(terms, f({ billing: { delay_hours: 2 } })).basic).toBe(62.25);
    expect(flightCharge(terms, f({ station: "HRG", billing: { delay_hours: 4 } })).basic).toBe(84.9);
    expect(flightCharge(terms, f({ billing: { delay_hours: 7 } })).basic).toBe(87.15);
    expect(flightCharge(terms, f({ billing: { delay_hours: 9 } })).basic).toBe(99.6);
  });
  it("suggests the flight type from the report", () => {
    expect(defaultFlightType("Technical")).toBe("Technical stop");
    expect(defaultFlightType("Technical Stop")).toBe("Technical stop");
    expect(defaultFlightType("Fuel Only")).toBe("Technical stop");
    expect(defaultFlightType("Touch & Go")).toBe("Technical stop");
    expect(defaultFlightType("Ferry In")).toBe("Ferry in / live out");
    expect(defaultFlightType("Ferry Out")).toBe("Live in / ferry out");
    expect(defaultFlightType("Diversion")).toBe("Diverted, no return");
    expect(defaultFlightType("Arrival Handling")).toBe("Turnaround");
    expect(defaultFlightType("Full Handling")).toBe("Turnaround");
    expect(defaultFlightType("Turn Around")).toBe("Turnaround");
  });
});

describe("extra charges per flight", () => {
  it("charges DCS per departing passenger at HRG and SSH only", () => {
    expect(flightCharge(terms, f({ station: "HRG", paxOut: 93 })).dcs).toBe(37.2);
    expect(flightCharge(terms, f({ station: "CAI", paxOut: 93 })).dcs).toBe(0);
  });
  it("charges wheelchairs above two per flight", () => {
    expect(flightCharge(terms, f({ billing: { wheelchairs: 2 } })).wheelchairs).toBe(0);
    expect(flightCharge(terms, f({ billing: { wheelchairs: 5 } })).wheelchairs).toBe(9);
  });
  it("charges the check-in system only when IPORT is chosen, at 0.40 per passenger out", () => {
    expect(CHECKIN_SYSTEMS).toEqual(["IPORT", "GONOW", "LOCAL DCS"]);
    expect(flightCharge(terms, f({ station: "CAI", paxOut: 150, billing: { checkin_system: "IPORT" } })).dcs).toBe(60);
    for (const system of ["GONOW", "LOCAL DCS"])
      expect(flightCharge(terms, f({ station: "HRG", paxOut: 150, billing: { checkin_system: system } })).dcs).toBe(0);
  });
  it("adds the IPORT charge to the flight total", () => {
    const without = flightCharge(terms, f({ paxOut: 150, billing: { checkin_system: "GONOW" } })).total;
    expect(flightCharge(terms, f({ paxOut: 150, billing: { checkin_system: "IPORT" } })).total).toBe(without + 60);
  });
  it("charges Wheelchairs-In plus Wheelchairs-Out above two per flight", () => {
    expect(flightCharge(terms, f({ billing: { wheelchairs_in: 1, wheelchairs_out: 1 } })).wheelchairs).toBe(0);
    expect(flightCharge(terms, f({ billing: { wheelchairs_in: 3, wheelchairs_out: 2 } })).wheelchairs).toBe(9);
    expect(flightCharge(terms, f({ billing: { wheelchairs_out: 4 } })).wheelchairs).toBe(6);
  });
  it("always charges printing documents and security sealing", () => {
    const c = flightCharge(terms, f({}));
    expect(c.printing).toBe(2);
    expect(c.sealing).toBe(1.65);
  });
  it("clears civil aviation and passenger-fee figures for contract-only airlines", () => {
    expect(isContractOnlyAirline("Jazeera Airways")).toBe(true);
    expect(isContractOnlyAirline("Air France")).toBe(false);
    const report: Record<string, any> = { civilAviationFee: 500, landingCharge: 300, parkingCharge: 200, estimatedForeignBill: 2800, handlingFee: 90 };
    clearAuthorityCharges(report);
    expect(report).toMatchObject({ civilAviationFee: 0, landingCharge: 0, parkingCharge: 0, estimatedForeignBill: 0, handlingFee: 90 });
  });
  it("keeps security sealing apart from passenger handling", () => {
    const c = flightCharge(terms, f({ billing: { printing_docs: true, security_sealing: true } }));
    expect(c.paxHandling).toBe(51.8);
    expect(c.sealing).toBe(1.65);
    expect(c.total).toBe(53.45);
  });
});

describe("monthly documents", () => {
  const flights = [
    f({ station: "HRG", paxOut: 93 }),
    f({ station: "HRG", paxOut: 125, billing: { increased: true, security_sealing: true } }),
  ];
  it("converts each station total at the CBE selling rate", () => {
    const [s] = summariseStations(terms, flights, 54.33);
    expect(s.paxHandling).toBe(204.4);
    expect(s.securityExtra).toBe(3.3);
    expect(s.amountEgp).toBe(11284.34);
  });
  it("gives the increased-flight discount on marked flights and 4% incentive on the rest", () => {
    const [c] = creditNoteLines(terms, summariseStations(terms, flights, 54.33), { HRG: 16 }, "2027-01", 54.33);
    expect(c.discountPct).toBe(10);
    expect(c.increasedDiscount).toBe(5.66);
    expect(c.incentive).toBe(4.3);
    expect(c.creditEgp).toBe(541.13);
  });
  it("gives no incentive discount after 2027", () => {
    const later = flights.map(x => ({ ...x, date: "2028-01-05" }));
    const [c] = creditNoteLines(terms, summariseStations(terms, later, 54.33), {}, "2028-01", 54.33);
    expect(c.incentive).toBe(0);
  });
  it("adds 3.5% administration to overheads", () => {
    const o = overheadsSummary([
      line({ section: "transport", cost: 2500 }), line({ section: "transport", cost: 1800 }),
      line({ section: "hotac", cost: 26000 }),
      line({ section: "other", cost: 24000, surcharge_pct: 3.5 }),
    ], 3.5);
    expect(o.transport.amount).toBe(4450.5);
    expect(o.hotac.amount).toBe(26910);
    expect(o.other.amount).toBe(24840);
  });
  it("takes 5% commission on cash and POS excess baggage collections", () => {
    const e = ebtSummary([line({ section: "ebt", station: "CAI", cash: 20000, pos: 40000 }), line({ section: "ebt", station: "HRG", cash: 10000, pos: 20000 })], 5);
    expect(e.total).toBe(4500);
    expect(e.stations[0].commission).toBe(3000);
  });
  it("adds authority charges at cost to the handling invoice and survives saving", () => {
    const doc = buildHandlingDoc({ airline: "Jazeera Airways", terms, month: "2027-01", issueDate: "2027-02-01", egpRate: 54.33, invoiceNo: "X", handlingInvoiceNo: "X", stationName: s => s },
      flights, [line({ section: "at_cost", cost: 6100 })]);
    expect(doc.total).toBe(17384.34);
    expect(doc.meta.find(m => m[0] === "Due Date")?.[1]).toBe("03/03/2027");
    expect(parseBillingDoc(serializeBillingDoc("note", doc)).doc?.total).toBe(17384.34);
  });
});
