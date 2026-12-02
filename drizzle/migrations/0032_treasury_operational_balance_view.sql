CREATE OR REPLACE VIEW public.v_treasury_balances WITH (security_invoker=true) AS
WITH movements AS (
 SELECT v.company_id,v.station_id,v.cash_account_id,v.bank_account_id,v.currency,v.voucher_type,v.status,v.payment_subtype,v.amount,v.recovered_amount FROM public.treasury_vouchers v
 UNION ALL
 SELECT v.company_id,v.station_id,c.id,NULL::uuid,v.currency,CASE WHEN v.voucher_type='receipt' THEN 'payment'::public.voucher_type ELSE 'receipt'::public.voucher_type END,v.status,NULL::text,(l->>'amount')::numeric,0::numeric
 FROM public.treasury_vouchers v CROSS JOIN LATERAL jsonb_array_elements(v.lines) l JOIN public.cash_accounts c ON c.gl_account_id=(l->>'account_id')::uuid
 WHERE v.voucher_type<>'pending' AND COALESCE(v.payment_subtype,'') NOT IN ('pending_custody','advance')
), mv AS (
 SELECT company_id,station_id,cash_account_id,bank_account_id,currency,
 sum(CASE WHEN voucher_type='receipt' AND status<>'void' THEN amount ELSE 0 END) AS receipts,
 sum(CASE WHEN voucher_type='payment' AND status<>'void' AND COALESCE(payment_subtype,'') NOT IN ('pending_custody','advance') THEN amount ELSE 0 END) AS payments,
 sum(CASE WHEN payment_subtype='pending_custody' AND status NOT IN ('settled','void') THEN amount ELSE 0 END) AS custody_outstanding,
 sum(CASE WHEN payment_subtype='advance' AND status NOT IN ('settled','void') THEN greatest(amount-recovered_amount,0) ELSE 0 END) AS advances_outstanding
 FROM movements GROUP BY company_id,station_id,cash_account_id,bank_account_id,currency
)
SELECT company_id,station_id,cash_account_id,bank_account_id,currency,receipts,payments,custody_outstanding,advances_outstanding,
 receipts-payments AS cash_balance,receipts-payments-custody_outstanding-advances_outstanding AS final_available_cash,
 public.treasury_daily_rate(currency,CURRENT_DATE) AS rate_today,
 round((receipts-payments)*COALESCE(public.treasury_daily_rate(currency,CURRENT_DATE),0),2) AS cash_balance_egp,
 round((receipts-payments-custody_outstanding-advances_outstanding)*COALESCE(public.treasury_daily_rate(currency,CURRENT_DATE),0),2) AS final_available_cash_egp FROM mv;
GRANT SELECT ON public.v_treasury_balances TO authenticated;
GRANT ALL ON public.v_treasury_balances TO service_role;