"use client";

import { useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from "react";
import type { SeerrChoice as Choice, SeerrDetail as SeerrDetailData, SeerrRequest, SeerrRequestStatus, SeerrWent } from "@/lib/services/seerr";
import { useNow } from "@/components/useNow";
import { Button } from "@/components/admin/ui";
import { useConfirm } from "@/components/admin/Confirm";
import { buttonClasses } from "@/lib/buttons";
import { BUSY, useMonitorAction, useMonitorLabel } from "../actions";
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
  TONE_TEXT,
  ActionsToApprove,
  ago,
  useMounted,
  type Tone,
} from "../kit";
import { HistoryCharts } from "../kit/timeline";
import { seerrParts } from "../glances";
import { placeOf } from "@/lib/seerr-place";
import SeerrChoice from "./SeerrChoice";

const count = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1));
const whole = (v: number) => v.toLocaleString("en-US");

// Seerr's page (#511), on the page kit (#508): the request counts, what's
// waiting for approval (with Approve and Decline when actions are on), and the
// latest requests with where each stands. Its buttons say Decline, as
// Seerr, its rows ("Declined") and the Help do (#868). For who may approve,
// a row says which server it goes to, or went to, and Change picks another
// (#985); Approve is still one press, to where Seerr would send it.
//
// A row keeps its place while the page is open. One that's decided says there
// how it went, with its buttons gone, and one that comes in goes last: when the
// next row slid up under the pointer, or took the focus, a second press
// approved that one.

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
// A film can wait twice, in 4K and not.
const nameOf = (r: SeerrRequest) => `${r.title}${r.is4k ? " in 4K" : ""}`;
const kindsOf = (r: SeerrRequest) => `${r.is4k ? "4K " : ""}${r.type === "tv" ? "series" : "movies"}`;
const noDefault = (r: SeerrRequest) => `Seerr has no default ${r.is4k ? "4K server" : "server"} for ${r.type === "tv" ? "series" : "movies"}`;

// How a request on the page was decided: here, or elsewhere, as Seerr has it.
// No status where Seerr doesn't list it any more.
type Outcome = { status?: SeerrRequestStatus; said: string; warn?: true };
const goneServer = (r: SeerrRequest) => `The server chosen for it isn't one Seerr has for ${kindsOf(r)} now`;
function approvedSaid(r: SeerrRequest, went: SeerrWent | undefined): Outcome {
  if (went?.server) return { status: "approved", said: `Approved. It goes to ${placeOf(went.server, went.profile)}.` };
  if (went?.nowhere) return { status: "approved", said: `Approved, but it went nowhere: ${noDefault(r)}.`, warn: true };
  return r.gone ? { status: "approved", said: `Approved, but see in Seerr where it went. ${goneServer(r)}.`, warn: true } : { status: "approved", said: "Approved." };
}
const standing = (o: Outcome): { tone: Tone; label: string } => (o.status ? STATUS[o.status] : { tone: "muted", label: "Not waiting" });
const DECLINED: Outcome = { status: "declined", said: "Declined." };
function elsewhere(r: SeerrRequest, data: SeerrDetailData): Outcome | null {
  const now = data.requests.find((x) => x.id === r.id);
  // Not among the latest, and more wait than are listed: it may still.
  if (now?.status === "pending" || (!now && data.pending > data.waiting.length)) return null;
  if (!now) return { said: "No longer waiting in Seerr." };
  if (now.status === "declined") return { status: "declined", said: "Declined in Seerr." };
  return { status: now.status, said: now.server ? `Approved in Seerr. It went to ${placeOf(now.server, now.profile)}.` : "Approved in Seerr." };
}

// The rows as they were, each as it is now, and what's new after them.
function inPlace(rows: SeerrRequest[], waiting: SeerrRequest[]): SeerrRequest[] {
  const now = new Map(waiting.map((r) => [r.id, r]));
  const had = new Set(rows.map((r) => r.id));
  return [...rows.map((r) => now.get(r.id) ?? r), ...waiting.filter((r) => !had.has(r.id))];
}

// One press, one request. A second one where the last was, a moment after it
// or after what was there changed, is the other half of a double press, and
// Enter held down is still the first: neither is for what's there now.
const AGAIN_MS = 1_000;
const AGAIN_PX = 24;
function useOnePress() {
  const state = useRef({ clicks: [] as { x: number; y: number; at: number }[], held: false, changed: 0, answered: new Map<number, number>() });
  useEffect(() => {
    const click = (e: MouseEvent) => {
      // The keyboard's has no place.
      if (e.detail > 0) state.current.clicks = [...state.current.clicks.slice(-1), { x: e.clientX, y: e.clientY, at: Date.now() }];
    };
    const key = (e: KeyboardEvent) => {
      state.current.held = e.type === "keydown" && e.repeat;
    };
    document.addEventListener("click", click, true);
    document.addEventListener("keydown", key, true);
    document.addEventListener("keyup", key, true);
    return () => {
      document.removeEventListener("click", click, true);
      document.removeEventListener("keydown", key, true);
      document.removeEventListener("keyup", key, true);
    };
  }, []);
  return useMemo(
    () => ({
      isOwn(e: { detail: number }, id: number): boolean {
        const { clicks, held, changed, answered } = state.current;
        const now = Date.now();
        if (held || now - (answered.get(id) ?? 0) < AGAIN_MS) return false;
        const [was, is] = clicks;
        return e.detail === 0 || !was || !is || now - Math.max(was.at, changed) >= AGAIN_MS || Math.hypot(is.x - was.x, is.y - was.y) >= AGAIN_PX;
      },
      answered(id: number) {
        state.current.changed = Date.now();
        state.current.answered.set(id, Date.now());
      },
    }),
    []
  );
}

// Where approving a waiting request sends it (#985), and the way to somewhere
// else. Nothing where Seerr didn't say and has nowhere to choose.
function Goes({ request: r, onChange }: { request: SeerrRequest; onChange: () => void }) {
  if (!r.server && !r.nowhere && !r.gone && !r.choose) return null;
  return (
    <p className="flex flex-wrap items-center gap-x-2 text-xs text-ink-60 sm:-mt-1.5">
      {r.server ? (
        <span className="[overflow-wrap:anywhere]">
          Goes to <span className="text-ink-85">{placeOf(r.server, r.profile)}</span>
        </span>
      ) : r.nowhere ? (
        <span className={TONE_TEXT.warn}>
          Goes nowhere: {noDefault(r)}
          {!r.choose && ". Add one in Seerr's settings, under Services"}
        </span>
      ) : r.gone ? (
        <span className={TONE_TEXT.warn}>{goneServer(r)}</span>
      ) : null}
      {r.choose && (
        <button
          type="button"
          aria-label={`${r.server ? "Change" : "Choose"} where ${nameOf(r)} goes`}
          onClick={onChange}
          // A finger's height, in the line's own.
          className="rounded-sm py-1 font-medium text-ink-70 underline underline-offset-2 transition-colors hover:text-fg pointer-coarse:-my-2.5 pointer-coarse:py-3.5"
        >
          {r.server ? "Change" : "Choose where"}
        </button>
      )}
    </p>
  );
}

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
  const label = useMonitorLabel() || "Seerr";
  // The request whose server is being chosen.
  const [choosing, setChoosing] = useState<SeerrRequest | null>(null);

  const [listed, setListed] = useState({ of: data.waiting, rows: data.waiting });
  if (listed.of !== data.waiting) setListed({ of: data.waiting, rows: inPlace(listed.rows, data.waiting) });
  const [decided, setDecided] = useState<Record<number, Outcome>>({});
  const waitingIds = new Set(data.waiting.map((r) => r.id));
  const outcomeOf = (r: SeerrRequest): Outcome | null => decided[r.id] ?? (waitingIds.has(r.id) || busy.has(String(r.id)) ? null : elsewhere(r, data));

  // Why the last press on it didn't.
  const failureOf = (r: SeerrRequest) => (String(r.id) === failed ? error : null);
  const over = choosing && outcomeOf(choosing);

  // The row that has, or had, the focus. Once it's decided its buttons are
  // gone, and the focus is on what it says, never on another's.
  const focused = useRef<number | null>(null);
  const said = useRef(new Map<number, HTMLElement>());
  // For a screen reader whose focus is elsewhere by then.
  const [aloud, setAloud] = useState("");
  useEffect(() => {
    const id = focused.current;
    const line = id === null ? undefined : said.current.get(id);
    if (!line) return;
    focused.current = null;
    if (document.activeElement === document.body || document.activeElement === null) line.focus({ preventScroll: true });
  });

  const press = useOnePress();
  const deciding = useRef(new Set<number>());
  const decide = async (r: SeerrRequest, action: "approve" | "decline", choice?: Choice) => {
    if (deciding.current.has(r.id)) return;
    deciding.current.add(r.id);
    focused.current = r.id;
    // Where the page says it goes, for one press: Seerr's asked whether that's
    // still so.
    const to = action === "approve" && !choice ? { to: r.to } : {};
    const res = await run(String(r.id), { service: "seerr", action, id: r.id, ...choice, ...to }, `${action} ${nameOf(r)}`);
    deciding.current.delete(r.id);
    press.answered(r.id);
    if (!res) return;
    const outcome = action === "decline" ? DECLINED : approvedSaid(r, res.went);
    setDecided((d) => ({ ...d, [r.id]: outcome }));
    setChoosing(null);
    const at = document.activeElement;
    const here = at === document.body || at?.closest(`[data-request="${r.id}"], [role="dialog"]`);
    setAloud(here ? "" : outcome.said.replace(/^\w+/, (did) => `${did} ${nameOf(r)}`));
  };
  const approve = (e: ReactMouseEvent, r: SeerrRequest) => {
    if (press.isOwn(e, r.id)) void decide(r, "approve");
  };
  const decline = async (e: ReactMouseEvent, r: SeerrRequest) => {
    if (deciding.current.has(r.id) || !press.isOwn(e, r.id)) return;
    const ok = await confirm({
      title: "Decline request",
      message: `Decline “${nameOf(r)}”, requested by ${r.requester}?`,
      confirmLabel: "Decline",
      danger: true,
    });
    if (ok) await decide(r, "decline");
  };
  // Every request by where it is, for the bar and its key.
  const split = seerrParts(data, true);
  const listsAll = data.pending <= data.waiting.length;
  // The latest requests, less those already listed as waiting.
  const recent = data.requests.filter((r) => !waitingIds.has(r.id));
  const line = (r: SeerrRequest) =>
    [
      kindOf(r),
      r.seasons ? seasonsLabel(r.seasons) : null,
      r.is4k ? "4K" : null,
      r.requester,
      r.at !== null && now !== null ? ago(r.at, now) : null,
      r.server && r.status !== "pending" ? `went to ${placeOf(r.server, r.profile)}` : null,
    ]
      .filter(Boolean)
      .join(" · ");

  return (
    <div className="flex flex-col gap-6">
      <StatGrid>
        <Stat
          label="Waiting for approval"
          value={whole(data.pending)}
          tone={data.pending > 0 ? "warn" : undefined}
          hint={
            data.pending === 0 ? (
              "Nothing to review"
            ) : actionsAllowed ? (
              "Approve or decline below"
            ) : (
              // How to approve them here, for the admin this page is for (#800).
              // Short, as a card's hint is one line.
              <ActionsToApprove />
            )
          }
        />
        <Stat label="Processing" value={whole(data.processing)} hint="Approved, on their way" />
        <Stat label="Available" value={whole(data.available)} hint="Ready to watch" />
        <Stat
          label="All requests"
          value={whole(data.totalRequests)}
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

      <Section
        title="Waiting for approval"
        count={listsAll || data.waiting.length === 0 ? whole(data.pending) : `${data.waiting.length} of ${whole(data.pending)}`}
        description={
          !actionsAllowed
            ? data.pending > 0 && "With actions on, each says which server it goes to, and you can pick another."
            : data.serversUnread && `${label} didn't list its servers just now, so nothing here says where a request goes. Approve still sends it where ${label} would.`
        }
        flush
      >
        {/* Always here, so a screen reader hears it change. */}
        <p role="status" className="sr-only">
          {aloud}
        </p>
        {listed.rows.length > 0 ? (
          <List>
            {listed.rows.map((r) => {
              const outcome = outcomeOf(r);
              const failure = failureOf(r);
              return (
                <Row
                  key={r.id}
                  leading={r.poster ? <Poster src={r.poster} title={r.title} /> : <GlyphBubble name={r.type === "tv" ? "tv" : "film"} tone={outcome ? standing(outcome).tone : "warn"} />}
                  href={r.href}
                  primary={r.title}
                  title={r.title}
                  secondary={line(r)}
                  under={actionsAllowed}
                  below={
                    outcome ? (
                      <p
                        ref={(el) => {
                          if (el) said.current.set(r.id, el);
                          else said.current.delete(r.id);
                        }}
                        tabIndex={-1}
                        className={`rounded-sm py-1 sm:-mt-1.5 text-xs [overflow-wrap:anywhere] ${failure || outcome.warn ? TONE_TEXT.warn : "text-ink-70"}`}
                      >
                        {failure ?? outcome.said}
                      </p>
                    ) : actionsAllowed && (r.server || r.nowhere || r.gone || r.choose || failure) ? (
                      <div data-request={r.id} onFocus={() => (focused.current = r.id)}>
                        <Goes request={r} onChange={() => setChoosing(r)} />
                        {/* Said in the choice while that's open. */}
                        {failure && !choosing && (
                          <p role="alert" className="text-xs text-status-down">
                            {failure}
                          </p>
                        )}
                      </div>
                    ) : undefined
                  }
                  trailing={
                    !actionsAllowed ? (
                      <Pill tone={outcome ? standing(outcome).tone : "warn"}>{outcome ? standing(outcome).label : "Pending"}</Pill>
                    ) : outcome ? (
                      // In the room its buttons had, so no other row moves.
                      <span className="grid items-center justify-items-end *:[grid-area:1/1] max-sm:items-start max-sm:justify-items-start">
                        <span aria-hidden className="invisible flex gap-2">
                          <span className={buttonClasses("ghost", "sm")}>Approve</span>
                          <span className={buttonClasses("danger", "sm")}>Decline</span>
                        </span>
                        <Pill tone={standing(outcome).tone}>{standing(outcome).label}</Pill>
                      </span>
                    ) : (
                      <span data-request={r.id} className="flex gap-2" onFocus={() => (focused.current = r.id)}>
                        <Button
                          aria-label={`Approve ${nameOf(r)}`}
                          variant="ghost"
                          size="sm"
                          className={BUSY}
                          aria-disabled={busy.has(String(r.id)) || undefined}
                          onClick={(e) => approve(e, r)}
                        >
                          Approve
                        </Button>
                        <Button
                          aria-label={`Decline ${nameOf(r)}`}
                          variant="danger"
                          size="sm"
                          className={BUSY}
                          aria-disabled={busy.has(String(r.id)) || undefined}
                          onClick={(e) => void decline(e, r)}
                        >
                          Decline
                        </Button>
                      </span>
                    )
                  }
                />
              );
            })}
            {!listsAll && (
              <li className="px-5 py-3 text-sm text-ink-55">
                {whole(data.pending - data.waiting.length)} more {data.pending - data.waiting.length === 1 ? "is" : "are"} waiting in {label}.
                {actionsAllowed && data.waiting.length > 0 && " They come up here as you decide on these."}
              </li>
            )}
          </List>
        ) : (
          <EmptyRow>Nothing is waiting for approval.</EmptyRow>
        )}
      </Section>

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

      {choosing && (
        <SeerrChoice
          key={choosing.id}
          request={choosing}
          label={label}
          busy={busy.has(String(choosing.id))}
          error={failureOf(choosing)}
          over={over ? (failureOf(choosing) ?? over.said) : undefined}
          onApprove={(choice) => {
            if (press.isOwn({ detail: 0 }, choosing.id)) void decide(choosing, "approve", choice);
          }}
          onClose={() => {
            // Back to the row, whose Change may be gone by now.
            focused.current = choosing.id;
            setChoosing(null);
          }}
        />
      )}
    </div>
  );
}
