import { describe, it, expect } from "vitest";
import { maskDuration, durationToMinutes, minutesToDuration, isClockTime } from "./duration";

describe("delay duration as HH:MM", () => {
  it("shows stored minutes as HH:MM", () => {
    expect(minutesToDuration(95)).toBe("01:35");
    expect(minutesToDuration(0)).toBe("");
  });
  it("stores a typed HH:MM as minutes", () => {
    expect(durationToMinutes(maskDuration("0135"))).toBe(95);
    expect(durationToMinutes("12:00")).toBe(720);
  });
  it("rejects incomplete values and minutes above 59", () => {
    expect(durationToMinutes("01:3")).toBeNull();
    expect(durationToMinutes("01:75")).toBeNull();
  });
});

describe("HH:MM validation", () => {
  it("accepts complete valid times", () => {
    for (const v of ["01:30", "00:45", "12:15"]) {
      expect(isClockTime(v)).toBe(true);
      expect(durationToMinutes(v)).not.toBeNull();
    }
  });
  it("rejects malformed and impossible values", () => {
    for (const v of ["1:30", "130", "25:70", "ABC", "24:00", ""]) expect(isClockTime(v)).toBe(false);
    for (const v of ["1:30", "130", "25:70", "ABC"]) expect(durationToMinutes(v)).toBeNull();
  });
});
