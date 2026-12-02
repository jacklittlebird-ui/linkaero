CREATE OR REPLACE FUNCTION public.create_treasury_voucher_journal() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_cash uuid; v_je uuid; v_no text; l jsonb; i int:=0; n int; v_base numeric; v_used numeric:=0; rcpt boolean; js public.journal_status;
BEGIN
 IF NEW.parent_pending_id IS NOT NULL THEN RETURN NEW; END IF;
 IF NEW.status='void' THEN
 IF NEW.journal_entry_id IS NOT NULL THEN UPDATE public.journal_entries SET status='Void' WHERE id=NEW.journal_entry_id; END IF;
 RETURN NEW;
 END IF;
 IF NEW.account_id IS NULL OR COALESCE(NEW.amount,0)<=0 THEN RETURN NEW; END IF;
 IF NEW.journal_entry_id IS NULL AND NEW.status IN ('draft','pending_approval') THEN RETURN NEW; END IF;
 v_cash:=public.treasury_cash_gl(NEW.bank_account_id,NEW.cash_account_id);
 rcpt:=NEW.voucher_type='receipt';
 js:=CASE WHEN NEW.status IN ('posted','settled') OR NEW.payment_subtype='pending_custody' THEN 'Posted'::public.journal_status ELSE 'Draft'::public.journal_status END;
 v_je:=NEW.journal_entry_id;
 IF v_je IS NULL THEN
 v_no:='JV-'||public.next_document_number('journal:treasury',NEW.voucher_date);
 INSERT INTO public.journal_entries(entry_no,entry_date,description,reference,reference_type,reference_id,status,posted_at,total_debit,total_credit,created_by,base_currency,company_id)
 VALUES(v_no,NEW.voucher_date,COALESCE(NULLIF(NEW.description,''),'Treasury voucher '||NEW.voucher_no),NEW.voucher_no,'treasury_voucher',NEW.id,js,CASE WHEN js='Posted' THEN now() END,NEW.base_amount,NEW.base_amount,COALESCE(auth.uid()::text,'system'),'EGP',NEW.company_id) RETURNING id INTO v_je;
 ELSE
 IF TG_OP='UPDATE' AND OLD.status IN ('posted','settled') THEN RETURN NEW; END IF;
 UPDATE public.journal_entries SET status='Draft' WHERE id=v_je;
 DELETE FROM public.journal_entry_lines WHERE entry_id=v_je;
 UPDATE public.journal_entries SET entry_date=NEW.voucher_date,description=NEW.description,total_debit=NEW.base_amount,total_credit=NEW.base_amount,company_id=NEW.company_id,posted_at=CASE WHEN js='Posted' THEN now() END WHERE id=v_je;
 END IF;
 INSERT INTO public.journal_entry_lines(entry_id,account_id,debit,credit,description,sort_order,company_id,station_id,service_type,airline_id,supplier_id,flight_schedule_id,transaction_currency,transaction_amount,exchange_rate,exchange_rate_date,base_currency,base_amount)
 VALUES(v_je,v_cash,CASE WHEN rcpt THEN NEW.base_amount ELSE 0 END,CASE WHEN rcpt THEN 0 ELSE NEW.base_amount END,NEW.voucher_no,1,NEW.company_id,NEW.station_id,NEW.service_type,NEW.airline_id,NEW.supplier_id,NEW.flight_schedule_id,NEW.currency,NEW.amount,NEW.exchange_rate,NEW.voucher_date,'EGP',NEW.base_amount);
 n:=jsonb_array_length(COALESCE(NEW.lines,'[]'::jsonb));
 IF n>0 THEN
 FOR l IN SELECT * FROM jsonb_array_elements(NEW.lines) LOOP
 i:=i+1;
 IF i=n THEN v_base:=NEW.base_amount-v_used; ELSE v_base:=round((l->>'amount')::numeric*NEW.exchange_rate,2); v_used:=v_used+v_base; END IF;
 INSERT INTO public.journal_entry_lines(entry_id,account_id,debit,credit,description,sort_order,company_id,station_id,service_type,airline_id,supplier_id,flight_schedule_id,transaction_currency,transaction_amount,exchange_rate,exchange_rate_date,base_currency,base_amount)
 VALUES(v_je,(l->>'account_id')::uuid,CASE WHEN rcpt THEN 0 ELSE v_base END,CASE WHEN rcpt THEN v_base ELSE 0 END,COALESCE(NULLIF(l->>'description',''),NEW.voucher_no),i+1,NEW.company_id,NEW.station_id,NEW.service_type,NEW.airline_id,NEW.supplier_id,NEW.flight_schedule_id,NEW.currency,(l->>'amount')::numeric,NEW.exchange_rate,NEW.voucher_date,'EGP',v_base);
 END LOOP;
 ELSE
 INSERT INTO public.journal_entry_lines(entry_id,account_id,debit,credit,description,sort_order,company_id,station_id,transaction_currency,transaction_amount,exchange_rate,exchange_rate_date,base_currency,base_amount)
 VALUES(v_je,NEW.account_id,CASE WHEN rcpt THEN 0 ELSE NEW.base_amount END,CASE WHEN rcpt THEN NEW.base_amount ELSE 0 END,NEW.voucher_no,2,NEW.company_id,NEW.station_id,NEW.currency,NEW.amount,NEW.exchange_rate,NEW.voucher_date,'EGP',NEW.base_amount);
 END IF;
 UPDATE public.journal_entries SET status=js WHERE id=v_je;
 IF NEW.journal_entry_id IS NULL THEN UPDATE public.treasury_vouchers SET journal_entry_id=v_je WHERE id=NEW.id; END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_treasury_voucher_journal ON public.treasury_vouchers;
CREATE TRIGGER trg_treasury_voucher_journal AFTER INSERT OR UPDATE OF status,account_id,lines,amount,exchange_rate,cash_account_id,bank_account_id,voucher_date,description,company_id,station_id ON public.treasury_vouchers FOR EACH ROW EXECUTE FUNCTION public.create_treasury_voucher_journal();
UPDATE public.journal_entries j SET status='Draft',posted_at=NULL FROM public.treasury_vouchers v WHERE v.journal_entry_id=j.id AND v.status IN ('draft','pending_approval','approved') AND COALESCE(v.payment_subtype,'')<>'pending_custody';
CREATE OR REPLACE FUNCTION public.guard_meeza_expenses_and_funding() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE k text; l jsonb;
BEGIN
 SELECT treasury_kind INTO k FROM public.cash_accounts WHERE id=NEW.cash_account_id;
 IF k='meeza' THEN
 FOR l IN SELECT * FROM jsonb_array_elements(NEW.lines) LOOP
 IF NOT EXISTS (SELECT 1 FROM public.chart_of_accounts WHERE id=(l->>'account_id')::uuid AND account_type='Expense' AND NOT is_group AND code NOT LIKE '8%') THEN RAISE EXCEPTION 'صرف ميزة مخصص لحسابات المصروفات العامة فقط'; END IF;
 END LOOP;
 END IF;
 IF NEW.movement_kind='meeza_funding' THEN
 IF k IS DISTINCT FROM 'cash' OR NEW.voucher_type<>'payment' OR NEW.payment_subtype<>'general' OR jsonb_array_length(NEW.lines)<>1 OR NOT EXISTS(SELECT 1 FROM public.cash_accounts WHERE treasury_kind='meeza' AND gl_account_id=(NEW.lines->0->>'account_id')::uuid AND currency=NEW.currency) THEN RAISE EXCEPTION 'تمويل ميزة: الطرف الدائن خزينة نقدية والطرف المدين حساب ميزة بنفس العملة'; END IF;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_meeza_expenses_and_funding() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER zz_guard_meeza_expenses_and_funding BEFORE INSERT OR UPDATE ON public.treasury_vouchers FOR EACH ROW EXECUTE FUNCTION public.guard_meeza_expenses_and_funding();