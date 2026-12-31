import * as XLSX from "xlsx";
import { formatDateDMY } from "@/lib/utils";
import { minutesToDuration } from "@/lib/duration";
import { stationToIata } from "@/lib/handlingWorkOrders";
import { derivePipelineCompletedStages, resolvePipelineCreatedVia } from "@/components/serviceReport/PipelineStepper";

type Row = Record<string, any>;
export type ExportCategory = "handling" | "security";
const date = (v: string) => v ? formatDateDMY(v) : "";
const text = (v: unknown) => v == null ? "" : String(v);
function withoutMoney(value: any): any {
  if (Array.isArray(value)) return value.map(withoutMoney);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value)
    .filter(([k]) => !/charg|fee|price|rate|cost|amount|currenc|billing|^total$|total_security/i.test(k))
    .map(([k, v]) => [k, withoutMoney(v)]));
}

/** Both portals serialize the same saved flight/report projection, never financial JSON. */
export function operationalExportRow(category: ExportCategory, f: Row, r: Row = {}, delays: Row[] = []): Row {
  const common: Row = {
    "Arrival Date": date(f.arrival_date || f.fs_arrival_date || ""),
    "Departure Date": date(f.departure_date || f.fs_departure_date || ""),
    "Station": stationToIata(f.authority || f.station || ""),
    "Operator": f.operator || f.airline || f.handling_agent || "",
    "Flight No.": f.flight_no || f.fs_flight_no || "",
    "Flight In": f.arrival_flight || "",
    "Flight Out": f.departure_flight || "",
    "Registration": f.registration || f.fs_registration || "",
    "Aircraft Type": f.aircraft_type || f.fs_aircraft_type || "",
    "Route": f.route || f.fs_route || "",
    "STA": f.sta || f.fs_sta || "", "STD": f.std || f.fs_std || "",
    "Skd Type": f.skd_type || f.fs_skd_type || "",
    "Service Type": f.clearance_type || f.fs_clearance_type || r.handling_type || r.service_type || "",
    "Clearance Status": f.clearance_status || f.status || "",
    "Report Status": r.review_status || "",
    "Permit No": f.permit_no || "",
    "Valid From": date(f.valid_from || ""), "Valid To": date(f.valid_to || ""),
    "PAX": f.passengers ?? "", "Cargo (kg)": f.cargo_kg ?? "",
    "Pipeline": `${derivePipelineCompletedStages({
      isLinked: !!r.id, reviewStatus: r.review_status || "", clearanceStatus: f.status,
      dispatchStatus: category === "security" ? r.status : r.id ? "Completed" : "Pending",
      createdVia: resolvePipelineCreatedVia(f, r),
    }).length}/4`,
  };
  if (category === "security") {
    const ts = r.task_sheet_data || {};
    return {
      ...common, "Status": r.status || "Pending", "Flight Date": date(r.flight_date || ""),
      "Actual Start": r.actual_start || "", "Actual End": r.actual_end || "",
      "Duration (h)": r.actual_duration_hours ?? "", "OT (h)": r.overtime_hours ?? "",
      "ATA": ts.ata || "", "ATD": ts.atd || "",
      "Staff Count": r.staff_count ?? "", "Staff Names": r.staff_names || "",
      "Scheduled Start": r.scheduled_start || "", "Scheduled End": r.scheduled_end || "",
      "Contract Duration (h)": r.contract_duration_hours ?? "",
      "Flight Type": ts.flight_type || f.skd_type || "",
      "Remarks": r.remarks || f.remarks || "",
      "Total Baggage on BRS": ts.total_baggage_brs ?? "",
      "Total Baggage Accepted": ts.total_baggage_accepted ?? "",
      "Missing Baggage on BRS": ts.missing_baggage_brs ?? "",
      "No. of Baggage loaded in H5": ts.baggage_loaded_h5 ?? "",
      "Cargo Accompanied By": ts.cargo_accompanied || "",
      "Baggage Accompanied By": ts.baggage_accompanied || "",
      "Task Sheet Details": JSON.stringify(withoutMoney(ts)),
    };
  }
  const b = r.airline_billing || {};
  const wo = r.handling_work_order || {};
  const out: Row = {
    ...common, "MTOW": r.mtow ?? "", "Day/Night": r.day_night || "",
    "T/D": r.td || "", "C/O": r.co || "", "O/B": r.ob || "", "T/O": r.to || "",
    "Ground Time": r.ground_time || "",
  };
  for (let i = 0; i < 4; i++) {
    out[`DLY${i + 1} Code`] = delays[i]?.code || "";
    out[`DLY${i + 1} Timing`] = typeof delays[i]?.timing === "number" ? minutesToDuration(delays[i].timing) : delays[i]?.timing || "";
    out[`DLY${i + 1} Explanation`] = delays[i]?.explanation || "";
  }
  const fields: Record<string, string> = {
    "PAX IN Adult /I": "pax_in_adult_i", "PAX IN INF /I": "pax_in_inf_i",
    "PAX IN Adult /D": "pax_in_adult_d", "PAX IN INF /D": "pax_in_inf_d", "PAX Transit": "pax_transit",
    "Foreign PAX In": "foreign_pax_in", "Foreign PAX Out": "foreign_pax_out",
    "Egyptian PAX In": "egyptian_pax_in", "Egyptian PAX Out": "egyptian_pax_out",
    "Infant In": "infant_in", "Infant Out": "infant_out", "Crew Count": "crew_count",
    "Fire Cart Qty": "fire_cart_qty", "Follow Me Qty": "follow_me_qty", "Jetway Qty": "jetway_qty",
    "Met Folder Qty": "met_folder_qty", "File Flight Plan Qty": "file_flt_plan_qty", "Print Flight Plan Qty": "print_ops_flt_plan_qty",
    "Confirmation No": "confirmation_no", "Flight Status": "flight_status",
    "Project Tags": "project_tags", "Check In System": "check_in_system", "Performed By": "performed_by",
    "Review Comment": "review_comment", "Reviewed By": "reviewed_by",
  };
  for (const [label, key] of Object.entries(fields)) out[label] = r[key] ?? "";
  return {
    ...out, "Check-in System Provider": b.checkin_system || "",
    "Wheelchairs In": b.wheelchairs_in ?? "", "Wheelchairs Out": b.wheelchairs_out ?? "",
    "Wheelchairs (legacy)": b.wheelchairs ?? "", "Printing Documents": b.printing_docs == null ? "" : text(b.printing_docs),
    "Security Sealing": b.security_sealing == null ? "" : text(b.security_sealing),
    "Service Provider": wo.provider || "", "Charge Note No": b.charge_note_no || "",
    "Work Order Details": JSON.stringify(withoutMoney(wo)),
    "Catering Details": JSON.stringify(withoutMoney(r.catering_items || [])),
    "Hotel Details": JSON.stringify(withoutMoney(r.hotac_items || [])),
    "Fuel Details": JSON.stringify(withoutMoney(r.fuel_items || [])),
    "Remarks": f.remarks || "",
  };
}

export function writeOperationalWorkbook(rows: Row[], category: ExportCategory) {
  const ws = XLSX.utils.json_to_sheet(rows);
  const keys = Object.keys(rows[0] || {});
  ws["!cols"] = keys.map(k => ({ wch: Math.min(45, Math.max(14, k.length + 2, ...rows.slice(0, 100).map(r => text(r[k]).length + 2))) }));
  if (ws["!ref"]) ws["!autofilter"] = { ref: ws["!ref"] };
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, category === "handling" ? "Handling" : "Security");
  XLSX.writeFile(wb, `${category}_operational_export.xlsx`);
}