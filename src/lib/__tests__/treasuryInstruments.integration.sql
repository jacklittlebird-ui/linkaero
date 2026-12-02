-- Replay against the cancelled QA cheque fixture; all changes are rolled back.
-- Run with a privileged database test runner, not from the browser.
BEGIN;
DO $$ DECLARE v uuid; inv uuid; rejected boolean:=false; BEGIN
 SELECT id,invoice_id INTO v,inv FROM public.treasury_vouchers
 WHERE voucher_no='RCT-0011-2026' AND description='اختبار مؤقت - شيك تحت التحصيل';
 IF v IS NULL OR inv IS NULL THEN RAISE EXCEPTION 'Cheque test fixture missing'; END IF;
 UPDATE public.invoices SET status='Sent' WHERE id=inv;
 UPDATE public.treasury_vouchers SET status='approved' WHERE id=v;
 IF (SELECT status FROM public.invoices WHERE id=inv)<>'Sent' THEN
   RAISE EXCEPTION 'Uncleared cheque incorrectly paid invoice';
 END IF;
 IF (SELECT status FROM public.journal_entries WHERE id=(SELECT journal_entry_id FROM public.treasury_vouchers WHERE id=v))<>'Draft' THEN
   RAISE EXCEPTION 'Approval posted the ledger prematurely';
 END IF;
 BEGIN
   UPDATE public.treasury_vouchers SET invoice_id=NULL WHERE id=v;
 EXCEPTION WHEN OTHERS THEN
   IF SQLERRM LIKE '%استلام الشيك يتطلب%' THEN rejected:=true; ELSE RAISE; END IF;
 END;
 IF NOT rejected THEN RAISE EXCEPTION 'Cheque receipt accepted without invoice'; END IF;
END $$;
ROLLBACK;