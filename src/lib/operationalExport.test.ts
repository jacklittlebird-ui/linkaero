import { describe, it, expect } from "vitest";
import { operationalExportRow } from "./operationalExport";

const flight = { id: "f1", arrival_date: "2026-12-31", departure_date: "2027-01-01", authority: "CAI", operator: "Jazeera Airways", flight_no: "J9 711/712", sta: "23:30", std: "01:00", clearance_type: "Turn Around", skd_type: "Schedule" };

describe("matching operational export rules", () => {
  it("exports arrival/departure dates and station even before a station saves a report", () => {
    const row = operationalExportRow("handling", flight);
    expect(row["Arrival Date"]).toBe("31/12/2026");
    expect(row["Departure Date"]).toBe("01/01/2027");
    expect(row["Station"]).toBe("CAI");
    expect(row["STA"]).toBe("23:30");
  });
  it("keeps amended master dates rather than a stale report date", () => {
    const row = operationalExportRow("handling", flight, { arrival_date: "2026-12-01" });
    expect(row["Arrival Date"]).toBe("31/12/2026");
  });
  it("includes saved passengers, check-in provider, wheelchairs and masked delay durations", () => {
    const row = operationalExportRow("handling", flight, { foreign_pax_out: 120, airline_billing: { checkin_system: "IPORT", wheelchairs_in: 2, wheelchairs_out: 3 } }, [{ code: "93", timing: 90 }]);
    expect(row["Foreign PAX Out"]).toBe(120);
    expect(row["Wheelchairs In"]).toBe(2);
    expect(row["Wheelchairs Out"]).toBe(3);
    expect(row["Check-in System Provider"]).toBe("IPORT");
    expect(row["DLY1 Timing"]).toBe("01:30");
  });
  it("includes security staff and baggage without exposing nested financial fields", () => {
    const row = operationalExportRow("security", flight, { staff_count: 4, total_charge: 999, task_sheet_data: { total_baggage_brs: 90, nested: { staff: "A", price: 999, cost: { total: 999 } } } });
    expect(row["Staff Count"]).toBe(4);
    expect(row["Total Baggage on BRS"]).toBe(90);
    expect(JSON.stringify(row)).not.toContain("999");
  });
  it("retains work-order and catering quantities but never their prices", () => {
    const row = operationalExportRow("handling", flight, { handling_fee: 999, handling_work_order: { provider: "eas", lines: { "100": { qty: "3" } }, cost: { total: 999 } }, catering_items: [{ quantity: 5, price_per_unit: 999, total: 999 }] });
    expect(row["Work Order Details"]).toContain('"qty":"3"');
    expect(row["Catering Details"]).toContain('"quantity":5');
    expect(JSON.stringify(row)).not.toContain("999");
  });
});