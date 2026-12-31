import { beforeEach, describe, expect, it, vi } from "vitest";
const mock = vi.hoisted(() => ({ rows: {} as Record<string, any[]>, fail: "", calls: [] as any[] }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: (table: string) => ({ select: () => ({ in: (key: string, ids: string[]) => ({ order: () => ({ range: async (start: number) => {
  mock.calls.push({ table, key, ids, start });
  if (mock.fail === table) return { data: null, error: new Error("Read failed") };
  return { data: (mock.rows[table] || []).filter(r => ids.includes(r[key])).slice(start, start + 1), error: null };
} }) }) }) }) } }));
import { loadOperationalExport, readExportRows } from "./loadOperationalExport";

beforeEach(() => {
  mock.fail = ""; mock.calls = [];
  mock.rows = {
    flight_schedules: [{ id: "f1", arrival_date: "2026-12-31", departure_date: "2027-01-01", authority: "CAI", airline_id: "a1", flight_no: "J9 1/2" }, { id: "f2", arrival_date: "2027-01-01", authority: "SPX", flight_no: "J9 1/2" }],
    airlines: [{ id: "a1", name: "Jazeera Airways" }],
    v_service_report_with_flight: [{ id: "r1", flight_schedule_id: "f1", foreign_pax_out: 120 }],
    service_reports: [{ id: "r1", airline_billing: { checkin_system: "IPORT" } }],
    service_report_delays: [{ id: "d1", report_id: "r1", timing: 90, code: "93", sort_order: 0 }],
  };
});
describe("complete matching portal exports", () => {
  it("continues pagination after a server-capped short page", async () => {
    expect(await readExportRows("flight_schedules", "id", ["f1", "f2"])).toHaveLength(2);
    expect(mock.calls.map(c => c.start)).toEqual([0, 1, 2]);
  });
  it("returns identical columns and values for Clearance and Operations selection of the same flights", async () => {
    const clearance = await loadOperationalExport("handling", ["f1", "f2"]);
    const operations = await loadOperationalExport("handling", ["f1", "f2"], ["r1"]);
    expect(operations).toEqual(clearance);
    expect(clearance).toHaveLength(2);
    expect(clearance[0]["Foreign PAX Out"]).toBe(120);
    expect(clearance[1]["Foreign PAX Out"]).toBe("");
    expect(clearance[0]["Check-in System Provider"]).toBe("IPORT");
  });
  it("does not offer partial rows after any failed read", async () => {
    mock.fail = "service_report_delays";
    await expect(loadOperationalExport("handling", ["f1"])).rejects.toThrow("Read failed");
  });
  it("does not mix Handling data into Security export", async () => {
    mock.rows.v_dispatch_with_flight = [{ id: "s1", flight_schedule_id: "f1", staff_count: 4 }];
    const clearance = await loadOperationalExport("security", ["f1"]);
    const operations = await loadOperationalExport("security", ["f1"], ["s1"]);
    expect(operations).toEqual(clearance);
    expect(clearance[0]["Staff Count"]).toBe(4);
    expect(clearance[0]).not.toHaveProperty("Foreign PAX Out");
  });
});