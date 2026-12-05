// The first-run setup (#304): shown to the admin on a fresh install until it
// is finished or skipped (settings.setupComplete); then it never shows again,
// and config.yaml can always be edited directly instead. Once started
// (settings.setupStep) it stays until then, though its own steps add apps
// (#681); before that, a config that already has apps or bookmarks was
// written by hand and needs no setup.
import type { Config } from "./schema";

export function needsSetup(config: Pick<Config, "settings" | "apps" | "bookmarks">): boolean {
  if (config.settings.setupComplete) return false;
  if (config.settings.setupStep !== undefined) return true;
  return config.apps.length === 0 && config.bookmarks.length === 0;
}

// Where the setup's last step finishes (#687): on the dashboard it just
// built, with a note pointing to the admin's Overview for what's left.
// Skipping the whole setup still opens the admin.
export const SETUP_DONE_PARAM = "setup";
export const SETUP_DONE_HREF = `/?${SETUP_DONE_PARAM}=done`;

// The apps a port is all but certain to be, by the ports they ship on: the
// name for an address that is only an IP (#685). A port several apps use
// (8080, 3000, 5000…) names none.
const WELL_KNOWN_PORTS: Record<string, string> = {
  "81": "Nginx Proxy Manager",
  "2283": "Immich",
  "2342": "PhotoPrism",
  "3001": "Uptime Kuma",
  "4533": "Navidrome",
  "5055": "Seerr",
  "6767": "Bazarr",
  "7878": "Radarr",
  "8006": "Proxmox",
  "8096": "Jellyfin",
  "8112": "Deluge",
  "8123": "Home Assistant",
  "8181": "Tautulli",
  "8384": "Syncthing",
  "8686": "Lidarr",
  "8787": "Readarr",
  "8920": "Jellyfin",
  "8989": "Sonarr",
  "9000": "Portainer",
  "9091": "Transmission",
  "9117": "Jackett",
  "9443": "Portainer",
  "9696": "Prowlarr",
  "13378": "Audiobookshelf",
  "19999": "Netdata",
  "32400": "Plex",
};

// Name an app from its address: the host's first label, capitalized
// ("http://jellyfin.lan:8096" → "Jellyfin"). An IP address, or localhost, is
// named by its well-known port ("192.168.1.20:8096" → "Jellyfin"), else
// stays whole.
export function appNameFromUrl(url: string): string {
  try {
    const u = new URL(url);
    const host = u.hostname;
    const known = WELL_KNOWN_PORTS[u.port];
    if (/^[\d.]+$/.test(host) || host.includes(":")) return known ?? host;
    if (host === "localhost" && known) return known;
    const first = host.split(".")[0] || host;
    return first.charAt(0).toUpperCase() + first.slice(1);
  } catch {
    return url;
  }
}

// The URLs in pasted text: one per line (or comma-separated), http(s) only,
// duplicates dropped. A bare host is given http:// when it looks like one (a
// dot, a port, or localhost). Anything else is skipped, and listed so the
// step can say so (#685).
export function parsePasted(text: string): { urls: string[]; skipped: string[] } {
  const urls: string[] = [];
  const skipped: string[] = [];
  for (const raw of text.split(/[\n,]+/)) {
    const t = raw.trim();
    if (!t) continue;
    const href = pastedUrl(t);
    if (href === null) {
      if (!skipped.includes(t)) skipped.push(t);
    } else if (!urls.includes(href)) urls.push(href);
  }
  return { urls, skipped };
}

export const parsePastedUrls = (text: string): string[] => parsePasted(text).urls;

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
