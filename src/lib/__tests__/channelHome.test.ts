import { describe, expect, it } from "vitest";
import { channelHomePath } from "../channelHome";

describe("channel landing pages", () => {
  it("opens Treasury on the Treasury overview instead of the main dashboard", () => {
    expect(channelHomePath("treasury")).toBe("/treasury");
  });

  it("keeps other channels on their existing dashboard", () => {
    for (const channel of ["admin", "general_accounts", "operations", "station", "clearance", "contracts", "receivables", "payables"] as const) {
      expect(channelHomePath(channel)).toBe("/");
    }
  });
});