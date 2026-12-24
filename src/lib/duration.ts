/** Durations entered as HH:MM and stored as whole minutes. */
export function maskDuration(text: string): string {
  const d = (text || "").replace(/[^0-9]/g, "").slice(0, 4);
  return d.length > 2 ? `${d.slice(0, 2)}:${d.slice(2)}` : d;
}

/** Minutes of a complete HH:MM value, or null while it is incomplete or its minutes exceed 59. */
export function durationToMinutes(text: string): number | null {
  const m = /^(\d{2}):(\d{2})$/.exec(text || "");
  if (!m || +m[2] > 59) return null;
  return +m[1] * 60 + +m[2];
}

export function minutesToDuration(minutes: number | null | undefined): string {
  const n = Math.max(0, Math.round(Number(minutes) || 0));
  if (!n) return "";
  return `${String(Math.floor(n / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`;
}

/** True for a complete 24-hour clock time written as HH:MM (00:00 to 23:59). */
export function isClockTime(text: string | null | undefined): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(text || "");
}
