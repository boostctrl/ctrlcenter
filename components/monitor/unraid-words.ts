// Unraid's array, parity and disks in the page's words and tones (#1133),
// shared with a board's list of them (#1232), which the server builds: so no
// "use client" here.
import type { UnraidDisk, UnraidParity } from "@/lib/services/unraid";
import { grouped, parityIssue } from "@/lib/services/unraid-health";
import type { Tone } from "./kit/tone";

const NBSP = "\u00a0";
const plural = (n: number, w: string) => `${grouped(n)} ${w}${n === 1 ? "" : "s"}`;

// How full, as a tone: past 90% it's urgent, past 80% it needs a look.
export const fullness = (ratio: number): Tone | undefined => (ratio >= 0.9 ? "down" : ratio >= 0.8 ? "warn" : undefined);

// A disk's temperature against where it gets uncomfortable: hard drives
// warm past 45°C and run hot past 55°C, as Unraid warns by default;
// solid-state drives past 60 and 70. TrueNAS's page goes by it too.
export function diskHeat(d: Pick<UnraidDisk, "temperature" | "ssd">): { tone: Tone | undefined; ratio: number } {
  const t = d.temperature ?? 0;
  const [warn, hot, top] = d.ssd ? [60, 70, 85] : [45, 55, 65];
  return { tone: t >= hot ? "down" : t >= warn ? "warn" : undefined, ratio: Math.min(1, t / top) };
}

// "14h 5m", kept on one line.
export function durationLabel(secs: number): string {
  const h = Math.floor(secs / 3600);
  const m = Math.round((secs % 3600) / 60);
  return h > 0 ? `${h}h${NBSP}${m}m` : `${m}m`;
}

// The parity check in words: what it's doing or last did, how it went.
export function parityPill(p: UnraidParity): { tone: Tone; label: string } {
  if (p.running) return { tone: "info", label: "Running" };
  if (p.paused) return { tone: "warn", label: "Paused" };
  if (parityIssue(p)) return { tone: "down", label: p.errors ? plural(p.errors, "error") : "Failed" };
  if (p.status === "COMPLETED") return { tone: "up", label: "No errors" };
  if (p.status === "CANCELLED") return { tone: "muted", label: "Cancelled" };
  return { tone: "muted", label: "Never run" };
}

// How the last one ended, where it ended early: "Cancelled at 52%".
export function stoppedAt(p: UnraidParity): string | null {
  const at = p.progress !== null ? ` at ${p.progress}%` : "";
  return p.status === "CANCELLED" ? `Cancelled${at}` : p.status === "FAILED" ? `Failed${at}` : null;
}
