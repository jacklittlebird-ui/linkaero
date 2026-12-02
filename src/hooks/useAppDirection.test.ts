import { describe, it, expect } from "vitest";
import i18n from "@/i18n";
import { appDir } from "@/hooks/useAppDirection";

// The user's rule: whenever the interface is Arabic, the whole display must be right-to-left.
describe("Arabic interface displays right-to-left", () => {
  it("is rtl while the interface language is Arabic", async () => {
    await i18n.changeLanguage("ar");
    expect(appDir()).toBe("rtl");
    expect(document.documentElement.dir).toBe("rtl");
  });
  it("is ltr while the interface language is English", async () => {
    await i18n.changeLanguage("en");
    expect(appDir()).toBe("ltr");
    expect(document.documentElement.dir).toBe("ltr");
  });
});
