import { describe, expect, it } from "vitest";
import { isOperatorLocked } from "./operatorLock";

describe("Account / Operator lock", () => {
  it("locks the airline for Station and Operations", () => {
    expect(isOperatorLocked("station", "Jazeera Airways")).toBe(true);
    expect(isOperatorLocked("operations", "Jazeera Airways")).toBe(true);
  });
  it("leaves other portals able to change it", () => {
    expect(isOperatorLocked("receivables", "Jazeera Airways")).toBe(false);
    expect(isOperatorLocked("admin", "Jazeera Airways")).toBe(false);
  });
  it("lets a blank new report be given an airline", () => {
    expect(isOperatorLocked("station", "")).toBe(false);
  });
});
