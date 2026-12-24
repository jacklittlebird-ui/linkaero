CREATE OR REPLACE FUNCTION public.guard_service_report_rules()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  is_fin boolean;
  can_review boolean;
  labels text[] := ARRAY['STA','STD','Touch Down (T/D)','Chocks On (C/O)','Chocks Off (O/B)','Take Off (T/O)','ATA','ATD'];
  nv text[] := ARRAY[NEW.sta, NEW.std, NEW.td, NEW.co, NEW.ob, NEW."to", NEW.ata, NEW.atd];
  ov text[];
  i int;
  locked text[] := ARRAY['Approved','Rejected','Ready for Billing'];
BEGIN
  IF TG_OP = 'UPDATE' THEN
    ov := ARRAY[OLD.sta, OLD.std, OLD.td, OLD.co, OLD.ob, OLD."to", OLD.ata, OLD.atd];
  END IF;

  -- Times entered or changed must be a real HH:MM; stored values are left alone.
  FOR i IN 1..8 LOOP
    IF COALESCE(nv[i], '') <> ''
       AND (TG_OP = 'INSERT' OR nv[i] IS DISTINCT FROM ov[i])
       AND nv[i] !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' THEN
      RAISE EXCEPTION '% must be a valid time in HH:MM format', labels[i] USING ERRCODE = '22007';
    END IF;
  END LOOP;

  -- A saved report stays with its own flight.
  IF TG_OP = 'UPDATE' AND OLD.flight_schedule_id IS NOT NULL AND NEW.flight_schedule_id IS NOT NULL
     AND NEW.flight_schedule_id <> OLD.flight_schedule_id THEN
    RAISE EXCEPTION 'A service report cannot be moved to another flight' USING ERRCODE = '42501';
  END IF;

  -- Maintenance and server-side jobs carry no signed-in user.
  IF uid IS NULL THEN
    RETURN NEW;
  END IF;

  is_fin := public.has_finance_access(uid);
  can_review := is_fin OR public.has_role(uid, 'operations');

  -- Handling Fee and provider cost belong to Accounts.
  IF NOT is_fin THEN
    IF TG_OP = 'UPDATE' THEN
      NEW.handling_fee := OLD.handling_fee;
      IF jsonb_typeof(NEW.handling_work_order) = 'object' THEN
        IF jsonb_typeof(OLD.handling_work_order) = 'object' AND OLD.handling_work_order ? 'cost' THEN
          NEW.handling_work_order := jsonb_set(NEW.handling_work_order, '{cost}', OLD.handling_work_order -> 'cost');
        ELSE
          NEW.handling_work_order := NEW.handling_work_order - 'cost';
        END IF;
      END IF;
    ELSE
      NEW.handling_fee := 0;
      IF jsonb_typeof(NEW.handling_work_order) = 'object' THEN
        NEW.handling_work_order := NEW.handling_work_order - 'cost';
      END IF;
    END IF;
  END IF;

  -- Approving and rejecting belong to Operations (and Accounts / admins).
  IF NOT can_review THEN
    IF TG_OP = 'INSERT' THEN
      IF NEW.review_status = ANY (locked) THEN
        RAISE EXCEPTION 'Only Operations can approve or reject a service report' USING ERRCODE = '42501';
      END IF;
    ELSIF NEW.review_status IS DISTINCT FROM OLD.review_status
          AND (NEW.review_status = ANY (locked) OR OLD.review_status IN ('Approved','Ready for Billing')) THEN
      RAISE EXCEPTION 'Only Operations can approve or reject a service report' USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.guard_service_report_rules() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_guard_service_report_rules ON public.service_reports;
CREATE TRIGGER trg_guard_service_report_rules
BEFORE INSERT OR UPDATE ON public.service_reports
FOR EACH ROW EXECUTE FUNCTION public.guard_service_report_rules();

CREATE OR REPLACE FUNCTION public.guard_service_report_delay_timing()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.timing IS NOT NULL AND (NEW.timing < 0 OR NEW.timing > 5999) THEN
    RAISE EXCEPTION 'Delay timing must be between 00:00 and 99:59' USING ERRCODE = '22007';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.guard_service_report_delay_timing() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_guard_service_report_delay_timing ON public.service_report_delays;
CREATE TRIGGER trg_guard_service_report_delay_timing
BEFORE INSERT OR UPDATE OF timing ON public.service_report_delays
FOR EACH ROW EXECUTE FUNCTION public.guard_service_report_delay_timing();

DROP POLICY IF EXISTS "Internal staff read vendor_handling_rates" ON public.vendor_handling_rates;
CREATE POLICY "Accounts and contracts read vendor price lists" ON public.vendor_handling_rates
FOR SELECT TO authenticated
USING (
  (SELECT public.has_finance_access((SELECT auth.uid())))
  OR (SELECT public.has_role((SELECT auth.uid()), 'contracts'))
  OR contract_id IN (SELECT id FROM public.vendor_contracts WHERE service_category = 'Airport Fees')
);