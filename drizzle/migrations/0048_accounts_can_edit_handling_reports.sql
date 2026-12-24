ALTER POLICY "Ops can update service_reports" ON public.service_reports
  USING ((SELECT public.has_ops_access((SELECT auth.uid()))) OR (SELECT public.has_finance_access((SELECT auth.uid()))))
  WITH CHECK ((SELECT public.has_ops_access((SELECT auth.uid()))) OR (SELECT public.has_finance_access((SELECT auth.uid()))));

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['service_report_catering','service_report_fuel','service_report_hotac','service_report_delays'] LOOP
    EXECUTE format('ALTER POLICY %I ON public.%I WITH CHECK ((SELECT public.has_ops_access((SELECT auth.uid()))) OR (SELECT public.has_finance_access((SELECT auth.uid()))))', 'Ops can insert ' || t, t);
    EXECUTE format('ALTER POLICY %I ON public.%I USING ((SELECT public.has_ops_access((SELECT auth.uid()))) OR (SELECT public.has_finance_access((SELECT auth.uid())))) WITH CHECK ((SELECT public.has_ops_access((SELECT auth.uid()))) OR (SELECT public.has_finance_access((SELECT auth.uid()))))', 'Ops can update ' || t, t);
    EXECUTE format('ALTER POLICY %I ON public.%I USING ((SELECT public.has_ops_access((SELECT auth.uid()))) OR (SELECT public.has_finance_access((SELECT auth.uid()))))', 'Ops can delete ' || t, t);
  END LOOP;
END $$;