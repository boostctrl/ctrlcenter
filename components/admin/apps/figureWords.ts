import { figuresOf } from "@/components/monitor/figures";
import type { ResolvedSets } from "@/lib/permissions";
import { RESPONSE_FIGURE } from "@/lib/schema";
import type { ServiceId } from "@/lib/services/ids";
import type { AppDraft } from "./appDraft";

// Who gets an app's figures (#1231), by the permission sets (#1183), as its
// editor says under "Who sees them": the same rules as a tile's, on top of
// who sees the app. Plain functions, tested without a browser.

const list = (names: string[]) => (names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : (names[0] ?? ""));

export function figureWords(who: AppDraft["figuresFor"], type: ServiceId | null, keys: readonly string[], sets: ResolvedSets): string {
  if (who === "admin") return "Only admins, signed in, see them on the card.";
  const counts = { visitors: who === "public" && sets.everyone.includes("counts"), members: sets.members.includes("counts") };
  if (!counts.members) {
    const some = Object.values(sets.groups).some((g) => Array.isArray(g) && g.includes("counts"));
    return some ? "Only admins and the groups with Counts and states get them: members don't have it." : "Only admins get them for now: nobody else has Counts and states.";
  }
  if (keys.length > 0 && keys.every((k) => k === RESPONSE_FIGURE)) return `Anyone signed in who sees the app gets it.${who === "public" ? " A visitor doesn't get a response time." : ""}`;
  const first = counts.visitors
    ? "Everyone who sees the app gets them, signed in or not."
    : `Anyone signed in who sees the app gets them.${who === "public" ? " A visitor doesn't: only members have Counts and states." : ""}`;
  // The ones that stop short of whoever it's set to.
  const shown = type ? figuresOf(type).filter((f) => keys.includes(f.key)) : [];
  const admins = shown.filter((f) => f.for === "admin").map((f) => f.label);
  const healthy = (counts.visitors ? sets.everyone : sets.members).includes("health");
  const health = healthy ? [] : shown.filter((f) => f.for === "health").map((f) => f.label);
  const rest = [
    admins.length > 0 ? `${list(admins)}: admins only.` : null,
    health.length > 0 ? `${list(health)}: only those with the Health permission.` : null,
    counts.visitors && keys.includes(RESPONSE_FIGURE) ? "The response time: anyone signed in." : null,
  ].filter(Boolean);
  return [first, ...rest].join(" ");
}
