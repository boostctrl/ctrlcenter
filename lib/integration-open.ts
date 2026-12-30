// Where an integration opens in a browser: its page's Open, and an "Open in
// Sonarr" in a report. One rule for them all
// (#755, #1409). Safe on the client.
import type { Integration } from "./schema";
import { SERVICE_META, integrationLabels, type ServiceId } from "./services/ids";

// An app as this reads it: what it's called, where it opens, and where its
// check asks when that's elsewhere (#1406).
export type OpenableApp = { name: string; url: string; checkUrl?: string };
type Openable = Pick<Integration, "id" | "type" | "name" | "url" | "openUrl">;

// What people call a service beside its full name, as an app is often named.
const SHORT_NAMES: Partial<Record<ServiceId, string>> = {
  adguard: "AdGuard",
  npm: "NPM",
  proxmox: "Proxmox",
  speedtest: "Speedtest",
  technitium: "Technitium",
};

// Whether an address names an environment variable (`${NAS_URL}`), alone or
// within it. A save that puts a new one in any of an integration's addresses
// asks the admin to confirm it's them; a plain one asks only where CtrlCenter
// sends the credentials.
export const namesVariable = (address: string | undefined): boolean => address?.includes("${") ?? false;

// The address the admin gave it, else the matching app's, else its own; or
// null, when none is one a browser can open. `app`: the app's name, when it's
// an app's. `twins`: the name two apps or more share, so none was taken for
// the integration's (#1474).
//
// Its own address is the one CtrlCenter's server reads, often a container's
// name or an API path a browser can't open, so the app for the same service
// is preferred when there's one: the app at the same address, or else the
// one app named for it (#755's try-out: Open on Pi-hole showed {"error":
// "Unauthorized"}).
// `read`: an address as its server reads it, with what it names in the
// environment filled in; a browser has only what's written.
export function openPlace(
  integration: Openable,
  integrations: readonly Openable[],
  apps: readonly OpenableApp[],
  read: (address: string) => string = (address) => address
): { url: string; app?: string; twins?: string } | null {
  const given = openable(read(integration.openUrl ?? ""));
  if (given) return { url: given };
  const url = read(integration.url);
  const { noWebUi } = SERVICE_META[integration.type];
  const app = itsApp(integration, integrations, apps, read);
  const at = app && openable(app.url);
  if (at) return { url: at, app: app.name };
  // One with no page of its own (a node exporter) isn't sent to its metrics.
  const own = noWebUi ? null : openable(url);
  if (!own) return null;
  const keys = namesOf(integration, integrations).map(nameKey).filter(Boolean);
  const alike = app ? [] : apps.filter((a) => a.url !== "" && keys.includes(nameKey(a.name)));
  return { url: own, ...(alike.length > 1 ? { twins: alike[0].name } : {}) };
}

// What an integration's app may be called.
function namesOf(integration: Openable, integrations: readonly Openable[]): string[] {
  const alone = !integrations.some((i) => i.id !== integration.id && i.type === integration.type);
  return [integrationLabels([...integrations])[integration.id] ?? integration.name, ...(alone ? [SERVICE_META[integration.type].label, SHORT_NAMES[integration.type] ?? ""] : [])];
}

// The app that's an integration's. Named as its card is ("Mealie", "Mealie
// 2"), so the first of two keeps the app with the plain name (#1409's
// try-out: connecting a second took it away). Its kind's names are its own
// only while it's the one of its kind.
function itsApp(integration: Openable, integrations: readonly Openable[], apps: readonly OpenableApp[], read: (address: string) => string = (address) => address): OpenableApp | undefined {
  const others = integrations.filter((i) => i.id !== integration.id);
  const labels = integrationLabels([...integrations]);
  return appFor(read(integration.url), namesOf(integration, integrations), apps, others.map((i) => ({ url: read(i.url), name: labels[i.id] })));
}

// The integration that reads an app's service, by the same match the other
// way round, for its editor to offer (#1231): one whose app it is, and which
// no other app is as well. Null when it's none, or more than one's.
export function integrationOf<T extends Openable>(app: OpenableApp, integrations: readonly T[], others: readonly OpenableApp[] = []): T | null {
  const mine = integrations.filter((i) => itsApp(i, integrations, [app, ...others]) === app);
  return mine.length === 1 ? mine[0] : null;
}

export const openAddress = (...of: Parameters<typeof openPlace>): string | null => openPlace(...of)?.url ?? null;

// Host and port: services often share a host on different ports.
const hostOf = (url: string): string | null => {
  try {
    const u = new URL(url.trim());
    return `${u.hostname.toLowerCase()}:${u.port || (u.protocol === "https:" ? "443" : "80")}`;
  } catch {
    return null;
  }
};
const pathOf = (url: string): string => `${new URL(url.trim()).pathname.replace(/\/+$/, "")}/`;
// How `b` stands to `a`: at the same address, at a page under it
// (pi.hole/admin of pi.hole), over it, or somewhere else. Services share a
// host and port behind a proxy, so home.lan/sonarr isn't home.lan/bazarr.
const standing = (a: string, b: string): "same" | "under" | "over" | null => {
  const host = hostOf(a);
  if (host === null || host !== hostOf(b)) return null;
  const [x, y] = [pathOf(a), pathOf(b)];
  return x === y ? "same" : y.startsWith(x) ? "under" : x.startsWith(y) ? "over" : null;
};
const nameKey = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, "");
// Where an app is: where it opens, and where it's checked.
const placesOf = (a: OpenableApp): string[] => [a.url, a.checkUrl ?? ""].filter(Boolean);

// The one app at the integration's address, else the one named as it is and
// not at another's, else the one at a page under its address. One over it is
// what they share, a proxy or a portal, unless nothing else is read there.
// An app that's only on its host is another service's (#1409's try-out: four
// services under paths of one address all opened the one app there).
function appFor(url: string, names: string[], apps: readonly OpenableApp[], others: { url: string; name: string }[]): OpenableApp | undefined {
  const one = (list: OpenableApp[]) => (list.length === 1 ? list[0] : undefined);
  const keys = names.map(nameKey).filter(Boolean);
  // One with no address (#775) is a job that calls in, not the service.
  const open = apps.filter((a) => a.url !== "");
  const at = (how: string) => open.filter((a) => placesOf(a).some((p) => standing(url, p) === how));
  const named = (list: OpenableApp[]) => list.filter((a) => keys.includes(nameKey(a.name)));
  const shared = others.some((o) => hostOf(o.url) === hostOf(url));
  const theirs = others.map((o) => nameKey(o.name));
  const free = (list: OpenableApp[]) => list.filter((a) => !theirs.includes(nameKey(a.name)));
  return (
    one(at("same")) ??
    one(named(at("same"))) ??
    one(named(open).filter((a) => !others.some((o) => placesOf(a).some((p) => ["same", "under"].includes(standing(o.url, p) ?? ""))))) ??
    one(free(at("under"))) ??
    (shared ? undefined : one(free(at("over"))))
  );
}

function openable(url: string): string | null {
  try {
    const u = new URL(url.trim());
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    u.username = "";
    u.password = "";
    // Only a bare address's slash goes: a page's stays, as some need it
    // (Traefik's /dashboard/ is a 404 without, #818's try-out).
    const shown = u.toString();
    return u.pathname === "/" && !u.search && !u.hash ? shown.slice(0, -1) : shown;
  } catch {
    return null;
  }
}
