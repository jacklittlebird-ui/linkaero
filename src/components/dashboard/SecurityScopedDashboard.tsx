import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, Clock, Eye, FileBarChart2, Shield, XCircle } from "lucide-react";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useUserStation } from "@/contexts/UserStationContext";
import { ActivityItem, ProgressRow, Section, StatTile, relTime } from "@/components/dashboard/DashboardPrimitives";

type RecentRow = { id: string; flight_no: string | null; airline: string | null; station: string | null; service_type: string | null; review_status: string | null; updated_at: string };

/** Home page for accounts limited to Security: security reports only, counted in the database. */
export default function SecurityScopedDashboard() {
  const { station, isStationScoped, loading } = useUserStation();
  const stationCode = isStationScoped ? station : null;

  const { data, isLoading, isError } = useQuery({
    queryKey: ["dash_security_scoped", stationCode],
    enabled: !loading,
    queryFn: async () => {
      const count = async (statuses?: string[]) => {
        let q = supabase.from("v_dispatch_with_flight").select("id", { count: "exact", head: true });
        if (stationCode) q = q.eq("station", stationCode);
        if (statuses) q = q.in("review_status", statuses);
        const { count: n, error } = await q;
        if (error) throw error;
        return n ?? 0;
      };
      let recentQuery = supabase.from("v_dispatch_with_flight")
        .select("id,flight_no,airline,station,service_type,review_status,updated_at")
        .in("review_status", ["Pending Review", "Modified"])
        .order("updated_at", { ascending: false }).limit(6);
      if (stationCode) recentQuery = recentQuery.eq("station", stationCode);
      let irregQuery = supabase.from("irregularity_reports").select("id", { count: "exact", head: true }).eq("status", "Open");
      if (stationCode) irregQuery = irregQuery.eq("station", stationCode);
      const [total, pending, approved, rejected, recent, irreg] = await Promise.all([
        count(), count(["Pending Review", "Modified"]), count(["Approved", "Ready for Billing"]), count(["Rejected"]), recentQuery, irregQuery,
      ]);
      if (recent.error) throw recent.error;
      if (irreg.error) throw irreg.error;
      return { total, pending, approved, rejected, irregularities: irreg.count ?? 0, recent: (recent.data || []) as RecentRow[] };
    },
  });

  if (isError) return <p className="text-sm text-destructive">The security summary could not be loaded. Please refresh the page.</p>;
  const n = (v?: number) => (isLoading || v === undefined ? "…" : v.toLocaleString());
  const max = data?.total || 1;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <StatTile label="Security Reports" value={n(data?.total)} icon={Shield} tone="primary" />
        <StatTile label="Awaiting Review" value={n(data?.pending)} icon={Clock} tone="warning" />
        <StatTile label="Approved" value={n(data?.approved)} icon={CheckCircle2} tone="success" />
        <StatTile label="Rejected" value={n(data?.rejected)} icon={XCircle} tone="destructive" />
        <StatTile label="Open Irregularities" value={n(data?.irregularities)} icon={AlertTriangle} tone="destructive" />
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2">
          <Section title="Security reports awaiting review">
            {(data?.recent || []).map((r) => (
              <ActivityItem key={r.id} icon={Eye} tone="warning"
                title={<span><span className="font-semibold">{r.flight_no || "—"}</span> · {r.airline || "—"} · {r.station || "—"}</span>}
                meta={<>{r.service_type || "—"} · {relTime(r.updated_at)}</>} />
            ))}
            {!isLoading && !data?.recent.length && <p className="text-xs text-muted-foreground">Nothing is waiting for review.</p>}
          </Section>
        </div>
        <div className="space-y-4">
          <Section title="Review status">
            <div className="space-y-2.5">
              <ProgressRow label="Approved" value={data?.approved || 0} max={max} tone="success" />
              <ProgressRow label="Awaiting review" value={data?.pending || 0} max={max} tone="warning" />
              <ProgressRow label="Rejected" value={data?.rejected || 0} max={max} tone="destructive" />
            </div>
          </Section>
          <Link to="/service-report" className="flex items-center gap-3 rounded-lg border bg-card px-3.5 py-3 text-sm font-semibold text-foreground hover:bg-muted/50">
            <FileBarChart2 size={18} className="text-primary" /> Security Reports
          </Link>
          <Link to="/irregularity-reports" className="flex items-center gap-3 rounded-lg border bg-card px-3.5 py-3 text-sm font-semibold text-foreground hover:bg-muted/50">
            <AlertTriangle size={18} className="text-warning" /> Irregularity Reports
          </Link>
        </div>
      </div>
    </div>
  );
}
