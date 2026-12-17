import { describe, expect, it } from "vitest";
import { rateMatchKeys, vendorProviderKey } from "./vendorContracts";

describe("vendor contracts", () => {
  it("builds a stable vendor key from the vendor name", () => {
    expect(vendorProviderKey("  Nile Catering Co. ")).toBe("nile_catering_co");
  });
  it("links a basic price to aircraft families", () => {
    expect(rateMatchKeys("basic", "flight", "A20N, b738, A320")).toEqual(["A320", "B737-800"]);
  });
  it("links an equipment price to the work-order table that matches its unit", () => {
    expect(rateMatchKeys("equipment", "hour", "204")).toEqual(["hour:204"]);
    expect(rateMatchKeys("equipment", "service", "218, hour:218D")).toEqual(["unit:218", "hour:218D"]);
  });
  it("gives airport and weight-band prices no line links", () => {
    expect(rateMatchKeys("mtow", "flight", "A320")).toEqual([]);
  });
});
