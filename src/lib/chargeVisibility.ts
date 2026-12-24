/** Fees, prices and totals are shown only outside the Clearance, Station and Operations portals. */
const NO_CHARGE_CHANNELS = ["clearance", "station", "operations"];

export function canSeeCharges(channel: string | null | undefined): boolean {
  return !NO_CHARGE_CHANNELS.includes(String(channel || "").toLowerCase());
}
