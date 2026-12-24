import { describe, it, expect } from "vitest";
import { canSeeCharges } from "./chargeVisibility";

describe("who sees charges", () => {
  it("hides charges in the Clearance, Station and Operations portals", () => {
    for (const c of ["clearance", "station", "operations"]) expect(canSeeCharges(c)).toBe(false);
  });
  it("shows charges in the accounts portals and to management", () => {
    for (const c of ["receivables", "payables", "general_accounts", "treasury", "admin"]) expect(canSeeCharges(c)).toBe(true);
  });
});
