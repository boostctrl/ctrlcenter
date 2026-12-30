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
