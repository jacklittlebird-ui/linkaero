import { canSeeCharges } from "@/lib/chargeVisibility";
import { useChannel } from "@/contexts/ChannelContext";
import { useState, useMemo, useCallback } from "react";
import { TablePagination, usePagination } from "@/components/ui/table-pagination";
import {
  Building2, Plane, Plus, Search, Clock, Users, AlertTriangle,
  CheckCircle, X, Trash2, ChevronLeft, ChevronRight, Eye, CalendarDays, TableIcon
} from "lucide-react";
import { useSupabaseTable } from "@/hooks/useSupabaseQuery";
import { useFlights } from "@/data/flights";
import { useDispatchBoard, useDispatchBoardFS } from "@/data/dispatch";
import { useAirlinesRef, useContractServiceRatesRef } from "@/data/referenceData";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { SECURITY_CLEARANCE_TYPES, getServiceCategory, type ServiceCategory } from "@/components/clearances/ClearanceTypes";
import { getTypeBadgeClass } from "@/lib/typeColors";
import { useUserStation } from "@/contexts/UserStationContext";
import { MaskedTimeInput } from "@/components/ui/masked-time-input";
import { DISPATCH_STATUS_COLORS } from "@/lib/statusConstants";

type FlightRow = {
  id: string;
  flight_no: string;
  route: string;
  sta: string | null;
  std: string | null;
  status: string;
  clearance_type: string;
  airline_id: string | null;
  handling_agent: string;
  arrival_date: string | null;
  departure_date: string | null;
  aircraft_type: string;
  registration: string;
  authority: string;
};

type DispatchRow = {
  id: string;
  flight_schedule_id: string | null;
  contract_id: string | null;
  station?: string | null;
  airline?: string | null;
  flight_no?: string | null;
  flight_date: string;
  service_type?: string | null;
  staff_names: string;
  staff_count: number;
  scheduled_start: string;
  scheduled_end: string;
  actual_start: string;
  actual_end: string;
  contract_duration_hours: number;
  actual_duration_hours: number;
  overtime_hours: number;
  overtime_rate: number;
  base_fee: number;
  service_rate: number;
  overtime_charge: number;
  total_charge: number;
  status: string;
  notes: string;
  dispatched_by: string;
  created_at: string;
};

type ContractRow = {
  id: string;
  airline: string;
  stations: string | null;
  base_flat_fee: number;
  overtime_rate: number;
  default_team_size: string;
  service_scope: string;
  status: string;
};

type ServiceRateRow = {
  id: string;
  contract_id: string;
  service_type: string;
  rate: number;
  staff_count: number;
  duration_hours: number;
};

const STATIONS = [
  { code: "CAI", name: "Cairo International" },
  { code: "HRG", name: "Hurghada International" },
  { code: "SSH", name: "Sharm El Sheikh" },
];

const DISPATCH_STATUSES = ["Approved", "Pending", "Dispatched", "In Progress", "Completed", "Cancelled"];
const SERVICE_TYPES_HANDLING = ["Arrival", "Departure", "Turnaround", "Maintenance", "ADHOC", "Transportation"];
const SERVICE_TYPES_SECURITY = ["Arrival Security", "Departure Security", "Maintenance Security", "Turnaround Security"];
const SERVICE_TYPES = [...SERVICE_TYPES_HANDLING, ...SERVICE_TYPES_SECURITY];



const statusColors: Record<string, string> = { ...DISPATCH_STATUS_COLORS };

const inputCls = "text-sm border rounded px-2 py-1.5 bg-card text-foreground focus:outline-none focus:ring-1 focus:ring-primary placeholder:text-muted-foreground w-full";
const selectCls = "text-sm border rounded px-2 py-1.5 bg-card text-foreground focus:outline-none focus:ring-1 focus:ring-primary w-full";

function routeTouchesStation(route: string | null | undefined, station: string) {
  const stationCode = station.trim().toUpperCase();
  if (!stationCode) return true;
  return (route || "").toUpperCase().split("/").map(part => part.trim()).filter(Boolean).includes(stationCode);
}

function flightOverlapsDateWindow(arrivalDate: string | null | undefined, departureDate: string | null | undefined, dateFrom: string, dateTo: string) {
  const dates = [arrivalDate || "", departureDate || ""].filter(Boolean).sort();
  if (dates.length === 0) return false;
  const start = dates[0];
  const end = dates[dates.length - 1];
  if (dateFrom && end < dateFrom) return false;
  if (dateTo && start > dateTo) return false;
  return true;
}

// Returns duration in minutes between two HH:MM strings (handles wraparound)
function calcDurationMinutes(start: string, end: string): number {
  if (!start || !end) return 0;
  const [sh, sm] = start.split(":").map(Number);
  const [eh, em] = end.split(":").map(Number);
  let mins = (eh * 60 + em) - (sh * 60 + sm);
  if (mins < 0) mins += 1440;
  return mins;
}
// Format minutes as H.MM (hours.minutes) — e.g. 124min → 2.04
function minutesToHMM(mins: number): number {
  if (!mins || mins < 0) return 0;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return Math.round((h + m / 100) * 100) / 100;
}
function calcDurationHours(start: string, end: string): number {
  return minutesToHMM(calcDurationMinutes(start, end));
}

// ─── Dispatch Calendar View ───
function DispatchCalendarView({ dispatches, month, onMonthChange, onEdit }: {
  dispatches: DispatchRow[];
  month: Date;
  onMonthChange: (d: Date) => void;
  onEdit: (d: DispatchRow) => void;
}) {
  const year = month.getFullYear();
  const mo = month.getMonth();
  const firstDay = new Date(year, mo, 1).getDay();
  const daysInMonth = new Date(year, mo + 1, 0).getDate();
  const today = new Date().toISOString().slice(0, 10);

  const byDate = useMemo(() => {
    const map: Record<string, DispatchRow[]> = {};
    dispatches.forEach(d => {
      if (d.flight_date) {
        if (!map[d.flight_date]) map[d.flight_date] = [];
        map[d.flight_date].push(d);
      }
    });
    return map;
  }, [dispatches]);

  const prev = () => onMonthChange(new Date(year, mo - 1, 1));
  const next = () => onMonthChange(new Date(year, mo + 1, 1));
  const monthLabel = month.toLocaleDateString("en-US", { month: "long", year: "numeric" });

  const cells: (number | null)[] = [];
  for (let i = 0; i < firstDay; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(d);
  while (cells.length % 7 !== 0) cells.push(null);

  return (
    <div className="bg-card rounded-lg border p-4">
      <div className="flex items-center justify-between mb-4">
        <button onClick={prev} className="p-1.5 rounded hover:bg-muted"><ChevronLeft size={16} /></button>
        <h3 className="text-sm font-semibold">{monthLabel}</h3>
        <button onClick={next} className="p-1.5 rounded hover:bg-muted"><ChevronRight size={16} /></button>
      </div>
      <div className="grid grid-cols-7 gap-px bg-border rounded-lg overflow-hidden">
        {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map(d => (
          <div key={d} className="bg-muted/50 text-center text-xs font-semibold text-muted-foreground py-2">{d}</div>
        ))}
        {cells.map((day, i) => {
          if (day === null) return <div key={`e${i}`} className="bg-card min-h-[90px]" />;
          const dateStr = `${year}-${String(mo + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
          const dayDispatches = byDate[dateStr] || [];
          const isToday = dateStr === today;
          return (
            <div key={dateStr} className={`bg-card min-h-[90px] p-1 ${isToday ? "ring-2 ring-primary ring-inset" : ""}`}>
              <div className={`text-xs font-medium mb-0.5 ${isToday ? "text-primary font-bold" : "text-muted-foreground"}`}>{day}</div>
              <div className="space-y-0.5 max-h-[70px] overflow-y-auto">
                {dayDispatches.slice(0, 4).map(d => (
                  <button
                    key={d.id}
                    onClick={() => onEdit(d)}
                    className={`w-full text-left px-1 py-0.5 rounded text-[10px] leading-tight truncate border ${statusColors[d.status] || "bg-muted text-muted-foreground"} hover:opacity-80 transition-opacity`}
                    title={`${d.flight_no} – ${d.airline} (${d.status})`}
                  >
                    <span className="font-mono font-semibold">{d.flight_no}</span>
                    <span className="ml-1 opacity-70">{d.service_type}</span>
                  </button>
                ))}
                {dayDispatches.length > 4 && (
                  <div className="text-[10px] text-muted-foreground text-center">+{dayDispatches.length - 4} more</div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default function StationDispatchPage() {
  const showCharges = canSeeCharges(useChannel().activeChannel);
  const { data: flights, isLoading: flightsLoading } = useFlights<FlightRow>();
  // Phase 3B.0.5: reads come from FS-driven view; mutations stay on base table.
  const { data: dispatches, isLoading: dispLoading } = useDispatchBoardFS<DispatchRow>({ scope: "active" });
  const { add, update, remove, isAdding, isUpdating } = useDispatchBoard<DispatchRow>();
  const { station: userStation, isStationScoped } = useUserStation();
  const stationsScoped = useMemo(
    () => (isStationScoped && userStation ? STATIONS.filter(s => s.code === userStation) : STATIONS),
    [isStationScoped, userStation]
  );
  const { data: contracts } = useSupabaseTable<ContractRow>("contracts");
  const { data: serviceRates } = useContractServiceRatesRef() as { data: ServiceRateRow[] | undefined };
  const { data: airlines } = useAirlinesRef();

  const [stationFilter, setStationFilter] = useState("");
  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).toISOString().slice(0, 10);
  const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0).toISOString().slice(0, 10);
  const [dateFrom, setDateFrom] = useState(monthStart);
  const [dateTo, setDateTo] = useState(monthEnd);
  const [search, setSearch] = useState("");
  const [airlineFilter, setAirlineFilter] = useState("");
  
  const [showForm, setShowForm] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [formData, setFormData] = useState<Partial<DispatchRow>>({});
  const [viewId, setViewId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<"table" | "calendar">("table");
  const [calMonth, setCalMonth] = useState(() => new Date(now.getFullYear(), now.getMonth(), 1));
  const [serviceCategory, setServiceCategory] = useState<ServiceCategory>("security");

  const airlineMap = useMemo(() => {
    const m: Record<string, { name: string; iata: string }> = {};
    airlines.forEach(a => { m[a.id] = { name: a.name, iata: a.iata_code }; });
    return m;
  }, [airlines]);

  // Lookup map: flight_schedule_id -> registration, plus fallback by flight_no
  const regByScheduleId = useMemo(() => {
    const m: Record<string, string> = {};
    flights.forEach(f => { if (f.id) m[f.id] = f.registration || ""; });
    return m;
  }, [flights]);
  const regByFlightNo = useMemo(() => {
    const m: Record<string, string> = {};
    flights.forEach(f => {
      const key = (f.flight_no || "").trim().toUpperCase();
      if (key && f.registration && !m[key]) m[key] = f.registration;
    });
    return m;
  }, [flights]);
  // Merged flight_no (e.g. "SM 2917/2982") from the linked flight_schedule
  const flightNoByScheduleId = useMemo(() => {
    const m: Record<string, string> = {};
    flights.forEach(f => { if (f.id && f.flight_no) m[f.id] = f.flight_no; });
    return m;
  }, [flights]);
  const getDispatchReg = useCallback((d: DispatchRow) => {
    if (d.flight_schedule_id && regByScheduleId[d.flight_schedule_id]) return regByScheduleId[d.flight_schedule_id];
    return regByFlightNo[(d.flight_no || "").trim().toUpperCase()] || "";
  }, [regByScheduleId, regByFlightNo]);
  const getDispatchFlightNo = useCallback((d: DispatchRow) => {
    if (d.flight_schedule_id && flightNoByScheduleId[d.flight_schedule_id]) return flightNoByScheduleId[d.flight_schedule_id];
    return d.flight_no || "";
  }, [flightNoByScheduleId]);

  // Find contract & rates for a given airline + station + service type
  const findContractRate = useCallback((airline: string, station: string, serviceType: string) => {
    const contract = contracts.find(c =>
      c.status === "Active" &&
      c.airline.toLowerCase() === airline.toLowerCase() &&
      (c.stations || "").toUpperCase().includes(station)
    );
    if (!contract) return null;
    const rate = serviceRates.find(r => r.contract_id === contract.id && r.service_type === serviceType);
    return { contract, rate };
  }, [contracts, serviceRates]);

  // Filtered dispatches
  const filtered = useMemo(() => {
    const secTypes = SERVICE_TYPES_SECURITY.map(s => s.toLowerCase());
    let r = [...dispatches];
    // Filter by service category
    r = r.filter(d => {
      const isSec = secTypes.includes(d.service_type.toLowerCase()) || SECURITY_CLEARANCE_TYPES.includes(d.service_type);
      return serviceCategory === "security" ? isSec : !isSec;
    });
    if (stationFilter) r = r.filter(d => d.station === stationFilter);
    if (dateFrom) r = r.filter(d => d.flight_date >= dateFrom);
    if (dateTo) r = r.filter(d => d.flight_date <= dateTo);
    if (airlineFilter) r = r.filter(d => d.airline.toLowerCase() === airlineFilter.toLowerCase());
    if (search) {
      const s = search.toLowerCase();
      r = r.filter(d => d.flight_no.toLowerCase().includes(s) || getDispatchFlightNo(d).toLowerCase().includes(s) || d.airline.toLowerCase().includes(s) || d.staff_names.toLowerCase().includes(s) || getDispatchReg(d).toLowerCase().includes(s));
    }
    // Sort by flight date (newest first), then by ATA (actual_start) / scheduled_start.
    r.sort((a, b) => {
      const da = a.flight_date || "";
      const db = b.flight_date || "";
      if (da !== db) {
        if (!da) return 1;
        if (!db) return -1;
        return da.localeCompare(db);
      }
      const ta = a.actual_start || a.scheduled_start || "";
      const tb = b.actual_start || b.scheduled_start || "";
      if (!ta && !tb) return 0;
      if (!ta) return 1;
      if (!tb) return -1;
      return ta.localeCompare(tb);
    });
    return r;
  }, [dispatches, stationFilter, dateFrom, dateTo, airlineFilter, search, serviceCategory]);

  
  

  // Station flights for the date range
  const stationFlights = useMemo(() => {
    return flights.filter(f => {
      // Filter by service category
      const catMatch = getServiceCategory(f.clearance_type) === serviceCategory;
      if (!catMatch) return false;
      if (stationFilter) {
        const routeMatch = routeTouchesStation(f.route, stationFilter);
        const authorityMatch = (f.authority || "").toUpperCase() === stationFilter;
        if (!(routeMatch || authorityMatch)) return false;
      }
      if (!flightOverlapsDateWindow(f.arrival_date, f.departure_date, dateFrom, dateTo)) return false;
      if (airlineFilter && f.airline_id) {
        const aName = airlineMap[f.airline_id]?.name || "";
        if (aName.toLowerCase() !== airlineFilter.toLowerCase()) return false;
      }
      return true;
    }).sort((a, b) => {
      const da = a.arrival_date || a.departure_date || "";
      const db = b.arrival_date || b.departure_date || "";
      if (da !== db) {
        if (!da) return 1;
        if (!db) return -1;
        return da.localeCompare(db);
      }
      const ta = (a as any).sta || (a as any).std || "";
      const tb = (b as any).sta || (b as any).std || "";
      if (ta !== tb) {
        if (!ta) return 1;
        if (!tb) return -1;
        return ta.localeCompare(tb);
      }
      return (a.id || "").localeCompare(b.id || "");
    });
  }, [flights, stationFilter, dateFrom, dateTo, airlineFilter, airlineMap, serviceCategory]);

  const { pageRows: pageData, ...pagDispatches } = usePagination(filtered, { resetKey: [stationFilter, airlineFilter, dateFrom, dateTo, search] });
  const { pageRows: pageFlights, ...pagFlights } = usePagination(stationFlights, { resetKey: [stationFilter, airlineFilter, dateFrom, dateTo, serviceCategory] });


  const assignedFlightIds = useMemo(() => new Set(dispatches.filter(d => d.flight_schedule_id).map(d => d.flight_schedule_id)), [dispatches]);

  // Open form for a flight
  const openNewFromFlight = (flight: FlightRow) => {
    const airlineName = flight.airline_id ? airlineMap[flight.airline_id]?.name || "" : "";
    const sType = flight.clearance_type || "Arrival";
    const match = findContractRate(airlineName, stationFilter, sType);

    setFormData({
      flight_schedule_id: flight.id,
      station: (isStationScoped && userStation) ? userStation : (stationFilter || userStation || "CAI"),
      airline: airlineName,
      flight_no: flight.flight_no,
      flight_date: dateFrom,
      service_type: sType,
      staff_names: "",
      staff_count: match?.rate?.staff_count || match?.contract?.default_team_size ? parseInt(match.contract.default_team_size) || 0 : 0,
      scheduled_start: flight.sta || "",
      scheduled_end: flight.std || "",
      actual_start: "",
      actual_end: "",
      contract_duration_hours: match?.rate?.duration_hours || 0,
      actual_duration_hours: 0,
      overtime_hours: 0,
      overtime_rate: match?.contract?.overtime_rate || 0,
      base_fee: match?.contract?.base_flat_fee || 0,
      service_rate: match?.rate?.rate || 0,
      overtime_charge: 0,
      total_charge: 0,
      status: "Approved",
      notes: "",
      dispatched_by: "",
      contract_id: match?.contract?.id || null,
    });
    setEditId(null);
    setShowForm(true);
  };

  const openNewManual = () => {
    setFormData({
      station: (isStationScoped && userStation) ? userStation : (stationFilter || userStation || "CAI"),
      airline: "",
      flight_no: "",
      flight_date: dateFrom,
      service_type: serviceCategory === "security" ? "Arrival Security" : "Arrival",
      staff_names: "",
      staff_count: 0,
      scheduled_start: "",
      scheduled_end: "",
      actual_start: "",
      actual_end: "",
      contract_duration_hours: 0,
      actual_duration_hours: 0,
      overtime_hours: 0,
      overtime_rate: 0,
      base_fee: 0,
      service_rate: 0,
      overtime_charge: 0,
      total_charge: 0,
      status: "Approved",
      notes: "",
      dispatched_by: "",
    });
    setEditId(null);
    setShowForm(true);
  };

  const openEdit = (d: DispatchRow) => {
    setFormData({ ...d });
    setEditId(d.id);
    setShowForm(true);
  };

  // Recalc charges when times change
  const updateFormField = (key: string, val: any) => {
    const updated = { ...formData, [key]: val };
    if (key === "actual_start" || key === "actual_end") {
      const actualMins = calcDurationMinutes(updated.actual_start || "", updated.actual_end || "");
      const contractHrs = updated.contract_duration_hours || 0;
      // contractHrs is stored as decimal hours (e.g. 2.5 = 2h30m)
      const contractMins = Math.round(contractHrs * 60);
      const overtimeMins = Math.max(0, actualMins - contractMins);
      // Overtime charge uses true decimal hours for accurate billing
      const overtimeDecimalHrs = overtimeMins / 60;
      const overtimeCharge = overtimeDecimalHrs * (updated.overtime_rate || 0) * (updated.staff_count || 1);
      const total = (updated.base_fee || 0) + (updated.service_rate || 0) + overtimeCharge;
      updated.actual_duration_hours = minutesToHMM(actualMins);
      updated.overtime_hours = minutesToHMM(overtimeMins);
      updated.overtime_charge = Math.round(overtimeCharge * 100) / 100;
      updated.total_charge = Math.round(total * 100) / 100;
    }
    setFormData(updated);
  };

  const saveForm = async () => {
    if (!formData.flight_no) return;
    if (editId) {
      const { id, created_at, ...rest } = formData as any;
      await update({ id: editId, ...rest });
    } else {
      // If no linked flight_schedule, auto-create one with Pending status for clearance approval
      let scheduleId = formData.flight_schedule_id || null;
      if (!scheduleId) {
        // Look up airline_id from airline name
        const matchedAirline = airlines.find(a => a.name === formData.airline);
        const flightDate = formData.flight_date || null;
        const svcType = formData.service_type || "Arrival";
        // Build a reasonable route from station
        const stationCode = formData.station || "";
        const { data: newSchedule, error: schedErr } = await supabase
          .from("flight_schedules")
          .insert({
            flight_no: formData.flight_no || "",
            route: stationCode,
            aircraft_type: "",
            registration: "",
            clearance_type: svcType === "Arrival" ? "Full Handling" : svcType === "Departure" ? "Full Handling" : svcType,
            status: "Approved" as any,
            authority: stationCode,
            purpose: "Station Dispatch",
            airline_id: matchedAirline?.id || null,
            handling_agent: formData.airline || "",
            arrival_date: flightDate,
            departure_date: flightDate,
            arrival_flight: svcType === "Arrival" ? (formData.flight_no || "") : "",
            departure_flight: svcType === "Departure" ? (formData.flight_no || "") : "",
            sta: formData.scheduled_start || "",
            std: formData.scheduled_end || "",
            requested_date: flightDate,
            remarks: `Added from Station Dispatch – ${svcType} – pending Operations approval`,
            created_via: "station",
          })
          .select("id")
          .single();
        if (schedErr) {
          const isDuplicate = schedErr.message?.includes("idx_flight_schedules_no_duplicates") || schedErr.code === "23505";
          toast({ title: "Error", description: isDuplicate ? "Duplicate flight: a flight with the same number, route, date, and service type already exists." : `Could not create flight schedule: ${schedErr.message}`, variant: "destructive" });
          return;
        }
        scheduleId = newSchedule.id;
        toast({ title: "Sent to Operations", description: "New service report awaiting Operations approval." });
      }
      await add({ ...formData, flight_schedule_id: scheduleId, created_via: "station" } as any);
    }
    setShowForm(false);
    setEditId(null);
  };

  const isLoading = flightsLoading || dispLoading;
  if (isLoading) return <div className="flex items-center justify-center h-64"><div className="animate-spin h-8 w-8 border-4 border-primary border-t-transparent rounded-full" /></div>;

  // KPIs — scoped to the active service category (Security or Handling)
  const secTypesLower = SERVICE_TYPES_SECURITY.map(s => s.toLowerCase());
  const todayDispatches = dispatches.filter(d => {
    if (d.flight_date < dateFrom || d.flight_date > dateTo) return false;
    if (stationFilter && d.station !== stationFilter) return false;
    const isSec = secTypesLower.includes(d.service_type.toLowerCase()) || SECURITY_CLEARANCE_TYPES.includes(d.service_type);
    return serviceCategory === "security" ? isSec : !isSec;
  });
  const completedCount = todayDispatches.filter(d => d.status === "Completed").length;
  const overtimeTotal = todayDispatches.reduce((s, d) => s + (d.overtime_hours || 0), 0);
  const revenueTotal = todayDispatches.reduce((s, d) => s + (d.total_charge || 0), 0);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl md:text-2xl font-bold text-foreground flex items-center gap-2">
          <Building2 size={22} className="text-primary" /> Station Dispatch
        </h1>
        <p className="text-muted-foreground text-sm mt-1">Assign staff to flights, log service times & track overtime</p>
      </div>

      {/* Service Category Tabs */}
      <Tabs value={serviceCategory} onValueChange={(v) => setServiceCategory(v as ServiceCategory)}>
        <TabsList>
          <TabsTrigger value="security">Security</TabsTrigger>
          <TabsTrigger value="handling">Handling</TabsTrigger>
        </TabsList>
      </Tabs>

      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="stat-card"><div className="stat-card-icon bg-primary"><Plane size={20} /></div><div><div className="text-xl font-bold text-foreground">{todayDispatches.length}</div><div className="text-xs text-muted-foreground">Dispatched Today</div></div></div>
        <div className="stat-card"><div className="stat-card-icon bg-success"><CheckCircle size={20} /></div><div><div className="text-xl font-bold text-foreground">{completedCount}</div><div className="text-xs text-muted-foreground">Completed</div></div></div>
        <div className="stat-card"><div className="stat-card-icon bg-warning"><AlertTriangle size={20} /></div><div><div className="text-xl font-bold text-foreground">{overtimeTotal.toFixed(1)}h</div><div className="text-xs text-muted-foreground">Overtime Hours</div></div></div>
        <div className="stat-card"><div className="stat-card-icon bg-info"><Users size={20} /></div><div><div className="text-xl font-bold text-foreground">{stationFlights.length - [...assignedFlightIds].filter(id => dispatches.find(d => d.flight_schedule_id === id && (!stationFilter || d.station === stationFilter))).length}</div><div className="text-xs text-muted-foreground">Unassigned Flights</div></div></div>
{showCharges && <div className="stat-card"><div className="stat-card-icon bg-muted"><Clock size={20} /></div><div><div className="text-xl font-bold text-foreground">${revenueTotal.toLocaleString()}</div><div className="text-xs text-muted-foreground">Today's Charges</div></div></div>}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <select value={stationFilter} onChange={e => { setStationFilter(e.target.value); }} className={selectCls + " w-40"}>
          {!isStationScoped && <option value="">All Stations</option>}
          {stationsScoped.map(s => <option key={s.code} value={s.code}>{s.code} — {s.name}</option>)}
        </select>
        <select value={airlineFilter} onChange={e => { setAirlineFilter(e.target.value); }} className={selectCls + " w-44"}>
          <option value="">All Airlines</option>
          {[...airlines].sort((a, b) => a.name.localeCompare(b.name)).map(a => <option key={a.id} value={a.name}>{a.iata_code ? `${a.iata_code} — ` : ""}{a.name}</option>)}
        </select>
        <div className="flex items-center gap-1.5">
          <label className="text-xs text-muted-foreground font-medium">From</label>
          <input type="date" value={dateFrom} onChange={e => { setDateFrom(e.target.value); }} className={inputCls + " w-36"} />
        </div>
        <div className="flex items-center gap-1.5">
          <label className="text-xs text-muted-foreground font-medium">To</label>
          <input type="date" value={dateTo} onChange={e => { setDateTo(e.target.value); }} className={inputCls + " w-36"} />
        </div>
        <div className="relative">
          <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input type="text" placeholder="Search…" value={search} onChange={e => { setSearch(e.target.value); }}
            className="pl-8 pr-3 py-1.5 text-sm border rounded bg-card text-foreground placeholder:text-muted-foreground w-48 focus:outline-none focus:ring-1 focus:ring-primary" />
        </div>
        <div className="flex border rounded-lg overflow-hidden">
          <button onClick={() => setViewMode("table")} className={`flex items-center gap-1 px-3 py-1.5 text-xs font-medium transition-colors ${viewMode === "table" ? "bg-primary text-primary-foreground" : "bg-card text-foreground hover:bg-muted"}`}><TableIcon size={13} /> Table</button>
          <button onClick={() => setViewMode("calendar")} className={`flex items-center gap-1 px-3 py-1.5 text-xs font-medium transition-colors ${viewMode === "calendar" ? "bg-primary text-primary-foreground" : "bg-card text-foreground hover:bg-muted"}`}><CalendarDays size={13} /> Calendar</button>
        </div>
        <button onClick={openNewManual} className="toolbar-btn-primary ml-auto"><Plus size={14} /> New Dispatch</button>
      </div>

      <Tabs defaultValue="dispatches">
        <TabsList>
          <TabsTrigger value="dispatches">Dispatch Log ({filtered.length})</TabsTrigger>
          <TabsTrigger value="flights">Station Flights ({stationFlights.length})</TabsTrigger>
        </TabsList>

        {/* Dispatch Log */}
        <TabsContent value="dispatches">
          {viewMode === "calendar" ? (
            <DispatchCalendarView dispatches={filtered.map(d => ({ ...d, flight_no: getDispatchFlightNo(d) }))} month={calMonth} onMonthChange={setCalMonth} onEdit={openEdit} />
          ) : (
          <div className="bg-card rounded-lg border overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr>{["#","FLIGHT","REG","AIRLINE","SERVICE TYPE","STAFF","SCHED TIME","ACTUAL TIME","DURATION","OT HRS","CHARGE","STATUS","ACTIONS"].filter(h => showCharges || h !== "CHARGE").map(h =>
                  <th key={h} className="data-table-header px-3 py-3 text-left whitespace-nowrap">{h}</th>
                )}</tr></thead>
                <tbody>
                  {pageData.length === 0 ? (
                    <tr><td colSpan={13} className="text-center py-16 text-muted-foreground">No dispatches found for this date/station</td></tr>
                  ) : pageData.map((d, i) => (
                    <tr key={d.id} className="data-table-row">
                      <td className="px-3 py-2.5 text-muted-foreground text-xs">{pagDispatches.start + i + 1}</td>
                      <td className="px-3 py-2.5 font-semibold text-foreground">{getDispatchFlightNo(d)}</td>
                      <td className="px-3 py-2.5 font-mono text-xs text-muted-foreground">{getDispatchReg(d) || "—"}</td>
                      <td className="px-3 py-2.5 text-muted-foreground">{d.airline}</td>
                      <td className="px-3 py-2.5 text-xs"><span className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-semibold ${getTypeBadgeClass(d.service_type)}`}>{d.service_type}</span></td>
                      <td className="px-3 py-2.5">
                        <span className="text-xs font-mono">{d.staff_count} staff</span>
                        {d.staff_names && <div className="text-xs text-muted-foreground truncate max-w-[120px]">{d.staff_names}</div>}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-xs text-muted-foreground">{d.scheduled_start}–{d.scheduled_end}</td>
                      <td className="px-3 py-2.5 font-mono text-xs">{d.actual_start && d.actual_end ? `${d.actual_start}–${d.actual_end}` : "—"}</td>
                      <td className="px-3 py-2.5 text-xs">{d.actual_duration_hours ? `${d.actual_duration_hours}h` : "—"}</td>
                      <td className="px-3 py-2.5">
                        {d.overtime_hours > 0 ? <span className="text-warning font-semibold text-xs">{d.overtime_hours}h</span> : <span className="text-xs text-muted-foreground">—</span>}
                      </td>
                      {showCharges && <td className="px-3 py-2.5 font-semibold text-success text-xs">${d.total_charge}</td>}
                      <td className="px-3 py-2.5"><span className={`text-xs font-medium px-2 py-0.5 rounded-full ${statusColors[d.status] || ""}`}>{d.status}</span></td>
                      <td className="px-3 py-2.5 flex gap-1.5">
                        <button onClick={() => openEdit(d)} className="text-info hover:text-info/80" title="Edit"><Eye size={13} /></button>
                        <button onClick={() => remove(d.id)} className="text-destructive hover:text-destructive/80" title="Delete"><Trash2 size={13} /></button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <TablePagination {...pagDispatches} />
          </div>
          )}
        </TabsContent>


        {/* Station Flights (assign from here) */}
        <TabsContent value="flights">
          <div className="bg-card rounded-lg border overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr>{["FLIGHT","SERVICE TYPE","ROUTE","STA","STD","A/C TYPE","REG","STATUS","ASSIGN"].map(h =>
                  <th key={h} className="data-table-header px-3 py-3 text-left whitespace-nowrap">{h}</th>
                )}</tr></thead>
                <tbody>
                  {pageFlights.length === 0 ? (
                    <tr><td colSpan={9} className="text-center py-16 text-muted-foreground">No flights at this station for the selected date</td></tr>
                  ) : pageFlights.map(f => {
                    const assigned = assignedFlightIds.has(f.id);
                    return (
                      <tr key={f.id} className={`data-table-row ${assigned ? "opacity-60" : ""}`}>
                        <td className="px-3 py-2.5 font-semibold text-foreground">{f.flight_no}</td>
                        <td className="px-3 py-2.5 text-xs"><span className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-semibold ${getTypeBadgeClass(f.clearance_type)}`}>{f.clearance_type}</span></td>
                        <td className="px-3 py-2.5 text-muted-foreground">{f.route}</td>
                        <td className="px-3 py-2.5 font-mono text-xs">{f.sta || "—"}</td>
                        <td className="px-3 py-2.5 font-mono text-xs">{f.std || "—"}</td>
                        <td className="px-3 py-2.5 text-xs">{f.aircraft_type}</td>
                        <td className="px-3 py-2.5 font-mono text-xs">{f.registration}</td>
                        <td className="px-3 py-2.5"><span className="text-xs font-medium">{f.status}</span></td>
                        <td className="px-3 py-2.5">
                          {assigned ? (
                            <span className="text-xs text-success font-medium">✔ Assigned</span>
                          ) : (
                            <button onClick={() => openNewFromFlight(f)} className="toolbar-btn-primary text-xs py-1"><Plus size={12} /> Assign</button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <TablePagination {...pagFlights} />
          </div>
        </TabsContent>
      </Tabs>

      {/* Dispatch Form Modal */}
      {showForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/40 backdrop-blur-sm">
          <div className="bg-card rounded-xl border shadow-2xl w-full max-w-2xl max-h-[92vh] overflow-y-auto m-4">
            <div className="sticky top-0 bg-card border-b px-6 py-4 flex items-center justify-between rounded-t-xl z-10">
              <h2 className="font-bold text-foreground text-lg">{editId ? "Edit Dispatch" : "New Dispatch Assignment"}</h2>
              <button onClick={() => { setShowForm(false); setEditId(null); }} className="p-1.5 hover:bg-muted rounded-full text-muted-foreground"><X size={18} /></button>
            </div>

            <div className="p-6 space-y-4">
              {/* Flight Info */}
              <div className="grid grid-cols-3 gap-4">
                <div><label className="text-xs font-semibold text-muted-foreground">Flight No</label>
                  <input className={inputCls} value={formData.flight_no || ""} onChange={e => updateFormField("flight_no", e.target.value)} /></div>
                <div><label className="text-xs font-semibold text-muted-foreground">Airline</label>
                  <select className={selectCls} value={formData.airline || ""} onChange={e => updateFormField("airline", e.target.value)}>
                    <option value="">Select Airline</option>
                    {[...airlines].sort((a, b) => a.name.localeCompare(b.name)).map(a => <option key={a.id} value={a.name}>{a.iata_code ? `${a.iata_code} — ` : ""}{a.name}</option>)}
                  </select></div>
                <div><label className="text-xs font-semibold text-muted-foreground">Service Type</label>
                  <select className={selectCls} value={formData.service_type || "Arrival"} onChange={e => updateFormField("service_type", e.target.value)}>
                    {(serviceCategory === "security" ? SERVICE_TYPES_SECURITY : SERVICE_TYPES_HANDLING).map(t => <option key={t}>{t}</option>)}
                  </select></div>
              </div>

              <div className="grid grid-cols-3 gap-4">
                <div><label className="text-xs font-semibold text-muted-foreground">Station</label>
                  <select className={selectCls} value={formData.station || (isStationScoped && userStation) || "CAI"} onChange={e => updateFormField("station", e.target.value)} disabled={isStationScoped}>
                    {stationsScoped.map(s => <option key={s.code} value={s.code}>{s.code}</option>)}
                  </select></div>
                <div><label className="text-xs font-semibold text-muted-foreground">Date</label>
                  <input type="date" className={inputCls} value={formData.flight_date || ""} onChange={e => updateFormField("flight_date", e.target.value)} /></div>
                <div><label className="text-xs font-semibold text-muted-foreground">Status</label>
                  <select className={selectCls} value={formData.status || "Pending"} onChange={e => updateFormField("status", e.target.value)}>
                    {DISPATCH_STATUSES.map(s => <option key={s}>{s}</option>)}
                  </select></div>
              </div>

              {/* Staff */}
              <div className="border-t pt-4">
                <h3 className="text-sm font-bold text-foreground mb-2 flex items-center gap-2"><Users size={14} /> Staff Assignment</h3>
                <div className="grid grid-cols-2 gap-4">
                  <div><label className="text-xs font-semibold text-muted-foreground">Staff Count</label>
                    <input type="number" className={inputCls} value={formData.staff_count || 0} onChange={e => updateFormField("staff_count", +e.target.value)} /></div>
                  <div><label className="text-xs font-semibold text-muted-foreground">Dispatched By</label>
                    <input className={inputCls} value={formData.dispatched_by || ""} onChange={e => updateFormField("dispatched_by", e.target.value)} placeholder="Supervisor name" /></div>
                </div>
                <div className="mt-3"><label className="text-xs font-semibold text-muted-foreground">Staff Names (comma-separated)</label>
                  <input className={inputCls} value={formData.staff_names || ""} onChange={e => updateFormField("staff_names", e.target.value)} placeholder="Ahmed Hassan, Omar Ali, ..." /></div>
              </div>

              {/* Time Tracking */}
              <div className="border-t pt-4">
                <h3 className="text-sm font-bold text-foreground mb-2 flex items-center gap-2"><Clock size={14} /> Time Tracking</h3>
                <div className="grid grid-cols-2 gap-4">
                  <div><label className="text-xs font-semibold text-muted-foreground">Scheduled Start</label>
                    <MaskedTimeInput className={inputCls} value={formData.scheduled_start || ""} onChange={v => updateFormField("scheduled_start", v)} /></div>
                  <div><label className="text-xs font-semibold text-muted-foreground">Scheduled End</label>
                    <MaskedTimeInput className={inputCls} value={formData.scheduled_end || ""} onChange={v => updateFormField("scheduled_end", v)} /></div>
                  <div><label className="text-xs font-semibold text-muted-foreground">Actual Start</label>
                    <MaskedTimeInput className={inputCls} value={formData.actual_start || ""} onChange={v => updateFormField("actual_start", v)} /></div>
                  <div><label className="text-xs font-semibold text-muted-foreground">Actual End</label>
                    <MaskedTimeInput className={inputCls} value={formData.actual_end || ""} onChange={v => updateFormField("actual_end", v)} /></div>
                </div>
                <div className="grid grid-cols-3 gap-4 mt-3">
                  <div><label className="text-xs font-semibold text-muted-foreground">Contract Duration (hrs)</label>
                    <input type="number" step="0.5" className={inputCls} value={formData.contract_duration_hours || 0} onChange={e => updateFormField("contract_duration_hours", +e.target.value)} /></div>
                  <div><label className="text-xs font-semibold text-muted-foreground">Actual Duration</label>
                    <input type="number" className={inputCls} value={formData.actual_duration_hours || 0} readOnly /></div>
                  <div><label className="text-xs font-semibold text-muted-foreground">Overtime Hours</label>
                    <input type="number" className={inputCls + (formData.overtime_hours && formData.overtime_hours > 0 ? " text-warning font-bold" : "")} value={formData.overtime_hours || 0} readOnly /></div>
                </div>
              </div>

              {/* Charges */}
              {showCharges && <div className="border-t pt-4">
                <h3 className="text-sm font-bold text-foreground mb-2">Charges (auto-calculated from contract)</h3>
                <div className="grid grid-cols-4 gap-4">
                  <div><label className="text-xs font-semibold text-muted-foreground">Base Fee</label>
                    <input type="number" className={inputCls} value={formData.base_fee || 0} onChange={e => updateFormField("base_fee", +e.target.value)} /></div>
                  <div><label className="text-xs font-semibold text-muted-foreground">Service Rate</label>
                    <input type="number" className={inputCls} value={formData.service_rate || 0} onChange={e => updateFormField("service_rate", +e.target.value)} /></div>
                  <div><label className="text-xs font-semibold text-muted-foreground">OT Rate ($/hr/staff)</label>
                    <input type="number" className={inputCls} value={formData.overtime_rate || 0} onChange={e => updateFormField("overtime_rate", +e.target.value)} /></div>
                  <div><label className="text-xs font-semibold text-muted-foreground">Total Charge</label>
                    <input type="number" className={inputCls + " font-bold text-success"} value={formData.total_charge || 0} readOnly /></div>
                </div>
              </div>}

              {/* Notes */}
              <div><label className="text-xs font-semibold text-muted-foreground">Notes</label>
                <textarea className={inputCls + " resize-none"} rows={2} value={formData.notes || ""} onChange={e => updateFormField("notes", e.target.value)} /></div>
            </div>

            <div className="sticky bottom-0 bg-card border-t px-6 py-4 flex gap-3 justify-end rounded-b-xl">
              <button onClick={() => { setShowForm(false); setEditId(null); }} className="toolbar-btn-outline">Cancel</button>
              <button onClick={saveForm} disabled={isAdding || isUpdating} className="toolbar-btn-primary">
                {isAdding || isUpdating ? "Saving…" : editId ? "Update" : "Create Dispatch"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
