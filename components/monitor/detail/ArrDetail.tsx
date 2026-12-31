"use client";

import { useState } from "react";
import type { ArrDetail as ArrDetailData, ArrHealthItem, ArrQueueItem } from "@/lib/services/arr";
import { formatBytes } from "@/lib/format";
import { useNow } from "@/components/useNow";
import { useViewerZone } from "@/components/PrefsProvider";
import { dayKeyAt } from "@/lib/calendar";
import { weekdayBefore } from "@/lib/datetime";
import { arrWeek } from "../glances";
import {
  BarChart,
  DateBadge,
  DayStrip,
  Donut,
  EmptyRow,
  GlyphBubble,
  List,
  MoreButton,
  Notices,
  Pill,
  Poster,
  Row,
  Section,
  Stat,
  StatGrid,
  UsageBar,
  ago,
  clock,
  dayName,
  formatCount,
  useMounted,
  type ChartColor,
  type Tone,
} from "../kit";

// Sonarr's and Radarr's page (#510), on the page kit (#508): the headline
// numbers, what the service reports about its health, what's downloading
// now, what's coming up, what was grabbed and imported lately, what's
// wanted and missing, and the room on each disk (#523). Rows carry the
// poster and open the series or movie in the service (#522).

const HEALTH: Record<ArrHealthItem["type"], { tone: Tone; label: string; rank: number }> = {
  error: { tone: "down", label: "Error", rank: 0 },
  warning: { tone: "warn", label: "Warning", rank: 1 },
  notice: { tone: "info", label: "Notice", rank: 2 },
};

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
// How many rows of each list show before "Show all".
const RECENT_SHOWN = 8;
const UPCOMING_SHOWN = 6;
const QUEUE_SHOWN = 8;

// The library donut's parts, in order: what's there, what's missing, then
// the rest, quieter.
const LIBRARY_COLORS: ChartColor[] = [3, 2, 1, "muted"];

// A queue row's state, in the page's tones.
const QUEUE: Record<string, { tone: Tone; label: string }> = {
  downloading: { tone: "info", label: "Downloading" },
  paused: { tone: "muted", label: "Paused" },
  queued: { tone: "muted", label: "Queued" },
  delay: { tone: "muted", label: "Delayed" },
  completed: { tone: "up", label: "Importing" },
  warning: { tone: "warn", label: "Needs a look" },
  failed: { tone: "down", label: "Failed" },
};
// A stuck one says what the *arr says (#799): "Import pending", not "Needs
// a look".
const queueState = (q: ArrQueueItem) => {
  const s = QUEUE[q.status] ?? { tone: "muted" as Tone, label: q.status };
  return q.state ? { ...s, label: q.state } : s;
};
// "00:12:30" or "1.02:00:00" as the service gives it → "12m", "1d 2h".
function timeLeft(raw: string | null): string {
  const m = raw?.match(/^(?:(\d+)\.)?(\d+):(\d+):(\d+)/);
  if (!m) return "";
  const [d, h, min] = [Number(m[1] ?? 0), Number(m[2]), Number(m[3])];
  if (d > 0) return `${d}d ${h}h left`;
  if (h > 0) return `${h}h ${min}m left`;
  return `${Math.max(1, min)}m left`;
}

export default function ArrDetail({ kind, data }: { kind: "sonarr" | "radarr"; data: ArrDetailData }) {
  const mounted = useMounted();
  const [allRecent, setAllRecent] = useState(false);
  const [allUpcoming, setAllUpcoming] = useState(false);
  const [allQueue, setAllQueue] = useState(false);
  const clockNow = useNow(60_000);
  const now = mounted ? clockNow : null;
  // Days and times are the viewer's, named where that isn't the site's
  // zone (#752).
  const { timezone, zoneTag, timeFormat } = useViewerZone();

  // The total and its grabbed and imported over the same seven days (#702).
  const week = arrWeek(data, now, timezone);
  const { grabbed, imported } = week;
  const lastImport = data.recent.find((r) => r.event === "imported");
  // Sonarr's calendar carries air times. Radarr's release dates are days, each
  // kept as its UTC midnight: read in that zone, against the viewer's today
  // kept the same way, or west of London every film was a day early.
  const film = kind === "radarr";
  const dayZone = film ? "UTC" : timezone;
  const from = now !== null && film ? Date.parse(dayKeyAt(now, timezone)) : now;
  const unscheduled = data.unread?.includes("calendar");
  const next = data.upcoming.find((u) => u.at !== null && (from === null || u.at >= from)) ?? data.upcoming[0];

  const count = (type: ArrHealthItem["type"]) => data.health.filter((h) => h.type === type).length;
  const errors = count("error");
  const warnings = count("warning");
  const notices = count("notice");
  const health = [...data.health].sort((a, b) => HEALTH[a.type].rank - HEALTH[b.type].rank);
  // The last seven days, oldest first, each split into imports and grabs.
  // Empty until mounted: the days are the viewer's.
  const days = week.split.map((values, i) => {
    if (now === null) return { label: "", values: [0, 0] };
    return { label: i === 6 ? "Today" : weekdayBefore(now, 6 - i, timezone), values };
  });
  const stuckOnes = data.queue.filter((q) => q.status === "warning" || q.status === "failed");
  const stuck = stuckOnes.length;
  // Stuck, as its card and an alert say (#1475), and in the queue's own words
  // when they agree (#799): "1 stuck: import pending".
  const states = new Set(stuckOnes.map((q) => q.state ?? ""));
  const one = states.size === 1 ? [...states][0] : "";
  const stuckHint = `${stuck} stuck${one ? `: ${one.charAt(0).toLowerCase()}${one.slice(1)}` : ""}`;
  // The disk with the least room is the one to watch.
  const tightest = [...data.disks].sort((a, b) => a.free - b.free)[0];
  const fullness = tightest?.total ? 1 - tightest.free / tightest.total : null;

  // Beside its date.
  const when = (at: number | null) =>
    at === null || from === null ? "" : film ? dayName(at, from, dayZone, true) : `${dayName(at, from, dayZone, true)} · ${clock(at, timezone, zoneTag, timeFormat)}`;

  const queue = data.queue.length > 0 && (
    <Section
      title="Queue"
      count={data.queueTotal}
      actions={<OpenLink href={data.links.queue}>Open the queue</OpenLink>}
      flush
    >
      <List>
        {(allQueue ? data.queue : data.queue.slice(0, QUEUE_SHOWN)).map((q, i) => {
          const state = queueState(q);
          return (
            <Row
              key={`${q.title}-${q.subtitle}-${i}`}
              leading={<Poster src={q.poster} title={q.title} />}
              href={q.href}
              primary={q.title}
              title={q.title}
              secondary={[q.subtitle, q.size !== null ? formatBytes(q.size) : "", timeLeft(q.timeLeft)].filter(Boolean).join(" · ")}
              trailing={
                <>
                  <Pill tone={state.tone}>{state.label}</Pill>
                  {q.progress !== null && <span>{Math.floor(q.progress * 100)}%</span>}
                </>
              }
              below={
                q.progress !== null || q.message ? (
                  <>
                    {/* Why it's stuck, as the *arr says it (#799). */}
                    {q.message && <p className="mb-1.5 text-xs text-ink-60">{q.message}</p>}
                    {q.progress !== null && (
                      <UsageBar ratio={q.progress} tone={state.tone === "down" || state.tone === "warn" ? state.tone : undefined} className="h-1" />
                    )}
                  </>
                ) : undefined
              }
            />
          );
        })}
      </List>
      {data.queue.length > QUEUE_SHOWN && (
        <MoreButton expanded={allQueue} total={data.queue.length} of={data.queueTotal} onToggle={() => setAllQueue((v) => !v)} />
      )}
    </Section>
  );

  return (
    <div className="flex flex-col gap-6">
      <StatGrid six>
        <Stat
          label="Next up"
          value={next?.at != null && from !== null ? dayName(next.at, from, dayZone) : "—"}
          tone={unscheduled ? "warn" : undefined}
          hint={next ? [next.title, next.subtitle].filter(Boolean).join(" · ") : unscheduled ? "Couldn't be read" : "Nothing in the next two weeks"}
        />
        {data.unread?.includes("history") ? (
          <Stat label="This week" value="—" tone="warn" hint="Couldn't be read" />
        ) : (
          <Stat
            label="This week"
            value={now === null ? "—" : week.thisWeek}
            hint={now === null ? undefined : `${grabbed} grabbed · ${imported} imported`}
            visual={<DayStrip values={week.values} className="h-6 gap-1" />}
          />
        )}
        {data.unread?.includes("health") ? (
          // Not "Healthy": it isn't known (#1138).
          <Stat label="Health" value="—" tone="warn" hint="Couldn't be read" />
        ) : errors > 0 ? (
          <Stat label="Health" value={errors} unit={errors === 1 ? "error" : "errors"} tone="down" hint={warnings ? plural(warnings, "warning") : undefined} />
        ) : warnings > 0 ? (
          <Stat label="Health" value={warnings} unit={warnings === 1 ? "warning" : "warnings"} tone="warn" hint={notices ? plural(notices, "notice") : undefined} />
        ) : (
          <Stat label="Health" value="Healthy" tone="up" hint={notices ? plural(notices, "notice") : "No issues reported"} />
        )}
        {/* The whole queue, Queued and Import pending among it (#987). */}
        {data.unread?.includes("queue") ? (
          <Stat label="Queue" value="—" tone="warn" hint="Couldn't be read" />
        ) : (
          <Stat
            label="Queue"
            value={data.queueTotal}
            tone={stuck > 0 ? "warn" : undefined}
            hint={data.queueTotal === 0 ? "The queue is empty" : stuck > 0 ? stuckHint : "in the queue"}
          />
        )}
        {data.unread?.includes("missing") ? (
          <Stat label="Missing" value="—" tone="warn" hint="Couldn't be read" />
        ) : (
          <Stat
            label="Missing"
            value={data.missingTotal}
            hint={kind === "sonarr" ? "monitored episodes" : "monitored movies"}
          />
        )}
        {tightest ? (
          <Stat
            label="Free space"
            value={formatBytes(tightest.free)}
            hint={tightest.path}
            tone={fullness !== null && fullness >= 0.9 ? "down" : fullness !== null && fullness >= 0.8 ? "warn" : undefined}
            visual={fullness !== null ? <UsageBar ratio={fullness} tone={fullness >= 0.9 ? "down" : fullness >= 0.8 ? "warn" : undefined} /> : undefined}
          />
        ) : (
          <Stat
            label="Last import"
            value={lastImport?.at != null && now !== null ? ago(lastImport.at, now) : "—"}
            hint={lastImport ? [lastImport.title, lastImport.subtitle].filter(Boolean).join(" · ") : "None lately"}
          />
        )}
      </StatGrid>

      {/* What's stuck needs someone, and an alert about it leads here: on a
          phone it was three screens down (#1398). */}
      {stuck > 0 && queue}

      {health.length > 0 && (
        <Section title="Health" count={health.length} flush>
          <Notices items={health.map((h) => ({ tone: HEALTH[h.type].tone, label: HEALTH[h.type].label, message: h.message }))} />
        </Section>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Section title="This week" description="What was grabbed and imported each day.">
          {data.unread?.includes("history") ? (
            <EmptyRow>Its history couldn&apos;t be read.</EmptyRow>
          ) : (
            <BarChart
              label="Grabbed and imported over the last seven days"
              slots={days}
              series={[
                { label: "Imported", color: 3 },
                { label: "Grabbed", color: 1 },
              ]}
            />
          )}
        </Section>
        <Section
          title="Library"
          description={
            data.library
              ? `${data.library.count.toLocaleString("en-US")} ${kind === "sonarr" ? "series" : "movies"} · ${formatBytes(data.library.size)} on disk`
              : undefined
          }
        >
          {data.library ? (
            <Donut
              label={`The library's ${data.library.unit}`}
              center={formatCount(data.library.parts.reduce((sum, p) => sum + p.value, 0))}
              caption={data.library.unit}
              parts={data.library.parts.map((p, i) => ({ ...p, color: LIBRARY_COLORS[i] ?? "muted" }))}
            />
          ) : (
            <p className="py-6 text-center text-sm text-ink-50">The service didn&apos;t report its library.</p>
          )}
        </Section>
      </div>

      {stuck === 0 && queue}

      {/* Each card as tall as its own rows: stretched to its neighbour's,
          "Coming up" and "Disk space" ran on with a large empty space under
          their lists (#918). */}
      <div className="grid gap-6 lg:grid-cols-2 lg:items-start">
        <Section title="Coming up" count={unscheduled ? undefined : (data.coming ?? data.upcoming.length)} description={film ? "The next two weeks of the calendar, but for what's here already." : "The next two weeks of the calendar."} flush>
          {data.upcoming.length > 0 ? (
            <List>
              {(allUpcoming ? data.upcoming : data.upcoming.slice(0, UPCOMING_SHOWN)).map((u, i) => (
                <Row
                  key={`${u.title}-${u.subtitle}-${i}`}
                  leading={<DateBadge at={mounted ? u.at : null} zone={dayZone} />}
                  href={u.href}
                  primary={u.title}
                  title={u.title}
                  secondary={[u.subtitle, u.name].filter(Boolean).join(" · ")}
                  trailing={when(u.at)}
                />
              ))}
            </List>
          ) : (
            <EmptyRow>{unscheduled ? "Its calendar couldn't be read." : "Nothing scheduled in the next two weeks."}</EmptyRow>
          )}
          {data.upcoming.length > UPCOMING_SHOWN && (
            <MoreButton expanded={allUpcoming} total={data.upcoming.length} of={data.coming} onToggle={() => setAllUpcoming((v) => !v)} />
          )}
        </Section>

        <Section title="Recent activity" count={data.recent.length} flush>
          {data.recent.length > 0 ? (
            <List>
              {(allRecent ? data.recent : data.recent.slice(0, RECENT_SHOWN)).map((r, i) => (
                <Row
                  key={`${r.title}-${r.subtitle}-${i}`}
                  leading={
                    r.poster ? (
                      <Poster src={r.poster} title={r.title} />
                    ) : (
                      <GlyphBubble name={r.event === "imported" ? "check" : "download"} tone={r.event === "imported" ? "up" : "info"} />
                    )
                  }
                  href={r.href}
                  primary={r.title}
                  title={r.title}
                  secondary={r.subtitle}
                  trailing={
                    <>
                      <Pill tone={r.event === "imported" ? "up" : "info"}>{r.event === "imported" ? "Imported" : "Grabbed"}</Pill>
                      {r.at !== null && now !== null && <span>{ago(r.at, now)}</span>}
                    </>
                  }
                />
              ))}
            </List>
          ) : (
            <EmptyRow>{data.unread?.includes("history") ? "Its history couldn't be read." : "Nothing grabbed or imported lately."}</EmptyRow>
          )}
          {data.recent.length > RECENT_SHOWN && (
            <MoreButton expanded={allRecent} total={data.recent.length} onToggle={() => setAllRecent((v) => !v)} />
          )}
        </Section>
      </div>

      <div className="grid gap-6 lg:grid-cols-2 lg:items-start">
        <Section
          title="Missing"
          count={data.unread?.includes("missing") ? undefined : data.missingTotal}
          description={kind === "sonarr" ? "Monitored episodes that have aired and aren't in the library." : "Monitored movies that aren't in the library."}
          actions={<OpenLink href={data.links.missing}>See them all</OpenLink>}
          flush
        >
          {data.missing.length > 0 ? (
            <List>
              {data.missing.map((m, i) => (
                <Row
                  key={`${m.title}-${m.subtitle}-${i}`}
                  leading={<Poster src={m.poster} title={m.title} />}
                  href={m.href}
                  primary={m.title}
                  title={m.title}
                  secondary={m.subtitle}
                  trailing={m.at !== null && now !== null ? ago(m.at, now) : undefined}
                />
              ))}
            </List>
          ) : (
            <EmptyRow>{data.unread?.includes("missing") ? "What's missing couldn't be read." : "Nothing is missing."}</EmptyRow>
          )}
        </Section>

        <Section title="Disk space" count={data.disks.length} flush>
          {data.disks.length > 0 ? (
            <List>
              {data.disks.map((d) => {
                const used = d.total ? 1 - d.free / d.total : null;
                return (
                  <Row
                    key={d.path}
                    leading={<GlyphBubble name="server" tone={used !== null && used >= 0.9 ? "down" : "muted"} />}
                    primary={<span className="font-mono text-[13px]">{d.path}</span>}
                    title={d.path}
                    secondary={`${formatBytes(d.free)} free${d.total ? ` of ${formatBytes(d.total)}` : ""}`}
                    trailing={used !== null ? `${Math.round(used * 100)}% used` : undefined}
                    below={
                      used !== null ? (
                        <UsageBar ratio={used} tone={used >= 0.9 ? "down" : used >= 0.8 ? "warn" : undefined} className="h-1" />
                      ) : undefined
                    }
                  />
                );
              })}
            </List>
          ) : (
            <EmptyRow>The service didn&apos;t report its disks.</EmptyRow>
          )}
        </Section>
      </div>
    </div>
  );
}

// A section's link into the service, in a new tab.
function OpenLink({ href, children }: { href: string; children: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="text-xs font-medium text-ink-60 underline-offset-2 transition-colors hover:text-ink-90 hover:underline"
    >
      {children}
      <span className="sr-only"> in a new tab</span>
    </a>
  );
}
