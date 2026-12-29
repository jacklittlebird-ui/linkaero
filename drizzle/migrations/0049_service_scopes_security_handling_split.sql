CREATE TABLE public.user_service_scopes (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  scope text NOT NULL CHECK (scope IN ('security','handling')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.user_service_scopes TO authenticated;
GRANT ALL ON public.user_service_scopes TO service_role;
REVOKE ALL ON public.user_service_scopes FROM anon;
ALTER TABLE public.user_service_scopes ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users read own service scope" ON public.user_service_scopes
  FOR SELECT TO authenticated USING (user_id = auth.uid() OR public.is_admin(auth.uid()));
CREATE POLICY "Admins manage service scopes" ON public.user_service_scopes
  FOR ALL TO authenticated USING (public.is_admin(auth.uid())) WITH CHECK (public.is_admin(auth.uid()));
CREATE TRIGGER update_user_service_scopes_updated_at BEFORE UPDATE ON public.user_service_scopes
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- NULL means "both services" (no restriction).
CREATE OR REPLACE FUNCTION public.current_service_scope()
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT s.scope FROM public.user_service_scopes s
  WHERE s.user_id = auth.uid() AND NOT public.is_admin(auth.uid())
$$;
REVOKE EXECUTE ON FUNCTION public.current_service_scope() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.current_service_scope() TO authenticated, service_role;

CREATE POLICY "Service scope limits flights" ON public.flight_schedules AS RESTRICTIVE
  FOR ALL TO authenticated
  USING ((SELECT public.current_service_scope()) IS NULL
    OR ((SELECT public.current_service_scope()) = 'security') = (COALESCE(clearance_type,'') ILIKE '%security%'))
  WITH CHECK ((SELECT public.current_service_scope()) IS NULL
    OR ((SELECT public.current_service_scope()) = 'security') = (COALESCE(clearance_type,'') ILIKE '%security%'));

CREATE POLICY "Service scope limits dispatches" ON public.dispatch_assignments AS RESTRICTIVE
  FOR ALL TO authenticated
  USING ((SELECT public.current_service_scope()) IS DISTINCT FROM 'handling')
  WITH CHECK ((SELECT public.current_service_scope()) IS DISTINCT FROM 'handling');
CREATE POLICY "Service scope limits irregularity reports" ON public.irregularity_reports AS RESTRICTIVE
  FOR ALL TO authenticated
  USING ((SELECT public.current_service_scope()) IS DISTINCT FROM 'handling')
  WITH CHECK ((SELECT public.current_service_scope()) IS DISTINCT FROM 'handling');

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['service_reports','service_report_delays','service_report_catering','service_report_fuel','service_report_hotac','vendor_contracts'] LOOP
    EXECUTE format('CREATE POLICY "Service scope limits handling records" ON public.%I AS RESTRICTIVE FOR ALL TO authenticated USING ((SELECT public.current_service_scope()) IS DISTINCT FROM ''security'') WITH CHECK ((SELECT public.current_service_scope()) IS DISTINCT FROM ''security'')', t);
  END LOOP;
END $$;

CREATE POLICY "Service scope limits contracts" ON public.contracts AS RESTRICTIVE
  FOR SELECT TO authenticated
  USING ((SELECT public.current_service_scope()) IS NULL
    OR COALESCE(service_category,'') = 'Both'
    OR ((SELECT public.current_service_scope()) = 'security') = (COALESCE(service_category,'') ILIKE '%security%'));

-- Same Security/Handling rule as the Invoices screen.
CREATE POLICY "Service scope limits invoices" ON public.invoices AS RESTRICTIVE
  FOR SELECT TO authenticated
  USING ((SELECT public.current_service_scope()) IS NULL
    OR ((SELECT public.current_service_scope()) = 'security') = (
      COALESCE(notes,'') NOT LIKE '%\_\_BILLDOC\_\_%'
      AND (COALESCE(invoice_no,'') ILIKE '%-SEC%'
        OR COALESCE(description,'') ILIKE '%security%'
        OR COALESCE(notes,'') ILIKE '%security%')));

CREATE POLICY "Service scope limits deleted archive" ON public.deleted_records_archive AS RESTRICTIVE
  FOR SELECT TO authenticated
  USING ((SELECT public.current_service_scope()) IS NULL
    OR ((SELECT public.current_service_scope()) = 'security') = (
      entity = 'dispatch_assignments'
      OR (entity = 'flight_schedules' AND COALESCE(payload->>'clearance_type','') ILIKE '%security%')));

-- Covers the station functions that update flights with elevated rights.
CREATE OR REPLACE FUNCTION public.guard_flight_service_scope()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_scope text := public.current_service_scope();
BEGIN
  IF v_scope IS NOT NULL AND (
    (v_scope = 'security') <> (COALESCE(OLD.clearance_type,'') ILIKE '%security%')
    OR (v_scope = 'security') <> (COALESCE(NEW.clearance_type,'') ILIKE '%security%')
  ) THEN
    RAISE EXCEPTION 'This account can only change % flights', v_scope USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION public.guard_flight_service_scope() FROM public, anon, authenticated;
CREATE TRIGGER trg_guard_flight_service_scope BEFORE UPDATE ON public.flight_schedules
  FOR EACH ROW EXECUTE FUNCTION public.guard_flight_service_scope();