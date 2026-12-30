import type { ResolvedSets } from "@/lib/permissions";
import type { Permission } from "@/lib/schema/permissions";
import type { WidgetInstance } from "@/lib/schema";
import type { TileChoice } from "@/lib/services/ids";

// What a service's tile gives each who gets it, by the permission sets
// (#1183): what an admin reads under its Who sees it. Plain functions,
// tested without a browser.

type Chosen = Pick<TileChoice, "label" | "lite" | "plays" | "health"> | undefined;
type Lister = Pick<TileChoice, "type" | "plays" | "lite">;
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
    return chosen?.lite ? `Only admins, signed in, get this card; it leads to ${chosen.label} itself.` : "Only admins, signed in, get this card; it leads to the integration's page.";
  const visitor = who === "public" ? sees(sets.everyone, chosen) : null;
  const member = sees(sets.members, chosen);
  if (visitor && visitor === member) return `Everyone gets this card: ${visitor}. An admin sees all of it.`;
  if (visitor) return `Everyone gets this card, each at their level: a visitor ${visitor}; anyone signed in ${member}; an admin all of it.`;
  if (member) return `Anyone signed in gets this card: ${member}. An admin sees all of it; a visitor doesn't get it${who === "public" ? ", as only members have Counts and states" : ""}.`;
  const some = Object.values(sets.groups).some((g) => Array.isArray(g) && g.includes("counts"));
  return some ? "Only admins and the groups with Counts and states get this card: members don't have it." : "Only admins get this card for now: nobody else has Counts and states.";
}

// What a kind's list has in it (#1232), as its editor offers it.
export function listOffer({ type, plays }: Lister): string {
  if (plays) return "A list of what’s playing";
  if (type === "sonarr" || type === "radarr") return "A list of what’s coming up";
  if (type === "proxmox") return "A list of nodes and guests";
  if (type === "unraid") return "The array, parity and disks";
  return "Containers that are stopped or unhealthy";
}

// Under that choice: how wide the card has to be, and who gets the list,
// where the tile isn't for admins alone.
export function listWords(who: Who, { type, plays, lite }: Lister): string {
  const wide = "Where the card is a third of the board wide or more, and on a phone; on a narrower one, and an ambient kiosk, it’s the tile.";
  if (who === "admin") return wide;
  if (plays) return `${wide} Whoever may see what’s playing gets the titles${lite ? "" : ", an admin the rest of each row too"}; anyone else gets the tile.`;
  if (type === "sonarr" || type === "radarr")
    return `${wide} Admins get the list, and members who may see its ${type === "sonarr" ? "episodes" : "films"} on the calendar: those with the Media page, while this one feeds it. Anyone else gets the tile.`;
  return `${wide} Its rows are names, so only admins get the list; anyone else gets the tile.`;
}
