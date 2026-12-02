ALTER TABLE public.cash_accounts ADD COLUMN treasury_kind text NOT NULL DEFAULT 'cash';
ALTER TABLE public.cash_accounts ADD CONSTRAINT cash_accounts_treasury_kind CHECK (treasury_kind IN ('cash','meeza','collection_cheques'));
ALTER TABLE public.treasury_vouchers ADD COLUMN cheque_no text;
ALTER TABLE public.treasury_vouchers ADD COLUMN cheque_date date;
ALTER TABLE public.treasury_vouchers ADD COLUMN drawn_on_bank text;

CREATE OR REPLACE FUNCTION public.guard_treasury_instrument() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE k text; c text; gl uuid;
BEGIN
 IF TG_OP='UPDATE' AND OLD.status IN ('posted','settled') AND (NEW.amount,NEW.currency,NEW.exchange_rate,NEW.lines,NEW.cash_account_id,NEW.bank_account_id,NEW.description,NEW.voucher_date,NEW.invoice_id,NEW.cheque_no,NEW.status) IS DISTINCT FROM (OLD.amount,OLD.currency,OLD.exchange_rate,OLD.lines,OLD.cash_account_id,OLD.bank_account_id,OLD.description,OLD.voucher_date,OLD.invoice_id,OLD.cheque_no,OLD.status) THEN
 RAISE EXCEPTION 'لا يمكن تعديل أو إلغاء سند مرحّل؛ يلزم قيد عكسي معتمد'; END IF;
 IF NEW.cash_account_id IS NOT NULL AND NEW.bank_account_id IS NOT NULL THEN RAISE EXCEPTION 'اختر طرف خزينة واحدًا فقط'; END IF;
 IF NEW.cash_account_id IS NOT NULL THEN
 SELECT treasury_kind,currency,gl_account_id INTO k,c,gl FROM public.cash_accounts WHERE id=NEW.cash_account_id;
 IF NEW.currency IS DISTINCT FROM c THEN RAISE EXCEPTION 'عملة السند يجب أن تطابق عملة حساب الخزينة'; END IF;
 END IF;
 IF k='meeza' THEN
 IF NEW.voucher_type<>'payment' OR NEW.payment_subtype<>'general' OR NEW.movement_kind<>'expense' THEN RAISE EXCEPTION 'ميزة مخصصة لسند صرف المصروفات العامة؛ التمويل يتم من الخزينة'; END IF;
 END IF;
 IF k='collection_cheques' THEN
 IF NEW.voucher_type NOT IN ('receipt','payment') OR (NEW.voucher_type='payment' AND NEW.payment_subtype<>'general') THEN RAISE EXCEPTION 'الشيكات تحت التحصيل تتطلب سند استلام أو صرف عام'; END IF;
 IF NEW.voucher_type='receipt' AND (NEW.invoice_id IS NULL OR NULLIF(btrim(NEW.party_name),'') IS NULL OR NEW.movement_kind<>'customer' OR COALESCE(NEW.on_account,false) OR NULLIF(btrim(NEW.cheque_no),'') IS NULL OR NEW.cheque_date IS NULL) THEN RAISE EXCEPTION 'استلام الشيك يتطلب العميل والفاتورة ورقم الشيك وتاريخه'; END IF;
 END IF;
 IF gl IS NOT NULL AND EXISTS (SELECT 1 FROM jsonb_array_elements(COALESCE(NEW.lines,'[]'::jsonb)) l WHERE (l->>'account_id')::uuid=gl) THEN RAISE EXCEPTION 'الحساب المقابل لا يمكن أن يكون نفس حساب الخزينة'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_treasury_instrument() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER zz_guard_treasury_instrument BEFORE INSERT OR UPDATE ON public.treasury_vouchers FOR EACH ROW EXECUTE FUNCTION public.guard_treasury_instrument();

CREATE OR REPLACE FUNCTION public.treasury_change_alert_and_ring() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE u uuid; changed boolean := false; title text; msg text;
BEGIN
 IF TG_OP='UPDATE' THEN
 changed := (NEW.amount,NEW.currency,NEW.exchange_rate,NEW.lines,NEW.description,NEW.party_name,NEW.cash_account_id,NEW.bank_account_id,NEW.voucher_date,NEW.invoice_id,NEW.cheque_no,NEW.cheque_date,NEW.drawn_on_bank) IS DISTINCT FROM (OLD.amount,OLD.currency,OLD.exchange_rate,OLD.lines,OLD.description,OLD.party_name,OLD.cash_account_id,OLD.bank_account_id,OLD.voucher_date,OLD.invoice_id,OLD.cheque_no,OLD.cheque_date,OLD.drawn_on_bank) OR (NEW.status='void' AND OLD.status<>'void');
 IF changed THEN
 title := CASE WHEN NEW.status='void' THEN 'إلغاء سند خزينة' ELSE 'تعديل سند خزينة' END;
 msg := NEW.voucher_no || ' — القيمة السابقة: ' || OLD.amount || ' ' || OLD.currency || ' — القيمة الحالية: ' || NEW.amount || ' ' || NEW.currency || ' — البيان: ' || COALESCE(NEW.description,'') || ' — راجع استلام/رد الأموال وتعديل المستند وفقًا للحركة؛ تم تحديث الرصيد التشغيلي.';
 END IF;
 END IF;
 FOR u IN SELECT DISTINCT user_id FROM public.user_roles WHERE role IN ('admin','treasury','general_accounts','accountant','payables') UNION SELECT NEW.created_by WHERE NEW.created_by IS NOT NULL LOOP
 IF changed THEN INSERT INTO public.notifications(user_id,title,message,type,category,link) VALUES(u,title,msg,'warning','treasury','/accounting/treasury-vouchers'); END IF;
 PERFORM realtime.send('{}'::jsonb,'changed','treasury:'||u::text,true);
 END LOOP;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.treasury_change_alert_and_ring() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER zz_treasury_change_alert_and_ring AFTER INSERT OR UPDATE ON public.treasury_vouchers FOR EACH ROW EXECUTE FUNCTION public.treasury_change_alert_and_ring();
CREATE POLICY treasury_private_doorbell ON realtime.messages FOR SELECT TO authenticated USING (realtime.topic()='treasury:' || (SELECT auth.uid())::text);
