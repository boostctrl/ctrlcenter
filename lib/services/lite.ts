// The engine behind the integration definitions (#755): one client that
// runs any definition in lib/services/catalog/. It signs in the way the
// definition says, reads its requests, and turns the replies into a tile's
// fields and the health rules that tripped. Server-side only.
//
// Every request goes through lib/services/http.ts, so the rules the full
// clients keep hold here too: redirects only to the same host (#389), the
// size cap (#214), a deadline on each request (#402), and logs that name the
// host and never the key. `${ENV}` secrets are resolved by the caller
// (lib/services/resolve.ts) and are withheld from a probe of an unsaved URL
// by the test route (#378, #711).

import { createHash } from "node:crypto";
import { log, hostOf, errorReason } from "../log";
import { LITE_CATALOG, type LiteServiceId } from "./catalog";
import { listNames, lowerFirst, outOf, sayRule, type LiteDefinition } from "./catalog/schema";
import { batteryWords, formatLiteValue, grouped } from "./lite-format";
import { TIMED_OUT } from "../service-errors";
import { globalSingleton } from "../singleton";
import {
  ServiceError,
  aOrAn,
  insecureHttpsRequest,
  notTheService,
  parseJson,
  runProbe,
  serviceBase,
  serviceRequest,
  type ProbeResult,
} from "./http";
import { asNumber, hasWildcard, parseLitePath, parseTest, passes, readPath, readsNoList, reduceValues, type PathStep, type Test } from "./lite-path";
import { parsePrometheus, parseSelector, selectSeries } from "./prometheus";
import type { ResolvedIntegration } from "./resolve";
import type { DayLine } from "../monitor-history";
import { bandwidthOf, embyDetails, STREAMS_KEPT, type Bandwidth, type StreamDetails } from "../stream-details";
import { embyStreamMethod, type StreamMethod, type StreamReason } from "../stream-method";

// A lite integration's snapshot: its fields, formatted, and what needs a
// look. `value` is null when the service didn't say (an optional request
// that failed, a field it doesn't report). `share` is the headline field's
// proportion, 0 to 1, when it is a percentage: the tile's ring.
export type LiteFound = { rule: number; text: string; names?: string; found?: string[]; known?: string[]; own?: true; warn?: true; alerts?: false; level?: number; pressing?: true; outage?: true; one?: string; figures?: string[]; as?: string; short?: string; wall?: string };
export type LiteSnapshot = {
  // `one`: the label for one of it, where that differs; `of`, the field
  // it's a part of (the definition's). `note`: what's said where there's none
  // of it, or it isn't reported (the definition's `none` and `missing`).
  // `since`: a moment, whose value says how long ago it was (#1166); it has no
  // number.
  // `whose`: the one it's of, among several, by its name ("" for one without)
  // and what makes it the one, "Emptiest" (#1419): an admin's alone, as a
  // rule's `names` are. `state`: how that one is, "Charging". `low`: a share
  // that's low (the definition's).
  fields: { label: string; one?: string; of?: string; value: string | null; number: number | null; note?: string; since?: true; whose?: { name: string; most: string }; state?: string; low?: true }[];
  share: number | null;
  // `warn`: an amber rule's (the definition's `warn`), worth a look.
  // `level`: how many a counting rule found, so an alert can say when it
  // grows (#1163). `pressing`: one that can't wait, and `outage`, one
  // that can't keep until morning either (the definition's).
  // `names`: which ones, "api@file, web@docker and 3 more", where the
  // definition reads them (#1160). They come from the service, and can be
  // internal addresses: an admin's alone, so they're kept out of `text`,
  // which a tile shows anyone it's for (components/monitor/glances.ts).
  // `found`: each of them, "" for one with no name, so an alert can tell a
  // new one from those it has told of; left out past FOUND_MAX. `known`:
  // what each is known by there, where that isn't its name. `own`: an alert
  // leaves the names out (the definition's).
  // `one`, `figures` and `as`, for an alert alone (the definition's `each`):
  // the sentence for one alone by its name, what each says of itself, beside
  // `found` and "" for one that says nothing, and what its report calls it.
  // `short`: what stands before its names on a card, where there's little room.
  // `wall`: what a wall screen says of an outage, with no name in it.
  // `alerts: false`: shown, and never sent (#1081).
  trouble: LiteFound[];
  // What a rule found that's no problem (the definition's `news`): a
  // container's update. Absent when there's none.
  news?: LiteFound[];
  // What a media server is playing (#1177), by title; absent when it didn't
  // say. Only an admin and those with What's playing are told it, and of its
  // bandwidth and quality (#802), and why it's converted, only an admin.
  playing?: { title: string; paused?: true; method?: StreamMethod; reasons?: StreamReason[]; details?: StreamDetails }[];
  // What its streams take together, listed or not, where it says.
  bandwidth?: Bandwidth;
  // How many of its streams don't say how they play, when any don't.
  unsaid?: number;
  // The server's own id, where the definition reads one (#1357).
  server?: string;
  // The health rules whose request didn't answer this time: neither
  // tripped nor clear.
  unread?: number[];
  // The service's own version, where it says, for its page (#1442).
  version?: string;
  // The headline's last day, for its card's line (#1441): put on as it's
  // read, from what the Monitor recorded (lib/monitor.ts).
  day?: DayLine;
  // What its own page has room for (#1442), from the same reading. An admin's
  // page alone gets it: lib/monitor.ts takes it off for everything else.
  page?: LitePage;
};

// Which ones, as the service names them, and how many more there are: those
// with no name, or past what's kept.
export type LiteNamed = { names: string[]; more: number };
export type LitePage = {
  // All a rule found, by its place in the definition. None for one that didn't
  // answer which (its `which`).
  found: Record<number, LiteNamed>;
  // What it says that's routine, and everything it watches (the definition's
  // `noted` and `listed`).
  noted: ({ rule: number; text: string } & LiteNamed)[];
  listed?: { rows: { name: string; says: string; tone: "up" | "warn" | "down" | "info" | "muted" }[]; more: number };
};

export type LiteConfig = Pick<ResolvedIntegration, "id" | "url" | "username" | "password" | "apiKey" | "allowInsecureTls">;

// --- Reading the replies -------------------------------------------------

type Source = {
  path?: string | string[];
  metric?: string | string[];
  reduce?: "count" | "sum" | "max" | "min" | "first";
  where?: string | string[];
  rate?: boolean;
};
type Measure = Source & { from: string; per?: Source & { from?: string }; complement?: boolean };

// Whether a measure's request answered this time: a rule whose request
// didn't is unread, neither tripped nor clear.
const answered = (m: { from: string }, replies: Record<string, unknown>) => Object.hasOwn(replies, m.from) && replies[m.from] !== undefined;

// Each counter a measure reads as a `rate` (#818): its increase a second
// since an earlier reading of the same integration. A book is made for one
// reading, so a counter read twice in it (a field and a rule) gives one rate.
export type RateBook = { rate(key: string, value: number): number | null };

// The value a field or a rule reads; undefined when its request has no reply
// or the path reaches nothing (a count of nothing is 0). Of several paths,
// the first that reaches anything is read. Then its rate, its share of
// `per` and its complement, where it asks for them; a rate needs a book
// (`rates`), and without one reads nothing.
export function readMeasure(m: Measure, replies: Record<string, unknown>, rates?: RateBook): unknown {
  const raw = readSource(m, replies);
  if (!m.rate && !m.per && !m.complement) return raw;
  let n = asNumber(raw);
  if (n !== null && m.rate) n = rates?.rate(rateKey(m), n) ?? null;
  if (m.per) {
    // Read even when the value is nothing yet, so a divisor read as a rate
    // has its first reading taken with the value's.
    const { per } = m;
    const divisor = asNumber(readMeasure({ ...per, from: per.from ?? m.from }, replies, rates));
    // Nothing of nothing is none: no request failed when none came. What's
    // left of nothing isn't all of it: a disk that isn't there isn't full.
    n = n === null || divisor === null ? null : divisor === 0 ? (n === 0 && !m.complement ? 0 : null) : n / divisor;
  }
  if (n !== null && m.complement) n = 1 - n;
  return n ?? undefined;
}

const rateKey = (m: Source & { from: string }) => JSON.stringify([m.from, m.metric ?? m.path, m.where ?? null, m.reduce ?? null]);

// The tests a measure's values have to pass; null when one can't be read.
function testsOf(m: Source): Test[] | null {
  const where: Test[] = [];
  for (const source of m.where === undefined ? [] : [m.where].flat()) {
    const test = parseTest(source);
    if ("error" in test) return null;
    where.push(test);
  }
  return where;
}

function readSource(m: Source & { from: string }, replies: Record<string, unknown>): unknown {
  if (!answered(m, replies)) return undefined;
  const where = testsOf(m);
  if (where === null) return undefined;
  if (m.metric !== undefined) return readMetric(m.metric, m.reduce ?? "sum", where, replies[m.from]);
  const paths = m.path === undefined ? [] : Array.isArray(m.path) ? m.path : [m.path];
  let steps: PathStep[] = [];
  let values: unknown[] = [];
  let noList = paths.length > 0;
  for (const path of paths) {
    const parsed = parseLitePath(path);
    if ("error" in parsed) return undefined;
    steps = parsed;
    values = readPath(replies[m.from], parsed);
    if (values.length > 0) break;
    noList &&= readsNoList(replies[m.from], parsed);
  }
  // Not a count of nothing: it didn't say.
  if (values.length === 0 && noList) return undefined;
  const reduce = m.reduce ?? (hasWildcard(steps) ? "first" : undefined);
  return reduceValues(values, reduce, where);
}

// A metric's series' values, of the first selector whose metric has any
// that match. A metric reported with none that match adds up to 0, and
// counts 0 (no request has failed yet: nothing to add). One not reported
// at all is nothing to say, even as a count: Caddy reports no upstreams
// until it proxies, and "Upstreams down 0" would say it watches some.
function readMetric(metric: string | string[], reduce: NonNullable<Source["reduce"]>, where: Test[], reply: unknown): unknown {
  let reported = false;
  for (const source of [metric].flat()) {
    const selector = parseSelector(source);
    if ("error" in selector) return undefined;
    const series = selectSeries(reply, selector);
    if (series === undefined) continue;
    reported = true;
    if (series.length > 0) return reduceValues(series.map((s) => s.value), reduce, where);
  }
  return reported && (reduce === "sum" || reduce === "count") ? 0 : undefined;
}

// How long a name may be: one from the service is cut, and kept to a line.
// Its page has room for a message whole (#1442), short of a log's traceback.
const NAME_MAX = 100;
const PAGE_NAME_MAX = 300;
// How many things its page is given by name, of each kind.
const PAGE_MAX = 200;
// How many of what a rule found are told apart. With more, an alert goes by
// how many there are, and names the first few whether it has told of them or
// not: 123 updates, where there were 4, named three of the 4 (#1415).
const FOUND_MAX = 200;
// How many titles a snapshot keeps, past the two a tile has room for.
const PLAYING_MAX = STREAMS_KEPT;

// An address in a name, without its user, password and query (#1160): a key
// can be in any of them, and a name goes out in alerts. Nor a part of its path
// that's a key by the look of it, as in a tracker's (#1442): twenty letters and
// digits in a row, or a UUID.
const KEY_PART = /(?<=\/)(?:[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}|(?=[a-z]*\d)(?=\d*[a-z])[a-z\d]{20,})(?=\/|$)/gi;
const bareAddresses = (text: string) => text.replace(/:\/\/(?:[^\s/?#]*@)?([^\s?#]*)(?:[?#]\S*)?/g, (_, at: string) => `://${at.replace(KEY_PART, "\u2026")}`);

// What names one thing: the first pattern whose every part it has, as text
// or a number, to two digits where the pattern says.
function nameOf(patterns: string[], part: (path: string) => unknown, longest = NAME_MAX): string | null {
  for (const pattern of patterns) {
    let whole = true;
    const name = pattern.replace(/\{([^{}:]+)(:2)?\}/g, (_, path: string, two?: string) => {
      const v = part(path);
      const text = typeof v === "string" || typeof v === "number" ? bareAddresses(String(v).trim()) : "";
      if (!text) whole = false;
      return two ? text.padStart(2, "0") : text;
    });
    const line = name.replace(/[\s\p{Cc}]+/gu, " ").trim();
    if (whole && line) return line.length > longest ? `${line.slice(0, longest - 1).trimEnd()}…` : line;
  }
  return null;
}

// A part of a value, by its path in it.
const partOf = (value: unknown) => (part: string) => {
  // A key with a dot in it, as NUT names what a UPS says.
  if (part.includes(".") && value !== null && typeof value === "object" && Object.hasOwn(value, part)) return (value as Record<string, unknown>)[part];
  const inside = parseLitePath(`$.${part}`);
  return "error" in inside ? undefined : readPath(value, inside)[0];
};

// What a media server is playing now, as its service gives it; undefined when
// it didn't say.
function playingNow(def: LiteDefinition, replies: Record<string, unknown>): unknown[] | undefined {
  const p = def.playing;
  if (!p || !answered(p, replies)) return undefined;
  const steps = parseLitePath(p.path);
  const where = testsOf(p);
  if ("error" in steps || where === null) return undefined;
  return readPath(replies[p.from], steps).filter((v) => where.every((t) => passes(t, v)));
}

function readPlaying(def: LiteDefinition, replies: Record<string, unknown>): Pick<LiteSnapshot, "playing" | "unsaid" | "bandwidth"> {
  const all = playingNow(def, replies);
  if (!def.playing || !all) return {};
  const { title, how } = def.playing;
  const says = (test: string | undefined) => {
    const parsed = test === undefined ? null : parseTest(test);
    return (v: unknown) => parsed !== null && !("error" in parsed) && passes(parsed, v);
  };
  const [paused, transcoding] = [says(def.playing.paused), says(def.playing.transcoding)];
  const unsaid = how ? all.filter((v) => !says(how)(v)).length : 0;
  const emby = def.playing.details === "emby";
  const details = all.map(emby ? embyDetails : () => undefined);
  const bandwidth = bandwidthOf(details.map((d) => ({ details: d })));
  return {
    playing: all
      .slice(0, PLAYING_MAX)
      .map((v, i) => {
        const { method, reasons } = emby ? embyStreamMethod(v) : { reasons: [] };
        const how = transcoding(v) ? "transcode" : method;
        return {
          title: nameOf(title, partOf(v)) ?? "(untitled)",
          ...(paused(v) ? { paused: true as const } : {}),
          ...(how ? { method: how } : {}),
          ...(reasons.length > 0 ? { reasons } : {}),
          ...(details[i] ? { details: details[i] } : {}),
        };
      }),
    ...(unsaid > 0 ? { unsaid } : {}),
    ...(bandwidth ? { bandwidth } : {}),
  };
}

// A reply whose things are known by their ids alone (Uptime Kuma's heartbeats),
// each given its name from the reply that has them: the thing itself, or every
// item of a list of its readings; or a list of things that each say an id
// (Prowlarr's failing indexers). As it was where the other didn't answer.
function withNames(def: LiteDefinition, replies: Record<string, unknown>): Record<string, unknown> {
  const out = { ...replies };
  for (const [request, { named, out: words }] of Object.entries(def.requests)) {
    // Whether what's behind it is out: a rule reads that beside the replies.
    if (words !== undefined && answered({ from: request }, replies)) out[outOf(request)] = 0;
    if (!named) continue;
    const at = parseLitePath(named.at);
    const list = parseLitePath(named.path);
    if ("error" in at || "error" in list) continue;
    const names = new Map(readPath(replies[named.from], list).map((v) => [String(partOf(v)(named.id)), partOf(v)(named.name)]));
    const nameIt = (v: unknown, name: unknown): unknown =>
      Array.isArray(v) ? v.map((x) => nameIt(x, name)) : v !== null && typeof v === "object" ? { ...v, name } : v;
    const change = (v: unknown, steps: readonly PathStep[]): unknown => {
      if (steps.length === 0 && named.by !== undefined) {
        const idOf = (x: unknown) => String(partOf(x)(named.by!));
        return Array.isArray(v) ? v.map((x) => (names.has(idOf(x)) ? nameIt(x, names.get(idOf(x))) : x)) : v;
      }
      if (v === null || typeof v !== "object" || Array.isArray(v)) return v;
      const [step, ...rest] = steps;
      if (step === undefined) return Object.fromEntries(Object.entries(v).map(([id, x]) => [id, names.has(id) ? nameIt(x, names.get(id)) : x]));
      return Object.hasOwn(v, step) ? { ...v, [step]: change((v as Record<string, unknown>)[step], rest) } : v;
    };
    if (names.size > 0) out[request] = change(replies[request], at);
  }
  return out;
}

// Which ones a rule found (#1160), by `names`; "" for one without. Of one that
// counts, those it counted; of any other, what holds each value that passes
// its test: the disks that are nearly full, not only the fullest.
function readNames(rule: Measure & { test?: string }, names: string | string[] | undefined, replies: Record<string, unknown>, longest = NAME_MAX): string[] {
  if (names === undefined) return [];
  const patterns = [names].flat();
  return readFound(rule, replies, (part) => nameOf(patterns, part, longest) ?? "");
}

// What each of those says, by what's read of its parts.
function readFound(rule: Measure & { test?: string }, replies: Record<string, unknown>, say: (part: (path: string) => unknown) => string): string[] {
  const where = testsOf(rule);
  if (where === null || !answered(rule, replies)) return [];
  const passed = (v: unknown) => where.every((t) => passes(t, v));
  let found: string[] = [];
  if (rule.reduce !== "count") {
    const test = parseTest(rule.test ?? "");
    if ("error" in test) return [];
    for (const path of rule.path === undefined ? [] : [rule.path].flat()) {
      const steps = parseLitePath(path);
      if ("error" in steps) continue;
      const holders = readPath(replies[rule.from], steps.slice(0, -1));
      if (holders.length === 0) continue;
      const value = (v: unknown) => readPath(v, steps.slice(-1))[0];
      found = holders.filter((v) => passed(value(v)) && passes(test, value(v))).map((v) => say(partOf(v)));
      break;
    }
  } else if (rule.metric !== undefined) {
    for (const source of [rule.metric].flat()) {
      const selector = parseSelector(source);
      const series = "error" in selector ? [] : (selectSeries(replies[rule.from], selector) ?? []);
      if (series.length === 0) continue;
      found = series.filter((s) => passed(s.value)).map((s) => say((label) => (Object.hasOwn(s.labels, label) ? s.labels[label] : undefined)));
      break;
    }
  } else {
    for (const path of rule.path === undefined ? [] : [rule.path].flat()) {
      const steps = parseLitePath(path);
      const values = "error" in steps ? [] : readPath(replies[rule.from], steps);
      if (values.length === 0) continue;
      found = values.filter(passed).map((v) => say(partOf(v)));
      break;
    }
  }
  return found;
}

// The one of several things a figure is of (a field's `whose`, `state`,
// `unless` and `among`), and its value: the emptiest UPS's charge, of those
// that say one.
// `note`: what's said where none of them counts.
type Field = LiteDefinition["fields"][number];
const so = (where: string | string[] | undefined, thing: unknown) => (testsOf({ where }) ?? []).every((t) => passes(t, thing));
const isOfAThing = (f: Field) => (f.whose ?? f.state ?? f.unless ?? f.among) !== undefined;
function readThing(f: Field, replies: Record<string, unknown>): { value?: unknown; whose?: { name: string; most: string }; state?: string; note?: string } {
  if (!answered(f, replies)) return {};
  for (const path of [f.path ?? []].flat()) {
    const steps = parseLitePath(path);
    if ("error" in steps) continue;
    const things = readPath(replies[f.from], steps.slice(0, -1));
    if (things.length === 0) continue;
    const stateOf = (thing: unknown) => f.state?.find((s) => so(s.where, thing))?.says;
    if (f.reduce === undefined) {
      const state = stateOf(things[0]);
      return { value: readPath(things[0], steps.slice(-1))[0], ...(state ? { state } : {}) };
    }
    const some = f.among ? things.filter((t) => so(f.among!.where, t)) : [];
    const those = some.length > 0 ? some : things;
    const why = those.map((t) => f.unless?.find((u) => so(u.where, t))?.says);
    const said = those.flatMap((thing, i) => {
      const n = why[i] === undefined ? asNumber(readPath(thing, steps.slice(-1))[0]) : null;
      return n === null ? [] : [{ thing, n }];
    });
    if (said.length === 0) return why.every((w) => w !== undefined) ? { note: why[0] } : {};
    const most = said.reduce((a, b) => ((f.reduce === "max" ? b.n > a.n : b.n < a.n) ? b : a));
    const state = stateOf(most.thing);
    // Of some of them, that's said of it: it may not be the emptiest of all.
    const of = (every: string) => (those.length === things.length ? every : those.length === 1 ? f.among!.is.charAt(0).toUpperCase() + f.among!.is.slice(1) : `${every} ${f.among!.is}`);
    return {
      value: most.n,
      ...(f.whose && things.length > 1 ? { whose: { name: nameOf([f.whose.names].flat(), partOf(most.thing)) ?? "", most: of(f.whose.most) } } : {}),
      ...(state ? { state } : {}),
    };
  }
  return {};
}

// What a wall screen says of an outage (a rule's `each.wall`): "1 of 3 UPSes is
// on battery power: 62% full, about 14 minutes left", in the figures the card
// has. Nothing where another rule's line says it of all of them.
type Health = LiteDefinition["health"][number];
function wallWords(rule: Health, replies: Record<string, unknown>, fields: LiteSnapshot["fields"]): string | undefined {
  const wall = rule.each?.wall;
  if (!wall) return undefined;
  const all = [rule.path ?? []].flat().map((path) => {
    const steps = parseLitePath(path);
    return "error" in steps ? [] : readPath(replies[rule.from], steps);
  }).find((things) => things.length > 0) ?? [];
  const those = all.filter((t) => so(rule.where, t) && !(wall.but && so(wall.but, t)));
  if (those.length === 0) return undefined;
  const lead = sayRule(those.length === all.length ? wall.all : wall.some.replace("{all}", grouped.format(all.length)), those.length);
  const figure = (label: string | undefined) => fields.find((f) => f.label === label)?.number;
  const worse = wall.worse && those.some((t) => so(wall.worse!.where, t)) ? wall.worse.says : "";
  const said = [worse, batteryWords(figure(wall.full), figure(wall.left))].filter(Boolean).join(", ");
  return said ? `${lead}: ${said}` : lead;
}

// Fold the replies (by request name; undefined for an optional one that
// failed) into the snapshot. Exported for the unit tests. A field or rule
// read as a rate reads nothing without a book of earlier readings.
export function mapLiteSnapshot(def: LiteDefinition, answers: Record<string, unknown>, rates?: RateBook, now = Date.now()): LiteSnapshot {
  const replies = withNames(def, answers);
  // Said of a service that has none, not of one that didn't answer.
  const missing = (f: LiteDefinition["fields"][number]) => (answered(f, replies) ? f.missing : undefined);
  const fields = def.fields.map((f): LiteSnapshot["fields"][number] => {
    const thing = isOfAThing(f) ? readThing(f, replies) : undefined;
    const given = f.given && def.fields.find((g) => g.label === f.given);
    const value = given && readMeasure(given, replies) === 0 ? undefined : thing ? thing.value : readMeasure(f, replies, rates);
    if (f.format === "since") {
      const said = formatLiteValue(value, "since", undefined, undefined, now);
      const note = said === null ? missing(f) : undefined;
      return { label: f.label, value: said, number: null, since: true, ...(note ? { note } : {}), ...(thing?.state ? { state: thing.state } : {}) };
    }
    const number = asNumber(value);
    const note = number === 0 ? f.none : number === null ? (thing?.note ?? missing(f)) : undefined;
    return {
      label: f.label,
      ...(f.one ? { one: f.one } : {}),
      ...(f.of ? { of: f.of } : {}),
      value: formatLiteValue(value, f.format, f.decimals, f.scale),
      number: number === null ? null : number * (f.scale ?? 1),
      ...(note ? { note } : {}),
      ...(thing?.whose ? { whose: thing.whose } : {}),
      ...(thing?.state ? { state: thing.state } : {}),
      ...(f.low !== undefined && number !== null && number <= f.low ? { low: true as const } : {}),
    };
  });
  const trouble: LiteFound[] = [];
  const news: LiteFound[] = [];
  const unread: number[] = [];
  // A list that's empty while the service starts (Gatus, before its first
  // check) says nothing of what was failing in it: a warning would be called
  // resolved, and sent again.
  const nothingYet = isEmptyList(def, replies[def.probe.from]);
  for (const [index, rule] of def.health.entries()) {
    // Unread: its request didn't answer, or the reply doesn't hold what it
    // reads (Deluge's `result: null` beside an error). Neither tripped nor
    // clear, so a warning on it isn't called resolved. A count of nothing
    // is 0, which is a reading.
    const there = !(nothingYet && rule.from === def.probe.from);
    const value = there && answered(rule, replies) && (!rule.per || answered({ from: rule.per.from ?? rule.from }, replies)) ? readMeasure(rule, replies, rates) : undefined;
    if (value === undefined) {
      unread.push(index);
      continue;
    }
    const test = parseTest(rule.test);
    if ("error" in test || !passes(test, value)) continue;
    const n = asNumber(value);
    const found = readNames(rule, rule.names, replies);
    const names = listNames(found);
    const listed = names !== undefined && names !== "" && found.length <= FOUND_MAX;
    const { each } = rule;
    const figures = each ? readFound(rule, replies, (part) => batteryWords(part(each.full), part(each.left))) : [];
    const wall = wallWords(rule, replies, fields);
    (rule.news ? news : trouble).push({
      rule: index,
      text: sayRule(rule.says, n !== null ? grouped.format(n) : String(value)),
      ...(names ? { names } : {}),
      ...(listed ? { found } : {}),
      ...(listed && rule.known ? { known: readNames(rule, rule.known, replies) } : {}),
      ...(rule.own ? { own: true as const } : {}),
      ...(rule.warn ? { warn: true as const } : {}),
      ...(rule.alerts ? {} : { alerts: false as const }),
      ...(rule.pressing ? { pressing: true as const } : {}),
      ...(rule.outage ? { outage: true as const } : {}),
      ...(each ? { as: each.as, short: each.short } : {}),
      ...(wall ? { wall } : {}),
      ...(each && found.length === 1 && found[0] ? { one: each.one.replace("{name}", () => found[0]) } : {}),
      ...(figures.some(Boolean) && figures.length <= FOUND_MAX ? { figures } : {}),
      ...(rule.reduce === "count" && n !== null ? { level: n } : {}),
    });
  }
  const head = def.fields[0];
  const headNumber = fields[0].number;
  const share =
    headNumber === null || (head.format !== "percent" && head.format !== "ratio")
      ? null
      : Math.min(1, Math.max(0, head.format === "percent" ? headNumber / 100 : headNumber));
  const id = def.probe.server === undefined ? undefined : readMeasure({ from: def.probe.from, path: def.probe.server }, replies);
  const server = typeof id === "string" ? id.trim().slice(0, 80) : "";
  const version = versionOf(def, replies[def.probe.versionFrom ?? def.probe.from]);
  return { fields, share, trouble, ...(news.length > 0 ? { news } : {}), ...readPlaying(def, replies), ...(server ? { server } : {}), ...(version ? { version } : {}), ...(unread.length > 0 ? { unread } : {}) };
}

// What its page alone shows of the same replies (#1442): all a rule found,
// each name whole, what's routine, and everything it watches. Exported for the
// unit tests.
export function mapLitePage(def: LiteDefinition, answers: Record<string, unknown>): LitePage {
  const replies = withNames(def, answers);
  const found = Object.fromEntries(
    def.health.flatMap((rule, i) => {
      const all = readNames(rule, rule.names, replies, PAGE_NAME_MAX);
      return all.some(Boolean) ? [[i, named(all)]] : [];
    })
  );
  const noted = def.noted.flatMap((rule, i) => {
    const value = readMeasure(rule, replies);
    const test = parseTest(rule.test);
    if (value === undefined || "error" in test || !passes(test, value)) return [];
    const n = asNumber(value);
    return [{ rule: i, text: sayRule(rule.says, n !== null ? grouped.format(n) : String(value)), ...named(readNames(rule, rule.names, replies, PAGE_NAME_MAX)) }];
  });
  const rows = listAll(def, replies);
  return { found, noted, ...(rows.length > 0 ? { listed: { rows: rows.slice(0, PAGE_MAX), more: Math.max(0, rows.length - PAGE_MAX) } } : {}) };
}

function named(all: string[]): LiteNamed {
  const names = all.filter(Boolean).slice(0, PAGE_MAX);
  return { names, more: all.length - names.length };
}

// Everything it watches (the definition's `listed`): what's wrong first, and
// the rest in the service's order. None of it where nothing there has a name
// (Uptime Kuma's page, not read).
const PLACE: Partial<Record<string, number>> = { down: 0, warn: 1 };
function listAll({ listed }: LiteDefinition, replies: Record<string, unknown>): NonNullable<LitePage["listed"]>["rows"] {
  if (!listed || !answered(listed, replies)) return [];
  const steps = parseLitePath(listed.path);
  if ("error" in steps) return [];
  const is = listed.is.map(({ where, ...state }) => ({ test: parseTest(where), ...state }));
  const patterns = [listed.names].flat();
  const rows = readPath(replies[listed.from], steps).map((v) => {
    const state = is.find(({ test }) => !("error" in test) && passes(test, v));
    return { name: nameOf(patterns, partOf(v), PAGE_NAME_MAX), says: state?.says ?? "Not checked yet", tone: state?.tone ?? ("muted" as const) };
  });
  if (!rows.some((r) => r.name)) return [];
  return rows.map((r) => ({ ...r, name: r.name || "Without a name" })).sort((a, b) => (PLACE[a.tone] ?? 2) - (PLACE[b.tone] ?? 2));
}

type Which = NonNullable<LiteDefinition["health"][number]["which"]>;

// What its page has of a reading, with which ones each tripped rule found where
// its card reads only how many (the definition's `which`), from the replies to
// those requests. One that didn't answer adds nothing, and the page says so.
// Exported for the unit tests.
export function addWhich(def: LiteDefinition, page: LitePage, tripped: readonly number[], replies: Record<string, unknown>): LitePage {
  const read = (which: Which | undefined): LiteNamed | null => {
    const all = which && replies[which.from] !== undefined ? readNames({ ...which, reduce: "count" }, which.names, replies, PAGE_NAME_MAX) : [];
    return all.length > 0 ? named(all) : null;
  };
  const found = tripped.flatMap((i) => {
    const which = read(def.health[i]?.which);
    return which ? [[i, which] as const] : [];
  });
  return { ...page, found: { ...page.found, ...Object.fromEntries(found) }, noted: page.noted.map((n) => ({ ...n, ...read(def.noted[n.rule]?.which) })) };
}

// Those requests, for its page: each once, and only for what tripped.
export async function withLiteWhich(type: LiteServiceId, cfg: LiteConfig, page: LitePage, tripped: readonly number[]): Promise<LitePage> {
  const def = LITE_CATALOG[type];
  const wanted = [...tripped.map((i) => def.health[i]?.which), ...page.noted.map((n) => def.noted[n.rule]?.which)].flatMap((w) => w?.from ?? []);
  if (wanted.length === 0) return page;
  const holder = sharedHolder(type, def, cfg);
  const replies: Record<string, unknown> = {};
  await Promise.all(
    [...new Set(wanted)].map(async (name) => {
      try {
        replies[name] = await fetchRequest(def, cfg, name, holder);
      } catch (e) {
        log.debug("lite integration page read failed", { type, request: name, host: hostOf(cfg.url), reason: errorReason(e) });
      }
    })
  );
  return addWhich(def, page, tripped, replies);
}

// --- Counters read as rates (#818) -----------------------------------------

// The last two readings of each counter, by integration and measure, kept
// between snapshots on globalThis as the sessions are (lib/singleton.ts).
// A rate is taken over at least a second, so two reads moments apart don't
// divide by almost nothing, and over at most RATE_MAX_GAP_MS: across a
// longer gap it's an old average, and the next reading starts afresh.
// Bounded, the least recently read first out.
type CounterReading = { value: number; at: number };
const COUNTERS = globalSingleton("__ctrlcenterLiteCounters", () => new Map<string, { last: CounterReading; prev?: CounterReading }>());
const MAX_COUNTERS = 2_000;
let rateMinGapMs = 1_000;
const RATE_MAX_GAP_MS = 15 * 60_000;

function keepCounter(key: string, entry: { last: CounterReading; prev?: CounterReading }) {
  COUNTERS.delete(key);
  COUNTERS.set(key, entry);
  while (COUNTERS.size > MAX_COUNTERS) COUNTERS.delete(COUNTERS.keys().next().value as string);
}

// The counter's increase a second since a reading at least the minimum gap
// before `now`. A counter here is a measure's sum over its series, so one
// series going (a Traefik service removed) reads as a restart, and gives no
// rate that time: the last one, or when the last is too recent, the one
// before it (the last is then kept, so readings close together don't wear
// the gap away). Null on its first reading, across too long a gap, and when
// it went down (the service restarted, and its counters with it).
function counterRate(key: string, value: number, now: number): number | null {
  const known = COUNTERS.get(key);
  const current = { value, at: now };
  if (!known) {
    keepCounter(key, { last: current });
    return null;
  }
  let base: CounterReading | undefined;
  if (now - known.last.at >= rateMinGapMs) {
    base = known.last;
    keepCounter(key, { last: current, prev: known.last });
  } else {
    base = known.prev;
  }
  if (!base || now - base.at > RATE_MAX_GAP_MS || value < base.value) return null;
  return (value - base.value) / ((now - base.at) / 1000);
}

// A book for one reading of one integration (`scope`), at `now`. `short`
// says a counter had no rate to give this time.
export function liteRateBook(scope: string, now = Date.now()): RateBook & { short: boolean } {
  const memo = new Map<string, number | null>();
  const book = {
    short: false,
    rate(key: string, value: number) {
      const k = `${scope}\0${key}`;
      if (!memo.has(k)) memo.set(k, counterRate(k, value, now));
      const rate = memo.get(k) ?? null;
      if (rate === null) book.short = true;
      return rate;
    },
  };
  return book;
}

// How long after a reading that left a rate empty (the first since the app
// started, or since the integration was added) a second is taken, so the
// tile shows its rates at once rather than a refresh later.
let rateWarmupMs = 1_500;

// Exported for the tests.
export function forgetLiteCounters() {
  COUNTERS.clear();
}
export function setLiteRateMinGap(ms: number) {
  rateMinGapMs = ms;
}
export function setLiteRateWarmup(ms: number) {
  rateWarmupMs = ms;
}

// --- Talking to the service ---------------------------------------------

type Reply = { status: number; ok: boolean; header: (name: string) => string | null; setCookie: string[]; text: string };

async function send(
  cfg: LiteConfig,
  url: string,
  init: { method: string; headers: Record<string, string>; body?: string }
): Promise<Reply> {
  if (cfg.allowInsecureTls && url.startsWith("https:")) return insecureHttpsRequest(url, init);
  const { res, text } = await serviceRequest(url, init);
  return {
    status: res.status,
    ok: res.ok,
    header: (name) => res.headers.get(name),
    setCookie: res.headers.getSetCookie?.() ?? [],
    text,
  };
}

// The address a request goes to: the saved address with its path joined,
// or with `fromOrigin` the service's own root: the origin, and any path
// before `/<slugAfter>/` (a service behind a proxy's subpath,
// https://proxy.lan/kuma/status/home). `{slug}` is the part after
// `/<slugAfter>/`; an address that names none is refused in the
// definition's words. `{weekAgo}` is the time seven days ago.
export function requestUrl(saved: string, path: string, fromOrigin: boolean, def?: Pick<LiteDefinition, "slugAfter" | "slugMissing">): string {
  const base = serviceBase(saved);
  const parsed = new URL(base);
  const parts = parsed.pathname.split("/").filter(Boolean);
  const at = def?.slugAfter ? parts.indexOf(def.slugAfter) : -1;
  let filled = path;
  if (path.includes("{slug}")) {
    const raw = at >= 0 ? (parts[at + 1] ?? "") : "";
    if (!raw) throw new ServiceError(def?.slugMissing ?? "The address doesn't name a page");
    // Taken as it was typed when it isn't valid percent-encoding (a stray %).
    let slug = raw;
    try {
      slug = decodeURIComponent(raw);
    } catch {
      // Kept raw.
    }
    filled = path.replaceAll("{slug}", encodeURIComponent(slug));
  }
  if (path.includes("{weekAgo}")) filled = filled.replaceAll("{weekAgo}", encodeURIComponent(new Date(Date.now() - 7 * 86_400_000).toISOString()));
  const root = at > 0 ? `${parsed.origin}/${parts.slice(0, at).join("/")}` : parsed.origin;
  return `${fromOrigin ? root : base}${filled}`;
}

// A /metrics address pasted whole (…:9100/metrics) is the service's address
// with the request's path on it: the path comes off, to go back on once.
function withoutOwnPath(saved: string, path: string): string {
  let parsed: URL;
  try {
    parsed = new URL(serviceBase(saved));
  } catch {
    return saved;
  }
  if (parsed.search || path === "/" || !parsed.pathname.endsWith(path)) return saved;
  parsed.pathname = parsed.pathname.slice(0, -path.length) || "/";
  return parsed.href;
}

// Fill "{username}", "{password}" and "{apiKey}" into a login body, in one
// pass: what's filled in is never read again, so a password holding "$&"
// or "{apiKey}" goes as typed.
const PLACEHOLDER = /\{(username|password|apiKey)\}/g;
export function fillBody(body: unknown, cfg: LiteConfig): unknown {
  if (typeof body === "string") return body.replace(PLACEHOLDER, (_, name: "username" | "password" | "apiKey") => cfg[name]);
  if (Array.isArray(body)) return body.map((b) => fillBody(b, cfg));
  if (body && typeof body === "object") {
    return Object.fromEntries(Object.entries(body).map(([k, v]) => [k, fillBody(v, cfg)]));
  }
  return body;
}

// Signed-in sessions and CSRF tokens, kept between polls so a service with
// few sessions to hand out (Pi-hole) isn't signed in once a minute. Keyed by
// the integration, the address and a hash of the credentials, so an edited
// credential starts afresh, and two integrations for one service signed in
// as different people keep a session each (#855); used for the definition's maxAgeMinutes, then replaced; bounded,
// oldest first out. On globalThis, as Next bundles the routes and the
// Monitor's poller apart (lib/singleton.ts), with one sign-in in flight per
// key that every request waiting on it shares.
//
// Every session that leaves the store (replaced, too old, crowded out, or
// left behind by an edited credential) is ended once, after a grace that
// lets requests already using it finish. `id` tells one session from the
// next, so a request's late change (an older API path, a CSRF token) is
// merged into the session it was made with and never brings an ended one
// back.
type Session = {
  id: number;
  headers: Record<string, string>;
  csrf?: string;
  at: number;
  maxAgeMs: number;
  signedIn: boolean;
  alternates?: Record<string, string>;
  // The service is an older version (`newerFrom`), as its last CSRF
  // challenge said: requests send their `olderBody`.
  older?: boolean;
  // Ends it at the service, where the definition says how.
  end?: () => Promise<void>;
};
type SessionChange = Partial<Pick<Session, "csrf" | "alternates" | "older">>;
const SESSIONS = globalSingleton("__ctrlcenterLiteSessions", () => new Map<string, Session>());
const SIGNING_IN = globalSingleton("__ctrlcenterLiteSignIns", () => new Map<string, Promise<Session>>());
const NEXT_ID = globalSingleton("__ctrlcenterLiteSessionIds", () => ({ n: 0 }));
const MAX_SESSIONS = 100;
// Longer than a request's deadline (SERVICE_TIMEOUT_MS) and its retries.
let signOutGraceMs = 30_000;

function sessionKey(type: string, cfg: LiteConfig): string {
  const credentials = createHash("sha256").update(`${cfg.username}\0${cfg.password}\0${cfg.apiKey}`).digest("hex");
  return `${type}\0${cfg.id ?? ""}\0${cfg.url.trim()}\0${credentials}`;
}
// The part of the key before the credentials: another key with it is the
// same integration under credentials since edited.
const servicePart = (key: string) => key.slice(0, key.lastIndexOf("\0") + 1);

// End a session that has left the store, once its requests are done.
function retire(session: Session) {
  if (!session.end) return;
  const end = session.end;
  session.end = undefined;
  if (signOutGraceMs <= 0) return void end();
  setTimeout(() => void end(), signOutGraceMs).unref?.();
}

// Store `session` under `key`, retiring the one it replaces, any left
// under the same service with other credentials, any past its age, and the
// oldest past MAX_SESSIONS.
function remember(key: string, session: Session) {
  const now = Date.now();
  for (const [k, s] of SESSIONS) {
    if (k === key ? s.id !== session.id : servicePart(k) === servicePart(key) || now - s.at >= s.maxAgeMs) {
      SESSIONS.delete(k);
      retire(s);
    }
  }
  SESSIONS.set(key, session);
  while (SESSIONS.size > MAX_SESSIONS) {
    const [k, s] = SESSIONS.entries().next().value as [string, Session];
    SESSIONS.delete(k);
    retire(s);
  }
}

// Merge a request's change into the session it was made with, while that
// is still the one stored; a later session keeps its own.
function amend(key: string, base: Session, change: SessionChange): Session {
  const stored = SESSIONS.get(key);
  const merge = (s: Session): Session => ({ ...s, ...change, alternates: { ...s.alternates, ...change.alternates } });
  if (stored?.id !== base.id) return merge(base);
  const next = merge(stored);
  SESSIONS.set(key, next);
  return next;
}

// Exported for the tests.
export function forgetLiteSessions() {
  SESSIONS.clear();
  SIGNING_IN.clear();
}
export function setLiteSignOutGrace(ms: number) {
  signOutGraceMs = ms;
}

// With nothing given, it asks for what's missing: "check the username and
// password" of a form left blank (#1116's try-out, a Prometheus at a
// Grafana's address).
const signInRefused = (def: LiteDefinition, cfg: LiteConfig) => {
  const key = lowerFirst(def.keyLabel ?? "API key");
  if (def.credentials === "apiKey") return cfg.apiKey ? `Sign-in refused — check the ${key}` : `It asks for ${/^[aeiou]/i.test(key) ? "an" : "a"} ${key}: add one`;
  const both = `username and ${lowerFirst(def.passwordLabel ?? "password")}`;
  return cfg.username || cfg.password ? `Sign-in refused — check the ${both}` : `It asks for a sign-in: add its ${both}`;
};

const cookiePairs = (setCookie: string[]) =>
  setCookie
    .map((c) => c.split(";")[0].trim())
    .filter((c) => c.includes("="))
    .join("; ");

const loginOf = (def: LiteDefinition) => (def.auth.type === "session" ? def.auth.login : null);

// A body as a web form's.
const FORM = "application/x-www-form-urlencoded";
const asForm = (body: unknown): string => new URLSearchParams(body as Record<string, string>).toString();

// A reply of `name=value` lines, as an object of them.
const readLines = (text: string): Record<string, string> => Object.fromEntries([...text.matchAll(/^([A-Za-z]+)=(.*)$/gm)].map((m) => [m[1], m[2].trim()]));

async function signIn(def: LiteDefinition, cfg: LiteConfig): Promise<SignedIn> {
  const login = loginOf(def);
  if (!login) return { headers: {}, signedIn: false };
  // Nothing to sign in with, where the service may have no password.
  if (login.tokenOptional && !cfg.username && !cfg.password && !cfg.apiKey) return { headers: {}, signedIn: false };
  const body = fillBody(login.body, cfg);
  const reply = await send(cfg, requestUrl(cfg.url, login.path, false), {
    method: "POST",
    headers: { "Content-Type": login.form ? FORM : "application/json", Accept: login.lines ? "text/plain" : "application/json" },
    body: login.form ? asForm(body) : JSON.stringify(body),
  });
  if (login.refused.includes(reply.status)) throw new ServiceError(signInRefused(def, cfg));
  if (reply.status === login.off?.status) throw new ServiceError(login.off.says);
  if (!reply.ok) throw new ServiceError(`Sign-in failed: HTTP ${reply.status}`);
  const data = reply.text.trim() === "" ? null : login.lines ? readLines(reply.text) : parseJson<unknown>(reply.text);
  if (login.ok) {
    const value = readMeasure({ from: "login", path: login.ok.path }, { login: data });
    // No word on the sign-in either way: something else answers there, and
    // it wasn't the password (#1490).
    if (value === undefined) throw notTheService(def.label);
    const test = parseTest(login.ok.test);
    if ("error" in test || !passes(test, value)) throw new ServiceError(signInRefused(def, cfg));
  }
  const headers: Record<string, string> = {};
  if (login.token) {
    const token = readMeasure({ from: "login", path: login.token.path }, { login: data });
    if (typeof token === "string" && token !== "") headers[login.token.header] = `${login.token.prefix}${token}`;
    // Another app's page, which reads as lines with none of these.
    else if (login.lines) throw notTheService(def.label);
    else if (!login.tokenOptional) throw new ServiceError("Signed in, but no session came back");
  } else {
    const cookies = cookiePairs(reply.setCookie);
    if (cookies) headers.Cookie = cookies;
  }
  return { headers, signedIn: Object.keys(headers).length > 0 };
}

// What a sign-in hands back: the headers that carry it.
type SignedIn = { headers: Record<string, string>; signedIn: boolean };

// A session from a sign-in, carrying over what the one before it learned
// (its CSRF token, the API paths that answered). Ending it, where the
// definition says how, is a request sent with it; a failure only means the
// service ends it itself, later.
function newSession(def: LiteDefinition, cfg: LiteConfig, fresh: SignedIn, carry: Session | undefined): Session {
  const logout = loginOf(def)?.logout;
  const end =
    logout && fresh.signedIn
      ? async () => {
          try {
            await send(cfg, requestUrl(cfg.url, logout.path, false), { method: logout.method, headers: { Accept: "application/json", ...fresh.headers } });
          } catch (e) {
            log.debug("lite integration sign-out failed", { host: hostOf(cfg.url), reason: errorReason(e) });
          }
        }
      : undefined;
  return {
    id: ++NEXT_ID.n,
    headers: fresh.headers,
    csrf: carry?.csrf,
    alternates: carry?.alternates,
    older: carry?.older,
    at: Date.now(),
    maxAgeMs: (loginOf(def)?.maxAgeMinutes ?? 30) * 60_000,
    signedIn: fresh.signedIn,
    end,
  };
}

function authHeaders(def: LiteDefinition, cfg: LiteConfig): Record<string, string> {
  switch (def.auth.type) {
    case "header":
      return cfg.apiKey ? { [def.auth.name]: `${def.auth.prefix ?? ""}${cfg.apiKey}` } : {};
    case "bearer":
      return cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : {};
    case "basic":
      return cfg.username.trim()
        ? { Authorization: "Basic " + Buffer.from(`${cfg.username}:${cfg.password}`).toString("base64") }
        : {};
    default:
      return {};
  }
}

function withQueryKey(def: LiteDefinition, cfg: LiteConfig, url: string): string {
  if (def.auth.type !== "query" || !cfg.apiKey) return url;
  const u = new URL(url);
  u.searchParams.set(def.auth.name, cfg.apiKey);
  return u.href;
}

// Where a session lives: the shared store for the Monitor's polls, or a
// probe's own, which is ended when the probe is done.
type Holder = {
  current(): Session | undefined;
  // A session in place of `stale` (none, too old, or refused): one stored
  // since, else a fresh sign-in.
  renew(stale: Session | undefined): Promise<Session>;
  // A request's change to the session it was made with.
  amend(base: Session, change: SessionChange): Session;
};

const fresh = (s: Session | undefined): s is Session => s !== undefined && Date.now() - s.at < s.maxAgeMs;

function sharedHolder(type: LiteServiceId, def: LiteDefinition, cfg: LiteConfig): Holder {
  const key = sessionKey(type, cfg);
  return {
    current() {
      const s = SESSIONS.get(key);
      return fresh(s) ? s : undefined;
    },
    renew(stale) {
      // Another request renewed it already: use that one.
      const stored = SESSIONS.get(key);
      if (fresh(stored) && stored.id !== stale?.id) return Promise.resolve(stored);
      const pending = SIGNING_IN.get(key);
      if (pending) return pending;
      // On failure the stored session stays where it is, so the renewal
      // that does replace it ends it.
      const run = signIn(def, cfg)
        .then((signed) => {
          const session = newSession(def, cfg, signed, SESSIONS.get(key));
          remember(key, session);
          return session;
        })
        .finally(() => SIGNING_IN.delete(key));
      SIGNING_IN.set(key, run);
      return run;
    },
    amend: (base, change) => amend(key, base, change),
  };
}

function probeHolder(def: LiteDefinition, cfg: LiteConfig): Holder & { session?: Session } {
  const h: Holder & { session?: Session } = {
    current: () => h.session,
    async renew() {
      const session = newSession(def, cfg, await signIn(def, cfg), h.session);
      if (h.session) retire(h.session);
      h.session = session;
      return session;
    },
    amend(base, change) {
      const merge = (s: Session): Session => ({ ...s, ...change, alternates: { ...s.alternates, ...change.alternates } });
      if (h.session?.id !== base.id) return merge(base);
      h.session = merge(h.session);
      return h.session;
    },
  };
  return h;
}

const refusedStatus = (status: number) => status === 401 || status === 403;

// Whether a 2xx reply says the session is over (Deluge's error code 1).
function saysExpired(def: LiteDefinition, text: string): boolean {
  return saysSo(loginOf(def)?.expired, text);
}

// Whether a 2xx reply says the credentials were refused (the definition's
// `refused`), for a service that doesn't answer 401.
const saysRefused = (def: LiteDefinition, text: string) => saysSo(def.refused, text);

function saysSo(rule: { path: string; test: string } | undefined, text: string): boolean {
  if (!rule) return false;
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return false;
  }
  const test = parseTest(rule.test);
  return !("error" in test) && passes(test, readMeasure({ from: "r", path: rule.path }, { r: data }));
}

// Whether a CSRF challenge's version header says the service is older than
// `newerFrom`: no header (a version from before it was sent) is older.
export function isOlder(newerFrom: { major: number }, header: string | null): boolean {
  const major = Number(/^\s*(\d+)/.exec(header ?? "")?.[1]);
  return !Number.isFinite(major) || major < newerFrom.major;
}

// One request of the definition's, signing in (again) when it's refused or
// told its session is over, answering a CSRF challenge, and trying older
// paths on a 404, each at most once.
async function fetchRequest(def: LiteDefinition, cfg: LiteConfig, name: string, holder: Holder): Promise<unknown> {
  const req = def.requests[name];
  let session = holder.current();
  let resignTried = false;
  if (!session) {
    session = await holder.renew(undefined);
    resignTried = true;
  }
  const paths = [req.path, ...(req.alternates ?? [])];
  let pathAt = Math.max(0, paths.indexOf(session.alternates?.[name] ?? req.path));
  let csrfTried = false;
  for (;;) {
    const saved = req.format === "prometheus" ? withoutOwnPath(cfg.url, paths[pathAt]) : cfg.url;
    const url = withQueryKey(def, cfg, requestUrl(saved, paths[pathAt], req.fromOrigin, def));
    const accept = req.format === "prometheus" ? "text/plain;version=0.0.4;q=0.9, */*;q=0.1" : "application/json";
    const headers: Record<string, string> = { Accept: accept, ...authHeaders(def, cfg), ...session.headers };
    if (def.csrfHeader && session.csrf) headers[def.csrfHeader] = session.csrf;
    const sent = session.older && req.olderBody !== undefined ? req.olderBody : req.body;
    const form = def.auth.type === "form" ? asForm(fillBody(def.auth.fields, cfg)) : undefined;
    const body = form ?? (req.method === "POST" ? JSON.stringify(sent ?? {}) : undefined);
    if (body !== undefined) headers["Content-Type"] = form === undefined ? "application/json" : FORM;
    const reply = await send(cfg, url, { method: req.method, headers, body });
    if (reply.status === 409 && def.csrfHeader && !csrfTried) {
      const token = reply.header(def.csrfHeader);
      if (token) {
        csrfTried = true;
        session = holder.amend(session, { csrf: token, ...(def.newerFrom ? { older: isOlder(def.newerFrom, reply.header(def.newerFrom.header)) } : {}) });
        continue;
      }
    }
    const expired = refusedStatus(reply.status) || (reply.ok && saysExpired(def, reply.text));
    if (expired && def.auth.type === "session" && !resignTried) {
      resignTried = true;
      session = await holder.renew(session);
      continue;
    }
    if (refusedStatus(reply.status) || expired || (reply.ok && saysRefused(def, reply.text))) {
      throw new ServiceError(def.credentials === "none" ? `HTTP ${reply.status}` : signInRefused(def, cfg));
    }
    // An older version's API, where the definition knows one.
    if (reply.status === 404 && pathAt < paths.length - 1) {
      pathAt++;
      continue;
    }
    // Metrics are off by default (Traefik, Caddy), and a 404 alone doesn't
    // say so.
    if (reply.status === 404 && req.format === "prometheus") {
      throw new ServiceError(`No metrics at ${paths[pathAt]} (HTTP 404): are they turned on, at this address?`);
    }
    if (!reply.ok) throw new ServiceError(`HTTP ${reply.status}`);
    if (paths[pathAt] !== (session.alternates?.[name] ?? req.path)) {
      session = holder.amend(session, { alternates: { [name]: paths[pathAt] } });
    }
    return req.format === "prometheus" ? parsePrometheus(reply.text) : parseJson<unknown>(reply.text);
  }
}

// What Test connection reads to tell the service is there: a path in its
// JSON, or a metric it reports.
function probeMeasure(def: LiteDefinition, from: string): Measure {
  const { expect } = def.probe;
  return typeof expect === "string" && !expect.trimStart().startsWith("$") ? { from, metric: expect, reduce: "first" } : { from, path: expect };
}

// Whether an answer is the service's: what it expects is there, or it's an
// empty list where that's one too.
const isEmptyList = (def: LiteDefinition, data: unknown): boolean => def.probe.emptyList === true && Array.isArray(data) && data.length === 0;
const isIts = (def: LiteDefinition, data: unknown): boolean => readMeasure(probeMeasure(def, "p"), { p: data }) !== undefined || isEmptyList(def, data);

function firstSeries(metric: string, data: unknown) {
  const selector = parseSelector(metric);
  return "error" in selector ? undefined : selectSeries(data, selector)?.[0];
}

// The version Test connection and its page name, without a tag's "v" or the
// commit it was built from ("0.66.0 (759695ae)"), as the others read
// ("autobrr 1.93.0"); null when it doesn't say.
function versionOf(def: LiteDefinition, data: unknown): string | null {
  const version = probeVersion(def, data);
  return typeof version === "string" ? version.trim().replace(/^v(?=\d)/, "").replace(/ \([0-9a-f]{7,40}\)$/, "").slice(0, 32) || null : null;
}

// Where it says so: at a path, or in a label of a metric.
function probeVersion(def: LiteDefinition, data: unknown): unknown {
  const { version } = def.probe;
  if (version === undefined) return undefined;
  if (typeof version === "string") return readMeasure({ from: "p", path: version }, { p: data });
  const first = firstSeries(version.metric, data);
  return first && Object.hasOwn(first.labels, version.label) ? first.labels[version.label] : undefined;
}

// The machine it's about (#1160): " on nas". One in a container of its own
// network gives the container's id, which names no machine.
function probeHost(def: LiteDefinition, data: unknown): string {
  const { host } = def.probe;
  if (host === undefined) return "";
  let said: unknown;
  if (typeof host === "string") said = readMeasure({ from: "p", path: host }, { p: data });
  else {
    const labels = firstSeries(host.metric, data)?.labels;
    said = labels && Object.hasOwn(labels, host.label) ? labels[host.label] : undefined;
  }
  const name = typeof said === "string" ? said.trim() : "";
  return name === "" || /^[0-9a-f]{12}$/.test(name) ? "" : ` on ${name.slice(0, 64)}`;
}

// What Test connection says of an address whose answer isn't the
// service's: "Is the URL a SABnzbd?".
const notThis = (def: LiteDefinition) => notTheService(def.label).message;

// And what answered instead, where metrics can say (#1159): another
// lighter integration's, someone else's, or none at all.
function foundInstead(type: LiteServiceId, def: LiteDefinition, data: unknown): string {
  if (def.requests[def.probe.from]?.format !== "prometheus" || !data || typeof data !== "object") return "";
  if (Object.keys(data).length === 0) return " Nothing there reads as metrics.";
  const other = (Object.keys(LITE_CATALOG) as LiteServiceId[]).find((t) => {
    const d = LITE_CATALOG[t];
    return t !== type && d.requests[d.probe.from]?.format === "prometheus" && readMeasure(probeMeasure(d, "p"), { p: data }) !== undefined;
  });
  return other ? ` It reports ${aOrAn(LITE_CATALOG[other].label)}'s metrics.` : ` It reports metrics, but not ${aOrAn(def.label)}'s.`;
}

// The requests the fields and rules read, and the one Test connection
// reads, all at once. A required one that fails fails the tile; an optional
// one leaves its fields empty. The probe's answer is checked on every
// reading as Test connection checks it: JSON from something else at the
// address (another app, a proxy's error) read as connected, its fields
// empty or made up (#1131's try-out).
async function readAll(type: LiteServiceId, def: LiteDefinition, cfg: LiteConfig): Promise<Record<string, unknown>> {
  const measures = [...def.fields, ...def.health, ...(def.playing ? [def.playing as Measure] : [])];
  const used = new Set([def.probe.from, ...measures.map((m) => m.from), ...measures.flatMap((m) => (m.per?.from ? [m.per.from] : []))]);
  for (const [name, r] of Object.entries(def.requests)) if (r.named && used.has(name)) used.add(r.named.from);
  if (def.probe.versionFrom) used.add(def.probe.versionFrom);
  const names = Object.keys(def.requests).filter((n) => used.has(n));
  const holder = sharedHolder(type, def, cfg);
  // A session is opened before the requests fan out, so they share it.
  if (!holder.current()) await holder.renew(undefined);
  const outs = new Map<string, unknown>();
  const results = await Promise.all(
    names.map(async (name) => {
      try {
        return [name, await fetchRequest(def, cfg, name, holder)] as const;
      } catch (e) {
        if (def.requests[name].out !== undefined && saysOut(e)) {
          outs.set(name, e);
          return [name, undefined] as const;
        }
        if (!def.requests[name].optional) throw e;
        log.debug("lite integration optional read failed", { type, request: name, host: hostOf(cfg.url), reason: errorReason(e) });
        return [name, undefined] as const;
      }
    })
  );
  const replies = Object.fromEntries(results);
  // The service itself is out, unless it says its version meanwhile.
  for (const [name, e] of outs) {
    if (!isThere(def, replies)) throw e;
    replies[outOf(name)] = 1;
  }
  if (!outs.has(def.probe.from) && !isIts(def, replies[def.probe.from])) throw new ServiceError(notThis(def));
  return replies;
}

// Whether a request failed as it does with what's behind the service out (its
// `out`): an error of the server's own, or no answer in time. Not a refusal,
// nor a page that isn't there, which are the service's.
const saysOut = (e: unknown): boolean => e instanceof ServiceError && (e.message === TIMED_OUT || /^HTTP 5\d\d$/.test(e.message));
const isThere = (def: LiteDefinition, replies: Record<string, unknown>): boolean => def.probe.versionFrom !== undefined && versionOf(def, replies[def.probe.versionFrom]) !== null;

// What the service answered to each request, its page's included, before the
// fields read it: what scripts/real-service.mjs records from a real one.
export async function readLiteReplies(type: LiteServiceId, cfg: LiteConfig): Promise<Record<string, unknown>> {
  const def = LITE_CATALOG[type];
  const replies = await readAll(type, def, cfg);
  for (const { which } of [...def.health, ...def.noted]) if (which) replies[which.from] ??= await fetchRequest(def, cfg, which.from, sharedHolder(type, def, cfg));
  return replies;
}

export async function getLiteSnapshot(type: LiteServiceId, cfg: LiteConfig): Promise<LiteSnapshot> {
  const def = LITE_CATALOG[type];
  // Its counters' rates, apart from every other integration's, and afresh
  // when its address changes.
  // Each reading is timed when its replies are in, not when it set out.
  const scope = `${type}\0${cfg.id ?? ""}\0${cfg.url.trim()}`;
  const replies = await readAll(type, def, cfg);
  const book = liteRateBook(scope);
  const snapshot = { ...mapLiteSnapshot(def, replies, book), page: mapLitePage(def, replies) };
  if (!book.short || rateWarmupMs <= 0) return snapshot;
  await new Promise((r) => setTimeout(r, rateWarmupMs));
  try {
    const again = await readAll(type, def, cfg);
    return { ...mapLiteSnapshot(def, again, liteRateBook(scope)), page: mapLitePage(def, again) };
  } catch (e) {
    // The first reading stands: it was good, only without its rates.
    log.debug("lite integration second reading failed", { type, host: hostOf(cfg.url), reason: errorReason(e) });
    return snapshot;
  }
}

// Test connection: a sign-in of its own, as the form's values may not be
// the saved ones, ended when it's done so it takes none of the service's
// sessions for long.
export async function probeLite(type: LiteServiceId, cfg: LiteConfig): Promise<ProbeResult> {
  const def = LITE_CATALOG[type];
  const holder = probeHolder(def, cfg);
  let caution: string | undefined;
  try {
    const result = await runProbe(type, async () => {
      const { out } = def.requests[def.probe.from];
      const data = await fetchRequest(def, cfg, def.probe.from, holder).catch(async (e: unknown) => {
        const from = def.probe.versionFrom;
        if (out === undefined || from === undefined || !saysOut(e)) throw e;
        const info = await fetchRequest(def, cfg, from, holder).catch(() => undefined);
        throw isThere(def, { [from]: info }) ? new ServiceError(out) : e;
      });
      if (!isIts(def, data)) {
        throw new ServiceError(notThis(def) + foundInstead(type, def, data));
      }
      if (def.probe.signedIn) await fetchRequest(def, cfg, def.probe.signedIn, holder);
      const { versionFrom } = def.probe;
      const version = versionOf(def, versionFrom ? await fetchRequest(def, cfg, versionFrom, holder).catch(() => undefined) : data);
      const named = version ? `${def.label} ${version}` : def.label;
      const sign = def.probe.caution;
      if (sign?.metric.some((m) => firstSeries(m, data)) && !firstSeries(sign.unless, data)) caution = sign.says;
      return named + probeHost(def, data);
    });
    return result.ok && caution ? { ...result, warning: caution } : result;
  } finally {
    // Its own session, which nothing else uses: ended at once.
    await holder.session?.end?.();
  }
}
