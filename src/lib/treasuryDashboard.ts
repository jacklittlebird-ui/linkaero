export function nonZeroTreasuryBalances<T extends { final: number }>(balances: T[]): T[] {
  return balances.filter((balance) => balance.final !== 0);
}

export function dailyTreasuryTransactions<T extends { currency: string; voucher_date: string }>(
  transactions: T[], currency: string, date: string,
): T[] {
  return transactions.filter((transaction) => transaction.currency === currency && transaction.voucher_date === date);
}