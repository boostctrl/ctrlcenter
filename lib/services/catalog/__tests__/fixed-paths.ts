// How a definition's paths meet what a real service answered, for the checks
// against real services (scripts/real-service.mjs). A count over an empty
// list reads 0 whatever the path below it says, so a reading alone can't
// tell a right path from a wrong one. Two things can be told:
// - found: the part of the path before any `*` is in the reply. A misnamed
//   container (`$.WRONGlibraries[*]`) isn't, empty or not. Of a metric
//   (#818): the reply reports it.
// - tried: a `*` met something to read, so the path below it was tried
//   too. A new service with nothing in it leaves those untried. Of a
//   metric: some of its series have the labels asked for.
// A measure divided by another (`per`) is found and tried when both are.
import { parseLitePath, readPath } from "../../lite-path";
import { parseSelector, selectSeries, seriesOf } from "../../prometheus";
import type { LiteDefinition } from "../schema";

export type PathReading = { what: string; field: boolean; from: string; found: boolean; tried: boolean };

const filled = (v: unknown) => (Array.isArray(v) ? v.length > 0 : typeof v === "object" && v !== null && Object.keys(v).length > 0);

type Source = { from: string; path?: string | string[]; metric?: string | string[] };

function reach(m: Source, replies: Record<string, unknown>): { found: boolean; tried: boolean } {
  let found = false;
  let tried = false;
  for (const source of m.path === undefined ? [] : [m.path].flat()) {
    const steps = parseLitePath(source);
    if (!Array.isArray(steps)) continue;
    const star = steps.findIndex((s) => s === "*" || s === "[*]");
    const [at] = readPath(replies[m.from], star < 0 ? steps : steps.slice(0, star));
    if (at === undefined) continue;
    found = true;
    if (star < 0 || filled(at)) tried = true;
  }
  for (const source of m.metric === undefined ? [] : [m.metric].flat()) {
    const selector = parseSelector(source);
    if ("error" in selector || !seriesOf(replies[m.from], selector.name)) continue;
    found = true;
    if ((selectSeries(replies[m.from], selector) ?? []).length > 0) tried = true;
  }
  return { found, tried };
}

export function readPaths(def: LiteDefinition, replies: Record<string, unknown>): PathReading[] {
  const measures = [
    ...def.fields.map((m) => ({ what: m.label, field: true, m })),
    ...def.health.map((m, i) => ({ what: `health rule ${i + 1} (${m.says})`, field: false, m })),
    // What its page alone reads (#1442).
    ...def.noted.map((m) => ({ what: `what's routine (${m.says})`, field: false, m })),
    ...[...def.health, ...def.noted].flatMap((r) => (r.which ? [{ what: `which ones (${r.says})`, field: false, m: { ...r.which, per: undefined } }] : [])),
    ...(def.listed ? [{ what: def.listed.title, field: false, m: { ...def.listed, per: undefined } }] : []),
  ];
  return measures.map(({ what, field, m }) => {
    const own = reach(m, replies);
    const per = m.per ? reach({ ...m.per, from: m.per.from ?? m.from }, replies) : { found: true, tried: true };
    return { what, field, from: m.from, found: own.found && per.found, tried: own.tried && per.tried };
  });
}

// The readings a definition's requests must answer: a request marked
// optional may have answered nothing, and its fields with it. Whether what's
// behind one is out (`<request>.out`) isn't in a reply.
export const owed = (def: LiteDefinition, replies: Record<string, unknown>, r: PathReading) =>
  !r.from.endsWith(".out") && (!def.requests[r.from]?.optional || replies[r.from] !== undefined);

// Nor is what else says whose machine it was made on: the address Deluge finds
// it has on the internet, and the hardware Netdata lists.
const MACHINE = /^(external_ip|operating_system|cpu_cores|cores_total|cpu_freq|ram_total|total_disk_space|kernel_version|host_labels)$/;
function withoutMachine(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(withoutMachine);
  if (v === null || typeof v !== "object") return v;
  return Object.fromEntries(Object.entries(v).flatMap(([k, x]) => (MACHINE.test(k) ? [] : [[k, withoutMachine(x)]])));
}

// What a recording keeps of a Prometheus reply: the metrics the definition
// reads, as a whole /metrics page is mostly what it doesn't (node-exporter's
// is about 120 KB).
export function forRecording(def: LiteDefinition, replies: Record<string, unknown>): Record<string, unknown> {
  const names = new Map<string, Set<string>>();
  const note = (from: string, metric: string | string[] | undefined) => {
    for (const source of metric === undefined ? [] : [metric].flat()) {
      const selector = parseSelector(source);
      if (!("error" in selector)) names.set(from, (names.get(from) ?? new Set()).add(selector.name));
    }
  };
  for (const m of [...def.fields, ...def.health]) {
    note(m.from, m.metric);
    if (m.per) note(m.per.from ?? m.from, m.per.metric);
  }
  // What names the machine isn't kept: the rest of node_uname_info is about
  // whichever one the recording was made on (#1160).
  const { expect, version } = def.probe;
  if (typeof expect === "string" && !expect.startsWith("$")) note(def.probe.from, expect);
  if (typeof version === "object") note(def.probe.from, version.metric);
  return Object.fromEntries(
    Object.entries(replies).map(([name, reply]) => {
      if (def.requests[name]?.format !== "prometheus") return [name, withoutMachine(reply)];
      const kept = [...(names.get(name) ?? [])].sort().flatMap((metric) => {
        const series = seriesOf(reply, metric);
        return series ? [[metric, series.map((s) => ({ labels: { ...s.labels }, value: s.value }))]] : [];
      });
      return [name, Object.fromEntries(kept)];
    })
  );
}
