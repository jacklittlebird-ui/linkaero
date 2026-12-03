import { isPending, isOperationalVoucher, type TVoucher } from "./treasuryBalance";

export type TreasuryDetailKind = "all" | "incoming" | "outgoing" | "net" | "settlements";

export function treasuryCardTransactions<T extends TVoucher>(transactions: T[], kind: TreasuryDetailKind): T[] {
  return transactions.filter((transaction) => {
    if (!isOperationalVoucher(transaction)) return false;
    if (kind === "all") return true;
    if (kind === "settlements") return isPending(transaction);
    if (isPending(transaction)) return false;
    if (kind === "incoming") return transaction.voucher_type === "receipt";
    if (kind === "outgoing") return transaction.voucher_type === "payment";
    return true;
  }).sort((a, b) => b.voucher_date.localeCompare(a.voucher_date));
}

export function nonZeroTreasuryBalances<T extends { final: number }>(balances: T[]): T[] {
  return balances.filter((balance) => balance.final !== 0);
}

export function dailyTreasuryTransactions<T extends { currency: string; voucher_date: string }>(
  transactions: T[], currency: string, date: string,
): T[] {
  return transactions.filter((transaction) => transaction.currency === currency && transaction.voucher_date === date);
}