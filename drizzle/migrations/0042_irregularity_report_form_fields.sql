ALTER TABLE public.irregularity_reports
  ADD COLUMN IF NOT EXISTS registration text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS place_of_irregularity text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS incident_time text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS involved_staff jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS reporting_date date,
  ADD COLUMN IF NOT EXISTS reported_source text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS report_type text NOT NULL DEFAULT 'Report',
  ADD COLUMN IF NOT EXISTS investigation_required text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS closed_by text NOT NULL DEFAULT '';

UPDATE public.irregularity_reports SET reporting_date = created_at::date WHERE reporting_date IS NULL;
ALTER TABLE public.irregularity_reports ALTER COLUMN reporting_date SET DEFAULT CURRENT_DATE;