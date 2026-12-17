import { canonicalAircraft } from "@/lib/handlingVendorCost";

/** Sections of the Contracts screen a vendor contract can be filed under. */
export const VENDOR_CATEGORIES = ["Ground Handling", "Airport Fees", "Catering", "Fuel", "Transportation", "Other"] as const;
export const GROUND_HANDLING = "Ground Handling";

/** Handling providers the service report knows; a contract with one of these keys prices that provider's work order. */
export const KNOWN_HANDLING_VENDORS = [
  { provider: "egyptair", name: "Egypt Air Ground Services Co." },
  { provider: "eas", name: "Egyptian Aviation Services (EAS)" },
  { provider: "emaas", name: "Egyptian Marsa Alam Aviation Services (EMAAS)" },
  { provider: "zas", name: "ZAS" },
] as const;

/** Stable key for a vendor that is not one of the known handling providers. */
export function vendorProviderKey(name: string): string {
  return name.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
}

export type VendorRateKind = "basic" | "mtow" | "equipment" | "airport";

/**
 * What links a price to the service report: aircraft families for a basic price,
 * work-order line codes for an equipment / service price (per-hour prices match the per-hour table).
 */
export function rateMatchKeys(kind: VendorRateKind, unit: string, links: string): string[] {
  const parts = links.split(/[,;\n]/).map(s => s.trim()).filter(Boolean);
  if (kind === "basic") return [...new Set(parts.map(p => canonicalAircraft(p) || p.toUpperCase()))];
  if (kind === "equipment") return [...new Set(parts.map(p => (p.includes(":") ? p : `${unit === "hour" ? "hour" : "unit"}:${p}`)))];
  return [];
}
