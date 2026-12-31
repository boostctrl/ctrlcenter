// Finding a service to connect by typing (#1505): by its name, or by what it
// does, as the catalog says it (its kind, its tagline, its intro). Pure, so
// it's tested without a browser. The admin's search asks it which one a name
// is (lib/admin-search.ts).
import { SERVICE_IDS, SERVICE_META, servicesByGroup, type ServiceId } from "./ids";

// What a person would plainly type for a service and its own words don't say.
// Only that: a new one mostly needs nothing here.
const ALSO: Partial<Record<ServiceId, string>> = {
  adguard: "ad blocker",
  audiobookshelf: "audio books",
  beszel: "monitoring cpu memory",
  caddy: "reverse proxy https",
  deluge: "bittorrent torrent client",
  docker: "docker host socket proxy",
  emby: "movies tv shows films streaming",
  freshrss: "rss reader",
  gatus: "monitoring status page",
  glances: "monitoring server",
  grafana: "graphs charts",
  homeassistant: "hass home automation iot",
  immich: "pictures gallery",
  jellyfin: "movies tv shows films streaming",
  kavita: "ebooks manga reader library",
  komga: "ebooks manga reader",
  mealie: "cooking",
  navidrome: "audio streaming subsonic",
  netdata: "monitoring cpu memory",
  nextcloud: "cloud drive",
  nodeexporter: "monitoring server prometheus",
  npm: "npm ssl https",
  paperless: "scans scanner",
  pihole: "ad blocker dns",
  plex: "movies tv shows films streaming",
  portainer: "docker",
  prometheus: "monitoring",
  proxmox: "pve virtual machines vm hypervisor",
  qbittorrent: "torrent client",
  radarr: "films",
  scrutiny: "hard disks smart",
  seerr: "overseerr jellyseerr",
  sonarr: "tv shows",
  speedtest: "bandwidth",
  tautulli: "statistics history",
  transmission: "bittorrent torrent client",
  truenas: "nas zfs scale core",
  unifi: "ubiquiti wifi wireless router controller",
  unraid: "nas docker",
  uptimekuma: "monitoring status page",
};

const fold = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    // What's Up Docker is typed "whats up docker".
    .replace(/[\u0300-\u036f'’]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

// Words that say nothing of which service: "backup for the server".
const SMALL = new Set(["a", "an", "the", "my", "of", "for", "to", "and"]);

// Whether a word of `text` starts with `typed`, read on into the next ones:
// "pihole" and "speedtest" are two words here, "home assistant" an id's one.
const starts = (text: string, typed: string): boolean => {
  const words = text.split(" ");
  return words.some((_, i) => words.slice(i).join("").startsWith(typed));
};

type Said = { id: ServiceId; label: string; name: string; does: string; kind: string; intro: string };
const SAID: Said[] = SERVICE_IDS.map((id) => {
  const m = SERVICE_META[id];
  return { id, label: fold(m.label), name: `${fold(m.label)} ${id}`, does: `${fold(m.tagline)} ${ALSO[id] ?? ""}`, kind: fold(m.group), intro: ` ${fold(m.intro)} ` };
});

// How well one word answers: its name best, then what it is, and last a
// mention in its intro, where three letters have to be the whole word, or
// "ups" would be Caddy's upstreams.
function wordScore(s: Said, word: string): number {
  // "notifications" for one whose tagline says "notification".
  const one = word.length > 4 && word.endsWith("s") ? word.slice(0, -1) : word;
  if (starts(s.name, word)) return 10;
  // The "arr" in Sonarr.
  if (word.length > 2 && s.label.includes(word)) return 6;
  if (starts(s.does, word) || starts(s.does, one)) return 4;
  return [word, one, `${one}s`].some((w) => s.intro.includes(` ${w} `)) || (word.length > 3 && s.intro.includes(` ${word}`)) ? 1 : 0;
}

// How well a service answers all that was typed, 0 when a word of it is
// nowhere in it.
function score(s: Said, words: string[], whole: string): number {
  const each = words.map((w) => wordScore(s, w));
  const apart = each.includes(0) ? 0 : each.reduce((a, b) => a + b, 0) / each.length;
  // Written as one word, or as two: "speed test", "whatsup docker".
  const together = words.length > 1 ? wordScore(s, whole.replaceAll(" ", "")) : 0;
  // All of a kind by its name: "downloads", "smart home".
  const kind = s.kind.startsWith(whole) && whole.length > 2 ? 2 : 0;
  const best = Math.max(apart, together > 3 ? together : 0, kind);
  if (best === 0) return 0;
  return best + (s.label === whole ? 20 : s.label.startsWith(whole) ? 10 : 0);
}

export type ServiceGroup = ReturnType<typeof servicesByGroup>[number];

// The services that answer `query`, under their kinds: the likeliest first,
// and its kind before the others. All of them, as Connect a service lists
// them, while nothing is typed.
export function findServices(query: string): ServiceGroup[] {
  const whole = fold(query);
  // Only signs typed ("?!") are nothing typed; a word in another alphabet is
  // a word nothing here has.
  if (!whole) return servicesByGroup();
  const telling = whole.split(" ").filter((w) => !SMALL.has(w));
  const words = telling.length > 0 ? telling : whole.split(" ");
  const scores = new Map(SAID.map((s) => [s.id, score(s, words, words.join(" "))]));
  const of = (id: ServiceId) => scores.get(id) ?? 0;
  return servicesByGroup()
    .map(({ group, types }) => ({ group, types: types.filter((t) => of(t) > 0).sort((a, b) => of(b) - of(a)) }))
    .filter((g) => g.types.length > 0)
    .sort((a, b) => of(b.types[0]) - of(a.types[0]));
}

// The service a search names, whole: "Pi-hole", "pihole" or "whats up docker".
export function serviceNamed(query: string): ServiceId | null {
  const asked = fold(query).replaceAll(" ", "");
  return asked === "" ? null : (SAID.find((s) => s.id === asked || s.label.replaceAll(" ", "") === asked)?.id ?? null);
}

// The names of them all, as a search has them: each as it's written, and as
// it's typed.
export const SERVICE_NAMES = [...new Set(SAID.flatMap((s) => [s.label, s.label.replaceAll(" ", ""), s.id]))].join(" ");
