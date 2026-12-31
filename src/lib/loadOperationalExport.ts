import { supabase } from "@/integrations/supabase/client";
import { operationalExportRow, type ExportCategory } from "./operationalExport";

/** Read every selected ID in ordered pages, including when the server's cap is below 1000. */
export async function readExportRows(table: string, key: string, ids: string[], select = "*"): Promise<Record<string, any>[]> {
  const all: Record<string, any>[] = [];
  const unique = [...new Set(ids.filter(Boolean))];
  for (let i = 0; i < unique.length; i += 100) {
    let offset = 0;
    for (;;) {
      const { data, error } = await (supabase as any).from(table).select(select)
        .in(key, unique.slice(i, i + 100)).order("id").range(offset, offset + 999);
      if (error) throw error;
      if (!data?.length) break;
      all.push(...data);
      offset += data.length;
    }
  }
  return all;
}

export async function loadOperationalExport(category: ExportCategory, flightIds: string[], reportIds: string[] = []) {
  const view = category === "handling" ? "v_service_report_with_flight" : "v_dispatch_with_flight";
  const [flights, linked, standalone] = await Promise.all([
    readExportRows("flight_schedules", "id", flightIds),
    readExportRows(view, "flight_schedule_id", flightIds),
    readExportRows(view, "id", reportIds),
  ]);
  const reports = [...new Map([...linked, ...standalone].map(r => [r.id, r])).values()];
  if (category === "handling" && reports.length) {
    // The frozen flight view predates these operational JSON columns.
    const extras = new Map((await readExportRows("service_reports", "id", reports.map(r => r.id), "id,handling_work_order,airline_billing")).map(r => [r.id, r]));
    const children = await Promise.all(["service_report_catering", "service_report_hotac", "service_report_fuel"].map(table => readExportRows(table, "report_id", reports.map(r => r.id))));
    reports.forEach(r => {
      Object.assign(r, extras.get(r.id));
      r.catering_items = children[0].filter(c => c.report_id === r.id);
      r.hotac_items = children[1].filter(c => c.report_id === r.id);
      r.fuel_items = children[2].filter(c => c.report_id === r.id);
    });
  }
  const delays = category === "handling" ? await readExportRows("service_report_delays", "report_id", reports.map(r => r.id)) : [];
  const airlineIds = flights.map(f => f.airline_id).filter(Boolean);
  const airlines = await readExportRows("airlines", "id", airlineIds);
  const names = new Map(airlines.map(a => [a.id, a.name || a.code]));
  const used = new Set<string>();
  const rows = flights.flatMap(f => {
    const matches = reports.filter(r => r.flight_schedule_id === f.id);
    const master = { ...f, operator: names.get(f.airline_id) || f.handling_agent || "" };
    return (matches.length ? matches : [{}]).map(r => {
      if (r.id) used.add(r.id);
      return operationalExportRow(category, master, r, delays.filter(d => d.report_id === r.id).sort((a, b) => a.sort_order - b.sort_order));
    });
  });
  for (const r of reports) {
    if (!used.has(r.id)) rows.push(operationalExportRow(category, { ...r, clearance_status: "" }, r, delays.filter(d => d.report_id === r.id).sort((a, b) => a.sort_order - b.sort_order)));
  }
  return rows.sort((a, b) => String(a["Station"]).localeCompare(String(b["Station"])) ||
    String(a["Arrival Date"]).split("/").reverse().join("-").localeCompare(String(b["Arrival Date"]).split("/").reverse().join("-")) ||
    String(a["Flight No."]).localeCompare(String(b["Flight No."])));
}