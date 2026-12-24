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
  -- Returning a flight to Clearance clears the approval through its own function.
  IF NOT can_review AND COALESCE(current_setting('app.sr_review_reset', true), '') <> 'on' THEN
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

CREATE OR REPLACE FUNCTION public.return_flight_to_clearance(_id uuid, _stamp text)
 RETURNS flight_schedules
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  new_row public.flight_schedules%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF _stamp IS NULL OR length(btrim(_stamp)) = 0 THEN
    RAISE EXCEPTION 'A return reason is required';
  END IF;

  UPDATE public.flight_schedules
  SET status = 'Rejected',
      remarks = CASE
        WHEN remarks IS NULL OR length(btrim(remarks)) = 0 THEN _stamp
        ELSE remarks || E'\n' || _stamp
      END,
      updated_at = now()
  WHERE id = _id
  RETURNING * INTO new_row;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'flight_schedules row % not found', _id;
  END IF;

  -- Reset Operations approval on any linked service reports so pipeline
  -- step 3 (Operations) is no longer marked complete once the flight is
  -- returned to Clearance. Only clear prior Operations decisions.
  PERFORM set_config('app.sr_review_reset', 'on', true);
  UPDATE public.service_reports
  SET review_status = 'Rejected',
      updated_at = now()
  WHERE flight_schedule_id = _id
    AND review_status IN ('Approved', 'Ready for Billing');
  PERFORM set_config('app.sr_review_reset', 'off', true);

  -- Same for dispatch_assignments (security channel).
  UPDATE public.dispatch_assignments
  SET review_status = 'Rejected',
      updated_at = now()
  WHERE flight_schedule_id = _id
    AND review_status IN ('Approved', 'Ready for Billing');

  RETURN new_row;
END;
$function$;