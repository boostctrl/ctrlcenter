// Which view of an integration's figures a viewer gets, and which of them an
// app's card has for them: decided from the config alone, so what asks it
// needn't load the Monitor (lib/theirs.ts).
import { blankFigures, shownKeys, type ShownFigure } from "@/components/monitor/figures";
import type { TileView } from "@/components/monitor/glances";
import type { Access } from "../permissions";
import type { AppItem, Integration } from "../schema";
import { tileShownTo } from "../visibility";

// The view a viewer gets of any tile they may receive: theirs, whatever
// the tile is set to (#1178). Everyone, Members and Admins nest, each
// seeing at least what the one before does: a visitor counts and states,
// anyone signed in only very safe details besides (what's playing, how
// many problems), an admin everything. The members' view names no one, no
// server and no error.
// Which of those details they see is their permission set's to say (#1183):
// Members have both unless an admin changed it.
export const viewOf = ({ who, can }: Access): TileView => {
  if (who === "admin") return "admin";
  if (can.has("playing")) return can.has("health") ? "member" : "playing";
  return can.has("health") ? "health" : "public";
};

// The row an app's card has for this viewer, with nothing said in it yet: none
// when its figures aren't for them.
export function cardFigures(app: Pick<AppItem, "monitor" | "checkType" | "figures" | "figuresFor">, of: Integration | undefined, access: Access, checksOn: boolean): ShownFigure[] {
  if (!tileShownTo({ visibility: app.figuresFor ?? "admin" }, access)) return [];
  // A visitor isn't told how long a check took (#1191), and a push check times
  // nothing.
  const timed = checksOn && app.monitor !== false && app.checkType !== "push" && access.who !== "visitor";
  return blankFigures(of?.type ?? null, shownKeys(of?.type ?? null, app.figures), viewOf(access), timed);
}
