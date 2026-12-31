// How a lighter integration's figures read (#755), from its definition's
// formats. Apart from the engine that reads them (./lite.ts, the server's), as
// the charts on its page say theirs in the browser (#1442).
import { formatBytes, formatDuration, formatSince, formatSpeed, momentOf } from "../format";
import type { LiteFormat } from "./catalog/schema";
import { asNumber } from "./lite-path";

export const grouped = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const fixed = (n: number, decimals: number) =>
  new Intl.NumberFormat("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(n);

// At most five characters, as a tile's badge holds whole: "9,876", "48k",
// "98.8M", "988M". A count under ten thousand is grouped as a plain number
// is, and above a hundred millions or billions drops its decimal ("987.7M"
// was cut to "987.…", #1131's try-out).
function compact(n: number): string {
  const abs = Math.abs(n);
  const unit = (v: number, u: string) => `${Math.abs(v) >= 99.95 ? Math.round(v) : v.toFixed(1)}${u}`;
  if (abs >= 999_500_000) return unit(n / 1e9, "B");
  if (abs >= 999_500) return unit(n / 1e6, "M");
  if (abs >= 10_000) return `${Math.round(n / 1e3)}k`;
  return grouped.format(Math.round(n));
}

// A rate a second, short enough for a card: "4.2", "130", "8.7k", "87k".
// Thousands get a decimal before 10k, as compact's "8,660" is too wide.
function perSecond(n: number, decimals?: number): string {
  const abs = Math.abs(n);
  if (abs < 10) return fixed(n, decimals ?? 1);
  if (abs < 999.5 || abs >= 10_000) return compact(n);
  return abs < 9_950 ? `${(n / 1e3).toFixed(1)}k` : `${Math.round(n / 1e3)}k`;
}

function bits(n: number): string {
  const units = ["bps", "Kbps", "Mbps", "Gbps"];
  let v = n;
  let u = 0;
  while (v >= 1000 && u < units.length - 1) {
    v /= 1000;
    u++;
  }
  return `${v >= 100 || u === 0 ? Math.round(v) : v.toFixed(1)} ${units[u]}`;
}

// How full a battery is and how long it has, in an alert's words (a rule's
// `each`): "62% full, about 14 minutes left". What isn't known is left out.
export function batteryWords(full: unknown, left: unknown): string {
  const [charge, seconds] = [asNumber(full), asNumber(left)].map((n) => (n !== null && n >= 0 ? n : null));
  return [charge === null ? "" : `${fixed(charge, 0)}% full`, seconds === null ? "" : timeLeft(seconds)].filter(Boolean).join(", ");
}
function timeLeft(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  if (minutes < 1) return "less than a minute left";
  const some = (n: number, unit: string) => (n === 0 ? "" : `${grouped.format(n)} ${unit}${n === 1 ? "" : "s"}`);
  return `about ${[some(Math.floor(minutes / 60), "hour"), some(minutes % 60, "minute")].filter(Boolean).join(" ")} left`;
}

export function formatLiteValue(value: unknown, format: LiteFormat, decimals?: number, scale?: number, now = Date.now()): string | null {
  if (value === undefined || value === null) return null;
  if (format === "since") {
    const at = momentOf(value);
    return at === null ? null : formatSince(at, now);
  }
  // Numbers only (LITE_FORMATS): anything else reads as not reported.
  const raw = asNumber(value);
  if (raw === null) return null;
  const n = raw * (scale ?? 1);
  const d = decimals ?? 0;
  switch (format) {
    case "compact":
      return compact(n);
    case "percent":
      return `${fixed(n, d)}%`;
    case "ratio":
      return `${fixed(n * 100, d)}%`;
    case "bytes":
      return formatBytes(Math.max(0, n));
    case "rate":
      return formatSpeed(Math.max(0, n));
    case "bits":
      return bits(Math.max(0, n));
    case "ms":
      return `${fixed(n, d)} ms`;
    case "celsius":
      return `${fixed(n, d)} °C`;
    case "duration":
      return formatDuration(n);
    case "perSecond":
      return `${perSecond(n, decimals)}/s`;
    default:
      return fixed(n, d);
  }
}
