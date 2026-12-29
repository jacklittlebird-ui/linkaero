import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const fixtures = vi.hoisted(() => {
  const flight = (id: string, station: string, type = "Turn Around") => ({
    id, flight_no: id, authority: station, route: `KWI/${station}/KWI`,
    airline_id: "jazeera", clearance_type: type, arrival_date: "2027-01-01",
    departure_date: "2027-01-01", status: "Approved", created_via: "clearance",
  });
  return {
    flights: [flight("JZR-PENDING", "CAI"), flight("JZR-SAVED", "CAI"),
      flight("OTHER-STATION", "HRG"), flight("SECURITY-FLIGHT", "CAI", "Arrival Security")],
    reports: [{ id: "saved-report", flight_schedule_id: "JZR-SAVED", flight_no: "JZR-SAVED",
      station: "CAI", handling_type: "Turn Around", operator: "Jazeera Airways",
      route: "KWI/CAI/KWI", arrival_date: "2027-01-01", departure_date: "2027-01-01",
      review_status: "pending", pax_in: 0, crew_count: 0, total_cost: 0 }],
  };
});

const access = vi.hoisted(() => ({ scope: null as "security" | "handling" | null }));
vi.mock("@/contexts/ChannelContext", () => ({ useChannel: () => ({ activeChannel: "station", isAdmin: false, serviceScope: access.scope }) }));
vi.mock("@/contexts/UserStationContext", () => ({ useUserStation: () => ({ station: "CAI", isStationScoped: true }) }));
vi.mock("@/data/serviceReports", () => ({ useServiceReportsFS: () => ({ data: fixtures.reports, isLoading: false }) }));
vi.mock("@/hooks/useSupabaseQuery", () => ({ useSupabaseTable: () => ({ data: [] }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
  useMutation: () => ({ mutate: vi.fn() }),
  useQuery: ({ queryKey }: { queryKey: string[] }) => ({
    data: queryKey[0] === "flight_schedules" ? fixtures.flights
      : queryKey[0] === "dispatch_assignments" ? new Set()
      : queryKey[0] === "airlines" ? [{ id: "jazeera", name: "Jazeera Airways", code: "J9" }]
      : [], isLoading: false,
  }),
}));
vi.mock("@/pages/SecurityServiceReports", () => ({ default: () => null }));
vi.mock("@/components/serviceReport/TabbedReportForm", () => ({
  default: ({ data }: { data: { flightNo: string; handlingType: string; flightScheduleId: string } }) =>
    <div role="dialog" aria-label="Report completion">{data.flightNo} {data.handlingType} {data.flightScheduleId}</div>,
}));

import ServiceReportPage from "@/pages/ServiceReport";
afterEach(() => { cleanup(); access.scope = null; });
function openHandling() {
  render(<MemoryRouter initialEntries={["/service-report?tab=handling"]}><ServiceReportPage /></MemoryRouter>);
}

describe("Accounts limited to one service", () => {
  it("shows a Security account no Handling tab or flights, even from a Handling link", () => {
    access.scope = "security";
    openHandling();
    expect(screen.queryByRole("tab", { name: "Handling" })).toBeNull();
    expect(screen.queryByText(/JZR-/)).toBeNull();
    expect(screen.getByRole("tab", { name: "Security" })).toHaveAttribute("data-state", "active");
  });
  it("shows a Handling account no Security tab", () => {
    access.scope = "handling";
    openHandling();
    expect(screen.queryByRole("tab", { name: "Security" })).toBeNull();
    expect(screen.getByRole("row", { name: /JZR-PENDING/ })).toBeInTheDocument();
  });
});

describe("Station Handling access", () => {
  it("shows matching clearance Handling flights and opens their completion form", () => {
    openHandling();
    const row = screen.getByRole("row", { name: /JZR-PENDING/ });
    fireEvent.click(within(row).getByRole("button", { name: "Complete" }));
    expect(screen.getByRole("dialog", { name: "Report completion" }).textContent)
      .toContain("JZR-PENDING Turn Around JZR-PENDING");
  });
  it("keeps saved Handling reports visible for the station", () => {
    openHandling();
    expect(screen.getByRole("row", { name: /JZR-SAVED/ })).toBeInTheDocument();
  });
  it("excludes other stations and Security flights from Handling", () => {
    openHandling();
    expect(screen.queryByRole("row", { name: /OTHER-STATION/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("row", { name: /SECURITY-FLIGHT/ })).not.toBeInTheDocument();
  });
});