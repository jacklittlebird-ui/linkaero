import * as XLSX from "xlsx";
import { parseDate, type ParsedRow } from "./scheduleParser";

export interface JazeeraRow extends ParsedRow {
  station: string;
  day: string;
  groundMinutes: number;
}

function time(value: unknown): string {
  if (typeof value === "number") {
    const minutes = Math.round((value % 1) * 1440) % 1440;
    return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
  }
  if (value instanceof Date) return value.toISOString().slice(11, 16);
  const text = String(value ?? "").trim();
  const match = text.match(/(?:^|[T ])(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (!match || +match[1] > 23 || +match[2] > 59) throw new Error(`Invalid UTC time: ${text}`);
  return `${match[1].padStart(2, "0")}:${match[2]}`;
}

function table(grid: unknown[][], headers: string[]) {
  const index = grid.findIndex(row => headers.every(h => row.some(v => String(v ?? "").trim() === h)));
  if (index < 0) throw new Error(`Missing columns: ${headers.join(", ")}`);
  const names = grid[index].map(v => String(v ?? "").trim());
  return grid.slice(index + 1).filter(r => r.some(v => v !== null && v !== undefined && v !== ""))
    .map(r => Object.fromEntries(names.map((h, i) => [h, r[i]])));
}

function makeRow(date: string, station: string, incoming: string, outgoing: string, route: string, sta: string, std: string, departureDate = date): JazeeraRow {
  if (!date || !departureDate || !/^[A-Z]{3}$/.test(station) || !incoming || !outgoing) throw new Error("A schedule row is missing its date, station or flight numbers.");
  const start = Date.parse(`${date}T${sta}:00Z`);
  const end = Date.parse(`${departureDate}T${std}:00Z`);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) throw new Error(`Departure precedes arrival for ${station} ${incoming}/${outgoing}.`);
  return {
    flight_number: `J9 ${incoming}/${outgoing}`, arrival_flight: incoming, departure_flight: outgoing,
    route: route.replace(/\s*\/\s*/g, "/"), arrival_date: date, departure_date: departureDate, sta, std,
    station, day: new Date(start).toLocaleDateString("en-GB", { weekday: "short", timeZone: "UTC" }),
    groundMinutes: Math.round((end - start) / 60000), service_type: "Turn Around",
    aircraft_type: "", config: "", week_days: [], period_from: "", period_to: "", number_of_flights: null,
    ref_number: "", notes: "", _station_raw: station, _station_id: "", _dep_stn: "", _arr_stn: "", _ac_reg: "",
  };
}

export function pairJazeeraSchedules(arrivalGrid: unknown[][], departureGrid: unknown[][]): JazeeraRow[] {
  const headers = ["Departure Date", "Departure Station", "Arrival Station", "Flight Number", "STDUTC", "STAUTC"];
  const arrivals = table(arrivalGrid, headers);
  const departures = table(departureGrid, headers);
  const consumed = new Set<number>();
  const rows = arrivals.map(a => {
    const station = String(a["Arrival Station"] ?? "").trim().toUpperCase();
    const incoming = String(a["Flight Number"] ?? "").trim();
    const date = parseDate(a.STAUTC) || parseDate(a["Departure Date"]);
    const candidates = departures.map((d, i) => ({ d, i })).filter(({ d, i }) => !consumed.has(i)
      && String(d["Departure Station"] ?? "").trim().toUpperCase() === station
      && String(d["Arrival Station"] ?? "").trim().toUpperCase() === String(a["Departure Station"] ?? "").trim().toUpperCase()
      && parseDate(d["Departure Date"]) === parseDate(a["Departure Date"])
      && /^\d+$/.test(incoming) && Number(d["Flight Number"]) === Number(incoming) + 1);
    if (candidates.length !== 1) throw new Error(`Cannot uniquely pair ${station} ${incoming} on ${date}. Check both schedules.`);
    const { d, i } = candidates[0];
    consumed.add(i);
    return makeRow(date, station, incoming, String(d["Flight Number"]).trim(),
      `${String(a["Departure Station"]).trim()}/${station}/${String(d["Arrival Station"]).trim()}`,
      time(a.STAUTC), time(d.STDUTC), parseDate(d.STDUTC) || parseDate(d["Departure Date"]));
  });
  if (consumed.size !== departures.length) throw new Error(`${departures.length - consumed.size} departure flights have no matching arrival. Check both schedules.`);
  return sortRows(rows);
}

function sortRows(rows: JazeeraRow[]) {
  if (!rows.length) throw new Error("No schedule records found.");
  const keys = new Set<string>();
  for (const r of rows) {
    const key = `${r.station}|${r.arrival_date}|${r.flight_number}`;
    if (keys.has(key)) throw new Error(`Duplicate schedule row: ${r.station} ${r.flight_number} ${r.arrival_date}`);
    keys.add(key);
  }
  return rows.sort((a, b) => a.arrival_date.localeCompare(b.arrival_date) || a.station.localeCompare(b.station) || a.sta.localeCompare(b.sta));
}

export function parseJazeeraTurnaround(grid: unknown[][]): JazeeraRow[] {
  return sortRows(table(grid, ["Date", "Airport", "Flight In", "Flight Out", "Route", "Arrival (UTC)", "Departure (UTC)"]).map(r => {
    const date = parseDate(r.Date);
    return makeRow(date, String(r.Airport).trim().toUpperCase(), String(r["Flight In"]).trim(), String(r["Flight Out"]).trim(), String(r.Route), time(r["Arrival (UTC)"]), time(r["Departure (UTC)"]));
  }));
}

export async function readJazeeraGrid(file: File): Promise<unknown[][]> {
  const workbook = XLSX.read(await file.arrayBuffer(), { type: "array" });
  const sheet = workbook.Sheets[workbook.SheetNames.includes("ALL") ? "ALL" : workbook.SheetNames[0]];
  return XLSX.utils.sheet_to_json(sheet, { header: 1, defval: null });
}