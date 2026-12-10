import { describe, it, expect } from "vitest";
import { allowedHandlingProviders } from "./handlingWorkOrders";

describe("allowedHandlingProviders", () => {
  it("Marsa Alam (RMF) is handled only by EMAAS", () => {
    expect(allowedHandlingProviders({ station: "Marsa Alam", isMilitaryFlight: false })).toEqual(["emaas"]);
    expect(allowedHandlingProviders({ station: "RMF", isMilitaryFlight: true })).toEqual(["emaas"]);
  });
  it("normal stations offer Egypt Air and EAS", () => {
    expect(allowedHandlingProviders({ station: "Cairo", isMilitaryFlight: false })).toEqual(["egyptair", "eas"]);
  });
  it("military flight at a normal airport goes to Egypt Air or EAS, not ZAS", () => {
    expect(allowedHandlingProviders({ station: "Hurghada", isMilitaryFlight: true, militaryAirports: ["XXX"] })).toEqual(["egyptair", "eas"]);
  });
  it("military flight at a military airport goes to ZAS", () => {
    expect(allowedHandlingProviders({ station: "XXX", isMilitaryFlight: true, militaryAirports: ["XXX"] })).toEqual(["zas"]);
  });
  it("civil flight at a military airport is not given ZAS", () => {
    expect(allowedHandlingProviders({ station: "XXX", isMilitaryFlight: false, militaryAirports: ["XXX"] })).toEqual(["egyptair", "eas"]);
  });
});
