import { describe, expect, it } from "vitest";
import { dailyTreasuryTransactions, nonZeroTreasuryBalances, treasuryCardTransactions } from "../treasuryDashboard";
import type { TVoucher } from "../treasuryBalance";

const detailRows: (TVoucher & { id: string })[] = [
  { id: "old-receipt", voucher_type: "receipt", payment_subtype: null, status: "draft", currency: "USD", amount: 100, voucher_date: "2025-01-01" },
  { id: "payment", voucher_type: "payment", payment_subtype: "general", status: "posted", currency: "EGP", amount: 50, voucher_date: "2026-12-03" },
  { id: "custody", voucher_type: "pending", payment_subtype: "pending_custody", status: "settled", currency: "EUR", amount: 20, voucher_date: "2026-12-01" },
  { id: "advance", voucher_type: "payment", payment_subtype: "advance", status: "approved", currency: "EGP", amount: 30, voucher_date: "2026-12-02" },
  { id: "void", voucher_type: "receipt", payment_subtype: null, status: "void", currency: "EGP", amount: 90, voucher_date: "2026-12-03" },
];

describe("treasury card details", () => {
  it("opens all history and all currencies including custody and advances, excluding voids", () => {
    expect(treasuryCardTransactions(detailRows, "all").map((v) => v.id)).toEqual(["payment", "advance", "custody", "old-receipt"]);
  });
  it("includes settled custody and advances in their complete statement", () => {
    expect(treasuryCardTransactions(detailRows, "settlements").map((v) => v.id)).toEqual(["advance", "custody"]);
  });
  it("shows incoming transactions only on the incoming card", () => {
    expect(treasuryCardTransactions(detailRows, "incoming").map((v) => v.id)).toEqual(["old-receipt"]);
  });
  it("shows outgoing transactions without counting advances twice", () => {
    expect(treasuryCardTransactions(detailRows, "outgoing").map((v) => v.id)).toEqual(["payment"]);
  });
  it("shows both incoming and outgoing transactions for net movement", () => {
    expect(treasuryCardTransactions(detailRows, "net").map((v) => v.id)).toEqual(["payment", "old-receipt"]);
  });
});

describe("treasury dashboard currency views", () => {
  it("shows every positive currency balance separately", () => {
    expect(nonZeroTreasuryBalances([{ currency: "EGP", final: 150 }, { currency: "USD", final: 20 }, { currency: "EUR", final: 0.01 }])).toEqual([
      { currency: "EGP", final: 150 }, { currency: "USD", final: 20 }, { currency: "EUR", final: 0.01 },
    ]);
  });
  it("hides zero balances without a zero EGP fallback", () => {
    expect(nonZeroTreasuryBalances([{ currency: "EGP", final: 0 }, { currency: "USD", final: 0 }])).toEqual([]);
  });
  it("shows negative balances alongside positive balances", () => {
    expect(nonZeroTreasuryBalances([{ currency: "EGP", final: -10 }, { currency: "USD", final: 5 }])).toEqual([{ currency: "EGP", final: -10 }, { currency: "USD", final: 5 }]);
  });
  it("currency selection shows only that currency's transactions for today", () => {
    const rows = [
      { id: "today-usd", currency: "USD", voucher_date: "2026-12-02" },
      { id: "yesterday-usd", currency: "USD", voucher_date: "2026-12-01" },
      { id: "today-egp", currency: "EGP", voucher_date: "2026-12-02" },
    ];
    expect(dailyTreasuryTransactions(rows, "USD", "2026-12-02")).toEqual([rows[0]]);
  });
});