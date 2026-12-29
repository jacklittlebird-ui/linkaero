import { useState, useRef, useCallback, useEffect, useMemo } from "react";
import { format } from "date-fns";
import {
  FileBarChart2, X, Plane, Clock, Users, DollarSign, UtensilsCrossed,
  BedDouble, Fuel, Plus, Trash2, Building2, CalendarIcon
} from "lucide-react";
import { useSupabaseTable } from "@/hooks/useSupabaseQuery";
import { useDelayCodesRef } from "@/data/referenceData";
import { useQuery } from "@tanstack/react-query";
import { Constants } from "@/integrations/supabase/types";
import {
  ReportFormData, ReportTab, REPORT_TABS, FLIGHT_STATUSES,
  CateringLineItem, HotacLineItem, FuelLineItem, DelayEntry
} from "./ReportFormTypes";
import { SKD_TYPES } from "@/components/clearances/ClearanceTypes";
import PipelineStepper, { derivePipelineStage } from "./PipelineStepper";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { useChannel } from "@/contexts/ChannelContext";
import { useUserStation } from "@/contexts/UserStationContext";
import { startSaveTimer } from "@/lib/saveTiming";

import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import HandlingWorkOrderTab from "./HandlingWorkOrderTab";
import { parseWorkOrder, stationToIata } from "@/lib/handlingWorkOrders";
import { billingForServiceTypeChange, clearAuthorityCharges, isContractOnlyAirline, parseAirlineBilling } from "@/lib/airlineHandlingBilling";
import { durationToMinutes, isClockTime, maskDuration, minutesToDuration } from "@/lib/duration";
import { useAirlineHandlingContract } from "@/hooks/useAirlineHandlingTerms";
import { AirlineBillingCard } from "./AirlineBillingCard";
import { useVendorRates } from "@/hooks/useVendorRates";
import { seasonalAirportCharge } from "@/lib/handlingVendorCost";
import OperatorSelect from "./OperatorSelect";
import { canSeeCharges } from "@/lib/chargeVisibility";
import { isOperatorLocked } from "@/lib/operatorLock";
import { formatTimeInput } from "@/components/ui/masked-time-input";
import { HANDLING_CLEARANCE_TYPES } from "@/components/clearances/ClearanceTypes";

const currencyOptions = ["USD", "EUR", "EGP"] as const;

const stationOptions = [
  { name: "Cairo", vendor: "Cairo Airport Company" },
  { name: "Hurghada", vendor: "Egyptian Airports" },
  { name: "Sharm El Sheikh", vendor: "Egyptian Airports" },
  { name: "Luxor", vendor: "Egyptian Airports" },
  { name: "Aswan", vendor: "Egyptian Airports" },
  { name: "Alexandria", vendor: "Egyptian Airports" },
  { name: "Asyut", vendor: "Egyptian Airports" },
  { name: "Sohag", vendor: "Egyptian Airports" },
  { name: "Sphinx", vendor: "Egyptian Airports" },
  { name: "New Capital", vendor: "Egyptian Airports" },
  { name: "El Alamein", vendor: "Egyptian Airports" },
  { name: "Marsa Alam", vendor: "Egyptian Airports" },
];

const iataToStationName: Record<string, string> = {
  "CAI": "Cairo",
  "ALY": "Alexandria",
  "HBE": "Alexandria", // legacy code, kept for old records
  "HRG": "Hurghada",
  "SSH": "Sharm El Sheikh",
  "LXR": "Luxor",
  "ASW": "Aswan",
  "ATZ": "Asyut",
  "RMF": "Marsa Alam",
  "HMB": "Sohag",
  "SPX": "Sphinx",
  "CCE": "New Capital",
  "DBB": "El Alamein",
};

interface AirportChargeRow {
  id: string; vendor_name: string; mtow: string;
  landing_day: number; landing_night: number;
  parking_day: number; parking_night: number;
  housing: number; air_navigation: number;
}

const inputCls = "text-sm border rounded px-2.5 py-2 bg-card text-foreground focus:outline-none focus:ring-1 focus:ring-primary placeholder:text-muted-foreground w-full";
const selectCls = "text-sm border rounded px-2.5 py-2 bg-card text-foreground focus:outline-none focus:ring-1 focus:ring-primary w-full";
const readOnlyCls = "text-sm border rounded px-2.5 py-2 bg-muted text-foreground w-full";

function FormField({ label, children }: { label: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">{label}</label>
      {children}
    </div>
  );
}

function Section({ title, icon, accent = "text-primary", iconBg = "bg-primary/10", children, right }: {
  title: string;
  icon?: React.ReactNode;
  accent?: string;
  iconBg?: string;
  children: React.ReactNode;
  right?: React.ReactNode;
}) {
  return (
    <div className="rounded-xl border bg-card shadow-sm overflow-hidden">
      <div className="flex items-center justify-between gap-2 px-4 py-2.5 border-b bg-muted/30">
        <h3 className={`text-xs font-bold uppercase tracking-wider flex items-center gap-2 ${accent}`}>
          {icon && <span className={`h-6 w-6 rounded-md ${iconBg} ${accent} flex items-center justify-center`}>{icon}</span>}
          {title}
        </h3>
        {right}
      </div>
      <div className="p-4">{children}</div>
    </div>
  );
}

/** Convert ISO string (yyyy-mm-dd) to Date or undefined */
function toDate(val: string | null | undefined): Date | undefined {
  if (!val) return undefined;
  const d = new Date(val);
  return isNaN(d.getTime()) ? undefined : d;
}

/** Convert Date to ISO string (yyyy-mm-dd) for storage */
function toISO(d: Date | undefined): string {
  if (!d) return "";
  return format(d, "yyyy-MM-dd");
}

/** Display date as DD/MM/YYYY */
function displayDate(val: string | null | undefined): string {
  if (!val) return "";
  const d = new Date(val);
  if (isNaN(d.getTime())) return "";
  return format(d, "dd/MM/yyyy");
}

function DatePickerField({ label, value, onChange, readOnly }: { label: string; value: string; onChange: (v: string) => void; readOnly?: boolean }) {
  const [open, setOpen] = useState(false);
  if (readOnly) {
    return (
      <FormField label={label}>
        <input className={readOnlyCls} value={displayDate(value)} readOnly />
      </FormField>
    );
  }
  return (
    <FormField label={label}>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button variant="outline" className={cn("w-full justify-start text-left font-normal text-sm h-[38px]", !value && "text-muted-foreground")}>
            <CalendarIcon className="mr-2 h-4 w-4" />
            {value ? displayDate(value) : "DD/MM/YYYY"}
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-auto p-0" align="start">
          <Calendar
            mode="single"
            selected={toDate(value)}
            onSelect={(d) => { onChange(toISO(d)); setOpen(false); }}
            initialFocus
            className={cn("p-3 pointer-events-auto")}
          />
        </PopoverContent>
      </Popover>
    </FormField>
  );
}

function TimeField({ label, value, onChange, readOnly }: { label: string; value: string; onChange?: (v: string) => void; readOnly?: boolean }) {
  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!onChange) return;
    const prev = value || "";
    // Deleting the colon leaves the two hour digits so the value can be corrected.
    onChange(e.target.value.length < prev.length ? e.target.value.replace(/[^0-9:]/g, "").replace(/:$/, "") : formatTimeInput(e.target.value, prev));
  };
  return (
    <FormField label={label}>
      <input
        className={readOnly ? readOnlyCls : inputCls}
        value={value || ""}
        onChange={handleChange}
        readOnly={readOnly}
        inputMode="numeric"
        maxLength={5}
      />
    </FormField>
  );
}

/** Delay length typed as HH:MM and kept as minutes. */
function DelayDurationField({ minutes, onChange }: { minutes: number; onChange: (minutes: number) => void }) {
  const [text, setText] = useState(minutesToDuration(minutes));
  useEffect(() => {
    setText(t => ((durationToMinutes(t) ?? 0) === (minutes || 0) ? t : minutesToDuration(minutes)));
  }, [minutes]);
  const invalid = text.length === 5 && durationToMinutes(text) === null;
  return (
    <FormField label="Timing (HH:MM)">
      <input
        className={`${inputCls} ${invalid ? "border-destructive" : ""}`}
        inputMode="numeric" maxLength={5} aria-invalid={invalid} value={text}
        onBlur={() => { if (text && durationToMinutes(text) === null) { toast.error("Timing must be a valid HH:MM value"); setText(minutesToDuration(minutes)); } }}
        onChange={e => {
          const next = maskDuration(e.target.value);
          setText(next);
          const mins = durationToMinutes(next);
          if (mins !== null) onChange(mins); else if (!next) onChange(0);
        }}
      />
    </FormField>
  );
}

function isNightTime(timeStr: string, dateStr: string): boolean {
  if (!timeStr || !dateStr) return false;
  const [h] = timeStr.split(":").map(Number);
  if (isNaN(h)) return false;
  const month = new Date(dateStr).getMonth() + 1;
  return month >= 4 && month <= 10 ? (h >= 17 || h < 3) : (h >= 16 || h < 4);
}

function autoDayNight(td: string, arrivalDate: string): "D" | "N" {
  return (!td || !arrivalDate) ? "D" : isNightTime(td, arrivalDate) ? "N" : "D";
}

function calcGroundTime(co: string, ob: string): string {
  if (!co || !ob) return "";
  const [ch, cm] = co.split(":").map(Number);
  const [oh, om] = ob.split(":").map(Number);
  if (isNaN(ch) || isNaN(cm) || isNaN(oh) || isNaN(om)) return "";
  let diff = (oh * 60 + om) - (ch * 60 + cm);
  if (diff < 0) diff += 24 * 60;
  return `${Math.floor(diff / 60)}:${String(diff % 60).padStart(2, "0")}`;
}

function timeDiffMinutes(t1: string, t2: string): number {
  if (!t1 || !t2) return 0;
  const [h1, m1] = t1.split(":").map(Number);
  const [h2, m2] = t2.split(":").map(Number);
  if ([h1, m1, h2, m2].some(isNaN)) return 0;
  let diff = (h2 * 60 + m2) - (h1 * 60 + m1);
  if (diff < 0) diff += 24 * 60;
  return diff;
}

/**
 * Determine if a given minute-of-day falls in the NIGHT window.
 * Apr–Oct: Night = 17:00–03:00 (next day)
 * Nov–Mar: Night = 16:00–04:00 (next day)
 */
function isNightMinute(minuteOfDay: number, month: number): boolean {
  // Normalize to 0–1439
  const m = ((minuteOfDay % 1440) + 1440) % 1440;
  if (month >= 4 && month <= 10) {
    // Night: 17:00 (1020) to 03:00 (180) next day
    return m >= 1020 || m < 180;
  }
  // Night: 16:00 (960) to 04:00 (240) next day
  return m >= 960 || m < 240;
}

/**
 * Calculate parking day/night hours using the rule:
 * "The START of each billable hour determines if the ENTIRE hour is Day or Night."
 * Billable window: C/O + 2h grace → min(O/B, C/O + 12h), max 10 billable hours.
 */
function calcParkingHours(co: string, ob: string, arrivalDate: string): { dayHours: number; nightHours: number } {
  if (!co || !ob || !arrivalDate) return { dayHours: 0, nightHours: 0 };
  const [ch, cm] = co.split(":").map(Number);
  const [oh, om] = ob.split(":").map(Number);
  if ([ch, cm, oh, om].some(isNaN)) return { dayHours: 0, nightHours: 0 };

  const coMin = ch * 60 + cm;
  let obMin = oh * 60 + om;
  if (obMin <= coMin) obMin += 24 * 60; // overnight

  const parkStart = coMin + 120; // after 2h grace
  const parkEndMax = coMin + 720; // max 10 billable hours
  const parkEnd = Math.min(obMin, parkEndMax);
  if (parkEnd <= parkStart) return { dayHours: 0, nightHours: 0 };

  const month = new Date(arrivalDate).getMonth() + 1;
  const totalBillableMin = parkEnd - parkStart;
  const totalHours = Math.ceil(totalBillableMin / 60);

  let dayHours = 0;
  let nightHours = 0;

  for (let h = 0; h < totalHours; h++) {
    const hourStartMin = parkStart + h * 60;
    if (isNightMinute(hourStartMin, month)) {
      nightHours++;
    } else {
      dayHours++;
    }
  }

  return { dayHours, nightHours };
}

interface Props {
  data: Partial<ReportFormData>;
  onChange: (d: Partial<ReportFormData>) => void;
  onSave: () => void;
  onCancel: () => void;
  title: string;
  clearanceStatus?: string;
  /** When true, all fields are read-only and Save is hidden. Used by Operations review. */
  reviewMode?: boolean;
  /** When true, form is strictly read-only (no editable fields, no save/approve/reject). Used by Station "View" action. */
  viewOnly?: boolean;
  /** Operations review actions */
  onApprove?: (comment: string) => void;
  onReject?: (comment: string) => void;
}

const tabIcons: Record<ReportTab, React.ReactNode> = {
  "flight": <Plane size={14} />,
  "passengers": <Users size={14} />,
  "timing": <Clock size={14} />,
  "civil-aviation": <DollarSign size={14} />,
  "handling": <Plane size={14} />,
  "catering": <UtensilsCrossed size={14} />,
  "hotac": <BedDouble size={14} />,
  "fuel-handling": <Fuel size={14} />,
};

export default function TabbedReportForm({ data, onChange, onSave, onCancel, title, clearanceStatus, reviewMode = false, viewOnly = false, onApprove, onReject }: Props) {
  // Any locked state disables field edits + hides Save. Review mode keeps a small allow-list (operator, skdType); view-only locks everything.
  const isLocked = reviewMode || viewOnly;
  const reviewEditable = reviewMode && !viewOnly;
  const { activeChannel } = useChannel();
  const { station: userStation, isStationScoped } = useUserStation();
  const lockedStationName = useMemo(() => {
    if (!isStationScoped || !userStation) return null;
    return iataToStationName[userStation] || userStation;
  }, [isStationScoped, userStation]);
  useEffect(() => {
    if (lockedStationName && data.station !== lockedStationName) {
      onChange({ ...data, station: lockedStationName });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lockedStationName]);
  const [activeTab, setActiveTab] = useState<ReportTab>("flight");
  // Airlines billed only through their handling contract carry no civil aviation or passenger-fee charges.
  const contractOnly = isContractOnlyAirline(data.operator);
  // Fees and totals are for the accounts portals only.
  const showCharges = canSeeCharges(activeChannel);
  const [openedOperator] = useState(data.operator);
  const operatorLocked = isOperatorLocked(activeChannel, openedOperator);
  const visibleTabs = REPORT_TABS.filter(t => !(contractOnly && t.key === "civil-aviation"));
  useEffect(() => {
    if (contractOnly && activeTab === "civil-aviation") setActiveTab("flight");
  }, [contractOnly, activeTab]);
  // The flight-joined view predates handling_work_order, so load it from the report row directly.
  const { data: storedWorkOrder } = useQuery({
    queryKey: ["service_report_handling_work_order", data.id],
    enabled: !!data.id,
    queryFn: async () => {
      const { data: row, error } = await supabase.from("service_reports").select("handling_work_order,airline_billing").eq("id", data.id!).maybeSingle();
      if (error) throw error;
      return row ?? null;
    },
  });
  useEffect(() => {
    if (!storedWorkOrder) return;
    const next = { ...data };
    let changed = false;
    if (storedWorkOrder.handling_work_order && !data.handlingWorkOrder?.provider) { next.handlingWorkOrder = parseWorkOrder(storedWorkOrder.handling_work_order); changed = true; }
    if (storedWorkOrder.airline_billing && !data.airlineBilling) { next.airlineBilling = parseAirlineBilling(storedWorkOrder.airline_billing); changed = true; }
    if (changed) onChange(next);
  }, [storedWorkOrder]); // eslint-disable-line react-hooks/exhaustive-deps
  const { contract: airlineContract, isLoading: airlineContractLoading } = useAirlineHandlingContract(data.operator);

  const [reviewComment, setReviewComment] = useState<string>(data.reviewComment || "");

  type DelayCodeRow = { id: string; code: string; description: string; category: string; responsible: string; impact_level: string; avg_minutes: number; active: boolean };
  const { data: delayCodes } = useDelayCodesRef() as { data: DelayCodeRow[] | undefined };
  const { data: airportCharges } = useSupabaseTable<AirportChargeRow>("airport_charges", { orderBy: "created_at", ascending: true });
  // Marsa Alam airport's seasonal landing / parking prices (vendor price list "emak").
  const emak = useVendorRates("emak");

  // Look up invoice status for this flight so the Receivables pipeline step
  // only marks complete when the invoice is fully Paid.
  const formFlightRef = String(data.flightNo || "").trim().toUpperCase();
  const { data: formInvoiceRows = [] } = useQuery({
    queryKey: ["invoice_for_pipeline_handling", formFlightRef],
    queryFn: async () => {
      if (!formFlightRef) return [];
      const { data: rows, error } = await supabase
        .from("invoices")
        .select("status")
        .eq("flight_ref", formFlightRef)
        .neq("status", "Cancelled");
      if (error) throw error;
      return rows || [];
    },
    enabled: !!formFlightRef && !!data.id,
  });
  const formInvoiceStatus: "none" | "issued" | "paid" = useMemo(() => {
    const rows = (formInvoiceRows as any[]) || [];
    if (rows.length === 0) return "none";
    const anyPaid = rows.some((r) => String(r.status || "").toLowerCase() === "paid");
    return anyPaid ? "paid" : "issued";
  }, [formInvoiceRows]);

  const lookupMtowByReg = useCallback(async (reg: string) => {
    if (!reg || reg.length < 2) return;
    const { data: aircraft } = await supabase
      .from("aircrafts")
      .select("mtow")
      .eq("registration", reg.toUpperCase())
      .limit(1)
      .maybeSingle();
    if (aircraft && aircraft.mtow) {
      const updated = { ...data, registration: reg, mtow: `${aircraft.mtow}` };
      recalcFinancials(updated);
      onChange(updated);
    }
  }, [data, onChange]);

  // Times as they were when this report was opened (empty for a new report).
  const openedTimes = useRef<Record<string, string>>(data.id ? {
    "STA": data.sta || "", "STD": data.std || "", "Touch Down (T/D)": data.td || "", "Chocks On (C/O)": data.co || "",
    "Chocks Off (O/B)": data.ob || "", "Take Off (T/O)": data.to || "",
  } : {});

  const handleSave = useCallback(async () => {
    const timer = startSaveTimer(`ServiceReport${reviewMode ? ":Review" : ":Full"}`);
    timer.markClick();
    const op = (data.operator || "").trim();
    const skd = (data.skdType || "").trim();
    if (!op) {
      toast.error("Airline (Account / Operator) is required");
      setActiveTab("flight");
      timer.finish("validation_error");
      return;
    }
    if (!skd) {
      toast.error("SKD Type is required");
      setActiveTab("flight");
      timer.finish("validation_error");
      return;
    }
    const times: [string, string | undefined, ReportTab][] = [
      ["STA", data.sta, "flight"], ["STD", data.std, "flight"],
      ["Touch Down (T/D)", data.td, "timing"], ["Chocks On (C/O)", data.co, "timing"],
      ["Chocks Off (O/B)", data.ob, "timing"], ["Take Off (T/O)", data.to, "timing"],
    ];
    // Times already stored are left alone; only a time typed or changed here must be a full HH:MM.
    const opened = openedTimes.current;
    const badTime = times.find(([label, v]) => !!v && v !== opened[label] && !isClockTime(v));
    if (badTime) {
      toast.error(`${badTime[0]} must be a valid time in HH:MM format`);
      setActiveTab(badTime[2]);
      timer.finish("validation_error");
      return;
    }
    timer.markRequestSent();
    try {
      await timer.timeDb("onSave (parent persist)", () => Promise.resolve(onSave()));
      timer.finish("success");
    } catch (e) {
      timer.finish("error", { message: (e as any)?.message });
      throw e;
    }
  }, [data.operator, data.skdType, data.sta, data.std, data.td, data.co, data.ob, data.to, onSave, reviewMode]);

  const set = (key: keyof ReportFormData, val: any) => {
    if (viewOnly) return;
    if (key === "operator" && operatorLocked) return;
    if (reviewMode && key !== "operator" && key !== "skdType") return;
    const updated = { ...data, [key]: val };
    if (key === "handlingType" && val !== data.handlingType) {
      updated.airlineBilling = billingForServiceTypeChange(data.airlineBilling);
    }
    if (key === "co" || key === "ob") {
      updated.groundTime = calcGroundTime(
        key === "co" ? val : (data.co || ""),
        key === "ob" ? val : (data.ob || "")
      );
    }
    // Recalc financials on relevant changes
    const financialKeys: (keyof ReportFormData)[] = ["mtow", "station", "td", "co", "ob", "to", "arrivalDate"];
    const paxKeys: (keyof ReportFormData)[] = ["foreignPaxOut", "egyptianPaxOut", "infantOut"];
    if (financialKeys.includes(key) || paxKeys.includes(key) || key === "handlingFee" || key === "operator") {
      recalcFinancials(updated);
    }
    onChange(updated);
  };

  const recalcFinancials = (d: Partial<ReportFormData>) => {
    // Total on Board & Total Foreign Pax OUT
    d.totalDepartingPax = (d.foreignPaxOut || 0) + (d.infantOut || 0);
    d.totalForeignPaxOut = Math.max(0, d.totalDepartingPax - (d.egyptianPaxOut || 0));
    const totalOnBoard = d.totalDepartingPax || 0;
    d.estimatedForeignBill = +(totalOnBoard * 28).toFixed(2);
    d.estimatedLocalBill = +(totalOnBoard * 115).toFixed(2);
    d.intDeparturePaxTax = +(totalOnBoard * 25).toFixed(2);
    d.developingSecSysCharge = +(totalOnBoard * 2).toFixed(2);
    d.sitaCute = +(totalOnBoard * 1).toFixed(2);
    d.stateResourceDevFee = +(totalOnBoard * 100).toFixed(2);
    d.policeServiceFee = +(totalOnBoard * 15).toFixed(2);

    if (isContractOnlyAirline(d.operator)) {
      clearAuthorityCharges(d);
      d.totalCost = +((d.handlingFee || 0) + (d.fuelCharge || 0) + (d.cateringCharge || 0) + (d.hotacCharge || 0)).toFixed(2);
      return;
    }

    // The total always follows the fee, even when no airport tariff can be worked out.
    const sumTotal = () => {
      d.totalCost = +((d.civilAviationFee || 0) + (d.handlingFee || 0) + (d.airportCharge || 0)
        + (d.fuelCharge || 0) + (d.cateringCharge || 0) + (d.hotacCharge || 0)).toFixed(2);
    };
    const mtowStr = d.mtow || "";
    const tonMatch = mtowStr.match(/(\d+)/);
    if (!tonMatch) { sumTotal(); return; }
    const ton = parseInt(tonMatch[1]);
    const station = d.station || "Cairo";
    const vendor = stationOptions.find(s => s.name === station)?.vendor || "Egyptian Airports";
    const listed = airportCharges.find(c => c.vendor_name === vendor && c.mtow === `${ton} TON`);
    if (!listed) { sumTotal(); return; }
    const seasonal = stationToIata(station) === "RMF" ? seasonalAirportCharge(emak.rates, emak.contract, ton, d.arrivalDate || "") : null;
    const charge = seasonal ? { ...listed, ...seasonal } : listed;
    const isNight = isNightTime(d.td || "", d.arrivalDate || "");
    const landingFee = isNight ? charge.landing_night : charge.landing_day;
    const groundMin = timeDiffMinutes(d.co || "", d.ob || "");

    d.landingCharge = +landingFee.toFixed(2);
    let civTotal = landingFee;
    const isCairo = station === "Cairo";
    if (isCairo && groundMin > 10 * 60) {
      // Cairo: >10h ground time = housing only, no parking
      const days = Math.ceil(groundMin / (24 * 60));
      d.housingDays = days;
      d.housingCharge = +(charge.housing * days).toFixed(2);
      d.parkingCharge = 0;
      d.parkingDayHours = 0;
      d.parkingNightHours = 0;
      d.totalParkingHours = 0;
      civTotal += d.housingCharge;
    } else if (groundMin > 2 * 60) {
      // Calculate day/night overlap in minutes, then round up each to whole hours
      const { dayHours, nightHours } = calcParkingHours(d.co || "", d.ob || "", d.arrivalDate || "");
      // Charge = dayHours × day_rate + nightHours × night_rate
      d.parkingCharge = +((dayHours * charge.parking_day) + (nightHours * charge.parking_night)).toFixed(2);
      if (seasonal && d.parkingCharge > 0) d.parkingCharge = Math.max(d.parkingCharge, seasonal.parking_min);
      d.parkingNightHours = nightHours;
      d.parkingDayHours = dayHours;
      d.totalParkingHours = nightHours + dayHours;
      d.housingCharge = 0;
      d.housingDays = 0;
      civTotal += d.parkingCharge;
    } else {
      d.parkingCharge = 0;
      d.parkingDayHours = 0;
      d.parkingNightHours = 0;
      d.totalParkingHours = 0;
      d.housingCharge = 0;
      d.housingDays = 0;
    }
    d.civilAviationFee = +civTotal.toFixed(2);
    d.airportCharge = +landingFee.toFixed(2);

    sumTotal();
  };

  useEffect(() => {
    if (!airportCharges.length && !isContractOnlyAirline(data.operator)) return;
    const recalculated = { ...data };
    recalcFinancials(recalculated);

    const numericFields: (keyof ReportFormData)[] = [
      "landingCharge",
      "parkingCharge",
      "housingCharge",
      "housingDays",
      "civilAviationFee",
      "airportCharge",
      "totalParkingHours",
      "parkingNightHours",
      "parkingDayHours",
      "totalCost",
      "totalDepartingPax",
      "totalForeignPaxOut",
      "estimatedForeignBill",
      "estimatedLocalBill",
      "intDeparturePaxTax",
      "developingSecSysCharge",
      "sitaCute",
      "stateResourceDevFee",
      "policeServiceFee",
    ];

    const hasChanges = numericFields.some((field) => (recalculated[field] || 0) !== (data[field] || 0));
    if (hasChanges) onChange(recalculated);
  }, [airportCharges, emak.rates, data, onChange]);

  const delays = data.delays || [];
  const setDelay = (index: number, field: keyof DelayEntry, val: any) => {
    const newDelays = [...delays];
    newDelays[index] = { ...newDelays[index], [field]: val };
    if (field === "code") {
      const found = delayCodes.find(dc => dc.code === val);
      newDelays[index].explanation = found?.description || "";
    }
    onChange({ ...data, delays: newDelays });
  };

  // Line item helpers
  const addCateringLine = () => {
    const items = [...(data.cateringItems || []), { catering_item: "", supplier: "", quantity: 0, price_per_unit: 0, total: 0 }];
    onChange({ ...data, cateringItems: items });
  };
  const setCateringLine = (i: number, field: keyof CateringLineItem, val: any) => {
    const items = [...(data.cateringItems || [])];
    items[i] = { ...items[i], [field]: val };
    if (field === "quantity" || field === "price_per_unit") {
      items[i].total = items[i].quantity * items[i].price_per_unit;
    }
    const cateringCharge = items.reduce((s, item) => s + item.total, 0);
    onChange({ ...data, cateringItems: items, cateringCharge });
  };
  const removeCateringLine = (i: number) => {
    const items = (data.cateringItems || []).filter((_, idx) => idx !== i);
    const cateringCharge = items.reduce((s, item) => s + item.total, 0);
    onChange({ ...data, cateringItems: items, cateringCharge });
  };

  const addHotacLine = () => {
    const items = [...(data.hotacItems || []), { hotel_name: "", room_classification: "", type_of_service: "", quantity: 0, price_per_night: 0, total: 0 }];
    onChange({ ...data, hotacItems: items });
  };
  const setHotacLine = (i: number, field: keyof HotacLineItem, val: any) => {
    const items = [...(data.hotacItems || [])];
    items[i] = { ...items[i], [field]: val };
    if (field === "quantity" || field === "price_per_night") {
      items[i].total = items[i].quantity * items[i].price_per_night;
    }
    const hotacCharge = items.reduce((s, item) => s + item.total, 0);
    onChange({ ...data, hotacItems: items, hotacCharge });
  };
  const removeHotacLine = (i: number) => {
    const items = (data.hotacItems || []).filter((_, idx) => idx !== i);
    const hotacCharge = items.reduce((s, item) => s + item.total, 0);
    onChange({ ...data, hotacItems: items, hotacCharge });
  };

  const addFuelLine = () => {
    const items = [...(data.fuelItems || []), { fuel_type: "", supplier: "", quantity: 0, price_per_unit: 0, total: 0 }];
    onChange({ ...data, fuelItems: items });
  };
  const setFuelLine = (i: number, field: keyof FuelLineItem, val: any) => {
    const items = [...(data.fuelItems || [])];
    items[i] = { ...items[i], [field]: val };
    if (field === "quantity" || field === "price_per_unit") {
      items[i].total = items[i].quantity * items[i].price_per_unit;
    }
    const fuelCharge = items.reduce((s, item) => s + item.total, 0);
    onChange({ ...data, fuelItems: items, fuelCharge });
  };
  const removeFuelLine = (i: number) => {
    const items = (data.fuelItems || []).filter((_, idx) => idx !== i);
    const fuelCharge = items.reduce((s, item) => s + item.total, 0);
    onChange({ ...data, fuelItems: items, fuelCharge });
  };

  const flightLabel = data.flightNo ? `${data.flightNo}` : "New Report";
  const routeLabel = data.route || "";

  const totalCostPreview = ((data.civilAviationFee || 0) + (data.handlingFee || 0) + (data.airportCharge || 0)
    + (data.fuelCharge || 0) + (data.cateringCharge || 0) + (data.hotacCharge || 0)).toFixed(2);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/50 backdrop-blur-sm p-4">
      <div className="bg-card rounded-2xl border shadow-2xl w-full max-w-6xl max-h-[95vh] overflow-hidden flex flex-col modal-panel">
        {/* Header — gradient with summary chips */}
        <div className="relative bg-gradient-to-r from-primary/10 via-primary/5 to-accent/10 border-b px-8 py-7">
          <div className="flex items-start justify-between gap-6">
            <div className="flex items-center gap-4 min-w-0">
              <div className="h-16 w-16 rounded-2xl bg-primary/15 text-primary flex items-center justify-center shrink-0 ring-1 ring-primary/20">
                <FileBarChart2 size={28} />
              </div>
              <div className="min-w-0">
                <h2 className="font-bold text-foreground text-2xl leading-tight truncate">{title}</h2>
                <div className="flex items-center flex-wrap gap-x-3 gap-y-1 text-sm mt-1.5">
                  <span className="font-bold text-primary text-base">{flightLabel}</span>
                  {routeLabel && <span className="text-muted-foreground">· {routeLabel}</span>}
                  {data.station && <span className="text-muted-foreground">· {data.station}</span>}
                  {data.handlingType && (
                    <span className="px-2 py-0.5 rounded bg-primary/15 text-primary font-semibold text-xs">{data.handlingType}</span>
                  )}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {showCharges && <div className="hidden md:flex flex-col items-end px-4 py-2.5 rounded-xl bg-card/70 border">
                <span className="text-[11px] text-muted-foreground uppercase tracking-wider font-semibold">Total Cost</span>
                <span className="text-lg font-bold text-success">{data.currency || "USD"} {totalCostPreview}</span>
              </div>}
            </div>
          </div>
        </div>

        {/* Pipeline stepper - hidden in print/download views */}
        <div className="px-6 py-3 border-b bg-muted/30 flex items-center justify-center print:hidden no-print">
           <PipelineStepper
            currentStage={derivePipelineStage({
              isLinked: !!data.id,
              reviewStatus: data.reviewStatus || "pending",
              clearanceStatus: clearanceStatus,
              dispatchStatus: data.id ? "Completed" : "Pending",
              channel: activeChannel,
              invoiceStatus: formInvoiceStatus,
              formView: true,
              createdVia: (data as any).createdVia || (data as any).created_via,
            })}
            invoiceStatus={formInvoiceStatus}
            showPendingHint
          />
        </div>

        {/* Flight status bar */}
        <div className="px-6 py-2.5 border-b flex items-center gap-2 bg-muted/20">
          <span className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold mr-1">Status</span>
          {FLIGHT_STATUSES.map((s) => (
            <button
              key={s}
              onClick={() => set("flightStatus", s)}
                disabled={isLocked}
              className={`px-3 py-1 rounded-full text-xs font-semibold transition-all ${
                data.flightStatus === s
                  ? "bg-primary text-primary-foreground shadow-sm scale-[1.02]"
                  : "text-muted-foreground hover:text-foreground hover:bg-muted bg-card/60 border"
                } disabled:opacity-60 disabled:cursor-not-allowed`}
            >
              {s}
            </button>
          ))}
        </div>

        {/* Review Mode Banner */}
        {reviewMode && !viewOnly && (
          <div className="px-6 py-3 bg-info/10 border-b border-info/30 flex items-center justify-between gap-2 text-sm text-info">
            <span className="flex items-center gap-2"><Clock size={16} className="shrink-0" /><strong>Review Mode:</strong> Most fields are read-only. Operations can edit {!operatorLocked && <><strong>Airline</strong> and </>}<strong>SKD Type</strong> in the Flight tab, then click Save.</span>
            <button type="button" onClick={handleSave} className="toolbar-btn-primary h-8 shrink-0">Save Changes</button>
          </div>
        )}

        {/* Tab navigation */}
        <div className="px-4 pt-2 border-b flex flex-wrap gap-1 bg-card overflow-x-auto">
          {visibleTabs.map(t => (
            <button
              key={t.key}
              onClick={() => setActiveTab(t.key)}
              className={`relative flex items-center gap-1.5 px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap border-b-2 -mb-px ${
                activeTab === t.key
                  ? "text-primary border-primary"
                  : "text-muted-foreground hover:text-foreground border-transparent hover:border-border"
              }`}
            >
              <span className={activeTab === t.key ? "text-primary" : "text-muted-foreground"}>{tabIcons[t.key]}</span>
              {t.label}
            </button>
          ))}
        </div>

        {/* Tab content */}
        <div className={`flex-1 min-h-0 overflow-y-auto p-6 bg-muted/10 min-w-0 ${isLocked ? "[&_input:not([data-review-editable])]:!bg-muted/40 [&_select:not([data-review-editable])]:!bg-muted/40 [&_textarea:not([data-review-editable])]:!bg-muted/40 [&_input:not([data-review-editable])]:cursor-not-allowed [&_select:not([data-review-editable])]:cursor-not-allowed [&_textarea:not([data-review-editable])]:cursor-not-allowed [&_input:not([data-review-editable])]:pointer-events-none [&_select:not([data-review-editable])]:pointer-events-none [&_textarea:not([data-review-editable])]:pointer-events-none [&_button:not([data-review-editable])]:pointer-events-none [&_button:not([data-review-editable])]:opacity-60" : ""}`}>
          
          {activeTab === "flight" && (
            <div className="space-y-4">
              <Section title="Flight Info" icon={<Plane size={14} />}>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                  <OperatorSelect value={data.operator || ""} onChange={v => set("operator", v)} disabled={viewOnly || operatorLocked} reviewEditable={reviewEditable && !operatorLocked} />
                  <FormField label="Flight Number"><input className={inputCls} value={data.flightNo || ""} onChange={e => set("flightNo", e.target.value)} placeholder="TO123/4" /></FormField>
                  <FormField label="Station">
                    {lockedStationName ? (
                      <input className={readOnlyCls} value={lockedStationName} readOnly />
                    ) : (
                      <select className={selectCls} value={data.station || "Cairo"} onChange={e => set("station", e.target.value)}>
                        {stationOptions.map(s => <option key={s.name}>{s.name}</option>)}
                      </select>
                    )}
                  </FormField>
                  <FormField label="Route"><input className={inputCls} value={data.route || ""} onChange={e => set("route", e.target.value)} placeholder="ORY/CAI/ORY" /></FormField>
                  <FormField label="Reg No"><input className={inputCls} value={data.registration || ""} onChange={e => set("registration", e.target.value)} onBlur={e => lookupMtowByReg(e.target.value)} /></FormField>
                  <FormField label="A/C Type"><input className={inputCls} value={data.aircraftType || ""} onChange={e => set("aircraftType", e.target.value)} /></FormField>
                  <FormField label="MTOW"><input className={inputCls} value={data.mtow || ""} onChange={e => set("mtow", e.target.value)} /></FormField>
                  <FormField label="Config"><input type="number" className={inputCls} value={data.paxInAdultI || ""} onChange={e => set("paxInAdultI", +e.target.value)} /></FormField>
                  <TimeField label="STA" value={data.sta || ""} onChange={v => set("sta", v)} />
                  <TimeField label="STD" value={data.std || ""} onChange={v => set("std", v)} />
                  <DatePickerField label="Arrival Date" value={data.arrivalDate || ""} onChange={v => set("arrivalDate", v)} />
                  <DatePickerField label="Departure Date" value={data.departureDate || ""} onChange={v => set("departureDate", v)} />
                  <FormField label="Service Type">
                    <select aria-label="Service Type" className={selectCls} value={data.handlingType || "Turn Around"} onChange={e => set("handlingType", e.target.value)}>
                      {data.handlingType && !HANDLING_CLEARANCE_TYPES.includes(data.handlingType) && <option value={data.handlingType}>{data.handlingType}</option>}
                      {HANDLING_CLEARANCE_TYPES.map(h => <option key={h} value={h}>{h}</option>)}
                    </select>
                  </FormField>
                  <FormField label={<>SKD Type <span className="text-destructive">*</span></>}>
                    <select required aria-required="true" data-review-editable={reviewEditable ? "true" : undefined} className={`${selectCls} ${!(data.skdType || "").trim() ? "border-destructive/60" : ""}`} value={data.skdType || ""} onChange={e => set("skdType", e.target.value)}>
                      <option value="" disabled>Select SKD Type…</option>
                      {SKD_TYPES.map(s => <option key={s}>{s}</option>)}
                    </select>
                  </FormField>
                  <FormField label="Confirmation No"><input className={inputCls} value={data.confirmationNo || ""} onChange={e => set("confirmationNo", e.target.value)} /></FormField>
                  <FormField label="Performed By"><input className={inputCls} value={data.performedBy || ""} onChange={e => set("performedBy", e.target.value)} /></FormField>
                  {showCharges && !contractOnly && <FormField label="Currency">
                    <select className={selectCls} value={data.currency} onChange={e => set("currency", e.target.value as any)}>
                      {currencyOptions.map(c => <option key={c}>{c}</option>)}
                    </select>
                  </FormField>}
                </div>
              </Section>
              {!contractOnly && <Section title="Services & Tags" accent="text-accent" iconBg="bg-accent/10">
                <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                  <FormField label="Project Tags"><input className={inputCls} value={data.projectTags || ""} onChange={e => set("projectTags", e.target.value)} /></FormField>
                  <FormField label="Check-In System"><input className={inputCls} value={data.checkInSystem || ""} onChange={e => set("checkInSystem", e.target.value)} /></FormField>
                </div>
              </Section>}
            </div>
          )}

          {activeTab === "passengers" && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <Section title="Foreign Passengers" icon={<Users size={14} />}>
                  <div className="grid grid-cols-2 gap-4">
                    <FormField label="Foreign Pax IN"><input type="number" className={inputCls} value={data.foreignPaxIn || ""} onChange={e => set("foreignPaxIn", +e.target.value)} /></FormField>
                    <FormField label="Foreign Pax OUT"><input type="number" className={inputCls} value={data.foreignPaxOut || ""} onChange={e => set("foreignPaxOut", +e.target.value)} /></FormField>
                  </div>
                </Section>
                <Section title="Egyptian Passengers" icon={<Users size={14} />} accent="text-accent" iconBg="bg-accent/10">
                  <div className="grid grid-cols-2 gap-4">
                    <FormField label="Egyptian Pax IN"><input type="number" className={inputCls} value={data.egyptianPaxIn || ""} onChange={e => set("egyptianPaxIn", +e.target.value)} /></FormField>
                    <FormField label="Egyptian Pax OUT"><input type="number" className={inputCls} value={data.egyptianPaxOut || ""} onChange={e => set("egyptianPaxOut", +e.target.value)} /></FormField>
                  </div>
                </Section>
              </div>
              <Section title="Other" accent="text-muted-foreground" iconBg="bg-muted">
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                  <FormField label="Infant In"><input type="number" className={inputCls} value={data.infantIn || ""} onChange={e => set("infantIn", +e.target.value)} /></FormField>
                  <FormField label="Infant Out"><input type="number" className={inputCls} value={data.infantOut || ""} onChange={e => set("infantOut", +e.target.value)} /></FormField>
                  <FormField label="Crew"><input type="number" className={inputCls} value={data.crewCount || ""} onChange={e => set("crewCount", +e.target.value)} /></FormField>
                  <FormField label="PAX Transit"><input type="number" className={inputCls} value={data.paxTransit || ""} onChange={e => set("paxTransit", +e.target.value)} /></FormField>
                  <FormField label="Total on Board"><input type="number" className={readOnlyCls} value={data.totalDepartingPax || ""} readOnly /></FormField>
                  <FormField label="Total Foreign Pax OUT"><input type="number" className={readOnlyCls} value={data.totalForeignPaxOut || ""} readOnly /></FormField>
                </div>
              </Section>
              {!contractOnly && showCharges && <Section title="Estimated Billing (Preview Only)" icon={<DollarSign size={14} />} accent="text-success" iconBg="bg-success/10">
                <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                  <FormField label="Estimated Foreign Pax Bill (USD)"><input type="number" step="0.01" className={readOnlyCls} value={data.estimatedForeignBill || ""} readOnly /></FormField>
                  <FormField label="Estimated Local Pax Bill (EGP)"><input type="number" step="0.01" className={readOnlyCls} value={data.estimatedLocalBill || ""} readOnly /></FormField>
                  <FormField label="Int. Departure Pax Taxes (USD)"><input type="number" step="0.01" className={readOnlyCls} value={data.intDeparturePaxTax || ""} readOnly /></FormField>
                  <FormField label="Developing Sec. Sys Charges (USD)"><input type="number" step="0.01" className={readOnlyCls} value={data.developingSecSysCharge || ""} readOnly /></FormField>
                  <FormField label="SITA Cute (USD)"><input type="number" step="0.01" className={readOnlyCls} value={data.sitaCute || ""} readOnly /></FormField>
                  <FormField label="State Resource Dev. Fees (EGP)"><input type="number" step="0.01" className={readOnlyCls} value={data.stateResourceDevFee || ""} readOnly /></FormField>
                  <FormField label="Police Service Fees (EGP)"><input type="number" step="0.01" className={readOnlyCls} value={data.policeServiceFee || ""} readOnly /></FormField>
                </div>
              </Section>}
            </div>
          )}

          {activeTab === "timing" && (
            <div className="space-y-4">
              <Section title="Aircraft Movement Timings" icon={<Clock size={14} />} accent="text-info" iconBg="bg-info/10">
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                  <TimeField label="STA (Read-Only)" value={data.sta || ""} readOnly />
                  <TimeField label="STD (Read-Only)" value={data.std || ""} readOnly />
                  <TimeField label="Touch Down (T/D)" value={data.td || ""} onChange={v => set("td", v)} />
                  <TimeField label="Chocks On (C/O)" value={data.co || ""} onChange={v => set("co", v)} />
                  <TimeField label="Chocks Off (O/B)" value={data.ob || ""} onChange={v => set("ob", v)} />
                  <TimeField label="Take Off (T/O)" value={data.to || ""} onChange={v => set("to", v)} />
                </div>
              </Section>
              <Section title={contractOnly ? "Ground Time" : "Parking / Housing Duration"} accent="text-warning" iconBg="bg-warning/10">
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                  <FormField label="Landing Time">
                    <input className={readOnlyCls} value={autoDayNight(data.td || "", data.arrivalDate || "") === "D" ? "Day Landing" : "Night Landing"} readOnly />
                  </FormField>
                  <FormField label="Day / Night (auto)">
                    <span className={`inline-flex items-center px-2 py-2 rounded text-sm font-bold ${
                      autoDayNight(data.td || "", data.arrivalDate || "") === "N" ? "bg-info/15 text-info" : "bg-warning/15 text-warning"
                    }`}>
                      {autoDayNight(data.td || "", data.arrivalDate || "")}
                    </span>
                  </FormField>
                  <FormField label="Ground Time (HH:MM)"><input className={readOnlyCls} value={data.groundTime || calcGroundTime(data.co || "", data.ob || "")} readOnly /></FormField>
                  {!contractOnly && <>
                  <FormField label="Parking Day Hours"><input className={readOnlyCls} value={(() => { const mins = Math.round((data.parkingDayHours || 0) * 60); return mins > 0 ? `${Math.floor(mins / 60)}:${String(mins % 60).padStart(2, "0")}` : ""; })()} readOnly /></FormField>
                  <FormField label="Parking Night Hours"><input className={readOnlyCls} value={(() => { const mins = Math.round((data.parkingNightHours || 0) * 60); return mins > 0 ? `${Math.floor(mins / 60)}:${String(mins % 60).padStart(2, "0")}` : ""; })()} readOnly /></FormField>
                  <FormField label="Total Parking Time (Hrs)"><input className={readOnlyCls} value={(() => { const gt = data.groundTime || calcGroundTime(data.co || "", data.ob || ""); if (!gt) return ""; const [h, m] = gt.split(":").map(Number); if (isNaN(h) || isNaN(m)) return ""; const totalMin = Math.max(0, h * 60 + m - 120); return `${Math.floor(totalMin / 60)}:${String(totalMin % 60).padStart(2, "0")}`; })()} readOnly /></FormField>
                  <FormField label="Housing (Days)"><input type="number" step="0.01" className={readOnlyCls} value={data.housingDays || ""} readOnly /></FormField>
                  </>}
                </div>
              </Section>
              <Section title="Delay Codes (up to 4)" accent="text-destructive" iconBg="bg-destructive/10"
                right={delays.length < 4 ? (
                  <button onClick={() => onChange({ ...data, delays: [...delays, { code: "", timing: 0, explanation: "" }] })} className="toolbar-btn-outline text-xs"><Plus size={12} /> Add Delay</button>
                ) : null}
              >
                {delays.length === 0 && <p className="text-xs text-muted-foreground italic">No delays recorded.</p>}
                {delays.map((d, i) => (
                  <div key={i} className="grid grid-cols-[1fr_140px_2fr_auto] gap-2 mb-2 items-end">
                    <FormField label={`DLY Code ${i + 1}`}>
                      <select className={selectCls} value={d.code} onChange={e => setDelay(i, "code", e.target.value)}>
                        <option value="">— Select —</option>
                        {delayCodes.filter(dc => dc.active).map(dc => (
                          <option key={dc.id} value={dc.code}>{dc.code} – {dc.description.slice(0, 40)}</option>
                        ))}
                      </select>
                    </FormField>
                    <DelayDurationField minutes={d.timing || 0} onChange={m => setDelay(i, "timing", m)} />
                    <FormField label="Explanation">
                      <input className={readOnlyCls} value={d.explanation} readOnly />
                    </FormField>
                    <button onClick={() => onChange({ ...data, delays: delays.filter((_, idx) => idx !== i) })} className="p-1.5 text-destructive hover:text-destructive/80 mb-0.5"><X size={14} /></button>
                  </div>
                ))}
              </Section>
            </div>
          )}

          {activeTab === "civil-aviation" && (
            <div className="space-y-4">
              <Section title="Flight Details" icon={<Building2 size={14} />}>
                <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                  <FormField label="Flight No"><input className={readOnlyCls} value={data.flightNo || ""} readOnly /></FormField>
                  <FormField label="MTOW (Tons)"><input className={readOnlyCls} value={data.mtow || ""} readOnly /></FormField>
                  <FormField label="Station"><input className={readOnlyCls} value={data.station || ""} readOnly /></FormField>
                  <FormField label="Route"><input className={readOnlyCls} value={data.route || ""} readOnly /></FormField>
                  <DatePickerField label="Departure Date" value={data.departureDate || ""} onChange={() => {}} readOnly />
                </div>
              </Section>
              {showCharges && <Section title="Charges Summary" icon={<DollarSign size={14} />} accent="text-success" iconBg="bg-success/10"
                right={<span className="text-sm font-bold text-success">{data.currency || "USD"} {(data.civilAviationFee || 0).toFixed(2)}</span>}
              >
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                  <FormField label="Landing Charge ($)"><input type="number" className={readOnlyCls} value={data.landingCharge || ""} readOnly /></FormField>
                  <FormField label="Parking Charge ($)"><input type="number" className={readOnlyCls} value={data.parkingCharge || ""} readOnly /></FormField>
                  <FormField label="Housing Charge ($)"><input type="number" className={readOnlyCls} value={data.housingCharge || ""} readOnly /></FormField>
                  <FormField label="Total Civil Aviation ($)"><input type="number" className={readOnlyCls + " font-bold"} value={data.civilAviationFee || ""} readOnly /></FormField>
                </div>
              </Section>}
              <Section title="Optional Services (Qty — Included in Egyptian/EGP Bill)" accent="text-warning" iconBg="bg-warning/10">
                <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                  <FormField label="Fire Cart Qty"><input type="number" className={inputCls} value={data.fireCartQty || ""} onChange={e => set("fireCartQty", +e.target.value)} /></FormField>
                  <FormField label="Follow Me Qty"><input type="number" className={inputCls} value={data.followMeQty || ""} onChange={e => set("followMeQty", +e.target.value)} /></FormField>
                  <FormField label="Jetway Qty"><input type="number" className={inputCls} value={data.jetwayQty || ""} onChange={e => set("jetwayQty", +e.target.value)} /></FormField>
                  <FormField label="MET Folder Qty"><input type="number" className={inputCls} value={data.metFolderQty || ""} onChange={e => set("metFolderQty", +e.target.value)} /></FormField>
                  <FormField label="File FLT Plan Qty"><input type="number" className={inputCls} value={data.fileFltPlanQty || ""} onChange={e => set("fileFltPlanQty", +e.target.value)} /></FormField>
                  <FormField label="Print Operational FLT Plan Qty"><input type="number" className={inputCls} value={data.printOpsFltPlanQty || ""} onChange={e => set("printOpsFltPlanQty", +e.target.value)} /></FormField>
                </div>
              </Section>
            </div>
          )}

          {activeTab === "handling" && (
            <div className="rounded-xl border bg-card p-4 mb-4 grid md:grid-cols-3 gap-4 items-end">
              <OperatorSelect value={data.operator || ""} onChange={v => set("operator", v)} disabled={viewOnly || operatorLocked} reviewEditable={reviewEditable && !operatorLocked} />
              <FormField label="Service Type">
                <select aria-label="Service Type" className={selectCls} disabled={isLocked} value={data.handlingType || "Turn Around"} onChange={e => set("handlingType", e.target.value)}>
                  {data.handlingType && !HANDLING_CLEARANCE_TYPES.includes(data.handlingType) && <option value={data.handlingType}>{data.handlingType}</option>}
                  {HANDLING_CLEARANCE_TYPES.map(h => <option key={h} value={h}>{h}</option>)}
                </select>
              </FormField>
              <p className="text-sm text-muted-foreground" role="status">
                {airlineContractLoading ? "Loading handling contract…" : airlineContract
                  ? `Contract applied: ${airlineContract.contract_no}`
                  : data.operator ? "No active handling price list for this airline. Provider costs remain separate."
                  : "Choose an airline to apply its handling contract."}
              </p>
            </div>
          )}

          {activeTab === "handling" && airlineContract && (
            <AirlineBillingCard
              airline={airlineContract.airline}
              terms={airlineContract.terms}
              value={data.airlineBilling}
              onChange={v => onChange({ ...data, airlineBilling: v })}
              flight={{
                station: data.station || "", date: data.arrivalDate || data.departureDate || "", handlingType: data.handlingType || "",
                paxIn: (data.foreignPaxIn || 0) + (data.infantIn || 0), paxOut: data.totalDepartingPax || 0,
              }}
              readOnly={isLocked}
              hideAmounts={!showCharges}
            />
          )}

          {activeTab === "handling" && (
            <HandlingWorkOrderTab
              value={data.handlingWorkOrder}
              onChange={v => {
                const next = { ...data, handlingWorkOrder: v };
                // The provider's calculated total drives the report's Handling Fee.
                if (showCharges && v.cost?.priced && v.cost.total !== (data.handlingWorkOrder?.cost?.total ?? 0)) {
                  next.handlingFee = v.cost.total;
                  recalcFinancials(next);
                }
                onChange(next);
              }}
              station={data.station || ""}
              isMilitaryFlight={data.skdType === "Military"}
              flight={{
                station: data.station || "", aircraftType: data.aircraftType || "", mtow: data.mtow || "",
                handlingType: data.handlingType || "", arrivalDate: data.arrivalDate || "", arrivalTime: data.co || data.td || data.sta || "",
              }}
              readOnly={isLocked}
              providerLocked={contractOnly}
              hideCosts={!showCharges}
            />
          )}

          {activeTab === "catering" && (
            <Section title="Catering" icon={<UtensilsCrossed size={14} />}
              right={showCharges ? <span className="text-sm font-bold text-success">{data.currency || "USD"} {(data.cateringCharge || 0).toFixed(2)}</span> : undefined}
            >
              <div className="space-y-3">
                <p className="text-xs text-primary font-semibold">{data.flightNo} / {data.route}</p>
                <div className="overflow-x-auto rounded-lg border">
                  <table className="w-full text-sm">
                    <thead>
                      <tr>
                        <th className="data-table-header px-4 py-2.5 text-left">Catering Item</th>
                        <th className="data-table-header px-4 py-2.5 text-left">Supplier</th>
                        <th className="data-table-header px-4 py-2.5 text-left w-24">Quantity</th>
                        {showCharges && <th className="data-table-header px-4 py-2.5 text-left w-28">Price / Unit</th>}
                        {showCharges && <th className="data-table-header px-4 py-2.5 text-left w-28">Total</th>}
                        <th className="data-table-header px-4 py-2.5 w-10"></th>
                      </tr>
                    </thead>
                    <tbody>
                      {(data.cateringItems || []).length === 0 && (
                        <tr><td colSpan={6} className="px-4 py-6 text-center text-xs text-muted-foreground italic">No items yet. Click "Add a line" to get started.</td></tr>
                      )}
                      {(data.cateringItems || []).map((item, i) => (
                        <tr key={i} className="data-table-row">
                          <td className="px-4 py-2"><input className={inputCls} value={item.catering_item} onChange={e => setCateringLine(i, "catering_item", e.target.value)} /></td>
                          <td className="px-4 py-2"><input className={inputCls} value={item.supplier} onChange={e => setCateringLine(i, "supplier", e.target.value)} /></td>
                          <td className="px-4 py-2"><input type="number" className={inputCls} value={item.quantity} onChange={e => setCateringLine(i, "quantity", +e.target.value)} /></td>
                          {showCharges && <td className="px-4 py-2"><input type="number" step="0.01" className={inputCls} value={item.price_per_unit} onChange={e => setCateringLine(i, "price_per_unit", +e.target.value)} /></td>}
                          {showCharges && <td className="px-4 py-2 font-semibold text-foreground">{item.total.toFixed(2)}</td>}
                          <td className="px-4 py-2"><button onClick={() => removeCateringLine(i)} className="text-destructive hover:text-destructive/80"><Trash2 size={14} /></button></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <button onClick={addCateringLine} className="text-xs text-primary font-semibold hover:underline flex items-center gap-1"><Plus size={12} /> Add a line</button>
              </div>
            </Section>
          )}

          {activeTab === "hotac" && (
            <Section title="HOTAC" icon={<BedDouble size={14} />}
              right={showCharges ? <span className="text-sm font-bold text-success">{data.currency || "USD"} {(data.hotacCharge || 0).toFixed(2)}</span> : undefined}
            >
              <div className="space-y-3">
                <p className="text-xs text-primary font-semibold">{data.flightNo} / {data.route}</p>
                <div className="overflow-x-auto rounded-lg border">
                  <table className="w-full text-sm">
                    <thead>
                      <tr>
                        <th className="data-table-header px-4 py-2.5 text-left">Hotel Name</th>
                        <th className="data-table-header px-4 py-2.5 text-left">Room Classification</th>
                        <th className="data-table-header px-4 py-2.5 text-left">Type of Service</th>
                        <th className="data-table-header px-4 py-2.5 text-left w-24">Quantity</th>
                        {showCharges && <th className="data-table-header px-4 py-2.5 text-left w-28">Price / Night</th>}
                        {showCharges && <th className="data-table-header px-4 py-2.5 text-left w-28">Total</th>}
                        <th className="data-table-header px-4 py-2.5 w-10"></th>
                      </tr>
                    </thead>
                    <tbody>
                      {(data.hotacItems || []).length === 0 && (
                        <tr><td colSpan={7} className="px-4 py-6 text-center text-xs text-muted-foreground italic">No items yet. Click "Add a line" to get started.</td></tr>
                      )}
                      {(data.hotacItems || []).map((item, i) => (
                        <tr key={i} className="data-table-row">
                          <td className="px-4 py-2"><input className={inputCls} value={item.hotel_name} onChange={e => setHotacLine(i, "hotel_name", e.target.value)} /></td>
                          <td className="px-4 py-2"><input className={inputCls} value={item.room_classification} onChange={e => setHotacLine(i, "room_classification", e.target.value)} /></td>
                          <td className="px-4 py-2"><input className={inputCls} value={item.type_of_service} onChange={e => setHotacLine(i, "type_of_service", e.target.value)} /></td>
                          <td className="px-4 py-2"><input type="number" className={inputCls} value={item.quantity} onChange={e => setHotacLine(i, "quantity", +e.target.value)} /></td>
                          {showCharges && <td className="px-4 py-2"><input type="number" step="0.01" className={inputCls} value={item.price_per_night} onChange={e => setHotacLine(i, "price_per_night", +e.target.value)} /></td>}
                          {showCharges && <td className="px-4 py-2 font-semibold text-foreground">{item.total.toFixed(2)}</td>}
                          <td className="px-4 py-2"><button onClick={() => removeHotacLine(i)} className="text-destructive hover:text-destructive/80"><Trash2 size={14} /></button></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <button onClick={addHotacLine} className="text-xs text-primary font-semibold hover:underline flex items-center gap-1"><Plus size={12} /> Add a line</button>
              </div>
            </Section>
          )}

          {activeTab === "fuel-handling" && (
            <div className="space-y-4">
              <Section title="Fuel" icon={<Fuel size={14} />}
                right={showCharges ? <span className="text-sm font-bold text-success">{data.currency || "USD"} {(data.fuelCharge || 0).toFixed(2)}</span> : undefined}
              >
                <div className="space-y-3">
                  <div className="overflow-x-auto rounded-lg border">
                    <table className="w-full text-sm">
                      <thead>
                        <tr>
                          <th className="data-table-header px-4 py-2.5 text-left">Fuel Type</th>
                          <th className="data-table-header px-4 py-2.5 text-left">Supplier</th>
                          <th className="data-table-header px-4 py-2.5 text-left w-24">Quantity</th>
                          {showCharges && <th className="data-table-header px-4 py-2.5 text-left w-28">Price / Unit</th>}
                          {showCharges && <th className="data-table-header px-4 py-2.5 text-left w-28">Total</th>}
                          <th className="data-table-header px-4 py-2.5 w-10"></th>
                        </tr>
                      </thead>
                      <tbody>
                        {(data.fuelItems || []).length === 0 && (
                          <tr><td colSpan={6} className="px-4 py-6 text-center text-xs text-muted-foreground italic">No items yet. Click "Add a line" to get started.</td></tr>
                        )}
                        {(data.fuelItems || []).map((item, i) => (
                          <tr key={i} className="data-table-row">
                            <td className="px-4 py-2"><input className={inputCls} value={item.fuel_type} onChange={e => setFuelLine(i, "fuel_type", e.target.value)} /></td>
                            <td className="px-4 py-2"><input className={inputCls} value={item.supplier} onChange={e => setFuelLine(i, "supplier", e.target.value)} /></td>
                            <td className="px-4 py-2"><input type="number" className={inputCls} value={item.quantity} onChange={e => setFuelLine(i, "quantity", +e.target.value)} /></td>
                            {showCharges && <td className="px-4 py-2"><input type="number" step="0.01" className={inputCls} value={item.price_per_unit} onChange={e => setFuelLine(i, "price_per_unit", +e.target.value)} /></td>}
                            {showCharges && <td className="px-4 py-2 font-semibold text-foreground">{item.total.toFixed(2)}</td>}
                            <td className="px-4 py-2"><button onClick={() => removeFuelLine(i)} className="text-destructive hover:text-destructive/80"><Trash2 size={14} /></button></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <button onClick={addFuelLine} className="text-xs text-primary font-semibold hover:underline flex items-center gap-1"><Plus size={12} /> Add a line</button>
                </div>
              </Section>

              {showCharges && <Section title="Handling & Totals" icon={<DollarSign size={14} />} accent="text-success" iconBg="bg-success/10"
                right={<span className="text-sm font-bold text-success">{data.currency || "USD"} {totalCostPreview}</span>}
              >
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                  <FormField label="Handling Fee ($)"><input type="number" step="0.01" className={inputCls} value={data.handlingFee || ""} onChange={e => set("handlingFee", +e.target.value)} /></FormField>
                  {!contractOnly && <>
                  <FormField label="Civil Aviation ($)"><input type="number" className={readOnlyCls} value={data.civilAviationFee || ""} readOnly /></FormField>
                  <FormField label="Airport Charge ($)"><input type="number" className={readOnlyCls} value={data.airportCharge || ""} readOnly /></FormField>
                  </>}
                  <FormField label="Catering ($)"><input type="number" className={readOnlyCls} value={data.cateringCharge || ""} readOnly /></FormField>
                  <FormField label="HOTAC ($)"><input type="number" className={readOnlyCls} value={data.hotacCharge || ""} readOnly /></FormField>
                  <FormField label="Fuel ($)"><input type="number" className={readOnlyCls} value={data.fuelCharge || ""} readOnly /></FormField>
                  <FormField label="Total Cost ($)">
                    <input type="number" className={readOnlyCls + " font-bold text-success"} value={totalCostPreview} readOnly />
                  </FormField>
                </div>
              </Section>}
            </div>
          )}
        </div>

        {/* Footer */}
        {viewOnly ? (
          <div className="bg-card border-t px-6 py-3 flex items-center justify-between">
            <div className="text-xs text-muted-foreground">Read-only view{showCharges && <> · <strong className="text-foreground">{data.currency || "USD"} {totalCostPreview}</strong> total</>}</div>
            <button onClick={onCancel} className="toolbar-btn-outline">Close</button>
          </div>
        ) : reviewMode ? (
          <div className="bg-card border-t px-6 py-4 space-y-3">
            <div>
              <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-1 block">
                Review Comment {data.reviewStatus === "rejected" ? "(visible to station)" : "(required for rejection)"}
              </label>
              <textarea
                className="w-full text-sm border rounded-md px-3 py-2 bg-card text-foreground focus:outline-none focus:ring-1 focus:ring-primary resize-none"
                rows={2}
                placeholder="Add a comment for the station team..."
                value={reviewComment}
                onChange={(e) => setReviewComment(e.target.value)}
              />
            </div>
            <div className="flex flex-wrap gap-2 items-center justify-between">
              <div className="text-xs text-muted-foreground">
                {data.reviewStatus && <span>Current status: <strong className="text-foreground capitalize">{data.reviewStatus}</strong></span>}
              </div>
              <div className="flex gap-2">
                <button onClick={onCancel} className="toolbar-btn-outline">Close</button>
                <button
                  onClick={() => onReject?.(reviewComment)}
                  disabled={!reviewComment.trim()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-destructive text-destructive-foreground text-sm font-semibold hover:bg-destructive/90 disabled:opacity-50 disabled:cursor-not-allowed"
                  title={!reviewComment.trim() ? "Add a comment to reject" : "Send back to station"}
                >
                  <X size={14} /> Reject & Return to Station
                </button>
                <button
                  onClick={() => onApprove?.(reviewComment)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-success text-success-foreground text-sm font-semibold hover:bg-success/90"
                >
                  ✓ Approve
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="bg-card border-t px-6 py-3 flex flex-wrap gap-3 items-center justify-between">
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              {showCharges && <>
              <span className="h-2 w-2 rounded-full bg-success animate-pulse" />
              <span>Auto-calculated • <strong className="text-foreground">{data.currency || "USD"} {totalCostPreview}</strong> total</span>
              </>}
            </div>
            <div className="flex gap-2">
              <button onClick={onCancel} className="toolbar-btn-outline">Cancel</button>
              <button onClick={handleSave} className="toolbar-btn-primary">Save Report</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
