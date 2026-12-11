import { describe, expect, it } from "vitest";
import { collectionChequeReceiptError, isSupplierCollectionCheque, filterTreasuryAccounts, selectTreasuryRate, treasuryRateSide, treasuryTabFromParams, treasuryTabParams, treasuryVoucherNarrative } from "./treasuryEntry";

const accounts = [
  { id: "current", code: "12110011", name: "جارى الشريك لينك مصر جنيه", name_ar: "جارى الشريك لينك مصر جنيه" },
  { id: "bank", code: "1201220001", name: "CIB", name_ar: "البنك التجارى الدولى" },
];
describe("treasury entry rules", () => {
  const supplierCheque = { instrument_mode: "collection_cheques", movement_kind: "supplier", party_type: "Supplier", party_name: "", cheque_no: "CHK-123", cheque_date: "", on_account: false, invoice_id: "" };
  it("accepts a supplier collection cheque with just its cheque number and no customer or invoice", () => {
    expect(collectionChequeReceiptError(supplierCheque)).toBeNull();
    expect(isSupplierCollectionCheque({ ...supplierCheque, movement_kind: "customer" })).toBe(true);
    expect(isSupplierCollectionCheque({ ...supplierCheque, instrument_mode: "cash" })).toBe(false);
  });
  it("requires the cheque number for supplier cheques", () => {
    expect(collectionChequeReceiptError({ ...supplierCheque, cheque_no: " " })).toBe("أدخل رقم الشيك");
  });
  it("retains invoice and customer requirements for customer cheques except on-account invoices", () => {
    const customer = { ...supplierCheque, movement_kind: "customer", party_type: "Customer", party_name: "عميل", cheque_date: "2026-12-11" };
    expect(collectionChequeReceiptError(customer)).not.toBeNull();
    expect(collectionChequeReceiptError({ ...customer, on_account: true })).toBeNull();
    expect(collectionChequeReceiptError({ ...customer, invoice_id: "invoice-1" })).toBeNull();
    expect(collectionChequeReceiptError({ ...customer, invoice_id: "invoice-1", party_name: "" })).not.toBeNull();
  });
  it("keeps the expense item identical to the accounting description for receipts and payments", () => {
    expect(treasuryVoucherNarrative("سداد مصروفات الكهرباء", "بيان قديم مختلف")).toEqual({
      description: "سداد مصروفات الكهرباء", expense_item: "سداد مصروفات الكهرباء",
    });
    expect(treasuryVoucherNarrative("تحصيل مستحقات العميل")).toEqual({
      description: "تحصيل مستحقات العميل", expense_item: "تحصيل مستحقات العميل",
    });
    expect(treasuryVoucherNarrative("", "مصروف سابق")).toEqual({
      description: "مصروف سابق", expense_item: "مصروف سابق",
    });
    expect(treasuryVoucherNarrative("")).toEqual({ description: "", expense_item: null });
  });
  it("preserves independent instrument tabs in portal links", () => {
    for (const tab of ["meeza", "collection_receipt", "collection_payment"]) expect(treasuryTabFromParams(new URLSearchParams(`tab=${tab}`))).toBe(tab);
  });
  it("resolves receipt and payment navigation from the current URL", () => {
    expect(treasuryTabFromParams(new URLSearchParams("tab=general"))).toBe("general");
    expect(treasuryTabFromParams(new URLSearchParams("tab=receipt"))).toBe("receipt");
  });
  it("updates the tab without removing other URL parameters", () => {
    const original = new URLSearchParams("tab=receipt&filter=draft");
    const next = treasuryTabParams(original, "general");
    expect(next.get("tab")).toBe("general");
    expect(next.get("filter")).toBe("draft");
    expect(original.get("tab")).toBe("receipt");
  });
  it("defaults missing or invalid tabs to receipts", () => {
    expect(treasuryTabFromParams(new URLSearchParams())).toBe("receipt");
    expect(treasuryTabFromParams(new URLSearchParams("tab=invalid"))).toBe("receipt");
  });
  it("finds current accounts regardless of Arabic ya spelling", () => {
    expect(filterTreasuryAccounts(accounts, "جاري الشريك").map((a) => a.id)).toEqual(["current"]);
  });
  it("searches account code fragments including Arabic numerals", () => {
    expect(filterTreasuryAccounts(accounts, "١٢١١٠٠١١").map((a) => a.id)).toEqual(["current"]);
  });
  it("searches English account name fragments", () => {
    expect(filterTreasuryAccounts(accounts, "ci").map((a) => a.id)).toEqual(["bank"]);
  });
  it("uses the selling rate for receipts", () => {
    expect(treasuryRateSide("receipt")).toBe("sell");
    expect(selectTreasuryRate("USD", "receipt", { buy_rate: 50, sell_rate: 51 })).toBe(51);
  });
  it("uses the buying rate for payments", () => {
    expect(selectTreasuryRate("USD", "payment", { buy_rate: 50, sell_rate: 51 })).toBe(50);
  });
  it("uses the buying rate for pending vouchers", () => {
    expect(selectTreasuryRate("USD", "pending", { buy_rate: 50, sell_rate: 51 })).toBe(50);
  });
  it("uses parity only for EGP", () => {
    expect(selectTreasuryRate("EGP", "receipt", null)).toBe(1);
  });
  it("does not substitute parity or a mid rate when a quote is missing", () => {
    expect(selectTreasuryRate("USD", "receipt", null)).toBeNull();
    expect(selectTreasuryRate("USD", "receipt", { buy_rate: 50, sell_rate: null })).toBeNull();
  });
});