import { describe, it, expect } from "vitest";
import { computeDay, TVoucher, isCustody, advanceRemaining, costCentresComplete, projectTreasuryPool } from "./treasuryBalance";

const v = (p: Partial<TVoucher>): TVoucher => ({
  voucher_type: "receipt", payment_subtype: null, status: "posted",
  currency: "EGP", amount: 0, voucher_date: "2025-06-11", ...p,
});

describe("treasury balance equation", () => {
  it("includes saved receipts before approval or posting", () => {
    expect(computeDay([v({ amount: 500, status: "draft" })], "EGP", "2025-06-11").final).toBe(500);
  });
  it("includes saved payments before approval or posting", () => {
    expect(computeDay([v({ amount: 500, status: "draft" }), v({ amount: 120, voucher_type: "payment", payment_subtype: "general", status: "pending_approval" })], "EGP", "2025-06-11").final).toBe(380);
  });
  it("recomputes the balance after editing a saved payment", () => {
    const receipt = v({ amount: 500, status: "draft" });
    const payment = v({ amount: 120, voucher_type: "payment", payment_subtype: "general", status: "draft" });
    expect(computeDay([receipt, payment], "EGP", "2025-06-11").final).toBe(380);
    expect(computeDay([receipt, { ...payment, amount: 200 }], "EGP", "2025-06-11").final).toBe(300);
  });
  it("removes cancelled payments from operational balances", () => {
    expect(computeDay([v({ amount: 500 }), v({ amount: 120, voucher_type: "payment", status: "void" })], "EGP", "2025-06-11").final).toBe(500);
  });
  it("keeps pending draft custody out of available cash", () => {
    expect(computeDay([v({ amount: 500 }), v({ amount: 120, voucher_type: "pending", status: "draft" })], "EGP", "2025-06-11").final).toBe(380);
  });
  it("keeps advances outside custody totals", () => {
    const advance = v({ voucher_type: "payment", payment_subtype: "advance", amount: 4000, recovered_amount: 1000 });
    const r = computeDay([v({ amount: 10000 }), v({ voucher_type: "pending", amount: 2000 }), advance], "EGP", "2025-06-11");
    expect(isCustody(advance)).toBe(false);
    expect(r).toMatchObject({ pending: 2000, advances: 3000, final: 5000 });
  });
  it("fully repaid employee advance has no outstanding balance", () => {
    expect(advanceRemaining(v({ payment_subtype: "advance", amount: 4000, recovered_amount: 4000 }))).toBe(0);
  });
  it("requires every one of the four cost centres", () => {
    const centres = { airline_id: "airline", station_id: "station", service_type: "Security", supplier_account_id: "supplier" };
    expect(costCentresComplete(centres)).toBe(true);
    for (const key of Object.keys(centres)) expect(costCentresComplete({ ...centres, [key]: "" })).toBe(false);
  });
  it("opening + receipts − payments − pending = final", () => {
    const r = computeDay([
      v({ amount: 45200, voucher_date: "2025-06-10" }),
      v({ amount: 12500 }), v({ amount: 8200 }),
      v({ voucher_type: "payment", payment_subtype: "general", amount: 9500 }),
      v({ voucher_type: "payment", payment_subtype: "pending_custody", status: "approved", amount: 2000 }),
    ], "EGP", "2025-06-11");
    expect(r.opening).toBe(45200);
    expect(r.receipts).toBe(20700);
    expect(r.payments).toBe(9500);
    expect(r.cash).toBe(56400);
    expect(r.final).toBe(54400);
  });
  it("settled pending vouchers drop out of pending", () => {
    const r = computeDay([v({ voucher_type: "pending", status: "settled", amount: 500 })], "EGP", "2025-06-11");
    expect(r.pending).toBe(0);
  });
});

describe("separate treasury instruments", () => {
  const accounts = [
    { id: "cash", gl_account_id: "cash-gl", treasury_kind: "cash", currency: "EGP", opening_balance: 0 },
    { id: "card", gl_account_id: "card-gl", treasury_kind: "meeza", currency: "EGP", opening_balance: 0 },
    { id: "cheques", gl_account_id: "cheques-gl", treasury_kind: "collection_cheques", currency: "EGP", opening_balance: 0 },
  ];
  it("funds Meeza from cash exactly once with separate balances", () => {
    const vouchers = [v({ amount: 1000, cash_account_id: "cash", status: "draft" }), v({ voucher_type: "payment", payment_subtype: "general", amount: 300, cash_account_id: "cash", lines: [{ account_id: "card-gl", amount: 300 }], status: "draft" })];
    expect(computeDay(projectTreasuryPool(vouchers, accounts, "cash"), "EGP", "2025-06-11").final).toBe(700);
    expect(computeDay(projectTreasuryPool(vouchers, accounts, "meeza"), "EGP", "2025-06-11").final).toBe(300);
  });
  it("Meeza spending reduces only Meeza, not cash", () => {
    const vouchers = [v({ amount: 1000, cash_account_id: "cash" }), v({ voucher_type: "payment", amount: 100, cash_account_id: "card", payment_subtype: "general" })];
    expect(computeDay(projectTreasuryPool(vouchers, accounts, "cash"), "EGP", "2025-06-11").final).toBe(1000);
    expect(computeDay(projectTreasuryPool(vouchers, accounts, "meeza"), "EGP", "2025-06-11").final).toBe(-100);
  });
  it("collection cheque receipts and payments never inflate cash", () => {
    const vouchers = [v({ amount: 800, cash_account_id: "cheques", status: "draft" }), v({ voucher_type: "payment", payment_subtype: "general", amount: 250, cash_account_id: "cheques", status: "draft" })];
    expect(computeDay(projectTreasuryPool(vouchers, accounts, "cash"), "EGP", "2025-06-11").final).toBe(0);
    expect(computeDay(projectTreasuryPool(vouchers, accounts, "collection_cheques"), "EGP", "2025-06-11").final).toBe(550);
  });
  it("voiding funding restores cash and removes Meeza funding", () => {
    const voucher = v({ voucher_type: "payment", amount: 300, cash_account_id: "cash", status: "void", lines: [{ account_id: "card-gl", amount: 300 }] });
    expect(computeDay(projectTreasuryPool([voucher], accounts, "cash"), "EGP", "2025-06-11").final).toBe(0);
    expect(computeDay(projectTreasuryPool([voucher], accounts, "meeza"), "EGP", "2025-06-11").final).toBe(0);
  });
  it("editing Meeza funding updates both pools without a ledger posting", () => {
    const cashReceipt = v({ amount: 1000, cash_account_id: "cash", status: "draft" });
    const funding = v({ voucher_type: "payment", amount: 120, cash_account_id: "cash", status: "draft", lines: [{ account_id: "card-gl", amount: 120 }] });
    expect(computeDay(projectTreasuryPool([cashReceipt, funding], accounts, "cash"), "EGP", "2025-06-11").final).toBe(880);
    expect(computeDay(projectTreasuryPool([cashReceipt, funding], accounts, "meeza"), "EGP", "2025-06-11").final).toBe(120);
  });
  it("cancelling a collection receipt removes only its separate balance", () => {
    const receipt = v({ amount: 70, cash_account_id: "cheques", status: "void" });
    const cashReceipt = v({ amount: 1000, cash_account_id: "cash" });
    expect(computeDay(projectTreasuryPool([cashReceipt, receipt], accounts, "cash"), "EGP", "2025-06-11").final).toBe(1000);
    expect(computeDay(projectTreasuryPool([cashReceipt, receipt], accounts, "collection_cheques"), "EGP", "2025-06-11").final).toBe(0);
  });
});

import { computeRange } from "./treasuryBalance";
import { monthBounds } from "./flightCostReport";
describe("treasury range statement", () => {
  const v = (t: "receipt" | "payment", d: string, a: number) => ({ voucher_type: t, payment_subtype: t === "receipt" ? null : "general", status: "posted", currency: "EGP", amount: a, voucher_date: d });
  it("opening counts movements before from; range sums inside from..to", () => {
    const r = computeRange([v("receipt", "2026-11-01", 1000), v("payment", "2026-11-05", 200), v("receipt", "2026-11-10", 50), v("payment", "2026-11-20", 99)], "EGP", "2026-11-05", "2026-11-10");
    expect(r).toMatchObject({ opening: 1000, receipts: 50, payments: 200, cash: 850 });
  });
  it("monthBounds gives full month", () => {
    expect(monthBounds("02/2028")).toEqual({ from: "2028-02-01", to: "2028-02-29" });
    expect(monthBounds("13/2026")).toBeNull();
  });
});
