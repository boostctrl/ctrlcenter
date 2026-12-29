// A card of the entities an admin picked from a Home Assistant (#1233), read
// on the server through the integration's own reading, which the Monitor and
// a tile share: a card costs Home Assistant nothing more. The reading has
// every entity; what comes out of here has a name, and what it says, for each
// one picked, and nothing of the rest, of the ids or of the address.
import { getMonitorSnapshot, type MonitorEntry } from "../monitor";
import { MAX_SENSORS, type InstanceOf, type Integration } from "../schema";
import { resolveIntegration } from "../services/resolve";
import { CARRIED_MS, HELD_WHY, haReadings, type HaReadings } from "../services/homeassistant";
import { STATELESS, domainOf, haSays, nameFromId, saidWords, unitGap, type Clock, type HaSaid } from "../services/homeassistant-words";
import { COULDNT_CONNECT, sayError } from "../service-errors";
import type { Access } from "../permissions";
import { tileShownTo } from "../visibility";

export type SensorRow = { name: string; says: HaSaid };
// What's wrong with the reading, where something is, and when the states
// beside it are from, where they still stand.
export type SensorsNote = { says: string; from?: number };
export type SensorsView = { rows: SensorRow[]; note?: SensorsNote };

const UNAVAILABLE: HaSaid = { value: "Unavailable", missing: true };

export type SensorsRead = { entry: MonitorEntry & { type: "homeassistant" }; readings: HaReadings | null };

// The Home Assistant an integration's id names, if it's one.
export const homeAssistantOf = (id: string, integrations: readonly Integration[]): Integration | null =>
  integrations.find((i) => i.id === id && i.type === "homeassistant") ?? null;

export async function readSensors(integration: Integration, integrations: Integration[]): Promise<SensorsRead> {
  const [entry] = await getMonitorSnapshot([integration], false, { all: integrations });
  return { entry: entry as SensorsRead["entry"], readings: haReadings(resolveIntegration(integration)) };
}

// Why it can't be read as it stands, in an admin's words, or null when it can.
function troubleOf({ entry, readings }: SensorsRead): string | null {
  if (entry.data?.held) return HELD_WHY[entry.data.held];
  const error = entry.error ?? (readings ? null : COULDNT_CONNECT);
  return error === null ? null : `Can’t read Home Assistant: ${sayError(error)}`;
}

// What an entity is called where neither the card nor Home Assistant names it.
// Its id does for an admin, who picked it by that; it's no one else's to read.
const unnamed = (id: string, admin: boolean) => (admin ? nameFromId(id) : "Sensor");

// The card for whoever's looking, or null when it isn't theirs or there's
// nothing they could do about why it's empty. A state is only shown while
// it's known: past half an hour without a reading "Locked" is a guess.
export function sensorsView(w: InstanceOf<"sensors">, read: SensorsRead | null, { access, now }: { access: Access; now: number }): SensorsView | null {
  if (!tileShownTo(w, access) || w.entities.length === 0) return null;
  const admin = access.who === "admin";
  if (!read) return admin ? { rows: [], note: { says: "Its Home Assistant isn’t connected any more: choose another in its settings." } } : null;
  const { entry, readings } = read;
  if (!entry.configured) return admin ? { rows: [], note: { says: "Home Assistant is off, or has no address yet: see Integrations." } } : null;
  const held = entry.data?.held;
  const wrong = troubleOf(read);
  const stands = readings !== null && held !== "recovery" && held !== "safe" && now - readings.at < CARRIED_MS;
  const rows = w.entities.slice(0, MAX_SENSORS).map(({ id, name }): SensorRow => {
    const e = readings?.entities.get(id);
    return {
      name: name.trim() || e?.name || unnamed(id, admin),
      says: !stands ? UNAVAILABLE : e ? haSays(id, e, readings.precisions[id]) : admin ? { value: "Not in Home Assistant", missing: true } : UNAVAILABLE,
    };
  });
  if (wrong === null) return { rows };
  const says = admin ? wrong : held === "starting" || held === "stopping" ? "Home Assistant is restarting" : "Can’t be read right now";
  return { rows, note: { says, ...(stands ? { from: readings.at } : {}) } };
}

// The rows while they're read for the first time: their names, for as much of
// the card as is known.
export const sensorsWaiting = (w: InstanceOf<"sensors">, access: Access): SensorsView => ({
  rows: w.entities.slice(0, MAX_SENSORS).map(({ id, name }) => ({ name: name.trim() || unnamed(id, access.who === "admin"), says: { value: "…", missing: true } })),
});

// Every entity an admin can put on a card, by name, with what it says now: as
// of the last reading while there's one, or why there's none. Not those with
// nothing to say until they're used, nor a password: `others` has their ids,
// as config.yaml can name one, and it isn't gone.
export type Pickable = { id: string; name: string; says: string };
export function pickable(read: SensorsRead, clock: Clock): { entities: Pickable[]; others: string[] } | { error: string } {
  const { readings } = read;
  if (!readings) return { error: troubleOf(read) ?? "Can’t read Home Assistant" };
  const others: string[] = [];
  const entities = [...readings.entities].flatMap(([id, e]): Pickable[] => {
    if (STATELESS.has(domainOf(id)) || e.secret) {
      others.push(id);
      return [];
    }
    const { value, unit } = saidWords(haSays(id, e, readings.precisions[id]), clock);
    return [{ id, name: e.name || nameFromId(id), says: unit ? `${value}${unitGap(unit)}${unit}` : value }];
  });
  return { entities: entities.sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true, sensitivity: "base" }) || a.id.localeCompare(b.id)), others };
}
