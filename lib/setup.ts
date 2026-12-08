// The first-run setup (#304): shown to the admin on a fresh install until it
// is finished or skipped (settings.setupComplete); then it never shows again,
// and config.yaml can always be edited directly instead. Once started
// (settings.setupStep) it stays until then, though its own steps add apps
// (#681); before that, a config that already has apps or bookmarks was
// written by hand and needs no setup.
import type { Config } from "./schema";
import { SERVICE_IDS, SERVICE_META } from "./services/ids";

// The setup's steps, in order.
export const SETUP_STEPS = ["Location and time", "Your first apps", "Status and alerts", "Protect the portal", "A theme"] as const;

// Where an unfinished setup would resume (#789), for the home page's line
// to an admin: its step, counted from 1, or null when it isn't waiting.
export function setupWaiting(config: Pick<Config, "settings" | "apps" | "bookmarks">): { step: number; of: number } | null {
  if (!needsSetup(config)) return null;
  return { step: Math.min(config.settings.setupStep ?? 0, SETUP_STEPS.length - 1) + 1, of: SETUP_STEPS.length };
}

export function needsSetup(config: Pick<Config, "settings" | "apps" | "bookmarks">): boolean {
  if (config.settings.setupComplete) return false;
  if (config.settings.setupStep !== undefined) return true;
  return config.apps.length === 0 && config.bookmarks.length === 0;
}

// Ports too common to name an app by: a web server's, a dev server's, any
// proxy's.
const GENERIC_PORTS = new Set([80, 443, 3000, 5000, 8000, 8080, 8081, 8443, 8888]);
// Some well-known apps' own ports, beside the integrations' (#685).
const KNOWN_PORTS: Record<number, string> = {
  2283: "Immich",
  3001: "Uptime Kuma",
  6767: "Bazarr",
  8006: "Proxmox",
  8123: "Home Assistant",
  8384: "Syncthing",
  8686: "Lidarr",
  8787: "Readarr",
  9117: "Jackett",
  9696: "Prowlarr",
  13378: "Audiobookshelf",
  19999: "Netdata",
  61208: "Glances",
};

// The app a port is known for ("32400" is Plex), or null for one that names
// nothing or too much.
export function appOfPort(port: number): string | null {
  if (GENERIC_PORTS.has(port)) return null;
  const id = SERVICE_IDS.find((s) => SERVICE_META[s].webPorts?.includes(port));
  return id ? SERVICE_META[id].label : (KNOWN_PORTS[port] ?? null);
}

// Name an app from its address: the host's first label, capitalized
// ("http://jellyfin.lan:8096" → "Jellyfin"). An IP address, or localhost,
// is named by its port when that's well known ("192.168.1.20:8096" is
// Jellyfin, #685), else stays whole.
export function appNameFromUrl(url: string): string {
  try {
    const u = new URL(url);
    const host = u.hostname;
    if (/^[\d.]+$/.test(host) || host.includes(":") || host === "localhost") {
      return (u.port && appOfPort(Number(u.port))) || host;
    }
    const first = host.split(".")[0] || host;
    return first.charAt(0).toUpperCase() + first.slice(1);
  } catch {
    return url;
  }
}

// The URLs in pasted text: one per line (or comma-separated), http(s) only,
// duplicates dropped. A bare host is given http:// when it looks like one (a
// dot, a port, or localhost); anything else is skipped, and said to be
// (#685). A line may start with the app's name ("AdGuard Home
// http://192.168.1.2", #788), kept in `names` by its URL.
export function parsePasted(text: string): { urls: string[]; skipped: string[]; names: Record<string, string> } {
  const urls: string[] = [];
  const skipped: string[] = [];
  const names: Record<string, string> = {};
  // A line of addresses alone is each of them, not a name and an address.
  const lines = text
    .split(/[\n,]+/)
    .flatMap((raw) => {
      const words = raw.trim().split(/\s+/);
      return words.length > 1 && words.every((w) => pastedUrl(w) !== null) ? words : [raw];
    });
  for (const raw of lines) {
    const t = raw.trim();
    if (!t) continue;
    const at = t.search(/\S+$/);
    const name = t.slice(0, at).trim();
    const href = pastedUrl(t.slice(at));
    if (href === null) skipped.push(t);
    else if (!urls.includes(href)) {
      urls.push(href);
      // "Router: http://…" and "NAS - http://…" name it without the mark.
      const named = name.replace(/\s*[:\-–—|]+$/, "").trim();
      if (named) names[href] = named.slice(0, 80);
    }
  }
  return { urls, skipped, names };
}

function pastedUrl(t: string): string | null {
  if (/\s/.test(t)) return null;
  const hasScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(t);
  try {
    const u = new URL(hasScheme ? t : `http://${t}`);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    if (!hasScheme && !/[.:]/.test(u.host) && u.hostname !== "localhost") return null;
    return u.href.replace(/\/$/, "");
  } catch {
    return null;
  }
}
