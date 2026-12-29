import { useState, useRef, useCallback, useMemo } from "react";
import { Upload, FileSpreadsheet, AlertTriangle, CheckCircle2, X, Loader2 } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ScrollArea } from "@/components/ui/scroll-area";
import { toast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { pairJazeeraSchedules, parseJazeeraTurnaround, readJazeeraGrid, type JazeeraRow } from "@/lib/jazeeraSchedule";
import { ParsedRow, parseScheduleFile } from "@/lib/scheduleParser";
import { CLEARANCE_TYPES, SECURITY_CLEARANCE_TYPES, getServiceCategory, type ServiceCategory } from "@/components/clearances/ClearanceTypes";

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  defaultCategory?: ServiceCategory;
}

// Merge route segments: "SSH/HBE" + "HBE/SSH" -> "SSH/HBE/SSH"
function mergeRoutes(a: string, b: string): string {
  const segA = (a || "").split("/").map(s => s.trim()).filter(Boolean);
  const segB = (b || "").split("/").map(s => s.trim()).filter(Boolean);
  if (!segA.length) return segB.join("/");
  if (!segB.length) return segA.join("/");
  // If last of A === first of B, drop the duplicate
  if (segA[segA.length - 1].toUpperCase() === segB[0].toUpperCase()) {
    return [...segA, ...segB.slice(1)].join("/");
  }
  return [...segA, ...segB].join("/");
}

// Merge flight numbers: "SM 0034" + "SM 0035" -> "SM 0034/0035"
function mergeFlightNumbers(a: string, b: string): string {
  const A = (a || "").trim();
  const B = (b || "").trim();
  if (!A) return B;
  if (!B) return A;
  // Try to detect carrier prefix (letters/digits then space)
  const matchA = A.match(/^([A-Z0-9]{2,3})\s*(.+)$/i);
  const matchB = B.match(/^([A-Z0-9]{2,3})\s*(.+)$/i);
  if (matchA && matchB && matchA[1].toUpperCase() === matchB[1].toUpperCase()) {
    return `${matchA[1]} ${matchA[2]}/${matchB[2]}`;
  }
  return `${A}/${B}`;
}

// For Turnaround Security: if the current row is marked as turnaround,
// pair it with the next row, merge flight#/route, take next.sta as current.std,
// and remove the next row from import.
function pairTurnaroundFlights(rows: ParsedRow[]): ParsedRow[] {
  const result: ParsedRow[] = [];
  const consumed = new Set<number>();

  for (let i = 0; i < rows.length; i++) {
    if (consumed.has(i)) continue;

    const cur = rows[i];
    if (cur.service_type !== "Turnaround Security") {
      result.push(cur);
      continue;
    }

    let nextIdx = -1;
    for (let j = i + 1; j < rows.length; j++) {
      if (consumed.has(j)) continue;
      nextIdx = j;
      if ((rows[j].arrival_date || "") === (cur.arrival_date || "")) break;
    }

    if (nextIdx === -1) {
      result.push(cur);
      continue;
    }

    const nxt = rows[nextIdx];
    consumed.add(nextIdx);
    result.push({
      ...cur,
      flight_number: mergeFlightNumbers(cur.flight_number, nxt.flight_number),
      route: mergeRoutes(cur.route, nxt.route),
      std: nxt.std || cur.std,
      departure_date: nxt.departure_date || nxt.arrival_date || cur.departure_date,
      departure_flight: nxt.flight_number || nxt.departure_flight || cur.departure_flight,
    });
  }

  return result;
}

export default function ScheduleUploadDialog({ open, onOpenChange, defaultCategory = "handling" }: Props) {
  const queryClient = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const [step, setStep] = useState<"upload" | "preview" | "importing">("upload");
  const [flights, setFlights] = useState<ParsedRow[]>([]);
  const [isTrafficReport, setIsTrafficReport] = useState(false);
  const [fileName, setFileName] = useState("");
  const [importing, setImporting] = useState(false);
  const [selectedAirline, setSelectedAirline] = useState("");
  const [selectedStation, setSelectedStation] = useState("");
  const [dragging, setDragging] = useState(false);
  const [arrivalFile, setArrivalFile] = useState<File | null>(null);
  const [departureFile, setDepartureFile] = useState<File | null>(null);
  const [parsing, setParsing] = useState(false);

  const { data: airports } = useQuery({
    queryKey: ["airports-iata-upload"],
    queryFn: async () => {
      const { data } = await supabase.from("airports").select("id,iata_code,name,city");
      return data || [];
    },
  });

  const { data: airlines } = useQuery({
    queryKey: ["airlines-upload"],
    queryFn: async () => {
      const { data } = await supabase.from("airlines").select("id,name,code,iata_code");
      return data || [];
    },
  });

  const airline = airlines?.find(a => a.id === selectedAirline);
  const jazeeraImport = defaultCategory === "handling" && (airline?.iata_code === "J9" || /jazeera/i.test(airline?.name || ""));

  const previewJazeera = async () => {
    if (!arrivalFile || !departureFile) return;
    setParsing(true);
    try {
      const [arrivals, departures] = await Promise.all([readJazeeraGrid(arrivalFile), readJazeeraGrid(departureFile)]);
      setFlights(pairJazeeraSchedules(arrivals, departures));
      setFileName(`${arrivalFile.name} + ${departureFile.name}`);
      setStep("preview");
    } catch (err: any) {
      toast({ title: "Schedule Error", description: err.message, variant: "destructive" });
    } finally { setParsing(false); }
  };

  const processFile = useCallback(async (file: File) => {
    if (!selectedAirline) {
      toast({ title: "Airline required", description: "Please select an airline before uploading.", variant: "destructive" });
      return;
    }
    if (jazeeraImport) {
      try {
        setFlights(parseJazeeraTurnaround(await readJazeeraGrid(file)));
        setFileName(file.name);
        setStep("preview");
      } catch (err: any) { toast({ title: "Schedule Error", description: err.message, variant: "destructive" }); }
      return;
    }
    if (!selectedStation) {
      toast({ title: "Station required", description: "Please select a station before uploading.", variant: "destructive" });
      return;
    }

    setFileName(file.name);
    try {
      const result = await parseScheduleFile(file);
      if (result.rows.length === 0) {
        toast({ title: "Empty file", description: "No data rows found. Check the file format.", variant: "destructive" });
        return;
      }
      const defaultType = defaultCategory === "security" ? "Arrival Security" : "Full Handling";
      const station = (selectedStation || "").toUpperCase().trim();
      const normalized = result.rows.map(r => {
        let serviceType: string = r.service_type || defaultType;
        if (defaultCategory === "security") {
          const segs = (r.route || "")
            .split("/")
            .map(s => s.trim().toUpperCase())
            .filter(Boolean);
          if (station && segs.length >= 2) {
            const first = segs[0];
            const last = segs[segs.length - 1];
            if (first === station && last === station) {
              serviceType = "Turnaround Security";
            } else if (first === station) {
              serviceType = "Departure Security";
            } else if (last === station) {
              serviceType = "Arrival Security";
            } else {
              serviceType = defaultType;
            }
          } else {
            // Force into security bucket regardless of parser hint
            const cat = getServiceCategory(serviceType as any);
            if (cat !== "security") serviceType = defaultType;
          }
        } else {
          // Handling tab → force handling bucket
          const cat = getServiceCategory(serviceType as any);
          if (cat !== "handling") serviceType = defaultType;
        }
        return { ...r, service_type: serviceType };
      });
      setFlights(normalized);
      setIsTrafficReport(result.isTrafficReport);
      setStep("preview");
    } catch (err: any) {
      toast({ title: "Parse Error", description: err.message, variant: "destructive" });
    }
  }, [selectedAirline, selectedStation, defaultCategory, jazeeraImport]);

  const handleFile = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    await processFile(file);
    e.target.value = "";
  }, [processFile]);

  const handleDrop = useCallback(async (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) await processFile(file);
  }, [processFile]);

  const updateFlight = (idx: number, key: keyof ParsedRow, value: any) => {
    setFlights(prev => prev.map((f, i) => i === idx ? { ...f, [key]: value } : f));
  };

  const removeFlight = (idx: number) => {
    setFlights(prev => prev.filter((_, i) => i !== idx));
  };

  const handleImport = async () => {
    if (flights.length === 0) return;
    setImporting(true);
    setStep("importing");

    try {
      const processed = pairTurnaroundFlights(flights);
      const fallbackType = defaultCategory === "security" ? "Arrival Security" : "Full Handling";
      const records = processed.map(f => {
        let ct = jazeeraImport ? "Turn Around" : (f.service_type || fallbackType);
        // Hard rule: tab dictates category — never cross-insert.
        if (getServiceCategory(ct as any) !== defaultCategory) ct = fallbackType;
        const clearSta = ct === "Departure Security";
        const clearStd = ct === "Arrival Security";
        return {
        flight_no: f.flight_number || f.arrival_flight || f.departure_flight,
        airline_id: selectedAirline || null,
        route: f.route,
        aircraft_type: f.aircraft_type,
        registration: f._ac_reg || f.config,
        sta: clearSta ? null : (f.sta || null),
        std: clearStd ? null : (f.std || null),
        arrival_date: f.arrival_date || null,
        departure_date: f.departure_date || null,
        arrival_flight: f.arrival_flight || null,
        departure_flight: f.departure_flight || null,
        passengers: 0,
        cargo_kg: 0,
        week_days: f.week_days?.join(",") || null,
        skd_type: "Schedule",
        clearance_type: ct,
        permit_no: "",
        handling_agent: "",
        config: parseInt(f.config) || null,
        authority: jazeeraImport ? (f as JazeeraRow).station : selectedStation,
        status: "Approved" as const,
        purpose: "Scheduled",
        period_from: f.period_from || null,
        period_to: f.period_to || null,
        no_of_flights: f.number_of_flights || null,
        ref_no: f.ref_number || null,
        notes: f.notes || null,
        created_via: "clearance",
      };
      });

      // Remove duplicates only when the same airline + station + flight + route + dates + service already exists.
      // Never delete by flight number alone: repeating flight numbers across different dates are valid schedule rows.
      //
      // DATA-LOSS GUARD: a duplicate that already carries recorded operational work
      // (a security task sheet / dispatch, or a handling service report) is NEVER
      // deleted and NEVER re-inserted. Re-importing a schedule used to wipe those
      // rows — which silently destroyed station-entered task sheets and charges.
      const uniqueKeys = [...new Set(records.map(r => r.flight_no).filter(Boolean))];
      let protectedKeys = new Set<string>();
      const keyOf = (r: any) => [
        r.authority || "",
        r.flight_no || "",
        r.route || "",
        r.arrival_date || "",
        r.departure_date || "",
        r.clearance_type || "",
      ].join("||");

      if (uniqueKeys.length > 0 && selectedAirline) {
        const existingRows: any[] = [];
        const stations = [...new Set(records.map(r => r.authority))];
        let offset = 0;
        for (;;) {
          const { data, error: lookupError } = await supabase
            .from("flight_schedules")
            .select("id,authority,flight_no,route,arrival_date,departure_date,clearance_type")
            .eq("airline_id", selectedAirline)
            .in("authority", stations)
            .in("flight_no", uniqueKeys as string[])
            .order("id")
            .range(offset, offset + 499);
          if (lookupError) throw lookupError;
          if (!data?.length) break;
          existingRows.push(...data);
          offset += data.length;
        }

        const duplicateKeys = new Set(records.map(keyOf));
        const duplicates = (existingRows || []).filter(r => duplicateKeys.has(keyOf(r)));

        if (jazeeraImport) {
          // Keep existing station work and approvals intact on repeated imports.
          protectedKeys = new Set(duplicates.map(keyOf));
        } else if (duplicates.length > 0) {
          const dupIds = duplicates.map(r => r.id);
          const [{ data: withDispatch }, { data: withReport }] = await Promise.all([
            supabase.from("dispatch_assignments").select("flight_schedule_id").in("flight_schedule_id", dupIds),
            supabase.from("service_reports").select("flight_schedule_id").in("flight_schedule_id", dupIds),
          ]);
          const busy = new Set<string>([
            ...(withDispatch || []).map((d: any) => d.flight_schedule_id),
            ...(withReport || []).map((d: any) => d.flight_schedule_id),
          ].filter(Boolean));

          duplicates.forEach(r => { if (busy.has(r.id)) protectedKeys.add(keyOf(r)); });

          const idsToDelete = duplicates.filter(r => !busy.has(r.id)).map(r => r.id);
          if (idsToDelete.length > 0) {
            const { error: deleteError } = await supabase
              .from("flight_schedules")
              .delete()
              .in("id", idsToDelete);
            if (deleteError) throw deleteError;
          }
        }
      }

      const toInsert = records.filter(r => !protectedKeys.has(keyOf(r)));
      const skipped = records.length - toInsert.length;
      if (toInsert.length > 0) {
        const { error } = await supabase.from("flight_schedules").insert(toInsert);
        if (error) throw error;
      }

      queryClient.invalidateQueries({ queryKey: ["flight_schedules"] });
      queryClient.invalidateQueries({ queryKey: ["all_clearance_flights_readonly"] });
      toast({
        title: "✅ Import Complete",
        description: skipped > 0
          ? `${toInsert.length} flight records imported. ${skipped} existing records kept untouched.`
          : `${toInsert.length} flight records imported (duplicates replaced).`,
      });
      handleClose();
    } catch (err: any) {
      toast({ title: "Import Error", description: err.message, variant: "destructive" });
      setStep("preview");
    } finally {
      setImporting(false);
    }
  };

  const handleClose = () => {
    setStep("upload");
    setFlights([]);
    setIsTrafficReport(false);
    setFileName("");
    setSelectedAirline("");
    setSelectedStation("");
    setArrivalFile(null);
    setDepartureFile(null);
    onOpenChange(false);
  };

  const formatBadges = [
    { label: "Excel (.xlsx)", ext: ".xlsx" },
    { label: "Word (.docx)", ext: ".docx" },
    { label: "PDF (.pdf)", ext: ".pdf" },
    { label: "CSV (.csv)", ext: ".csv" },
  ];

  return (
    <Dialog open={open} onOpenChange={v => { if (!v) handleClose(); }}>
      <DialogContent className="max-w-[95vw] w-full max-h-[95vh] h-[95vh] flex flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileSpreadsheet size={18} className="text-primary" />
            Import Schedule
          </DialogTitle>
        </DialogHeader>

        {step === "upload" && (
          <div className="flex flex-col gap-5">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label className="text-sm font-medium">
                  Airline <span className="text-destructive">*</span>
                </Label>
                <Select value={selectedAirline} onValueChange={v => { setSelectedAirline(v); setSelectedStation(""); setArrivalFile(null); setDepartureFile(null); }}>
                  <SelectTrigger>
                    <SelectValue placeholder="Select airline" />
                  </SelectTrigger>
                  <SelectContent>
                    {(airlines || []).map((a: any) => (
                      <SelectItem key={a.id} value={a.id}>
                        {a.iata_code ? `${a.iata_code} — ` : ""}{a.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {jazeeraImport ? <div className="space-y-1.5"><Label>Station</Label><p className="text-sm py-2">Auto-detected from files — no station selection needed.</p></div> : <div className="space-y-1.5">
                <Label className="text-sm font-medium">
                  Station <span className="text-destructive">*</span>
                </Label>
                <Select value={selectedStation} onValueChange={setSelectedStation}>
                  <SelectTrigger>
                    <SelectValue placeholder="Select station" />
                  </SelectTrigger>
                  <SelectContent>
                    {(airports || []).map((a: any) => (
                      <SelectItem key={a.id} value={a.iata_code?.toUpperCase() || a.id}>
                        {a.iata_code} — {a.name}{a.city ? `, ${a.city}` : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>}
            </div>

            {jazeeraImport ? <div className="space-y-5 rounded-lg border p-5">
              <p className="text-sm">Skd Type: Schedule · Service Type: Turn Around · Times: UTC</p>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2"><Label htmlFor="j9-arrival">Arrival Schedule</Label><input id="j9-arrival" type="file" accept=".xlsx,.xls" onChange={e => setArrivalFile(e.target.files?.[0] || null)} /></div>
                <div className="space-y-2"><Label htmlFor="j9-departure">Departure Schedule</Label><input id="j9-departure" type="file" accept=".xlsx,.xls" onChange={e => setDepartureFile(e.target.files?.[0] || null)} /></div>
              </div>
              <Button onClick={previewJazeera} disabled={!arrivalFile || !departureFile || parsing}>{parsing ? "Reading schedules…" : "Preview Turnaround Schedule"}</Button>
              <div className="space-y-2 border-t pt-4"><Label htmlFor="j9-turnaround">Or upload a combined Turnaround Schedule</Label><input id="j9-turnaround" type="file" accept=".xlsx,.xls" onChange={e => { const file = e.target.files?.[0]; if (file) void processFile(file); e.target.value = ""; }} /></div>
            </div> : <><div
              className={`border-2 border-dashed rounded-lg py-10 flex flex-col items-center gap-3 cursor-pointer transition-colors ${
                dragging ? "border-primary bg-primary/5" : "border-border hover:border-primary/50"
              }`}
              onClick={() => fileRef.current?.click()}
              onDragOver={e => { e.preventDefault(); setDragging(true); }}
              onDragLeave={() => setDragging(false)}
              onDrop={handleDrop}
            >
              <Upload size={28} className="text-muted-foreground" />
              <p className="text-sm text-muted-foreground">Drop a file or click to browse</p>
              <div className="flex gap-2 flex-wrap justify-center">
                {formatBadges.map(b => (
                  <Badge key={b.ext} variant="outline" className="text-xs font-normal">{b.label}</Badge>
                ))}
              </div>
              <p className="text-xs text-muted-foreground text-center max-w-md mt-1">
                Supports clearance formats (Flight No, Route, STA, STD) and traffic reports (FltId, DepStn, ArrStn, DatOp)
              </p>
            </div>
            <input
              ref={fileRef}
              type="file"
              accept=".xlsx,.xls,.csv,.docx,.doc,.pdf,.txt,.tsv"
              className="hidden"
              onChange={handleFile}
            /></>}
          </div>
        )}

        {step === "preview" && (
          <>
            <div className="flex items-center gap-3 flex-wrap mb-2">
              <Badge variant="outline" className="gap-1">
                <FileSpreadsheet size={12} /> {fileName}
              </Badge>
              <Badge variant="secondary">
                Format: {jazeeraImport ? "Jazeera Turnaround · Schedule · UTC" : isTrafficReport ? "Traffic Report" : "Clearance"}
              </Badge>
              <Badge variant="secondary" className="gap-1">
                <CheckCircle2 size={12} /> {flights.length} records
              </Badge>
            </div>

            <ScrollArea className="flex-1 border rounded-md">
              {jazeeraImport ? <Table>
                <TableHeader><TableRow>{["Date", "Day", "Airport", "Flight In", "Flight Out", "Route", "Arrival (UTC)", "Departure (UTC)", "Ground (min)", "Skd Type", "Service Type"].map(h => <TableHead key={h}>{h}</TableHead>)}</TableRow></TableHeader>
                <TableBody>{(flights as JazeeraRow[]).map((f, i) => <TableRow key={i}>
                  <TableCell>{f.arrival_date.split("-").reverse().join("/")}</TableCell><TableCell>{f.day}</TableCell><TableCell>{f.station}</TableCell>
                  <TableCell>{f.arrival_flight}</TableCell><TableCell>{f.departure_flight}</TableCell><TableCell className="whitespace-nowrap">{f.route}</TableCell>
                  <TableCell>{f.sta}</TableCell><TableCell>{f.std}</TableCell><TableCell>{f.groundMinutes}</TableCell><TableCell>Schedule</TableCell><TableCell className="whitespace-nowrap">Turn Around</TableCell>
                </TableRow>)}</TableBody>
              </Table> : <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-8">#</TableHead>
                    <TableHead>Flight</TableHead>
                    <TableHead>Route</TableHead>
                    <TableHead>A/C Type</TableHead>
                    <TableHead>Reg</TableHead>
                    <TableHead>STA</TableHead>
                    <TableHead>STD</TableHead>
                    <TableHead>Arr Date</TableHead>
                    <TableHead>Dep Date</TableHead>
                    <TableHead>Service Type</TableHead>
                    <TableHead className="w-8"></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {flights.map((f, i) => (
                    <TableRow key={i}>
                      <TableCell className="text-xs text-muted-foreground">{i + 1}</TableCell>
                      <TableCell className="font-mono font-medium text-sm">{f.flight_number || "—"}</TableCell>
                      <TableCell className="font-mono text-xs">{f.route || "—"}</TableCell>
                      <TableCell className="text-xs">{f.aircraft_type || "—"}</TableCell>
                      <TableCell className="text-xs font-mono">{f._ac_reg || "—"}</TableCell>
                      <TableCell className="text-xs">{f.sta || "—"}</TableCell>
                      <TableCell className="text-xs">{f.std || "—"}</TableCell>
                      <TableCell className="text-xs">{f.arrival_date || "—"}</TableCell>
                      <TableCell className="text-xs">{f.departure_date || "—"}</TableCell>
                      <TableCell>
                        <Select value={f.service_type || "Full Handling"} onValueChange={v => updateFlight(i, "service_type", v)}>
                          <SelectTrigger className="h-7 text-xs w-36">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {(defaultCategory === "security" ? SECURITY_CLEARANCE_TYPES : CLEARANCE_TYPES.filter(t => !SECURITY_CLEARANCE_TYPES.includes(t as any))).map(t => <SelectItem key={t} value={t}>{t}</SelectItem>)}
                          </SelectContent>
                        </Select>
                      </TableCell>
                      <TableCell>
                        <Button size="icon" variant="ghost" className="h-6 w-6 text-destructive" onClick={() => removeFlight(i)}>
                          <X size={12} />
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>}
            </ScrollArea>

            <div className="flex justify-between items-center pt-3 border-t">
              <Button variant="outline" onClick={handleClose}>Cancel</Button>
              <div className="flex gap-2">
                <Button variant="outline" onClick={() => { setStep("upload"); setFlights([]); }}>Re-upload</Button>
                <Button onClick={handleImport} disabled={flights.length === 0}>
                  <Upload size={14} className="mr-2" />
                  Import {flights.length} Records
                </Button>
              </div>
            </div>
          </>
        )}

        {step === "importing" && (
          <div className="flex flex-col items-center justify-center py-12 gap-4">
            <Loader2 size={40} className="animate-spin text-primary" />
            <p className="text-sm text-muted-foreground">Importing {flights.length} records…</p>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
