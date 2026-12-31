// The figures on an app's card (#1231), from the integration its editor
// names: finished words, built on the server as a tile's are, so a board
// never receives a service's snapshot, nor learns that there is one from an
// app whose figures aren't for whoever is looking.
//
// Who that is goes by the tile's own rules (#1178, #1183): the app's
// `figuresFor` as a tile's `visibility` (admins alone unless it's set), then
// their permission set for which of the figures. The app's own audience is
// decided before any of this: only apps they can see come here.
import type { Access } from "../permissions";
import { RESPONSE_FIGURE, type AppItem, type Integration } from "../schema";
import { serviceState } from "../monitor-state";
import { sayError, serviceTrouble, troubleLine } from "../service-errors";
import { integrationLabels } from "../services/ids";
import { tileShownTo } from "../visibility";
import { within } from "../within";
import { blankFigures, readFigures, shownKeys, type ShownFigure } from "@/components/monitor/figures";
import { tileContent, withRest, type TileView } from "@/components/monitor/glances";
import { amberWords, integrationTrouble, worstFirst, worthALook } from "@/components/monitor/trouble";
import type { MonitorEntry } from "../monitor";
import { integrationPath, integrationSettings } from "../admin-nav";
import { readEntries, viewOf } from "./integration-tiles";

export type AppFigures = {
  // The row, in its order; empty for an ordinary card.
  figures: ShownFigure[];
  // That its integration needs a look, for the card's own mark: the word a
  // tile has for it, and which integration it is and what's wrong, as far as
  // they may know. `why`: the same in a few words, on the card itself (#1486):
  // only a pointer resting on it read the other. By count for anyone, an
  // admin too, whose link says it (#1475).
  // `said`: the row's own figures are all of that already.
  mark?: { word: string; title: string; why?: string; said?: true };
  // For the admin, in the row's place: why there's nothing of the
  // integration's to show. The app's own time stays beside it.
  note?: string;
  // And with either, where it's put right: its page, which says it to a phone
  // and a keyboard too, with no pointer to rest on the card, or its settings
  // when there's nothing to show.
  details?: string;
};
// What a card is drawn with. `late`: the service hadn't answered when the
// board was drawn, so the row holds its room, and is filled in from this.
export type AppFiguresRead = AppFigures & { late?: Promise<AppFigures> };

type App = Pick<AppItem, "id" | "monitor" | "checkType" | "integration" | "figures" | "figuresFor">;

// Its integration's trouble, not the app's, which opens as it should: "Not
// working" and "Not up to date" on its card read as the app's own (#1486).
const UNREAD = { word: "No figures", why: "Figures can't be read right now" };
const OLD = { word: "Old figures", why: "Figures from a while ago" };

// Whether each part of the reason is one of the row's figures: "1 error · 1
// download stuck" isn't beside "1 warning", nor beside "1 stuck" alone (#1486).
const inRow = (why: string, figures: readonly ShownFigure[]): boolean =>
  why.split(" · ").every((part) => figures.some((f) => f.wrong && part.startsWith(`${f.value} `) && part.includes(f.label)));
const reason = (why: string, figures: readonly ShownFigure[]) => ({ why, ...(inRow(why, figures) ? { said: true as const } : {}) });

// One app's, once its integration has been read.
export function figuresFrom(entry: MonitorEntry, name: string, blank: ShownFigure[], view: TileView, health: boolean, now: number, timeZone?: string): AppFigures {
  const state = serviceState(entry);
  const admin = view === "admin";
  // Turned off, or not set up: an ordinary card with the app's own time, if
  // that's one of them, and why for whoever can see to it.
  const own = blank.filter((f) => f.key === RESPONSE_FIGURE);
  if (state === "disabled" || state === "unconfigured") {
    if (!admin) return { figures: own };
    // Not by name, which a phone's card had no room for beside the rest.
    return { figures: own, note: `Its integration ${state === "disabled" ? "is off" : "isn't set up yet"}` };
  }
  // It can't be read. That's the integration's trouble, not the app's, which
  // may answer as it should: "Jellyfin isn't working" sent an admin to the
  // wrong one. Anyone else keeps the row, with nothing in it, and is told what
  // its tile tells them: it went, and the dot from amber to green, as things
  // got worse (#1231's second try-out).
  if (state !== "live" && state !== "stale") {
    if (!admin) return { figures: blank, mark: { ...UNREAD, title: `${name}: ${tileContent(entry, now, view, timeZone).lines[0]}` } };
    const why = troubleLine(entry.error);
    const note = `${own.length > 0 ? "Figures missing" : "No figures"}. ${entry.error && serviceTrouble(entry.error) === "other" ? sayError(entry.error) : why}`;
    return { figures: own, note, mark: { ...UNREAD, title: `${name}: ${why}` } };
  }
  const figures = readFigures(entry, blank, now, timeZone);
  // As its tile's dot, for the same viewer. Which thing it is, is an
  // admin's to read, the worst of them and how many more there are, amber ones
  // too; anyone else gets how many, or only that there's one.
  const mark = (word: string, count: string | null | undefined, words: string): AppFigures["mark"] => {
    const [first, ...rest] = admin ? worstFirst(integrationTrouble(entry, now)) : [];
    const title = `${name}: ${first ? withRest(first.message, rest.reduce((n, t) => n + (t.count ?? 1), 0)) : (count ?? words)}`;
    // With no count for it, an admin's link says where to read it instead.
    return { word, title, ...(count ? reason(count, figures) : admin ? {} : { why: word }) };
  };
  if (state === "stale") return { figures, mark: { ...OLD, title: `${name}: its last reading, as it isn't answering` } };
  const tile = tileContent(entry, now, view, timeZone);
  // An admin's tile names what's wrong where a member's counts it.
  if (tile.alert) return { figures, mark: mark("Needs fixing", (admin ? tileContent(entry, now, "member", timeZone) : tile).wrong, "needs fixing") };
  if (health && worthALook(entry, now)) return { figures, mark: mark("Worth a look", amberWords(entry, now), "worth a look") };
  return { figures };
}

// Its settings while it can't be read, else its page.
const detailsOf = (i: Integration, f: AppFigures): string => (f.note !== undefined ? integrationSettings(i.id) : integrationPath(i.id));

// The row an app's card has for this viewer, with nothing said in it yet: none
// when its figures aren't for them.
export function cardFigures(app: Omit<App, "id">, of: Integration | undefined, access: Access, checksOn: boolean): ShownFigure[] {
  if (!tileShownTo({ visibility: app.figuresFor ?? "admin" }, access)) return [];
  // A visitor isn't told how long a check took (#1191), and a push check times
  // nothing.
  const timed = checksOn && app.monitor !== false && app.checkType !== "push" && access.who !== "visitor";
  return blankFigures(of?.type ?? null, shownKeys(of?.type ?? null, app.figures), viewOf(access), timed);
}

// Every app's on a board, by app id. An app whose figures aren't for this
// viewer has no entry, and its integration isn't read for them. Each
// integration is read once, and holds the board up to `wait` as its tile
// does (#1171).
export async function loadAppFigures(
  apps: readonly App[],
  integrations: Integration[],
  { access, now, timeZone, checksOn, wait }: { access: Access; now: number; timeZone?: string; checksOn: boolean; wait: number }
): Promise<Record<string, AppFiguresRead>> {
  const view = viewOf(access);
  const health = access.who === "admin" || access.can.has("health");
  const names = integrationLabels(integrations);
  const byId = new Map(integrations.map((i) => [i.id, i]));
  const reads = new Map<string, Promise<MonitorEntry | null>>();
  const read = (id: string) => {
    const going = reads.get(id) ?? readEntries([id], integrations, access.who === "admin").then((all) => all.find((e) => e.id === id) ?? null, () => null);
    reads.set(id, going);
    return going;
  };
  const out: Record<string, AppFiguresRead> = {};
  await Promise.all(
    apps.map(async (app) => {
      if (!tileShownTo({ visibility: app.figuresFor ?? "admin" }, access)) return;
      const of = app.integration === undefined ? undefined : byId.get(app.integration);
      const figures = cardFigures(app, of, access, checksOn);
      // With none for them to see, its integration's mark goes too, but for an
      // admin, whose cards are where they'd look for it.
      if (figures.length === 0 && !(of && access.who === "admin")) return;
      if (!of) {
        out[app.id] = { figures };
        return;
      }
      const made = read(of.id).then((entry): AppFigures => (entry ? figuresFrom(entry, names[of.id], figures, view, health, now, timeZone) : { figures: [] }))
        .then((f): AppFigures => (access.who === "admin" && (f.mark || f.note !== undefined) ? { ...f, details: detailsOf(of, f) } : f))
        .catch((): AppFigures => ({ figures: [] }));
      const answer = await within(made, wait);
      out[app.id] = answer.late ? { figures, late: made } : answer.value;
    })
  );
  return out;
}
