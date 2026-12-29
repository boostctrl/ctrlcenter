// What an entity of Home Assistant's says (#1233), as Home Assistant itself
// would: "Open" for a door that's on, "Locked", "21.3 °C". Its English words
// are its own (frontend/get_translations, "entity_component"), checked against
// what a running one answered (./homeassistant-words.test.ts). Pure, and the
// page's as much as the server's.
import { daysBetween, formatInZone, timeOfDay, timeOpts, type TimeFormat } from "../datetime";

// An entity as the latest reading of the states has it.
export type HaReading = {
  state: string;
  name: string;
  unit: string;
  deviceClass: string;
  // Whether its state is a figure, as Home Assistant takes it to be, not the
  // digits of a code.
  figure: boolean;
  // A text it hides behind dots on its own page: read no further than that.
  secret?: true;
};

// What's shown of one: its words or figure, with the unit after it, or a
// moment, which goes by the clock of whoever's looking. `missing`: it says
// nothing just now.
export type HaSaid = { value: string; unit?: string; missing?: true } | { at: number };

// Domains whose entities have no state of their own until they're used: a
// button never pressed, a scene never run, an event never fired read
// "unknown", and that's how they're meant to be.
export const STATELESS: ReadonlySet<string> = new Set(["button", "input_button", "event", "notify", "scene", "stt", "tts", "conversation", "wake_word", "ai_task"]);

const DETECTED = ["Clear", "Detected"] as const;
const OPEN = ["Closed", "Open"] as const;
// A binary sensor's off and on, by its device class.
const BINARY: Record<string, readonly [off: string, on: string]> = {
  battery: ["Normal", "Low"],
  battery_charging: ["Not charging", "Charging"],
  carbon_monoxide: DETECTED,
  cold: ["Normal", "Cold"],
  connectivity: ["Disconnected", "Connected"],
  door: OPEN,
  garage_door: OPEN,
  gas: DETECTED,
  glass_break: ["Clear", "Glass break detected"],
  heat: ["Normal", "Hot"],
  light: ["No light", "Light detected"],
  lock: ["Locked", "Unlocked"],
  moisture: ["Dry", "Wet"],
  motion: DETECTED,
  moving: ["Not moving", "Moving"],
  occupancy: DETECTED,
  opening: OPEN,
  plug: ["Unplugged", "Plugged in"],
  presence: ["Away", "Home"],
  problem: ["OK", "Problem"],
  running: ["Not running", "Running"],
  safety: ["Safe", "Unsafe"],
  smoke: DETECTED,
  sound: DETECTED,
  tamper: ["Clear", "Tampering detected"],
  update: ["Up-to-date", "Update available"],
  vibration: DETECTED,
  window: OPEN,
};

// The states whose words aren't the state itself as a sentence ("armed_away"
// is "Armed away"), by domain.
const AWAY = { not_home: "Away" };
const WORDS: Record<string, Record<string, string>> = {
  climate: { heat_cool: "Heat/Cool" },
  device_tracker: AWAY,
  group: { ...AWAY, ok: "OK" },
  person: AWAY,
  plant: { ok: "OK" },
  update: { off: "Up-to-date", on: "Update available" },
  vacuum: { returning: "Returning to dock" },
  weather: {
    "clear-night": "Clear, night",
    "lightning-rainy": "Lightning, rainy",
    partlycloudy: "Partly cloudy",
    "snowy-rainy": "Snowy, rainy",
    "windy-variant": "Windy, cloudy",
  },
};

// Those whose state is someone's own words, said as they are.
const AS_WRITTEN = new Set(["input_text", "text", "input_select", "todo"]);
const FIGURES = new Set(["number", "input_number", "counter", "zone", "todo", "geo_location", "air_quality"]);

export const domainOf = (id: string) => id.slice(0, Math.max(0, id.indexOf(".")));

export const isFigure = (domain: string, unit: string, stateClass: string) => FIGURES.has(domain) || unit !== "" || stateClass !== "";

const sentence = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

// An entity's name when Home Assistant gives none: "sensor.living_room" as
// "Living room".
export const nameFromId = (id: string) => sentence(id.slice(id.indexOf(".") + 1).replace(/_+/g, " ").trim()) || id;

// The digits of a figure nobody chose the precision of: those it came with,
// two at most.
const MOST_DIGITS = 2;

// "1,234.50", to the decimals Home Assistant shows it with, or null for a
// state that isn't a figure at all.
function figure(state: string, precision: number | undefined): string | null {
  if (!/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(state)) return null;
  const n = Number(state);
  if (!Number.isFinite(n)) return null;
  const own = /\.(\d+)$/.exec(state)?.[1].length ?? 0;
  const digits = precision ?? Math.min(own, MOST_DIGITS);
  const said = n.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
  // -0.004 to two decimals is nothing below nought.
  return /^-[0,.]+$/.test(said) ? said.slice(1) : said;
}

// What an entity says. `precision`: the decimals Home Assistant shows its
// figure with, where it has any set.
export function haSays(id: string, r: HaReading, precision?: number): HaSaid {
  const domain = domainOf(id);
  const { state } = r;
  if (state === "unavailable") return { value: "Unavailable", missing: true };
  if (state === "unknown") return { value: "Unknown", missing: true };
  if (r.secret) return { value: "Hidden", missing: true };
  if (state === "") return { value: "Unknown", missing: true };
  if (domain === "binary_sensor" && (state === "on" || state === "off")) return { value: BINARY[r.deviceClass]?.[Number(state === "on")] ?? sentence(state) };
  if (r.figure) {
    const value = figure(state, precision);
    if (value !== null) return { value, ...(r.unit ? { unit: r.unit } : {}) };
  }
  if (r.deviceClass === "timestamp" || domain === "datetime" || STATELESS.has(domain)) {
    const at = /^\d{4}-\d\d-\d\dT/.test(state) ? Date.parse(state) : NaN;
    if (Number.isFinite(at)) return { at };
  }
  const word = WORDS[domain]?.[state];
  if (word) return { value: word };
  // One state among the few its kind can have. A sensor's text is its own,
  // unless it's one of a set.
  const oneOf = domain === "sensor" ? r.deviceClass === "enum" || state === "on" || state === "off" : !AS_WRITTEN.has(domain);
  const words = oneOf && /^[a-z0-9]+(_[a-z0-9]+)*$/.test(state) ? sentence(state.replace(/_/g, " ")) : state;
  return { value: words, ...(r.unit ? { unit: r.unit } : {}) };
}

// The same as words and a unit: a moment by a clock, "6:45 AM" today,
// "Tomorrow, 6:45 AM", else its date. What Home Assistant keeps as a date or
// a time alone is one, wherever it's read.
export type Clock = { now: number; timeZone: string; timeFormat?: TimeFormat };
const NEAR: Record<number, string> = { [-1]: "Yesterday, ", 0: "", 1: "Tomorrow, " };
export function saidWords(said: HaSaid, { now, timeZone, timeFormat }: Clock): { value: string; unit?: string; missing?: true } {
  if (!("at" in said)) {
    const [, date, hour, minute] = /^(\d{4}-\d\d-\d\d)?(?:(?:^| )([01]\d|2[0-3]):([0-5]\d):[0-5]\d)?$/.exec(said.value) ?? [];
    const day = date === undefined ? NaN : Date.parse(`${date}T00:00:00Z`);
    const words = [Number.isFinite(day) ? dateWords(day, now, "UTC") : date, hour && timeOfDay(Number(hour), Number(minute), timeFormat)].filter(Boolean);
    return words.length > 0 ? { ...said, value: words.join(", ") } : said;
  }
  const near = NEAR[daysBetween(now, said.at, timeZone)];
  const time = formatInZone(new Date(said.at), timeZone, timeOpts(timeFormat));
  return { value: near !== undefined ? near + time : `${dateWords(said.at, now, timeZone)}, ${time}` };
}
// "Jan 2", with its year when that isn't this one.
function dateWords(at: number, now: number, timeZone: string): string {
  const year = (t: number) => formatInZone(new Date(t), timeZone, { year: "numeric" });
  return formatInZone(new Date(at), timeZone, { month: "short", day: "numeric", ...(year(at) === year(now) ? {} : { year: "numeric" }) });
}

// Whether a unit stands clear of its figure: "21.3 °C", but "54%".
export const unitGap = (unit: string) => (/^[%‰°′″]$/.test(unit) ? "" : " ");
