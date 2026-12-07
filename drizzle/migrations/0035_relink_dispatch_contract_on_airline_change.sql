CREATE OR REPLACE FUNCTION public.relink_dispatch_on_flight_airline_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.airline_id IS DISTINCT FROM OLD.airline_id THEN
    UPDATE public.dispatch_assignments d
       SET contract_id = NULL,
           total_security_charges = CASE WHEN d.invoiced_at IS NULL THEN 0 ELSE d.total_security_charges END,
           charges_breakdown = CASE WHEN d.invoiced_at IS NULL THEN '[]'::jsonb ELSE d.charges_breakdown END,
           charges_saved_at = CASE WHEN d.invoiced_at IS NULL THEN NULL ELSE d.charges_saved_at END
     WHERE d.flight_schedule_id = NEW.id;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_relink_dispatch_on_airline_change ON public.flight_schedules;
CREATE TRIGGER trg_relink_dispatch_on_airline_change
AFTER UPDATE OF airline_id ON public.flight_schedules
FOR EACH ROW EXECUTE FUNCTION public.relink_dispatch_on_flight_airline_change();