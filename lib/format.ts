// Plain number formatting shared by server and client code (the home grid's
// System Stats, the Monitor tiles, and the board tiles built on the server,
// #301). No React, no "use client", so a server module can call these.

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

// "18 TB": counted in 1,000s, for what's sold or shown so where it comes
// from: Unraid's array and its disks, and a file as most computers list it.
export const formatDecimalBytes = (bytes: number): string => inUnits(bytes, 1000, ["B", "KB", "MB", "GB", "TB", "PB"]);

// Words with each size's figure kept on its unit's line: "18" ended one, and
// "TiB in all" began the next.
export const sizesWhole = (words: string): string => words.replace(/(\d) (?=[KMGTP]?i?B\b)/g, "$1\u00a0");

// "1.2 MiB/s".
export function formatSpeed(bytesPerSecond: number): string {
  return `${formatBytes(bytesPerSecond)}/s`;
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
