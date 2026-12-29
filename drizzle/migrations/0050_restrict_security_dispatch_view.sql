-- Approved architecture change (owner, 29/12/2026). Rollback: ALTER VIEW ... RESET (security_invoker).
ALTER VIEW public.v_dispatch_with_flight SET (security_invoker = true);
REVOKE ALL ON public.v_dispatch_with_flight FROM anon;