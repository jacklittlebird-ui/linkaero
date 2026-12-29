import { describe, expect, it } from "vitest";
import { canSeeService, filterNavForScope, resolveServiceTab } from "./serviceScope";
import { getNavForChannel } from "@/config/channelNavConfig";

const paths = (scope: "security" | "handling" | null) =>
  filterNavForScope(getNavForChannel("operations"), scope).flatMap((s) => [s.path, ...(s.children || []).map((c) => c.path)]);

describe("service scope", () => {
  it("keeps a Security account on Security even when a link asks for Handling", () => {
    expect(resolveServiceTab("security", "handling")).toBe("security");
    expect(canSeeService("security", "handling")).toBe(false);
  });
  it("keeps a Handling account on Handling even when a link asks for Security", () => {
    expect(resolveServiceTab("handling", "security")).toBe("handling");
    expect(canSeeService("handling", "security")).toBe(false);
  });
  it("leaves unrestricted accounts with both services", () => {
    expect(resolveServiceTab(null, "handling")).toBe("handling");
    expect(canSeeService(null, "security") && canSeeService(null, "handling")).toBe(true);
  });
  it("removes security irregularity reports from the Handling menu only", () => {
    expect(paths("handling")).not.toContain("/irregularity-reports");
    expect(paths("handling")).toContain("/service-report");
    expect(paths("security")).toContain("/irregularity-reports");
  });
});
