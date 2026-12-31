// What the admin's lists call each widget instance (#297): its
// own title when it has one, else its type's label, numbered when several
// share it ("Notes", "Notes 2") so they stay tell-apart-able. A number is
// skipped when its label is already another instance's own or an earlier
// numbered one, so "Notes", "Notes", "Notes 2" are told apart as "Notes",
// "Notes 3", "Notes 2" (#484). Pure.
import { WIDGET_LABELS } from "../layout";
import { andList } from "../format";
import type { CalendarExtra, WidgetInstance } from "../schema";
import { skyTitle } from "../sky";

// The instance's own title; a calendar's is the name its card is headed with
// (#1224).
function ownTitle(w: WidgetInstance): string {
  if (w.type === "calendar") return w.name?.trim() ?? "";
  return "title" in w && typeof w.title === "string" ? w.title.trim() : "";
}

// `integrations`, given, names an integration's tile for the integration it
// shows (integrationLabels): a dozen read "Integration 4" to "Integration 12"
// in Boards & widgets (#916).
export function instanceLabels(instances: readonly WidgetInstance[], integrations?: Readonly<Record<string, string>>): Record<string, string> {
  return numbered(instances, (w) => {
    const shows = w.type === "integration" && w.integration ? integrations?.[w.integration] : undefined;
    // A card for the sky by what's on it (#1229).
    const has = w.type === "sky" ? skyTitle(w.parts) : "";
    return ownTitle(w) || shows || has || WIDGET_LABELS[w.type];
  });
}

// What each card is called on the board itself (#1220), in Customize, for one
// person or for everyone (#1392), and on My account: as it's headed, where the
// admin's lists go by its type. "Header card" above the weather, and
// "Calendar" above one headed Upcoming, were names nobody had seen. Two of a
// name are told apart by what they show, where that differs, before a number.
export function cardNames(
  instances: readonly WidgetInstance[],
  shown: {
    weather: boolean;
    // A country is chosen for its holidays.
    holidays: boolean;
    // The name on an integration's tile, and a feed's own title, where known.
    tile: (w: Extract<WidgetInstance, { type: "integration" }>) => string | undefined;
    feed: (w: Extract<WidgetInstance, { type: "feed" }>) => string | undefined;
  }
): Record<string, string> {
  const heading = (w: WidgetInstance): string | undefined => {
    switch (w.type) {
      case "headerCard":
        if (w.showClock) return shown.weather ? "Weather and clock" : "Clock";
        return shown.weather ? "Weather" : "Status";
      case "calendar":
        return w.homeView === "month" ? "Calendar" : "Upcoming";
      case "feed":
        return shown.feed(w)?.trim() || "Feed";
      case "integration":
        return shown.tile(w);
      case "sky":
        // Without a country, one set to holidays alone isn't shown at all.
        return skyTitle(shown.holidays || w.parts.every((p) => p === "holidays") ? w.parts : w.parts.filter((p) => p !== "holidays"));
    }
  };
  const name = (w: WidgetInstance) => ownTitle(w) || heading(w) || WIDGET_LABELS[w.type];
  // Several with one name and not one thing on them (#1479): "Weather" and
  // "Weather 2" were the weather now and a week of it, and nothing said which.
  const alike = new Map<string, WidgetInstance[]>();
  for (const w of instances) alike.set(name(w), [...(alike.get(name(w)) ?? []), w]);
  return numbered(instances, (w) => {
    const others = alike.get(name(w))!;
    const has = shows(w, others);
    return has && others.some((o) => shows(o, others) !== has) ? `${name(w)}, ${has}` : name(w);
  });
}

// What a calendar has beside its own events, in words.
const BESIDE: Record<CalendarExtra, string> = { holidays: "holidays", notices: "announcements", countdowns: "countdowns", episodes: "episodes", movies: "films" };

// What a card has on it that another of its name (`others`) may not, or nothing.
function shows(w: WidgetInstance, others: readonly WidgetInstance[]): string {
  switch (w.type) {
    // A list, where another is the tile of figures.
    case "integration":
      return w.view === "list" ? "as a list" : "";
    // What not every one of them has.
    case "calendar": {
      const only = w.sources.filter((s) => others.some((o) => o.type === "calendar" && !o.sources.includes(s)));
      return only.length > 0 ? `with ${andList(only.map((s) => BESIDE[s]))}` : "";
    }
    case "weather":
      return w.show === "now" ? "now" : w.show === "hours" ? "by the hour" : `${w.days} days`;
    case "status":
      return w.view === "list" ? "as a list" : "in one line";
    default:
      return "";
  }
}

function numbered(instances: readonly WidgetInstance[], name: (w: WidgetInstance) => string): Record<string, string> {
  const base = instances.map(name);
  const taken = new Set(base);
  const used = new Set<string>();
  // The last number given to each shared label; the first holder keeps it bare.
  const lastNumber = new Map<string, number>();
  const out: Record<string, string> = {};
  instances.forEach((w, i) => {
    const b = base[i];
    let label = b;
    const last = lastNumber.get(b);
    if (last === undefined) {
      lastNumber.set(b, 1);
    } else {
      let n = last + 1;
      while (taken.has(`${b} ${n}`) || used.has(`${b} ${n}`)) n++;
      lastNumber.set(b, n);
      label = `${b} ${n}`;
    }
    used.add(label);
    out[w.id] = label;
  });
  return out;
}
