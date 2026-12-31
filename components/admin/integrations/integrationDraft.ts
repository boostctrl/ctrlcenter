import { fewer, type Reach } from "@/lib/permissions";
import { SECRET_PLACEHOLDER, mapIntegrationSecrets, type Board, type Integration, type MarkedIntegration, type WidgetInstance } from "@/lib/schema";
import { SERVICE_IDS, SERVICE_META, alertAfterMinutes, alertOverCount, type ServiceId } from "@/lib/services/ids";
import { boardName } from "@/lib/schema";
import { addressProblem, isWebAddress, withHttpScheme } from "@/lib/urls";

// An integration as its in-place editor holds it (#586): the stored shape
// itself, and what that needs around it. Plain functions, tested without a
// browser.
//
// `unchosen` (#1505): a new one that no service has been chosen for yet. Its
// `type` says nothing then, and none of its fields are asked for.
export type IntegrationDraft = MarkedIntegration & { unchosen?: true };

// A new one of a type, not yet connected. Its id is settled when it is added.
export const blankIntegration = (type: ServiceId): IntegrationDraft => ({
  id: "",
  type,
  name: "",
  enabled: true,
  url: "",
  username: "",
  password: "",
  apiKey: "",
  allowInsecureTls: false,
  allowActions: false,
});

export const unchosenIntegration = (): IntegrationDraft => ({ ...blankIntegration(SERVICE_IDS[0]), unchosen: true });

// A field that names an environment variable instead of holding the value.
export const isEnvReference = (v: string) => /^\$\{[A-Za-z_][A-Za-z0-9_]*\}$/.test(v.trim());

// The variable a credential's hint gives as its example (#704), named for
// the integration: "Sonarr 4K" → SONARR_4K_KEY. A name that leaves out the
// service is led by the service's name, in its words, so one integration's
// reads alike connecting and configuring (#1159: NODE_EXPORTER_PASSWORD,
// then NODEEXPORTER_PVE2_PASSWORD). That also keeps it off the app's own
// variables a field can't read (ADMIN_PASSWORD, SESSION_SECRET).
const variableWords = (s: string) =>
  s
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .split(/[^A-Z0-9]+/)
    .filter(Boolean);
export function envVariableExample(
  label: string,
  type: ServiceId,
  credentials: "apiKey" | "userPass" | "none"
): string {
  const words = variableWords(label);
  const service = variableWords(SERVICE_META[type]?.label ?? type);
  const joined = words.join("");
  // "Pi-hole" is pihole, in two words.
  const name = joined.includes(type.toUpperCase()) || joined.includes(service.join("")) ? words : [...service, ...words];
  return `${name.join("_")}_${credentials === "apiKey" ? "KEY" : "PASSWORD"}`;
}

// What is stored of a draft: names and addresses trimmed, the alert
// conditions in one order, absent when there are none. A condition's time, or
// its number, is kept only while its switch is on and it differs from the
// type's own.
export function integrationPayload(d: IntegrationDraft): Integration {
  const alertOn = [...(d.alertOn ?? [])].sort();
  const { alertOn: _on, alertAfter: _after, alertOver: _over, marks: _marks, unchosen: _unchosen, guards, offlineAllowed, portsHost, openUrl, ...rest } = d;
  void _on;
  void _after;
  void _over;
  void _marks;
  void _unchosen;
  const alertAfter = Object.fromEntries(
    (SERVICE_META[d.type].alertConditions ?? []).flatMap((c): [string, number][] => {
      if (!c.after || !alertOn.includes(c.id)) return [];
      const minutes = alertAfterMinutes(d, c.id);
      return minutes === c.after.minutes ? [] : [[c.id, minutes]];
    })
  );
  const alertOver = Object.fromEntries(
    (SERVICE_META[d.type].alertConditions ?? []).flatMap((c): [string, number][] => {
      if (!c.over || !alertOn.includes(c.id)) return [];
      const count = alertOverCount(d, c.id);
      return count === c.over.count ? [] : [[c.id, count]];
    })
  );
  return {
    ...rest,
    name: d.name.trim(),
    url: d.url.trim(),
    ...(openUrl?.trim() ? { openUrl: isEnvReference(openUrl.trim()) ? openUrl.trim() : withHttpScheme(openUrl) } : {}),
    ...(alertOn.length > 0 ? { alertOn } : {}),
    ...(Object.keys(alertAfter).length > 0 ? { alertAfter } : {}),
    ...(Object.keys(alertOver).length > 0 ? { alertOver } : {}),
    // Only a type that stands guard keeps what it guards.
    ...(SERVICE_META[d.type].guards && guards !== undefined ? { guards } : {}),
    // Only a type with devices keeps how many may be offline, and none is
    // the default.
    ...(SERVICE_META[d.type].offlineAllowed && (offlineAllowed ?? 0) > 0 ? { offlineAllowed } : {}),
    // Only Docker keeps where its host's ports are reached, when it's named.
    ...(SERVICE_META[d.type].portsHostHint && portsHost?.trim() ? { portsHost: portsHost.trim() } : {}),
  };
}

// Why the draft can't be stored as it is, or null. A stored integration may
// have no address yet (it shows as not connected); a new one is connected to
// something.
export function validateIntegration(d: IntegrationDraft, isNew: boolean): string | null {
  if (d.unchosen) return "Choose a service first.";
  const url = d.url.trim();
  if (!url && isNew) return "It needs the service's address.";
  if (url && !isEnvReference(url) && !isWebAddress(url)) return addressProblem("The address", url) ?? "The address has to start with http:// or https://.";
  const open = d.openUrl?.trim();
  return open && !isEnvReference(open) ? addressProblem("The address to open", open) : null;
}

// Where an integration opens while *Address to open* is empty, as openPlace
// says it.
export type OpensAt = { url: string; app?: string; twins?: string } | null;

// An address's host, or nothing while it isn't one.
export const nameIn = (address: string): string => (URL.canParse(address) ? new URL(address).hostname : "");

// Whether an address is one only the server's network may know: a name with
// no dot in it, as a container's is, whatever its port. `reached`: the hosts
// this browser is known to reach, such as the one CtrlCenter is open at, so
// its Sonarr on http://nas:8989 isn't asked about at http://nas:3000.
const inside = (address: string, reached: readonly string[]): boolean => {
  const host = nameIn(address);
  return host !== "" && host !== "localhost" && !/[.:]/.test(host) && !reached.includes(host);
};

// Whether a new integration is asked where Open leads (#1474): when it would
// open an address that a browser may not reach. `typing`: it's still being
// typed, when only a port says the name before it is whole, as http://sonarr
// is half of http://sonarr.lan.
export const asksWhereItOpens = (at: OpensAt, reached: readonly string[] = [], typing = false): boolean =>
  !!at && !at.app && inside(at.url, reached) && !(typing && new URL(at.url).port === "");

// What *Address to open* says of itself (#1409): which button it's for, and
// where that leads while it's empty, with whose address it is, or why it's
// no app's (#1474).
export function openHint(meta: { label: string; noWebUi?: boolean }, at: OpensAt, reached: readonly string[] = []): string {
  const what = `Where Open ${meta.label}, on its page, leads.`;
  if (!at) return `${what} ${meta.noWebUi ? `Empty, there's no such button: ${meta.label} has no website of its own.` : "Empty opens the address above."}`;
  if (at.app) return `${what} Empty opens your app ${at.app}, ${at.url}.`;
  const reach = inside(at.url, reached) ? ", which your browser may not reach: give the address you open it at" : "";
  const twins = at.twins ? ` More than one of your apps is called ${at.twins}, so it doesn't open any of them.` : "";
  return `${what} Empty opens ${at.url}${reach}.${twins}`;
}

// A new integration's id: its type's while that is free (so the pre-3.0
// environment variable applies to it, as to a migrated one), else the type
// and a short suffix.
export function newIntegrationId(type: ServiceId, taken: readonly string[], suffix: string): string {
  return taken.includes(type) ? `${type}-${suffix}` : type;
}

// An integration as the page keeps it once stored: a password or key that
// was typed is held as the placeholder the server would hand back, so it
// isn't shown again and an emptied field stands for it.
export function asStored(i: Integration): Integration {
  const hide = (v: string) => (v !== "" && !isEnvReference(v) ? SECRET_PLACEHOLDER : v);
  return mapIntegrationSecrets(i, hide);
}

// A credential field's value as the admin sees it. A stored secret arrives as
// a placeholder and is shown blank (#586): the field never holds the dots a
// browser would offer to reveal or a password manager to "update".
export const shownSecret = (v: string) => (v === SECRET_PLACEHOLDER ? "" : v);
// What the field's value becomes when `typed` is entered. Emptied, a field
// whose secret is stored goes back to standing for it.
export const typedSecret = (typed: string, stored: boolean) => (typed === "" && stored ? SECRET_PLACEHOLDER : typed);

export const hostOf = (url: string): string => {
  const t = url.trim();
  if (!t || isEnvReference(t)) return t;
  try {
    return new URL(t).host;
  } catch {
    return t;
  }
};

// The widgets that are this integration's tiles.
export const tilesOf = (id: string, widgets: readonly WidgetInstance[]): WidgetInstance[] =>
  widgets.filter((w) => w.type === "integration" && w.integration === id);

// Every board, and whether it shows this integration as a tile. A tile a
// board has placed but hidden doesn't count. With who gets the tile there
// (#1181: a tile switched on for a wall screen was set to Members, and
// nothing said why the wall showed nothing): the one it shows, or the one
// switching it on would place, a new one being for admins only. `wall`, a
// board whose kiosk is ambient, read signed out.
export type TileWho = "admin" | "members" | "public";
export function tileBoards(
  id: string,
  widgets: readonly WidgetInstance[],
  boards: readonly Board[]
): { id: string; name: string; shown: boolean; who: TileWho; wall: boolean; shared: boolean }[] {
  const mine = tilesOf(id, widgets);
  const whoOf = (w: WidgetInstance | undefined): TileWho => (w?.type === "integration" ? w.visibility : "admin");
  return boards.map((b) => {
    const placed = mine.find((w) => b.layout.sections.some((s) => s.widget === w.id && !s.hidden));
    return {
      id: b.id,
      name: boardName(b),
      shown: placed !== undefined,
      who: whoOf(placed ?? mine[0]),
      wall: b.kiosk === "ambient",
      shared: b.visibility === "private",
    };
  });
}

// Who a tile reaches, as its switch says it, and why a wall screen won't
// show one that isn't for everyone.
// On a private board (`shared`), only those it's shared with open it at
// all (#1178's try-out: "Everyone sees it." on the admins' own board).
// `counts`: who has Counts and states (#1183), without which nobody gets it.
const REACH: Record<Reach, string> = {
  everyone: "Everyone sees it.",
  members: "Members and admins see it.",
  groups: "Only admins and the groups with Counts and states see it.",
  admins: "Only admins see it.",
};
export function tileReach(who: TileWho, wall: boolean, shared = false, counts: Reach = "everyone"): string {
  const by = fewer(who === "admin" ? "admins" : who === "public" ? "everyone" : "members", counts);
  const reach = shared && (by === "everyone" || by === "members") ? "Those this board is shared with see it." : REACH[by];
  if (!wall || shared || by === "everyone") return reach;
  return `${reach} Its wall screen is signed out, so it won't show there unless ${who === "public" ? "Everyone has Counts and states, under Permissions" : "Who sees it is Everyone"}.`;
}

// The boards that show this integration as a tile, by name.
export const boardsShowing = (id: string, widgets: readonly WidgetInstance[], boards: readonly Board[]): string[] =>
  tileBoards(id, widgets, boards)
    .filter((b) => b.shown)
    .map((b) => b.name);

// And those with a card of its sensors, a Home Assistant's own kind (#1491).
export const boardsWithSensors = (id: string, widgets: readonly WidgetInstance[], boards: readonly Board[]): string[] => {
  const cards = new Set(widgets.filter((w) => w.type === "sensors" && w.integration === id && w.entities.length > 0).map((w) => w.id));
  return boards.filter((b) => b.layout.sections.some((s) => cards.has(s.widget) && !s.hidden)).map(boardName);
};

// The line under each section's name. Actions are on as the integration
// stores them: whether this admin may run them is their own second
// factor's to say (#1089), on the toggle.
export function integrationSummaries(d: IntegrationDraft, onBoards: string[], withSensors: string[] = []) {
  const meta = SERVICE_META[d.type];
  const connection = !d.enabled ? "Turned off" : hostOf(d.url) || "No address yet";
  const conditions = meta.alertConditions ?? [];
  const on = conditions.filter((c) => d.alertOn?.includes(c.id)).length;
  // "None on", so it doesn't read as "None to set", which a service with
  // nothing to alert about has (#1144).
  const alerts = on === 0 ? "None on" : on === conditions.length ? "All on" : `${on} of ${conditions.length} on`;
  const actions = meta.actions ? (d.allowActions ? "Actions on" : "Read-only") : null;
  const tiles = [onBoards.length > 0 && `On ${onBoards.join(", ")}`, withSensors.length > 0 && `Sensors on ${withSensors.join(", ")}`].filter(Boolean).join(" · ") || "On no board";
  const allowed = meta.offlineAllowed && (d.offlineAllowed ?? 0) > 0 ? `${d.offlineAllowed} allowed offline` : null;
  return { connection, alerts, dashboard: [actions, allowed, tiles].filter(Boolean).join(" · ") };
}
