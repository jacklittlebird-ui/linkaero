ALTER TABLE public.contracts ADD COLUMN handling_terms jsonb;
ALTER TABLE public.service_reports ADD COLUMN airline_billing jsonb;

CREATE TABLE public.airline_billing_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  airline text NOT NULL,
  billing_month text NOT NULL CHECK (billing_month ~ '^\d{4}-\d{2}$'),
  section text NOT NULL CHECK (section IN ('at_cost','transport','hotac','other','ebt')),
  line_date date,
  station text NOT NULL DEFAULT '',
  flight_no text NOT NULL DEFAULT '',
  service text NOT NULL DEFAULT '',
  details text NOT NULL DEFAULT '',
  cost numeric NOT NULL DEFAULT 0 CHECK (cost >= 0),
  surcharge_pct numeric NOT NULL DEFAULT 0 CHECK (surcharge_pct >= 0),
  cash numeric NOT NULL DEFAULT 0 CHECK (cash >= 0),
  pos numeric NOT NULL DEFAULT 0 CHECK (pos >= 0),
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX airline_billing_lines_month_idx ON public.airline_billing_lines (airline, billing_month, section, line_date);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.airline_billing_lines TO authenticated;
GRANT ALL ON public.airline_billing_lines TO service_role;
ALTER TABLE public.airline_billing_lines ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Internal staff read airline_billing_lines" ON public.airline_billing_lines FOR SELECT TO authenticated USING ((select public.has_internal_access((select auth.uid()))));
CREATE POLICY "Finance can insert airline_billing_lines" ON public.airline_billing_lines FOR INSERT TO authenticated WITH CHECK ((select public.has_finance_access((select auth.uid()))) OR (select public.has_role((select auth.uid()), 'contracts'::public.app_role)));
CREATE POLICY "Finance can update airline_billing_lines" ON public.airline_billing_lines FOR UPDATE TO authenticated USING ((select public.has_finance_access((select auth.uid()))) OR (select public.has_role((select auth.uid()), 'contracts'::public.app_role))) WITH CHECK ((select public.has_finance_access((select auth.uid()))) OR (select public.has_role((select auth.uid()), 'contracts'::public.app_role)));
CREATE POLICY "Admin can delete airline_billing_lines" ON public.airline_billing_lines FOR DELETE TO authenticated USING ((select public.is_admin((select auth.uid()))));