"use client";

import Link from "next/link";
import { useState } from "react";
import { INTEGRATIONS_PATH } from "@/lib/admin-nav";
import { LITE_CATALOG, type LiteServiceId } from "@/lib/services/catalog";
import { fieldKey, lowerFirst, sayWell, type LiteDefinition } from "@/lib/services/catalog/schema";
import type { LiteFound, LiteNamed } from "@/lib/services/lite";
import type { LiteSnapshot } from "@/lib/services/registry";
import { formatLiteValue, grouped } from "@/lib/services/lite-format";
import { useMonitorIntegration, useMonitorLabel } from "../actions";
import { overADay, saysFigure } from "../glances";
import { EmptyRow, List, MoreButton, Notices, Pill, Row, Section, Stat, StatGrid, UsageBar, type ChartColor, type Tone } from "../kit";
import { MovingCharts, fromTo, type HistoryChart } from "../kit/timeline";
import { converterSaid, STREAMS_SHOWN, TitleRow } from "./StreamRow";

// A lighter integration's page (#1442), the same for all of them and made from
// the service's definition (lib/services/catalog/): every figure it reads,
// what a media server is playing, each health rule's state in words with all
// it found, everything it watches, and the day's charts, where there's a line
// to draw (`overTime`). What it shows is the card's own reading, with nothing
// more asked of the service.

type Field = LiteDefinition["fields"][number];
type Rule = LiteDefinition["health"][number];
type Read = LiteSnapshot["fields"][number];

export default function LiteDetail({ service, data, alerts = false, overTime = true, stale = false }: { service: LiteServiceId; data: LiteSnapshot; alerts?: boolean; overTime?: boolean; stale?: boolean }) {
  const def = LITE_CATALOG[service];
  const stats = data.fields.map((read, i) => <Figure key={read.label} field={def.fields[i]} read={read} data={data} def={def} />);
  const health = def.health.length > 0 ? <Health def={def} data={data} alerts={alerts} stale={stale} /> : null;
  const playing = data.playing ? <Playing titles={data.playing} streams={data.fields[0].number ?? 0} unknown={data.bandwidth !== undefined} /> : null;
  const listed = data.page?.listed && def.listed ? <Listed title={def.listed.title} {...data.page.listed} /> : null;
  const charts = overTime && def.fields.some((f) => f.format !== "since") ? <MovingCharts charts={() => chartsOf(def, data)} /> : null;
  // What's wrong is what the page was opened for: where it's one column, it
  // comes before the figures, which filled a phone's first screen.
  const first = data.trouble.length > 0 ? "max-lg:order-first" : "";
  // One or two figures have a row to themselves only on a phone: across a
  // wide page they sat alone over an empty stretch of it.
  if (stats.length < 3 && (health || playing || charts))
    return (
      <div className="flex flex-col gap-6">
        <div className="grid items-start gap-6 lg:grid-cols-3">
          <div className={`grid gap-3 lg:grid-cols-1 ${stats.length > 1 ? "grid-cols-2" : ""}`}>{stats}</div>
          <div className={`flex min-w-0 flex-col gap-6 lg:col-span-2 ${first}`}>
            {playing}
            {health ?? charts}
            {listed}
          </div>
        </div>
        {health && charts}
      </div>
    );
  return (
    <div className="flex flex-col gap-6">
      <StatGrid across={stats.length}>{stats}</StatGrid>
      {playing}
      {health && <div className={first}>{health}</div>}
      {listed}
      {charts}
    </div>
  );
}

// Whether a figure and a rule read the same thing: Glances' fullest disk, and
// that one's nearly full.
const readsOf = ({ from, path, metric, reduce, where, per }: Field | Rule) => JSON.stringify([from, path, metric, reduce, where, per]);

function Figure({ field, read, data, def }: { field: Field; read: Read; data: LiteSnapshot; def: LiteDefinition }) {
  const { value, number, note, label } = read;
  // "just now" is one thing, where "3h ago" is a figure and what it's in.
  const [shown, ...unit] = value === "just now" ? ["Just now"] : (value ?? "—").split(" ");
  // Red or amber where it's what a rule found, or a share that's low.
  const about = data.trouble.filter((t) => (value !== null && saysFigure(t.text, value, label)) || (def.health[t.rule] && readsOf(def.health[t.rule]) === readsOf(field)));
  const lowTone = data.trouble.some((t) => !t.warn) ? "down" : "warn";
  const tone: Tone | undefined = about.length === 0 ? (read.low ? lowTone : undefined) : about.every((t) => t.warn) ? "warn" : "down";
  // Whose it is, of several, and how that one is: "Emptiest: rack, charging".
  const { whose, state } = read;
  const of = whose ? [whose.name ? `${whose.most}: ${whose.name}` : `${whose.most} of several`, ...(state ? [lowerFirst(state)] : [])].join(", ") : state;
  const whole = read.of ? data.fields.find((f) => f.label === read.of) : undefined;
  // A card shortens a large count to fit; here there's room for all of it.
  const exact = field.format === "compact" && number !== null && Math.abs(number) >= 10_000 ? grouped.format(number) : undefined;
  const share = number === null ? null : field.format === "percent" ? number / 100 : field.format === "ratio" ? number : null;
  return (
    <Stat
      label={label}
      value={shown}
      unit={unit.length > 0 ? unit.join(" ") : undefined}
      tone={tone}
      hint={of ?? note ?? (value === null ? "Not reported this time" : whole?.value ? `of ${whole.value} ${lowerFirst((whole.number === 1 && whole.one) || whole.label)}` : exact)}
      visual={share !== null ? <UsageBar ratio={share} tone={tone} /> : undefined}
    />
  );
}

// What it's playing, by title: who for isn't read (#1177).
function Playing({ titles, streams, unknown }: { titles: NonNullable<LiteSnapshot["playing"]>; streams: number; unknown: boolean }) {
  const [all, setAll] = useState(false);
  const count = Math.max(streams, titles.length);
  const long = titles.length > STREAMS_SHOWN;
  return (
    <Section title="Playing now" count={count} description={converterSaid(titles.map((t) => t.details))} flush>
      {titles.length === 0 ? (
        <EmptyRow>Nothing is playing.</EmptyRow>
      ) : (
        <List>
          {(all ? titles : titles.slice(0, STREAMS_SHOWN)).map((t, i) => (
            <TitleRow key={i} t={t} unknown={unknown} />
          ))}
        </List>
      )}
      {long && <MoreButton expanded={all} total={titles.length} of={count} onToggle={() => setAll((v) => !v)} />}
      {titles.length > 0 && count > titles.length && (all || !long) && <EmptyRow>And {count - titles.length} more.</EmptyRow>}
    </Section>
  );
}

// Each health rule in words, what's wrong first: tripped, with everything it
// found; what's news and no problem, or routine; not read this time; or fine.
// Two rules on one thing (Pi-hole's blocking) say it's fine once, and only
// while neither has tripped. While it doesn't answer (`stale`), what was fine
// is so as of the last reading, and no alert comes of one.
function Health({ def, data, alerts, stale }: { def: LiteDefinition; data: LiteSnapshot; alerts: boolean; stale: boolean }) {
  const id = useMonitorIntegration();
  const label = useMonitorLabel();
  const unread = new Set(data.unread ?? []);
  const wrong = [...data.trouble].sort((a, b) => Number(!!a.warn) - Number(!!b.warn));
  const news = data.news ?? [];
  const taken = new Set([...wrong, ...news].map((t) => def.health[t.rule]).flatMap((r) => (r ? [sayWell(r)] : [])));
  const others = def.health.flatMap((rule, i) => {
    const well = sayWell(rule);
    if (taken.has(well)) return [];
    taken.add(well);
    return [{ well, read: !unread.has(i) }];
  });
  const { found = {}, noted = [] } = data.page ?? {};
  // All it's about, where the card names three. Where that takes a request of
  // its own (`which`), it may not have answered.
  const about = (named: LiteNamed | undefined, asks: boolean, otherwise?: string) =>
    named && named.names.length + named.more > 0 ? <Which named={named} /> : asks ? `${label} didn’t say which this time.` : otherwise;
  const which = (t: LiteFound) => about(found[t.rule], def.health[t.rule]?.which !== undefined, t.names);
  const items = [
    ...wrong.map((t) => ({ tone: t.warn ? ("warn" as const) : ("down" as const), label: t.warn ? "Worth a look" : "Needs fixing", message: t.text, detail: which(t) })),
    ...news.map((t) => ({ tone: "info" as const, label: "Good to know", message: t.text, detail: which(t) })),
    ...noted.map((n) => ({ tone: "info" as const, label: "Good to know", message: n.text, detail: about(n, def.noted[n.rule]?.which !== undefined) })),
    ...others.filter((o) => !o.read).map((o) => ({ tone: "muted" as const, label: "Not read", message: `Couldn’t check that ${lowerFirst(o.well)}`, detail: `${label} didn’t answer that part this time, so a problem there goes unseen until it does.` })),
    ...others.filter((o) => o.read).map((o) => ({ tone: "up" as const, label: "OK", message: o.well })).map((o) => (stale ? { ...o, tone: "muted" as const, label: "Was OK" } : o)),
  ];
  return (
    <Section
      title="Health"
      description={
        <>
          {!alerts ? "No alert is sent about a problem here. " : stale ? `You’re sent an alert about a problem here once ${label} answers again. ` : "You’re sent an alert about a problem here. "}
          <Link href={`${INTEGRATIONS_PATH}?edit=${encodeURIComponent(id)}&section=alerts`} className="underline underline-offset-2 hover:text-fg">
            {alerts ? "Change its alerts" : "Turn its alerts on"}
          </Link>
        </>
      }
      flush
    >
      <Notices items={items} />
    </Section>
  );
}

// Which ones, one to a line: a dozen, and the rest at a press. Those without a
// name, or past what a reading keeps, are counted.
const LISTED = 12;
function Which({ named: { names, more } }: { named: LiteNamed }) {
  const [all, setAll] = useState(false);
  const folds = names.length > LISTED;
  return (
    <>
      {(all ? names : names.slice(0, LISTED)).map((name, i) => (
        <span key={i} className="mt-1 block">
          {name}
        </span>
      ))}
      {more > 0 && (all || !folds) && <span className="mt-1 block">{names.length > 0 ? `and ${grouped.format(more)} more` : `${grouped.format(more)} without a name`}</span>}
      {folds && <MoreButton inline expanded={all} total={names.length} of={names.length + more} onToggle={() => setAll((v) => !v)} />}
    </>
  );
}

// Everything it watches, and how each is: a dozen, and the rest at a press.
function Listed({ title, rows, more }: { title: string } & NonNullable<NonNullable<LiteSnapshot["page"]>["listed"]>) {
  const [all, setAll] = useState(false);
  return (
    <Section title={title} count={rows.length + more} flush>
      <div className="@container">
        <List columns>
          {(all ? rows : rows.slice(0, LISTED)).map((r, i) => (
            <Row key={i} primary={r.name} title={r.name} trailing={<Pill tone={r.tone}>{r.says}</Pill>} />
          ))}
        </List>
      </div>
      {rows.length > LISTED && <MoreButton expanded={all} total={rows.length} of={rows.length + more} onToggle={() => setAll((v) => !v)} />}
    </Section>
  );
}

// What a chart's values are in: a definition's formats, by the numbers as
// they're recorded (already scaled).
const says = (f: Field) => (v: number) => formatLiteValue(v, f.format, f.decimals) ?? "";
const SPEEDS = ["rate", "bits"];

// One chart to a figure, but for what belongs on one: the parts of a whole
// (streams, and those transcoding), and a speed down beside the one up. A
// moment has none: how long ago it was only climbs until it's now again.
function chartsOf(def: LiteDefinition, data: LiteSnapshot): HistoryChart[] {
  const groups: Field[][] = [];
  for (const f of def.fields) {
    if (f.format === "since") continue;
    const beside = groups.find(([g]) => (f.of ? g.label === f.of || g.of === f.of : SPEEDS.includes(f.format) && g.format === f.format));
    if (beside) beside.push(f);
    else groups.push([f]);
  }
  const read = (f: Field) => data.fields.find((r) => r.label === f.label);
  return groups.map((fields) => ({
    title: fields.length > 1 && SPEEDS.includes(fields[0].format) ? "Speed" : overADay({ label: fields[0].label, value: read(fields[0])?.value ?? null }),
    metrics: fields.map((f, i) => ({ key: fieldKey(f.label), label: f.label, color: (i + 1) as ChartColor, now: read(f)?.number ?? undefined, changed: change(f) })),
    format: says(fields[0]),
    steps: ["bytes", "rate"].includes(fields[0].format) ? "binary" : fields[0].format === "duration" ? "time" : undefined,
  }));
}

// "48k, up 49" for a count or a size; "between 87% and 88%" for anything else
// that moved.
// Null for one that says the same as it did.
function change(f: Field): (values: number[]) => string | null {
  const say = says(f);
  if (!["number", "compact", "bytes"].includes(f.format)) return fromTo(say);
  return (values) => {
    const [first, last] = [values[0], values[values.length - 1]];
    const by = say(Math.abs(last - first));
    return last === first || by === say(0) ? null : `${say(last)}, ${last > first ? "up" : "down"} ${by}`;
  };
}
