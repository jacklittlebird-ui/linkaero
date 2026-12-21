CREATE TABLE public.irregularity_report_counters (station text NOT NULL, report_year integer NOT NULL, last_number integer NOT NULL CHECK (last_number BETWEEN 0 AND 999), PRIMARY KEY (station, report_year));
GRANT ALL ON public.irregularity_report_counters TO service_role;
ALTER TABLE public.irregularity_report_counters ENABLE ROW LEVEL SECURITY;
CREATE OR REPLACE FUNCTION public.guard_irregularity_identity() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE assigned_station text; creation_day date; n integer;
BEGIN
 IF TG_OP = 'UPDATE' THEN
  IF NEW.report_id IS DISTINCT FROM OLD.report_id OR NEW.station IS DISTINCT FROM OLD.station OR NEW.created_at IS DISTINCT FROM OLD.created_at OR NEW.incident_date IS DISTINCT FROM OLD.incident_date OR NEW.reporting_date IS DISTINCT FROM OLD.reporting_date THEN
   RAISE EXCEPTION 'Report ID, station and creation dates cannot be edited';
  END IF;
  RETURN NEW;
 END IF;
 SELECT upper(trim(station)) INTO assigned_station FROM public.profiles WHERE user_id = auth.uid();
 IF assigned_station IS NULL OR assigned_station = '' THEN RAISE EXCEPTION 'An assigned station is required to create a report'; END IF;
 NEW.station := assigned_station;
 NEW.created_at := clock_timestamp();
 creation_day := (NEW.created_at AT TIME ZONE 'Africa/Cairo')::date;
 NEW.incident_date := creation_day;
 NEW.reporting_date := creation_day;
 INSERT INTO public.irregularity_report_counters(station,report_year,last_number) VALUES(assigned_station,extract(year from creation_day)::integer,0)
 ON CONFLICT(station,report_year) DO UPDATE SET last_number = irregularity_report_counters.last_number + 1 RETURNING last_number INTO n;
 NEW.report_id := 'IRR-' || extract(year from creation_day)::integer || '-' || assigned_station || '-' || lpad(n::text,3,'0');
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_irregularity_identity() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER guard_irregularity_identity BEFORE INSERT OR UPDATE ON public.irregularity_reports FOR EACH ROW EXECUTE FUNCTION public.guard_irregularity_identity();