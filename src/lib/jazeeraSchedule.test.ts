import { describe, expect, it } from "vitest";
import { pairJazeeraSchedules, parseJazeeraTurnaround } from "./jazeeraSchedule";

const headers = ["Departure Date", "Departure Station", "Arrival Station", "Flight Number", "STDUTC", "STAUTC", "Pax"];
const arrivals = [[], ["Arrival schedule"], [], headers,
  ["2026-12-22", "KWI", "CAI", " 731", "06:45", "09:45", 120],
  ["2026-12-22", "KWI", "ATZ", " 701", "22:05", "01:25", 110]];
const departures = [headers,
  ["2026-12-22", "ATZ", "KWI", "702", "02:10", "04:40", 101],
  ["2026-12-22", "CAI", "KWI", "732", "10:30", "13:30", 130]];

describe("Jazeera turnaround schedules", () => {
  it("detects each station without a station selection and sorts like the example", () => {
    const rows = pairJazeeraSchedules(arrivals, departures);
    expect(rows.map(r => r.station)).toEqual(["ATZ", "CAI"]);
    expect(rows[1]).toMatchObject({ flight_number: "J9 731/732", arrival_flight: "731", departure_flight: "732", route: "KWI/CAI/KWI", service_type: "Turn Around", sta: "09:45", std: "10:30", groundMinutes: 45, day: "Tue" });
  });
  it("does not merge repeated flight numbers across different dates", () => {
    const rows = pairJazeeraSchedules([headers, arrivals[4], ["2026-12-23", ...arrivals[4].slice(1)]], [headers, departures[2], ["2026-12-23", ...departures[2].slice(1)]]);
    expect(rows.map(r => r.arrival_date)).toEqual(["2026-12-22", "2026-12-23"]);
  });
  it("does not guess when a flight is missing or ambiguous", () => {
    expect(() => pairJazeeraSchedules(arrivals, [headers, departures[1]])).toThrow("Cannot uniquely pair");
    expect(() => pairJazeeraSchedules(arrivals, [...departures, departures[2]])).toThrow("Cannot uniquely pair");
  });
  it("refuses unmatched departures instead of silently losing flights", () => {
    expect(() => pairJazeeraSchedules([headers, arrivals[4]], departures)).toThrow("no matching arrival");
  });
  it("reads the combined example format and preserves UTC midnight", () => {
    const rows = parseJazeeraTurnaround([["Date", "Airport", "Flight In", "Flight Out", "Route", "Arrival (UTC)", "Departure (UTC)"], [46378, "CAI", "735", "736", "KWI / CAI / KWI", 0, 45 / 1440]]);
    expect(rows[0]).toMatchObject({ station: "CAI", sta: "00:00", std: "00:45", groundMinutes: 45, route: "KWI/CAI/KWI" });
  });
  it("rejects invalid times and a departure before arrival", () => {
    const header = ["Date", "Airport", "Flight In", "Flight Out", "Route", "Arrival (UTC)", "Departure (UTC)"];
    expect(() => parseJazeeraTurnaround([header, ["2026-12-22", "CAI", "731", "732", "KWI/CAI/KWI", "25:70", "10:30"]])).toThrow("Invalid UTC time");
    expect(() => parseJazeeraTurnaround([header, ["2026-12-22", "CAI", "731", "732", "KWI/CAI/KWI", "10:45", "10:30"]])).toThrow("Departure precedes arrival");
  });
});