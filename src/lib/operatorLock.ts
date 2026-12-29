/**
 * Station and Operations never change the airline of a flight or saved report.
 * `openedOperator` is the airline the form opened with, so a blank new report
 * (or a flight with no airline) can still be given one.
 */
export function isOperatorLocked(channel: string | null | undefined, openedOperator: string | null | undefined): boolean {
  return ["station", "operations"].includes(String(channel || "").toLowerCase()) && !!(openedOperator || "").trim();
}
