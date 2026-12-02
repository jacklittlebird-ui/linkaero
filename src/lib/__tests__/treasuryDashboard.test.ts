import { describe, expect, it } from "vitest";
import { dailyTreasuryTransactions, positiveTreasuryBalances } from "../treasuryDashboard";

describe("treasury dashboard currency views", () => {
  it("shows every positive currency balance separately", () => {
    expect(positiveTreasuryBalances([{ currency: "EGP", final: 150 }, { currency: "USD", final: 20 }, { currency: "EUR", final: 0.01 }])).toEqual([
      { currency: "EGP", final: 150 }, { currency: "USD", final: 20 }, { currency: "EUR", final: 0.01 },
    ]);
  });
  it("hides zero balances without a zero EGP fallback", () => {
    expect(positiveTreasuryBalances([{ currency: "EGP", final: 0 }, { currency: "USD", final: 0 }])).toEqual([]);
  });
  it("does not include negative balances in the positive balance view", () => {
    expect(positiveTreasuryBalances([{ currency: "EGP", final: -10 }, { currency: "USD", final: 5 }])).toEqual([{ currency: "USD", final: 5 }]);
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