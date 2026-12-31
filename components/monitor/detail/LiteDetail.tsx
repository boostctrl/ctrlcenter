"use client";

import Link from "next/link";
import { useState } from "react";
import { INTEGRATIONS_PATH } from "@/lib/admin-nav";
import type { History, HistoryRange } from "@/lib/monitor-history";
import { LITE_CATALOG, type LiteServiceId } from "@/lib/services/catalog";
import { fieldKey, lowerFirst, sayWell, type LiteDefinition } from "@/lib/services/catalog/schema";
import type { LiteFound, LiteNamed } from "@/lib/services/lite";
import type { LiteSnapshot } from "@/lib/services/registry";
import { METHOD_LABELS } from "@/lib/stream-method";
import { formatLiteValue, grouped } from "@/lib/services/lite-format";
import { useMonitorIntegration, useMonitorLabel } from "../actions";
import { hasMoved, overADay, saysFigure } from "../glances";
import { EmptyRow, GlyphBubble, List, MoreButton, Notices, Pill, Row, Section, Stat, StatGrid, UsageBar, type ChartColor, type Tone } from "../kit";
import { ChartGrid, HistoryPanel, type HistoryChart } from "../kit/timeline";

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
  const playing = data.playing ? <Playing titles={data.playing} streams={data.fields[0].number ?? 0} /> : null;
  const listed = data.page?.listed && def.listed ? <Listed title={def.listed.title} {...data.page.listed} /> : null;
  const charts = overTime && def.fields.some((f) => f.format !== "since") ? <Charts def={def} data={data} /> : null;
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
function Playing({ titles, streams }: { titles: NonNullable<LiteSnapshot["playing"]>; streams: number }) {
  const more = streams - titles.length;
  return (
    <Section title="Playing now" count={Math.max(streams, titles.length)} flush>
      {titles.length === 0 ? (
        <EmptyRow>Nothing is playing.</EmptyRow>
      ) : (
        <List>
          {titles.map((t, i) => (
            <Row key={i} leading={<GlyphBubble name={t.paused ? "pause" : "play"} tone={t.paused ? "muted" : "up"} />} primary={t.title} title={t.title} secondary={t.paused ? "Paused" : "Playing"} trailing={t.method && <Pill tone="info">{METHOD_LABELS[t.method]}</Pill>} />
          ))}
        </List>
      )}
      {titles.length > 0 && more > 0 && <EmptyRow>And {more} more.</EmptyRow>}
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
function chartsOf(def: LiteDefinition, data: LiteSnapshot): { chart: HistoryChart; fields: Field[] }[] {
  const groups: Field[][] = [];
  for (const f of def.fields) {
    if (f.format === "since") continue;
    const beside = groups.find(([g]) => (f.of ? g.label === f.of || g.of === f.of : SPEEDS.includes(f.format) && g.format === f.format));
    if (beside) beside.push(f);
    else groups.push([f]);
  }
  const read = (f: Field) => data.fields.find((r) => r.label === f.label);
  return groups.map((fields) => ({
    fields,
    chart: {
      title: fields.length > 1 && SPEEDS.includes(fields[0].format) ? "Speed" : overADay({ label: fields[0].label, value: read(fields[0])?.value ?? null }),
      metrics: fields.map((f, i) => ({ key: fieldKey(f.label), label: f.label, color: (i + 1) as ChartColor, now: read(f)?.number ?? undefined })),
      format: says(fields[0]),
      steps: ["bytes", "rate"].includes(fields[0].format) ? "binary" : fields[0].format === "duration" ? "time" : undefined,
    },
  }));
}

// The day's charts (#844). A figure that hardly moved is a line of text and
// not a chart: most of what these services count (films, folders, checks)
// stays put for days, and five flat lines said nothing five times.
function Charts({ def, data }: { def: LiteDefinition; data: LiteSnapshot }) {
  const all = chartsOf(def, data);
  return (
    <HistoryPanel opens="day">
      {(history, range) => {
        if (!history) return <ChartGrid charts={all.slice(0, 1).map((c) => c.chart)} history={null} />;
        const values = (f: Field) => (history.series[fieldKey(f.label)] ?? []).filter((v): v is number => v !== null);
        const recorded = all.filter((c) => c.fields.some((f) => values(f).length > 1));
        // None yet: one chart says they're being collected.
        if (recorded.length === 0) return <ChartGrid charts={all.slice(0, 1).map((c) => c.chart)} history={history} />;
        const moving = recorded.filter((c) => c.fields.some((f) => hasMoved(values(f))));
        const still = recorded.filter((c) => !moving.includes(c)).flatMap((c) => c.fields.filter((f) => values(f).length > 1));
        return (
          <div className="flex flex-col gap-6">
            {moving.length > 0 && <ChartGrid charts={moving.map((c) => c.chart)} history={history} titled />}
            <Still fields={still} history={history} range={range} alone={moving.length === 0} />
          </div>
        );
      }}
    </HistoryPanel>
  );
}

// The figures that hardly moved, each with what little it changed by: those
// that didn't at all are above, as they are.
function Still({ fields, history, range, alone }: { fields: Field[]; history: History; range: HistoryRange; alone: boolean }) {
  const over = range === "hour" ? "the last hour" : "the last 24 hours";
  const changed = fields.flatMap((f) => {
    const by = change(f, (history.series[fieldKey(f.label)] ?? []).filter((v): v is number => v !== null));
    return by === null ? [] : [{ label: f.label, by }];
  });
  if (changed.length === 0) return alone ? <p className="text-sm text-ink-60">Nothing moved in {over}.</p> : null;
  return (
    <div className={alone ? "" : "border-t border-fg/[0.07] pt-4"}>
      <h3 className="text-sm font-medium text-ink-70">{alone ? `Nothing moved much in ${over}` : `Hardly moved in ${over}`}</h3>
      <dl className="mt-2 flex flex-col gap-x-8 gap-y-1.5 text-sm sm:flex-row sm:flex-wrap">
        {changed.map(({ label, by }) => (
          <div key={label} className="flex min-w-0 items-baseline justify-between gap-3">
            <dt className="min-w-0 text-ink-60 [overflow-wrap:anywhere]">{label}</dt>
            <dd className="shrink-0 tabular-nums text-ink-85">{by}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

// "48k, up 49" for a count or a size; "87–88%" for anything else that moved.
// Null for one that says the same as it did.
function change(f: Field, values: number[]): string | null {
  const say = says(f);
  const [first, last] = [values[0], values[values.length - 1]];
  if (["number", "compact", "bytes"].includes(f.format)) {
    const by = say(Math.abs(last - first));
    return last === first || by === say(0) ? null : `${say(last)}, ${last > first ? "up" : "down"} ${by}`;
  }
  const [low, high] = [say(Math.min(...values)), say(Math.max(...values))];
  return low === high ? null : `${low} to ${high}`;
}
