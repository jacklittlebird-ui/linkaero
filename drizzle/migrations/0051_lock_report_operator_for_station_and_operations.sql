CREATE OR REPLACE FUNCTION public.guard_service_report_operator()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  flight_airline text;
BEGIN
  -- Maintenance jobs carry no signed-in user; Accounts and admins may correct the airline.
  IF uid IS NULL OR public.has_finance_access(uid) THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF btrim(COALESCE(OLD.operator, '')) <> '' THEN
      NEW.operator := OLD.operator;
    END IF;
  ELSIF NEW.flight_schedule_id IS NOT NULL THEN
    SELECT a.name INTO flight_airline
    FROM public.flight_schedules f JOIN public.airlines a ON a.id = f.airline_id
    WHERE f.id = NEW.flight_schedule_id;
    IF btrim(COALESCE(flight_airline, '')) <> '' THEN
      NEW.operator := flight_airline;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.guard_service_report_operator() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_guard_service_report_operator ON public.service_reports;
CREATE TRIGGER trg_guard_service_report_operator
BEFORE INSERT OR UPDATE ON public.service_reports
FOR EACH ROW EXECUTE FUNCTION public.guard_service_report_operator();