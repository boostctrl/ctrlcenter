// Where an integration opens in a browser: its page's Open, a lighter one's
// card and tile, and an "Open in Sonarr" in a report. One rule for them all
// (#755, #1409). Safe on the client.
import type { Integration } from "./schema";
import { SERVICE_META } from "./services/ids";

// An app as this reads it: what it's called, where it opens, and where its
// check asks when that's elsewhere (#1406).
export type OpenableApp = { name: string; url: string; checkUrl?: string };
type Openable = Pick<Integration, "id" | "type" | "name" | "url" | "openUrl">;

// The address the admin gave it, else the matching app's, else its own; or
// null, when none is one a browser can open.
//
// Its own address is the one CtrlCenter's server reads, often a container's
// name or an API path a browser can't open, so the app for the same service
// is preferred when there's one: the app at the same host and port, or else
// the one app named for it (#755's try-out: Open on Pi-hole showed {"error":
// "Unauthorized"}).
// `read`: an address as its server reads it, with what it names in the
// environment filled in; a browser has only what's written.
export function openAddress(
  integration: Openable,
  integrations: readonly Openable[],
  apps: readonly OpenableApp[],
  read: (address: string) => string = (address) => address
): string | null {
  const given = openable(read(integration.openUrl ?? ""));
  if (given) return given;
  const url = read(integration.url);
  // Its kind's name is its own while it's the one of its kind, or the one
  // left unnamed (a Sonarr beside a Sonarr 4K), and an app at another
  // integration's address is that one's (#1136: a second Pi-hole's Open went
  // to the first).
  const others = integrations.filter((i) => i.id !== integration.id);
  const { label } = SERVICE_META[integration.type];
  const kin = others.filter((i) => i.type === integration.type);
  const plain = !integration.name.trim() && kin.every((i) => i.name.trim() && nameKey(i.name) !== nameKey(label));
  const names = [integration.name, ...(kin.length === 0 || plain ? [label] : [])];
  const app = appFor(url, names, apps, others.map((i) => read(i.url)));
  // One with no page of its own (a node exporter) isn't sent to its metrics.
  return (app && openable(app.url)) ?? (SERVICE_META[integration.type].noWebUi ? null : openable(url));
}

// Host and port: services often share a host on different ports.
const hostOf = (url: string): string | null => {
  try {
    const u = new URL(url.trim());
    return `${u.hostname.toLowerCase()}:${u.port || (u.protocol === "https:" ? "443" : "80")}`;
  } catch {
    return null;
  }
};
// Whether two addresses are one place: the host and port, and where services
// share those behind a proxy, a path in both (home.lan/sonarr isn't
// home.lan/bazarr's).
const samePlace = (a: string, b: string): boolean => {
  const host = hostOf(a);
  if (host === null || host !== hostOf(b)) return false;
  const [x, y] = [a, b].map((url) => `${new URL(url.trim()).pathname.replace(/\/+$/, "")}/`);
  return x.startsWith(y) || y.startsWith(x);
};
const nameKey = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, "");
// Where an app is: where it opens, and where it's checked.
const placesOf = (a: OpenableApp): string[] => [a.url, a.checkUrl ?? ""].filter(Boolean);

// The one app at the integration's address, or at its host and port, or else
// the one named as it is, of those not at another's.
function appFor(url: string, names: string[], apps: readonly OpenableApp[], others: string[]): OpenableApp | undefined {
  const host = hostOf(url);
  const one = (list: OpenableApp[]) => (list.length === 1 ? list[0] : undefined);
  const keys = names.map(nameKey).filter(Boolean);
  // One with no address (#775) is a job that calls in, not the service.
  const open = apps.filter((a) => a.url !== "");
  return (
    one(open.filter((a) => placesOf(a).some((at) => samePlace(at, url)))) ??
    (host ? one(open.filter((a) => placesOf(a).some((at) => hostOf(at) === host))) : undefined) ??
    one(open.filter((a) => keys.includes(nameKey(a.name)) && !others.some((o) => placesOf(a).some((at) => samePlace(at, o)))))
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
