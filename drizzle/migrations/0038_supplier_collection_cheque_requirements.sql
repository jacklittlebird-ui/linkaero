CREATE OR REPLACE FUNCTION public.guard_treasury_instrument() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE k text; c text; gl uuid;
BEGIN
 IF TG_OP='UPDATE' AND OLD.status IN ('posted','settled') AND (NEW.amount,NEW.currency,NEW.exchange_rate,NEW.lines,NEW.cash_account_id,NEW.bank_account_id,NEW.description,NEW.voucher_date,NEW.invoice_id,NEW.cheque_no,NEW.status) IS DISTINCT FROM (OLD.amount,OLD.currency,OLD.exchange_rate,OLD.lines,OLD.cash_account_id,OLD.bank_account_id,OLD.description,OLD.voucher_date,OLD.invoice_id,OLD.cheque_no,OLD.status) THEN
 RAISE EXCEPTION 'لا يمكن تعديل أو إلغاء سند مرحّل؛ يلزم قيد عكسي معتمد'; END IF;
 IF NEW.cash_account_id IS NOT NULL AND NEW.bank_account_id IS NOT NULL THEN RAISE EXCEPTION 'اختر طرف خزينة واحدًا فقط'; END IF;
 IF NEW.cash_account_id IS NOT NULL THEN
 SELECT treasury_kind,currency,gl_account_id INTO k,c,gl FROM public.cash_accounts WHERE id=NEW.cash_account_id;
 IF NEW.currency::text IS DISTINCT FROM c THEN RAISE EXCEPTION 'عملة السند يجب أن تطابق عملة حساب الخزينة'; END IF;
 END IF;
 IF k='meeza' THEN
 IF NEW.voucher_type<>'payment' OR NEW.payment_subtype<>'general' OR NEW.movement_kind<>'expense' THEN RAISE EXCEPTION 'ميزة مخصصة لسند صرف المصروفات العامة؛ التمويل يتم من الخزينة'; END IF;
 END IF;
 IF k='collection_cheques' THEN
 IF NEW.voucher_type NOT IN ('receipt','payment') OR (NEW.voucher_type='payment' AND NEW.payment_subtype<>'general') THEN RAISE EXCEPTION 'الشيكات تحت التحصيل تتطلب سند استلام أو صرف عام'; END IF;
 IF NEW.voucher_type='receipt' THEN
   IF NEW.movement_kind='supplier' OR NEW.party_type='Supplier' THEN
     IF NULLIF(btrim(NEW.cheque_no),'') IS NULL THEN RAISE EXCEPTION 'أدخل رقم الشيك'; END IF;
     NEW.invoice_id := NULL;
     NEW.vendor_invoice_id := NULL;
   ELSE
     IF NULLIF(btrim(NEW.party_name),'') IS NULL OR NULLIF(btrim(NEW.cheque_no),'') IS NULL OR NEW.cheque_date IS NULL OR (NEW.movement_kind='customer' AND NOT COALESCE(NEW.on_account,false) AND NEW.invoice_id IS NULL) THEN
       RAISE EXCEPTION 'استلام الشيك يتطلب اسم الطرف ورقم الشيك وتاريخه، والفاتورة ما لم يكن دفعة تحت الحساب';
     END IF;
   END IF;
 END IF;
 END IF;
 IF gl IS NOT NULL AND EXISTS (SELECT 1 FROM jsonb_array_elements(COALESCE(NEW.lines,'[]'::jsonb)) l WHERE (l->>'account_id')::uuid=gl) THEN RAISE EXCEPTION 'الحساب المقابل لا يمكن أن يكون نفس حساب الخزينة'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_treasury_instrument() FROM PUBLIC,anon,authenticated;