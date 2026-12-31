// My account lives at /account (#638, #698), one section at a time:
// ?section= names it. Its old addresses lead here: /you, where it was from
// 3.5.0 until #698, keeping the section; /settings, to the look.
export const ACCOUNT_PATH = "/account";
// The address it had before, an alias now: the one place that names it.
export const OLD_ACCOUNT_PATH = "/you";

export const ACCOUNT_SECTIONS = ["profile", "look", "preferences", "dashboard", "notifications", "sign-in", "sessions", "tokens"] as const;
export type AccountSection = (typeof ACCOUNT_SECTIONS)[number];

const isSection = (v: unknown): v is AccountSection => (ACCOUNT_SECTIONS as readonly unknown[]).includes(v);

// The query keys that come about signing in: a password to change, an
// invite just taken, a provider connected or not. A link with one and no
// section opens on Sign-in.
const SIGN_IN_KEYS = ["change", "welcome", "provider", "providerError"];

// The rows of its sections that a search can be about ("location"), which the
// address names for the keyboard to land on; `top`: the section's own title.
export const ACCOUNT_ROWS = ["top", "mode", "motion", "text-size", "density", "theme", "time-zone", "clock", "week-start", "open-apps", "units", "weather", "start-board", "my-board"] as const;
export type AccountRow = (typeof ACCOUNT_ROWS)[number];
export const ROW_PARAM = "at";
export const isAccountRow = (v: unknown): v is AccountRow => (ACCOUNT_ROWS as readonly unknown[]).includes(v);
export const rowId = (row: AccountRow) => `you-row-${row}`;

type Query = Record<string, string | string[] | undefined>;

// The section a query opens on: the one it names, else Sign-in for one
// about signing in, else none (the page's own choice).
export function openingSection(query: Query): AccountSection | undefined {
  return isSection(query.section) ? query.section : SIGN_IN_KEYS.some((k) => k in query) ? "sign-in" : undefined;
}

// The /account address for a section, carrying along the rest of a query
// (an invite's welcome, a password to change, a provider's answer). Without
// one named, the section the query opens on.
export function accountHref(query: Query = {}, section?: AccountSection): string {
  const go = section ?? openingSection(query);
  const params = new URLSearchParams();
  if (go) params.set("section", go);
  for (const [k, v] of Object.entries(query)) {
    if (k === "section" || v === undefined) continue;
    for (const one of Array.isArray(v) ? v : [v]) params.append(k, one);
  }
  const qs = params.toString();
  return qs ? `${ACCOUNT_PATH}?${qs}` : ACCOUNT_PATH;
}
