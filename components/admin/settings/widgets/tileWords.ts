import type { ResolvedSets } from "@/lib/permissions";
import type { Permission } from "@/lib/schema/permissions";
import type { WidgetInstance } from "@/lib/schema";
import type { TileChoice } from "@/lib/services/ids";

// What a service's tile gives each who gets it, by the permission sets
// (#1183): what an admin reads under its Who sees it. Plain functions,
// tested without a browser.

type Chosen = Pick<TileChoice, "label" | "lite" | "plays" | "health"> | undefined;
type Who = Extract<WidgetInstance, { type: "integration" }>["visibility"];

// Someone with this set, or null when the tile isn't theirs at all: it's
// counts and states before it's anything else.
function sees(can: readonly Permission[], chosen: Chosen): string | null {
  if (!can.includes("counts")) return null;
  if (chosen?.plays && can.includes("playing"))
    return chosen.lite
      ? "what's playing and its counts, never who's watching or listening, or the server's name"
      : "what's playing, how many streams and whether they're transcoding, never who's watching or the server's name";
  if (can.includes("health"))
    return chosen?.health ? "counts and states, and how many health problems, never what they are" : "counts and states, and how many things are worth a look, naming none";
  return "counts and states only — no names, titles, hosts or errors";
}

export function tileWords(who: Who, chosen: Chosen, sets: ResolvedSets): string {
  if (who === "admin")
    // A lighter one has no page: its tile leads to the service (#916).
    return chosen?.lite ? `Only admins, signed in, see this tile; it opens ${chosen.label} itself.` : "Only admins, signed in, see this tile; it opens the integration's page.";
  const visitor = who === "public" ? sees(sets.everyone, chosen) : null;
  const member = sees(sets.members, chosen);
  if (visitor && visitor === member) return `Everyone gets this tile: ${visitor}. An admin sees all of it.`;
  if (visitor) return `Everyone gets this tile, each at their level: a visitor ${visitor}; anyone signed in ${member}; an admin all of it.`;
  if (member) return `Anyone signed in gets this tile: ${member}. An admin sees all of it; a visitor doesn't get it${who === "public" ? ", as only members have Counts and states" : ""}.`;
  const some = Object.values(sets.groups).some((g) => Array.isArray(g) && g.includes("counts"));
  return some ? "Only admins and the groups with Counts and states get this tile: members don't have it." : "Only admins get this tile for now: nobody else has Counts and states.";
}
