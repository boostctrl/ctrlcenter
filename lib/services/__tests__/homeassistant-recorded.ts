// What scripts/real-service.mjs's Home Assistant recipe (#651) gives a
// real Home Assistant to say, as the client reads it back: the same
// readings for a run against the real one (../homeassistant.real.test.ts)
// and for its recording, read back in `npm test`
// (../homeassistant.checked.test.ts).
import { mapHaReadings, type HaReplies, type HomeAssistantSnapshot } from "../homeassistant";
import { haSays, saidWords, unitGap } from "../homeassistant-words";

export const RECORDING = "lib/services/checked/homeassistant.json";

// Each reading, or null where it read nothing. A reading that had a value
// in the recording and has none against a newer Home Assistant is how a new
// version shows it moved something.
export function readings(s: HomeAssistantSnapshot): Record<string, string | number | null> {
  const update = s.updates.find((u) => u.installed && u.latest);
  const repair = s.repairs.find((r) => r.id.startsWith("automation/"));
  return {
    version: s.version || null,
    location: s.location || null,
    entities: s.entities.total || null,
    domains: s.domains.length || null,
    // The template sensor the recipe made unavailable.
    unavailable: s.unavailable.find((e) => e.id === "sensor.garage_door_sensor")?.name ?? null,
    // The automation whose trigger doesn't exist: unavailable, and a repair
    // at error, titled in Home Assistant's own words.
    "broken automation": s.automations.unavailable || null,
    repair: repair && repair.title.includes("Broken automation") ? `${repair.severity}: ${repair.title}` : null,
    // The template battery at 12%.
    battery: s.batteries.find((b) => b.id === "sensor.hallway_sensor_battery")?.level ?? null,
    // The demo integration's updates.
    update: update ? `${update.name}: ${update.installed}, ${update.latest} available` : null,
    // The notification the recipe raised, its Markdown taken out.
    notification: s.notifications.find((n) => n.id === "ctrlcenter_leak")?.message ?? null,
    integrations: s.integrations.total || null,
  };
}

// The attributes the client reads; the rest of each entity's is left out
// of the recording, which would otherwise run to hundreds of kilobytes.
const KEPT = ["friendly_name", "device_class", "unit_of_measurement", "installed_version", "latest_version", "in_progress", "title", "state_class", "mode", "current_temperature"];

// What's recorded of what Home Assistant answered: every entity, with the
// attributes read, and the translations the repairs and integrations used.
export function trimmed(r: HaReplies): HaReplies {
  const states = (Array.isArray(r.states) ? r.states : []).map((raw) => {
    const e = raw as Record<string, unknown>;
    const a = (e.attributes ?? {}) as Record<string, unknown>;
    return {
      entity_id: e.entity_id,
      state: e.state,
      attributes: Object.fromEntries(KEPT.filter((k) => k in a).map((k) => [k, a[k]])),
      last_changed: e.last_changed,
    };
  });
  const used = (texts: Record<string, string> | undefined, keep: (k: string) => boolean) =>
    Object.fromEntries(Object.entries(texts ?? {}).filter(([k]) => keep(k)));
  // Every loaded integration's title is asked for: kept are the ones read,
  // of the entities' domains, the integrations' and the repairs'.
  const list = (x: unknown, key: string) => (Array.isArray(x) ? x : []).map((v) => String((v as Record<string, unknown>)?.[key] ?? ""));
  const domains = new Set([
    ...states.map((e) => String(e.entity_id).split(".")[0]),
    ...list(r.entries, "domain"),
    ...list((r.repairs as { issues?: unknown } | undefined)?.issues, "domain"),
  ]);
  const config = r.config as Record<string, unknown>;
  return {
    // Its configuration less where it is: only its name is read, and the unit
    // of its temperatures.
    config: {
      ...Object.fromEntries(["version", "location_name", "state", "recovery_mode", "safe_mode"].map((k) => [k, config?.[k]])),
      unit_system: { temperature: (config?.unit_system as Record<string, unknown> | undefined)?.temperature },
    },
    states,
    repairs: r.repairs,
    notifications: r.notifications,
    entries: r.entries,
    issueTexts: used(r.issueTexts, (k) => k.endsWith(".title")),
    titles: used(r.titles, (k) => domains.has(k.split(".")[1])),
    ...(r.precisions ? { precisions: r.precisions } : {}),
    ...(r.unreadWhy ? { unreadWhy: r.unreadWhy } : {}),
  };
}

// Home Assistant's own words for its entities' states ("entity_component" of
// frontend/get_translations), as "lock.locked" and, for those with a device
// class, "binary_sensor.door.on".
export function stateWords(resources: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, word] of Object.entries(resources)) {
    const m = /^component\.(\w+)\.entity_component\.(\w+)\.state\.([\w-]+)$/.exec(k);
    if (m && typeof word === "string") out[[m[1], ...(m[2] === "_" ? [] : [m[2]]), m[3]].join(".")] = word;
  }
  return out;
}

// What some of the entities say, as a card of them has it (#1233): what the
// recipe set up, and a few of the demo integration's. A thermostat's has what
// it reads, and then what it's set to do.
export const SAID: Record<string, string> = {
  "sensor.cellar_temperature": "17.5 °C",
  "sensor.hallway_sensor_battery": "12.0%",
  "sensor.garage_door_sensor": "Unavailable",
  "sensor.well_level": "Unknown",
  "sensor.next_bin_day": "Jan 2, 2030, 6:30 AM",
  "binary_sensor.back_door": "Open",
  "binary_sensor.basement_floor_wet": "Dry",
  "binary_sensor.movement_backyard": "Detected",
  "lock.front_door": "Locked",
  "lock.kitchen_door": "Unlocked",
  "climate.ecobee": "23 °C · Heat/Cool",
  "sensor.total_energy_kwh": "0.00 kWh",
  "sensor.thermostat": "Eco",
};
export function said(r: HaReplies): Record<string, string | null> {
  const entities = mapHaReadings(r.states, (r.config as { unit_system?: { temperature?: string } }).unit_system?.temperature);
  return Object.fromEntries(
    Object.keys(SAID).map((id) => {
      const e = entities.get(id);
      if (!e) return [id, null];
      const { value, unit, also } = saidWords(haSays(id, e, r.precisions?.[id]), { now: Date.parse("2026-12-28T12:00:00Z"), timeZone: "UTC" });
      return [id, (unit ? value + unitGap(unit) + unit : value) + (also ? ` · ${also}` : "")];
    })
  );
}
