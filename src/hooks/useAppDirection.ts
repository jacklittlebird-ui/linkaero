import { useEffect, useState } from "react";
import i18n from "@/i18n";

export type AppDir = "rtl" | "ltr";

/** Current writing direction: Arabic means right-to-left, everything else left-to-left-to-right. */
export const appDir = (): AppDir => ((i18n.language || "").startsWith("ar") ? "rtl" : "ltr");

/** Live writing direction of the interface; re-renders when the user switches language. */
export function useAppDirection(): AppDir {
  const [dir, setDir] = useState<AppDir>(appDir());
  useEffect(() => {
    const on = (lng: string) => setDir((lng || "").startsWith("ar") ? "rtl" : "ltr");
    i18n.on("languageChanged", on);
    return () => {
      i18n.off("languageChanged", on);
    };
  }, []);
  return dir;
}
