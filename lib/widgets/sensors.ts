// A card of the entities an admin picked from a Home Assistant (#1233), read
// on the server through the integration's own reading, which the Monitor and
// a tile share: a card costs Home Assistant nothing more. The reading has
// every entity; what comes out of here has a name, and what it says, for each
// one picked, and nothing of the rest, of the ids or of the address.
import { INTEGRATIONS_PATH, integrationSettings } from "../admin-nav";
import { getMonitorSnapshot, type MonitorEntry } from "../monitor";
import { MAX_SENSORS, type InstanceOf, type Integration } from "../schema";
import { resolveIntegration } from "../services/resolve";
import { CARRIED_MS, HELD_WHY, haReadings, type HaReadings } from "../services/homeassistant";
import { STATELESS, domainOf, haLooks, haSays, nameFromId, saidWords, unitGap, type Clock, type HaIcon, type HaSaid } from "../services/homeassistant-words";
import { COULDNT_CONNECT, sayError } from "../service-errors";
import type { Access } from "../permissions";
import { tileShownTo } from "../visibility";

// `icon` and `tone`, what kind of thing it is and whether it wants seeing
// (haLooks): no more than what it says.
export type SensorRow = { name: string; says: HaSaid; icon?: HaIcon; tone?: "down" | "warn" };
// What's wrong with the reading, where something is; when the states beside it
// are from, where they still stand; and where the admin puts it right.
export type SensorsNote = { says: string; from?: number; fix?: { href: string; label: string } };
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
  return error === null ? null : `Can’t read ${entry.label}: ${sayError(error)}`;
}

// What an entity is called where neither the card nor Home Assistant names it.
// Its id does for an admin, who picked it by that; it's no one else's to read.
const unnamed = (id: string, admin: boolean) => (admin ? nameFromId(id) : "Sensor");

// The card for whoever's looking, or null when it isn't theirs or there's
// nothing they could do about why it's empty. A state is only shown while it's
// known, and past half an hour without a reading "Locked" is a guess: the card
// then says why, once, rather than "Unavailable" a row, most of them under no
// name (#1233's try-out). `homes`, whether any Home Assistant is connected.
export function sensorsView(w: InstanceOf<"sensors">, read: SensorsRead | null, { access, now, homes = true }: { access: Access; now: number; homes?: boolean }): SensorsView | null {
  if (!tileShownTo(w, access) || w.entities.length === 0) return null;
  const admin = access.who === "admin";
  const alone = (note: SensorsNote) => (admin ? { rows: [], note } : null);
  if (!read)
    return alone(
      homes
        ? { says: "Its Home Assistant isn’t connected any more: choose another in its settings." }
        : { says: "No Home Assistant is connected.", fix: { href: INTEGRATIONS_PATH, label: "Connect it" } }
    );
  const { entry, readings } = read;
  const fix = { href: integrationSettings(entry.id), label: "Open its settings" };
  if (!entry.configured) return alone({ says: `${entry.label} ${entry.enabled ? "has no address yet" : "is turned off"}.`, fix });
  const held = entry.data?.held;
  const wrong = troubleOf(read);
  const stands = readings !== null && held !== "recovery" && held !== "safe" && now - readings.at < CARRIED_MS;
  const rows = !stands
    ? []
    : w.entities.slice(0, MAX_SENSORS).flatMap(({ id, name }): SensorRow[] => {
        const e = readings.entities.get(id);
        if (e) return [{ name: name.trim() || e.name || unnamed(id, admin), says: haSays(id, e, readings.precisions[id]), ...haLooks(id, e) }];
        // One that's gone. Without a name of the card's there's nothing to
        // tell anyone else of it.
        if (admin) return [{ name: name.trim() || unnamed(id, admin), says: { value: "Not in Home Assistant", missing: true } }];
        return name.trim() ? [{ name: name.trim(), says: UNAVAILABLE }] : [];
      });
  if (wrong === null && stands) return rows.length > 0 ? { rows } : null;
  const says = admin && wrong ? wrong : held === "starting" || held === "stopping" ? "Home Assistant is restarting" : admin ? "Can’t be read right now" : "Home Assistant can’t be read right now. An admin can see why.";
  // One that's starting, or in its safe mode, isn't put right here.
  return { rows, note: { says, ...(stands ? { from: readings.at } : {}), ...(admin && wrong && !held ? { fix } : {}) } };
}

// The rows while they're read for the first time: their names, for as much of
// the card as is known.
export const sensorsWaiting = (w: InstanceOf<"sensors">, access: Access): SensorsView => ({
  rows: w.entities.slice(0, MAX_SENSORS).map(({ id, name }) => ({ name: name.trim() || (access.who === "admin" ? nameFromId(id) : "…"), says: { value: "…", missing: true } })),
});

// What it says in a line of text: "20.5 °C, Heat".
export function saidLine(said: HaSaid, clock: Clock): string {
  const { value, unit, also } = saidWords(said, clock);
  return `${value}${unit ? `${unitGap(unit)}${unit}` : ""}${also ? `, ${also}` : ""}`;
}

// Every entity an admin can put on a card, by name, with what it says now: as
// of the last reading while there's one, or why there's none. Not those with
// nothing to say until they're used, nor a password: `others` has their ids,
// as config.yaml can name one, and it isn't gone.
export type Pickable = { id: string; name: string; says: string };
export function pickable(read: SensorsRead, clock: Clock): { entities: Pickable[]; others: string[] } | { error: string } {
  const { readings } = read;
  if (!readings) return { error: troubleOf(read) ?? `Can’t read ${read.entry.label}` };
  const others: string[] = [];
  const entities = [...readings.entities].flatMap(([id, e]): Pickable[] => {
    if (STATELESS.has(domainOf(id)) || e.secret) {
      others.push(id);
      return [];
    }
    return [{ id, name: e.name || nameFromId(id), says: saidLine(haSays(id, e, readings.precisions[id]), clock) }];
  });
  return { entities: entities.sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true, sensitivity: "base" }) || a.id.localeCompare(b.id)), others };
}
