// Plain number formatting shared by server and client code (the home grid's
// System Stats, the Monitor tiles, and the board tiles built on the server,
// #301). No React, no "use client", so a server module can call these.

// "a, b and c".
export function andList(items: readonly string[]): string {
  return items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
}

// A figure in the largest unit it's at least one of, once rounded (999.6 GB
// is 1.0 TB, not 1000 GB), one decimal under 10 (9.96 is 10, not 10.0).
function inUnits(bytes: number, step: number, units: readonly string[]): string {
  let value = bytes;
  let u = 0;
  while (Math.round(value) >= step && u < units.length - 1) {
    value /= step;
    u++;
  }
  const rounded = value >= 9.95 || u === 0 ? Math.round(value) : value.toFixed(1);
  return `${rounded} ${units[u]}`;
}

// "3.2 GiB of 16 GiB": counted in 1,024s and named so, as qBittorrent, the
// *arrs, Proxmox VE and TrueNAS show the same thing. They had GB's name, so
// an 18 TB disk read 16 TB (#1134).
export const formatBytes = (bytes: number): string => inUnits(bytes, 1024, ["B", "KiB", "MiB", "GiB", "TiB", "PiB"]);

// "1.2 MB": counted in 1,000s, for a file, as most computers list one.
export const formatDecimalBytes = (bytes: number): string => inUnits(bytes, 1000, ["B", "KB", "MB", "GB", "TB", "PB"]);

// Unraid's array and its disks, in the figures its own pages give (#1484), so
// one can be told from the other: its my_scale, with the scale left to it.
// "8 TB", "22.4 TB": how big a disk or an array is, without a needless ".0".
export const formatUnraidSize = (bytes: number): string => unraidScale(bytes, (v) => (Math.round(v * 10) % 10 === 0 ? 0 : 1));

// "8.23 TB", "14.8 TB": what's used or free, to two decimals under 10.
export const formatUnraidUse = (bytes: number): string => unraidScale(bytes, (v) => (v >= 10 ? 1 : Math.round(v * 100) % 100 === 0 ? 0 : 2));

function unraidScale(bytes: number, decimals: (value: number) => number): string {
  const units = ["B", "KB", "MB", "GB", "TB", "PB"];
  let value = bytes;
  let u = 0;
  // From 995 on it's one of the next, as Unraid has it.
  while (value >= 995 && u < units.length - 1) {
    value = value < 1000 ? 1 : value / 1000;
    u++;
  }
  return `${value.toFixed(value >= 100 ? 0 : decimals(value))} ${units[u]}`;
}

// Words with each size's figure kept on its unit's line: "18" ended one, and
// "TiB in all" began the next.
export const sizesWhole = (words: string): string => words.replace(/(\d) (?=[KMGTP]?i?B\b)/g, "$1\u00a0");

// "1.2 MiB/s".
export function formatSpeed(bytesPerSecond: number): string {
  return `${formatBytes(bytesPerSecond)}/s`;
}

// How long something has been up: "12d 4h", "4h 10m", on one line.
export function uptimeLabel(seconds: number): string {
  const d = Math.floor(seconds / 86_400);
  const h = Math.floor((seconds % 86_400) / 3600);
  return d > 0 ? `${d}d\u00a0${h}h` : `${h}h\u00a0${Math.floor((seconds % 3600) / 60)}m`;
}

// Compact remaining time: "1h 20m", "12m", "45s".
export function formatEta(seconds: number): string {
  if (seconds >= 3600) {
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    return m > 0 ? `${h}h ${m}m` : `${h}h`;
  }
  if (seconds >= 60) return `${Math.floor(seconds / 60)}m`;
  return `${Math.floor(seconds)}s`;
}

// How long something lasts, its two largest parts: "3d 4h", "1h 20m", "45s".
export function formatDuration(seconds: number): string {
  if (seconds < 86_400) return formatEta(Math.max(0, seconds));
  const d = Math.floor(seconds / 86_400);
  const h = Math.floor((seconds % 86_400) / 3600);
  return h > 0 ? `${d}d ${h}h` : `${d}d`;
}

// A moment as services write one (#1166), in milliseconds: an ISO date and
// time, or a count of seconds, or of thousandths or millionths of one, since
// 1970. One with no zone is taken as UTC. Null for anything else, and for the zero a service writes for
// what never happened ("0001-01-01T00:00:00Z", 0).
const FIRST = Date.UTC(1980, 0, 1);
export function momentOf(value: unknown): number | null {
  const text = typeof value === "string" ? value.trim() : "";
  const n = typeof value === "number" ? value : /^\d+(\.\d+)?$/.test(text) ? Number(text) : null;
  let at: number;
  if (n !== null) at = n < 1e11 ? n * 1000 : n < 1e14 ? n : Math.floor(n / 1000);
  else {
    const iso = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)\s*(Z|[+-]\d{2}:?\d{2})?)?$/i.exec(text);
    if (!iso) return null;
    at = Date.parse(`${iso[1]}T${iso[2] ?? "00:00"}${iso[3] ?? "Z"}`);
  }
  return Number.isFinite(at) && at >= FIRST && at < 8.64e15 ? at : null;
}

// How long ago a moment was, or how long until one that's still to come:
// "3h ago", "just now", "in 5d". A service's clock a little ahead of this one
// reads as now.
export function formatSince(at: number, now: number): string {
  const minutes = Math.floor(Math.abs(now - at) / 60_000);
  if (minutes < 1) return "just now";
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);
  const span = minutes < 60 ? `${minutes}m` : hours < 24 ? `${hours}h` : days < 60 ? `${days}d` : days < 730 ? `${Math.floor(days / 30.44)}mo` : `${Math.floor(days / 365.25)}y`;
  return at > now ? `in ${span}` : `${span} ago`;
}
