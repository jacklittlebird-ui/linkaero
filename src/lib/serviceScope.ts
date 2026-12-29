import type { NavSection } from "@/config/channelNavConfig";

/** Which service an account is limited to. null = both Security and Handling. */
export type ServiceKind = "security" | "handling";
export type ServiceScope = ServiceKind | null;

export function parseServiceScope(value: unknown): ServiceScope {
  return value === "security" || value === "handling" ? value : null;
}

export function canSeeService(scope: ServiceScope, service: ServiceKind): boolean {
  return scope === null || scope === service;
}

/** The tab to open: a limited account always lands on its own service, whatever the link asked for. */
export function resolveServiceTab(scope: ServiceScope, requested: string | null | undefined): ServiceKind {
  return scope ?? (requested === "handling" ? "handling" : "security");
}

/** Pages that hold only Security records. */
const SECURITY_ONLY_PATHS = ["/irregularity-reports"];

export function filterNavForScope(sections: NavSection[], scope: ServiceScope): NavSection[] {
  if (scope !== "handling") return sections;
  return sections
    .map((s) => (s.children ? { ...s, children: s.children.filter((c) => !SECURITY_ONLY_PATHS.includes(c.path)) } : s))
    .filter((s) => (s.children ? s.children.length > 0 : !SECURITY_ONLY_PATHS.includes(s.path || "")));
}
