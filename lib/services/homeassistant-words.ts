// What an entity of Home Assistant's says (#1233), as Home Assistant itself
// would: "Open" for a door that's on, "Locked", "21.3 °C". Its English words
// are its own (frontend/get_translations, "entity_component"), checked against
// what a running one answered (./homeassistant-words.test.ts), but where they
// mislead beside a name (#1491): an automation is on or off, and one named
// "Garage door left open" says "Enabled". Pure, and the
// page's as much as the server's.
import { daysBetween, formatInZone, timeOfDay, timeOpts, type TimeFormat } from "../datetime";
import { temperatureIn, type Units } from "../weather";
import { HA_BATTERY_LOW } from "./homeassistant-health";

// An entity as the latest reading of the states has it.
export type HaReading = {
  state: string;
  name: string;
  unit: string;
  deviceClass: string;
  // Whether its state is a figure, as Home Assistant takes it to be, not the
  // digits of a code.
  figure: boolean;
  // The temperature a thermostat reads, in Home Assistant's own unit: its
  // state is what it's set to do.
  reads?: { at: number; unit: string };
  // A text it hides behind dots on its own page: read no further than that.
  secret?: true;
};

// What's shown of one: its words or figure, with the unit after it, or a
// moment, which goes by the clock of whoever's looking. `missing`: it says
// nothing just now. `temperature`: one to say in the viewer's own units, as
// the weather is (#1491), before it was rounded. `also`: what a thermostat is set to do, after what
// it reads.
export type HaSaid = { value: string; unit?: string; missing?: true; temperature?: number; also?: string } | { at: number };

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
  automation: { on: "Enabled", off: "Disabled" },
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

// The unit of a temperature that can be said in another: not a difference
// between two, nor a scale nobody reads the weather in.
const DEGREES: Record<string, Units> = { "°C": "metric", "°F": "imperial" };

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
  // How many are in a place, by who's there and not a number on its own.
  if (domain === "zone" && /^\d+$/.test(state)) return { value: Number(state) === 0 ? "Nobody" : Number(state) === 1 ? "1 person" : `${state} people` };
  if (r.figure) {
    const value = figure(state, precision);
    if (value !== null) return { value, ...(r.unit ? { unit: r.unit } : {}), ...(Object.hasOwn(DEGREES, r.unit) && r.deviceClass !== "temperature_delta" ? { temperature: Number(state) } : {}) };
  }
  if (r.reads) {
    const { reads, ...rest } = r;
    const set = haSays(id, rest);
    const value = figure(String(reads.at), undefined);
    if (value !== null && "value" in set) return { value, ...(reads.unit ? { unit: reads.unit } : {}), ...(Object.hasOwn(DEGREES, reads.unit) ? { temperature: reads.at } : {}), also: set.value };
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

// What kind of thing an entity is, for a mark beside its name, and whether
// what it says wants seeing: red for what's going wrong in the house, amber
// for what's open, unlocked or running out. Not a light, or someone at home
// (#1491: an open back door looked the same as "Locked").
export type HaIcon = "door" | "window" | "locked" | "unlocked" | "temperature" | "water" | "battery" | "power" | "person" | "motion" | "light" | "alarm" | "clock" | "switch";
const ICONS: Record<string, HaIcon> = {
  door: "door",
  garage_door: "door",
  opening: "door",
  garage: "door",
  gate: "door",
  window: "window",
  temperature: "temperature",
  heat: "temperature",
  cold: "temperature",
  humidity: "water",
  moisture: "water",
  water: "water",
  precipitation: "water",
  battery: "battery",
  battery_charging: "battery",
  power: "power",
  energy: "power",
  current: "power",
  voltage: "power",
  plug: "power",
  presence: "person",
  occupancy: "person",
  motion: "motion",
  moving: "motion",
  vibration: "motion",
  light: "light",
  illuminance: "light",
  smoke: "alarm",
  gas: "alarm",
  carbon_monoxide: "alarm",
  problem: "alarm",
  safety: "alarm",
  tamper: "alarm",
  glass_break: "alarm",
  sound: "alarm",
  timestamp: "clock",
  date: "clock",
  duration: "clock",
};
const DOMAIN_ICONS: Record<string, HaIcon> = {
  climate: "temperature",
  water_heater: "temperature",
  cover: "window",
  person: "person",
  device_tracker: "person",
  zone: "person",
  light: "light",
  alarm_control_panel: "alarm",
  siren: "alarm",
  datetime: "clock",
  input_datetime: "clock",
  timer: "clock",
  switch: "switch",
  input_boolean: "switch",
  automation: "switch",
  script: "switch",
  fan: "switch",
};
const ALARMING = new Set(["smoke", "gas", "carbon_monoxide", "moisture", "problem", "safety", "tamper", "glass_break"]);
const UNSHUT = new Set(["door", "garage_door", "opening", "window", "garage", "gate"]);
export function haLooks(id: string, { state, deviceClass, unit }: HaReading): { icon?: HaIcon; tone?: "down" | "warn" } {
  const domain = domainOf(id);
  const on = state === "on" || state === "open";
  const locks = domain === "lock" || (domain === "binary_sensor" && deviceClass === "lock");
  const unlocked = domain === "lock" ? ["unlocked", "unlocking", "open", "opening", "jammed"].includes(state) : on;
  const icon = locks ? (unlocked ? "unlocked" : "locked") : (ICONS[deviceClass] ?? DOMAIN_ICONS[domain]);
  const tone =
    (domain === "binary_sensor" && on && ALARMING.has(deviceClass)) || state === "jammed" || (domain === "alarm_control_panel" && state === "triggered")
      ? "down"
      : (locks && unlocked) ||
          (on && UNSHUT.has(deviceClass) && (domain === "binary_sensor" || domain === "cover")) ||
          (deviceClass === "battery" && (domain === "binary_sensor" ? on : unit === "%" && state !== "" && Number(state) < HA_BATTERY_LOW))
        ? "warn"
        : undefined;
  return { ...(icon ? { icon } : {}), ...(tone ? { tone } : {}) };
}

// The same as words and a unit: a moment by a clock, "6:45 AM" today,
// "Tomorrow, 6:45 AM", else its date. What Home Assistant keeps as a date or
// a time alone is one, wherever it's read.
// A temperature goes by their units, where they're said.
export type Clock = { now: number; timeZone: string; timeFormat?: TimeFormat; units?: Units };
const NEAR: Record<number, string> = { [-1]: "Yesterday, ", 0: "", 1: "Tomorrow, " };
export function saidWords(said: HaSaid, { now, timeZone, timeFormat, units }: Clock): { value: string; unit?: string; missing?: true; also?: string } {
  if (!("at" in said)) {
    const from = said.unit ? DEGREES[said.unit] : undefined;
    if (said.temperature !== undefined && from && units && from !== units) {
      const digits = /\.(\d+)$/.exec(said.value)?.[1].length ?? 0;
      const value = figure(String(temperatureIn(said.temperature, from, units)), digits);
      if (value !== null) return { ...said, value, unit: units === "metric" ? "°C" : "°F" };
    }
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
