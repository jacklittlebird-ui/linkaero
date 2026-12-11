export interface SearchableTreasuryAccount {
  id: string;
  code: string;
  name: string;
  name_ar: string | null;
}

export function isSupplierCollectionCheque(form: { instrument_mode: string; movement_kind: string; party_type: string }) {
  return form.instrument_mode === "collection_cheques" && (form.movement_kind === "supplier" || form.party_type === "Supplier");
}

export function collectionChequeReceiptError(form: {
  instrument_mode: string; movement_kind: string; party_type: string;
  party_name: string; cheque_no: string; cheque_date: string; on_account: boolean; invoice_id: string;
}): string | null {
  if (form.instrument_mode !== "collection_cheques") return null;
  if (isSupplierCollectionCheque(form)) return form.cheque_no.trim() ? null : "أدخل رقم الشيك";
  if (!form.party_name.trim() || !form.cheque_no.trim() || !form.cheque_date || (form.movement_kind === "customer" && !form.on_account && !form.invoice_id))
    return "استلام الشيك يتطلب اسم الطرف ورقم الشيك وتاريخه، والفاتورة ما لم يكن دفعة تحت الحساب";
  return null;
}

// One editable description feeds both voucher fields; retain legacy expense-only text.
export function treasuryVoucherNarrative(description: string, legacyExpenseItem?: string | null) {
  const narrative = description || legacyExpenseItem || "";
  return { description: narrative, expense_item: narrative || null };
}

const TREASURY_TABS = ["receipt", "general", "pending_custody", "advance", "cost", "meeza", "meeza_funding", "collection_receipt", "collection_payment", "balances", "fx"] as const;
export type TreasuryTab = typeof TREASURY_TABS[number];

export function treasuryTabFromParams(params: URLSearchParams): TreasuryTab {
  const tab = params.get("tab");
  return TREASURY_TABS.find((value) => value === tab) ?? "receipt";
}

export function treasuryTabParams(params: URLSearchParams, tab: TreasuryTab): URLSearchParams {
  const next = new URLSearchParams(params);
  next.set("tab", tab);
  return next;
}

export function normalizeAccountSearch(value: string): string {
  return value.toLowerCase().normalize("NFKD")
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[أإآٱ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه")
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (digit) => String(digit.charCodeAt(0) - 0x06f0));
}

export function filterTreasuryAccounts<T extends SearchableTreasuryAccount>(accounts: T[], query: string): T[] {
  const terms = normalizeAccountSearch(query).trim().split(/\s+/).filter(Boolean);
  return accounts.filter((account) => {
    const searchable = normalizeAccountSearch(`${account.code} ${account.name ?? ""} ${account.name_ar ?? ""}`);
    return terms.every((term) => searchable.includes(term));
  });
}

export function treasuryRateSide(voucherType: "receipt" | "payment" | "pending"): "sell" | "buy" {
  return voucherType === "receipt" ? "sell" : "buy";
}

export function selectTreasuryRate(
  currency: string,
  voucherType: "receipt" | "payment" | "pending",
  quote: { buy_rate: number | null; sell_rate: number | null } | null,
): number | null {
  if (currency === "EGP") return 1;
  const value = treasuryRateSide(voucherType) === "sell" ? quote?.sell_rate : quote?.buy_rate;
  return value != null && Number.isFinite(Number(value)) && Number(value) > 0 ? Number(value) : null;
}