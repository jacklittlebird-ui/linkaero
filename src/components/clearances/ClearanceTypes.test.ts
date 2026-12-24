import { describe, expect, it } from "vitest";
import { Constants } from "@/integrations/supabase/types";
import { getClearanceTypesByCategory, HANDLING_CLEARANCE_TYPES, SECURITY_CLEARANCE_TYPES } from "./ClearanceTypes";

describe("shared service types", () => {
  it("keeps every handling choice saveable on a service report", () => {
    for (const type of HANDLING_CLEARANCE_TYPES) {
      expect(Constants.public.Enums.handling_type).toContain(type);
    }
    expect(getClearanceTypesByCategory("handling")).toEqual(HANDLING_CLEARANCE_TYPES);
  });
  it("keeps Security types separate from the Handling menu", () => {
    for (const type of SECURITY_CLEARANCE_TYPES) expect(HANDLING_CLEARANCE_TYPES).not.toContain(type);
    expect(getClearanceTypesByCategory("security")).toEqual(SECURITY_CLEARANCE_TYPES);
  });
});