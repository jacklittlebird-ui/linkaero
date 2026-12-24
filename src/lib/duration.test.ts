import { describe, it, expect } from "vitest";
import { maskDuration, durationToMinutes, minutesToDuration } from "./duration";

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
