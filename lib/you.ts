// Your own settings live at /you (#638), one section at a time: ?section=
// names it (profile, look, preferences, dashboard, sign-in, sessions,
// tokens). The old /settings and /account addresses lead here.
export type YouSection = "profile" | "look" | "preferences" | "dashboard" | "sign-in" | "sessions" | "tokens";

// The /you address for a section, carrying along the rest of a query (an
// invite's welcome, a password to change, a provider's answer).
export function youHref(query: Record<string, string | string[] | undefined> = {}, section?: YouSection): string {
  const params = new URLSearchParams();
  if (section) params.set("section", section);
  for (const [k, v] of Object.entries(query)) {
    if (k === "section" || v === undefined) continue;
    for (const one of Array.isArray(v) ? v : [v]) params.append(k, one);
  }
  const qs = params.toString();
  return qs ? `/you?${qs}` : "/you";
}
