"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import type { SeerrDetail as SeerrDetailData, SeerrRequest, SeerrRequestStatus } from "@/lib/services/seerr";
import { useNow } from "@/components/useNow";
import { Button } from "@/components/admin/ui";
import { useConfirm } from "@/components/admin/Confirm";
import { BUSY, useMonitorAction, useMonitorIntegration } from "../actions";
import {
  EmptyRow,
  GlyphBubble,
  List,
  Pill,
  Poster,
  Row,
  Section,
  SegmentBar,
  SegmentKey,
  Stat,
  StatGrid,
  actionsHref,
  ago,
  useMounted,
  type Tone,
} from "../kit";
import { HistoryCharts } from "../kit/timeline";
import { seerrRest, type SegmentTone } from "../glances";

const count = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1));

// Seerr's page (#511), on the page kit (#508): the request counts, what's
// waiting for approval (with Approve and Decline when actions are on), and the
// latest requests with where each stands. Its buttons say Decline, as
// Seerr, its rows ("Declined") and the Help do (#868).

const STATUS: Record<SeerrRequestStatus, { tone: Tone; label: string }> = {
  pending: { tone: "warn", label: "Pending" },
  approved: { tone: "info", label: "Approved" },
  processing: { tone: "info", label: "Processing" },
  available: { tone: "up", label: "Available" },
  declined: { tone: "muted", label: "Declined" },
  failed: { tone: "down", label: "Failed" },
};

// A series' seasons in a few words (#800): "Season 2", "Seasons 1–3",
// "Seasons 1, 3 and 5".
export function seasonsLabel(seasons: number[]): string {
  if (seasons.length === 1) return `Season ${seasons[0]}`;
  const runs: string[] = [];
  for (let i = 0; i < seasons.length; ) {
    let j = i;
    while (j + 1 < seasons.length && seasons[j + 1] === seasons[j] + 1) j++;
    runs.push(j - i >= 2 ? `${seasons[i]}–${seasons[j]}` : j > i ? `${seasons[i]}, ${seasons[j]}` : String(seasons[i]));
    i = j + 1;
  }
  const parts = runs.join(", ").split(", ");
  const words = parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : parts[0];
  return `Seasons ${words}`;
}

const kindOf = (r: SeerrRequest) => (r.type === "tv" ? "Series" : "Movie");

export default function SeerrDetail({
  data,
  actionsAllowed,
  onActed,
}: {
  data: SeerrDetailData;
  actionsAllowed: boolean;
  onActed: () => void;
}) {
  const mounted = useMounted();
  const clockNow = useNow(60_000);
  const now = mounted ? clockNow : null;
  const { busy, error, failed, run } = useMonitorAction(onActed);
  const confirm = useConfirm();

  const integration = useMonitorIntegration();
  // After an approval (#800) or a decline (#868): said in the list, where
  // a toast sat over the next card, and focus on the next waiting row's
  // Approve, or the list when none is left.
  const focusAfter = useRef<number | "list" | null>(null);
  const approveButtons = useRef(new Map<number, HTMLButtonElement>());
  const listHeading = useRef<HTMLDivElement>(null);
  const [done, setDone] = useState<{ said: string; n: number } | null>(null);
  useEffect(() => {
    const target = focusAfter.current;
    if (target === null) return;
    focusAfter.current = null;
    (target === "list" ? listHeading.current : (approveButtons.current.get(target) ?? listHeading.current))?.focus();
  }, [done, data.waiting]);
  const decide = async (r: SeerrRequest, action: "approve" | "decline") => {
    const at = data.waiting.findIndex((w) => w.id === r.id);
    const next = data.waiting[at + 1] ?? data.waiting[at - 1];
    if (await run(String(r.id), { service: "seerr", action, id: r.id }, `${action} ${r.title}`)) {
      focusAfter.current = next ? next.id : "list";
      setDone((d) => ({ said: `${action === "approve" ? "Approved" : "Declined"} ${r.title}`, n: (d?.n ?? 0) + 1 }));
    }
  };
  const decline = async (r: SeerrRequest) => {
    if (busy.has(String(r.id))) return;
    const ok = await confirm({
      title: "Decline request",
      message: `Decline “${r.title}”, requested by ${r.requester}?`,
      confirmLabel: "Decline",
      danger: true,
    });
    if (ok) await decide(r, "decline");
  };
  // Every request by where it is, for the bar and its key.
  const split: { value: number; tone: SegmentTone }[] = [
    { value: data.pending, tone: "pending" },
    { value: data.processing, tone: "processing" },
    { value: data.available, tone: "available" },
    { value: seerrRest(data), tone: "closed" },
  ];
  // The latest requests, less those already listed as waiting.
  const waitingIds = new Set(data.waiting.map((r) => r.id));
  const recent = data.requests.filter((r) => !waitingIds.has(r.id));
  const line = (r: SeerrRequest) =>
    [kindOf(r), r.seasons ? seasonsLabel(r.seasons) : null, r.is4k ? "4K" : null, r.requester, r.at !== null && now !== null ? ago(r.at, now) : null]
      .filter(Boolean)
      .join(" · ");

  return (
    <div className="flex flex-col gap-6">
      <StatGrid>
        <Stat
          label="Waiting for approval"
          value={data.pending}
          tone={data.pending > 0 ? "warn" : undefined}
          hint={
            data.pending === 0 ? (
              "Nothing to review"
            ) : actionsAllowed ? (
              "Approve or decline below"
            ) : (
              // How to approve them here, for the admin this page is for (#800).
              // Short, as a card's hint is one line.
              <Link href={actionsHref(integration)} className="underline underline-offset-2 hover:text-fg">
                Turn on actions to approve here
              </Link>
            )
          }
        />
        <Stat label="Processing" value={data.processing} hint="Approved, on their way" />
        <Stat label="Available" value={data.available} hint="Ready to watch" />
        <Stat
          label="All requests"
          value={data.totalRequests}
          // With its key, as the tile's (#1173).
          visual={
            <>
              <SegmentBar parts={split} />
              <SegmentKey parts={split} label="All requests" className="mt-2" />
            </>
          }
        />
      </StatGrid>

      <HistoryCharts
        charts={[
          {
            title: "Requests",
            metrics: [
              // The cards' figures, which the legend lagged (#868).
              { key: "pending", label: "Waiting", color: 4, now: data.pending },
              { key: "processing", label: "Processing", color: 1, now: data.processing },
            ],
            format: count,
          },
        ]}
      />

      <div ref={listHeading} tabIndex={-1} className="outline-none">
      <Section
        title="Waiting for approval"
        count={data.waiting.length}
        // Said in the row it was for (#869), or here once that row has gone.
        description={
          error && !data.waiting.some((r) => String(r.id) === failed) ? (
            <span role="alert" className="text-status-down">
              {error}
            </span>
          ) : undefined
        }
        flush
      >
        {/* What the last approval or decline did: always here, so a screen
            reader hears it change. */}
        <p role="status" className={done ? "border-b border-fg/[0.07] px-5 py-2.5 text-xs text-ink-70" : "sr-only"}>
          {done?.said}
        </p>
        {data.waiting.length > 0 ? (
          <List>
            {data.waiting.map((r) => (
              <Row
                key={r.id}
                leading={r.poster ? <Poster src={r.poster} title={r.title} /> : <GlyphBubble name={r.type === "tv" ? "tv" : "film"} tone="warn" />}
                href={r.href}
                primary={r.title}
                title={r.title}
                secondary={line(r)}
                below={
                  error && String(r.id) === failed ? (
                    <p role="alert" className="text-xs text-status-down">
                      {error}
                    </p>
                  ) : undefined
                }
                trailing={
                  actionsAllowed ? (
                    <span className="flex gap-2">
                      <Button
                        ref={(el) => {
                          if (el) approveButtons.current.set(r.id, el);
                          else approveButtons.current.delete(r.id);
                        }}
                        aria-label={`Approve ${r.title}`}
                        variant="ghost"
                        size="sm"
                        className={BUSY}
                        aria-disabled={busy.has(String(r.id)) || undefined}
                        onClick={() => decide(r, "approve")}
                      >
                        Approve
                      </Button>
                      <Button
                        aria-label={`Decline ${r.title}`}
                        variant="danger"
                        size="sm"
                        className={BUSY}
                        aria-disabled={busy.has(String(r.id)) || undefined}
                        onClick={() => decline(r)}
                      >
                        Decline
                      </Button>
                    </span>
                  ) : (
                    <Pill tone="warn">Pending</Pill>
                  )
                }
              />
            ))}
          </List>
        ) : (
          <EmptyRow>Nothing is waiting for approval.</EmptyRow>
        )}
      </Section>
      </div>

      <Section title="Recent requests" count={recent.length} flush>
        {recent.length > 0 ? (
          <List>
            {recent.map((r) => (
              <Row
                key={r.id}
                leading={
                  r.poster ? <Poster src={r.poster} title={r.title} /> : <GlyphBubble name={r.type === "tv" ? "tv" : "film"} tone={STATUS[r.status].tone} />
                }
                href={r.href}
                primary={r.title}
                title={r.title}
                secondary={line(r)}
                trailing={<Pill tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Pill>}
              />
            ))}
          </List>
        ) : (
          <EmptyRow>{data.waiting.length ? "No other recent requests." : "No requests yet."}</EmptyRow>
        )}
      </Section>
    </div>
  );
}
