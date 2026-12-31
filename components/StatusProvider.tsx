"use client";

import { SiteLink } from "./SiteHref";
import {
  createContext,
  useCallback,
  useContext,
  useState,
  type ReactNode,
} from "react";
import { PROBLEMS_HREF } from "@/lib/admin-nav";
import { CANT_CHECK_WORDS, downSince, emptySummary, forHousehold, forVisitor, inPlainWords, isOutage, statusSummary, tookWords, troubleWords, waitingWords, wordsText, type AppStatus, type StatusResponse, type StatusTone, type StatusTrouble } from "@/lib/status";
import { activeIncidents } from "@/lib/status-announcements";
import type { StatusAnnouncement } from "@/lib/schema";
import { useNow } from "./useNow";
import { useViewerZone } from "./PrefsProvider";
import { STATE_DOT, TONE_DOT, downSinceLine } from "./StatusTimeline";
import { usePolling } from "./usePolling";
import type { Who } from "@/lib/visibility";
import StateWord from "./StateWord";
import { cardState, pastWord, STATE_WORDS, stateCard, type BoardStatusStyle, type State } from "@/lib/status-style";

const StatusContext = createContext<Map<string, AppStatus> | null>(null);
// The apps in a maintenance window that no check answers for (#1527), while
// whoever's looking is told of it.
const PlannedContext = createContext<ReadonlySet<string>>(new Set());
// Who's looking, for how much a dot's tooltip says (#1191).
const WhoContext = createContext<Who>("visitor");
// How the boards show a status (#833).
const StyleContext = createContext<BoardStatusStyle>("dot");
export const useBoardStatusStyle = (): BoardStatusStyle => useContext(StyleContext);
// The site's incident announcements (#767), for the summaries to name one
// in force.
const IncidentsContext = createContext<readonly StatusAnnouncement[]>([]);

// The titles of the incident announcements in force now.
export function useActiveIncidents(): string[] {
  const incidents = useContext(IncidentsContext);
  const now = useNow(60_000);
  return activeIncidents(incidents, now);
}

export const POLL_MS = 60_000;
export const ANSWER_MS = 20_000;

// A signal for one asking in a poll, which gives up once ANSWER_MS is past
// as well as when the poll's own does; `done` once it's over. `every`: how
// often the poll asks, where that's sooner. The next asking takes this one's
// place, so this one gives up a second before, or nothing would ever say
// that no answer came.
export function answerWithin(signal: AbortSignal, every = Infinity): { own: AbortSignal; done: () => void } {
  const own = new AbortController();
  const stop = () => own.abort();
  signal.addEventListener("abort", stop);
  const timer = setTimeout(stop, Math.min(ANSWER_MS, every - 1000));
  return {
    own: own.signal,
    done: () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", stop);
    },
  };
}

// How the asking goes (#819's second try-out: the wall's ring said nothing
// while /api/status couldn't be read, and kept saying what it last heard
// for minutes after, as if it were now): `at`, when the last answer came
// (null before the first), and `failing`, the last time it was asked it
// didn't answer.
export type StatusHealth = { at: number | null; failing: boolean };
const HealthContext = createContext<StatusHealth>({ at: null, failing: false });
// What's wrong with the integrations, for an admin's line (#916).
const TroubleContext = createContext<StatusTrouble | null>(null);
export const useStatusHealth = (): StatusHealth => useContext(HealthContext);

// Polls /api/status and exposes the latest results by app id. Wraps the whole
// page (header status row + per-app dots) so a single fetch backs every
// indicator; pass enabled={false} to skip polling when status checks are off or
// there are no apps to monitor. `who`: who's looking (useAppMark).
// `style`: how a tile and a status card show it (#833).
export function StatusProvider({
  enabled = true,
  incidents = [],
  who = "visitor",
  style = "dot",
  children,
}: {
  enabled?: boolean;
  incidents?: readonly StatusAnnouncement[];
  who?: Who;
  style?: BoardStatusStyle;
  children: ReactNode;
}) {
  const [statuses, setStatuses] = useState<Map<string, AppStatus>>(new Map());
  const [planned, setPlanned] = useState<ReadonlySet<string>>(new Set());
  const [health, setHealth] = useState<StatusHealth>({ at: null, failing: false });
  const [trouble, setTrouble] = useState<StatusTrouble | null>(null);

  const load = useCallback(async (signal: AbortSignal) => {
    // An answer that doesn't come in ANSWER_MS is no answer (the review of
    // #819: a stalled request was only ever let go by the next ask, which
    // isn't a failure, so before the first answer the wall said it was
    // checking for good). Let go by the next ask, or the page going, it
    // says nothing.
    const { own, done } = answerWithin(signal);
    const failed = () => {
      if (!signal.aborted) setHealth((h) => (h.failing ? h : { ...h, failing: true }));
    };
    try {
      const res = await fetch("/api/status", { cache: "no-store", signal: own });
      if (!res.ok) return failed();
      const data: StatusResponse = await res.json();
      if (own.aborted) return failed();
      // As they're sent it already, but under View as, which asks as the admin.
      setStatuses(new Map(data.results.map((d) => [d.id, who === "admin" ? d : who === "member" ? forHousehold(d) : forVisitor(d)])));
      setPlanned(new Set(who === "visitor" ? [] : data.planned));
      setTrouble((who === "admin" && data.integrations) || null);
      setHealth({ at: Date.now(), failing: false });
    } catch {
      // Network hiccups leave the previous statuses in place, and say so.
      failed();
    } finally {
      done();
    }
  }, [who]);
  usePolling(load, POLL_MS, { enabled });

  return (
    <StatusContext.Provider value={statuses}>
      <HealthContext.Provider value={health}>
        <WhoContext.Provider value={who}>
          <StyleContext.Provider value={style}>
            <PlannedContext.Provider value={planned}>
              <IncidentsContext.Provider value={incidents}>
                <TroubleContext.Provider value={trouble}>{children}</TroubleContext.Provider>
              </IncidentsContext.Provider>
            </PlannedContext.Provider>
          </StyleContext.Provider>
        </WhoContext.Provider>
      </HealthContext.Provider>
    </StatusContext.Provider>
  );
}

// The latest statuses by app id, or null outside a provider: for a view
// that draws them its own way (the kiosk's status ring, #649).
export function useStatuses(): Map<string, AppStatus> | null {
  return useContext(StatusContext);
}

// How each app's card has it (cardState), one that isn't checked included
// while it's in a maintenance window.
export function useCardStates(): (id: string) => State | null {
  const statuses = useContext(StatusContext);
  const planned = useContext(PlannedContext);
  return (id) => cardState(statuses?.get(id)) ?? (planned.has(id) ? "maintenance" : null);
}

// What an app's tile shows of its status (#833): its state, what a screen
// reader is told, and what it says under a pointer.
// `word`: the state in a word, where it isn't its own check's.
export type AppMark = { style: BoardStatusStyle; state: State; word?: string; label: string; title: string };

// The mark with what the app's integration says of itself (#1231): amber
// where the app's own check is well, and otherwise the check's. Never red,
// however bad it is there: red is an app that's down, and the board counts
// those. What it says names both, the one that shows first. An app that isn't
// checked has a mark only while its integration has something wrong.
export function withIntegration(own: AppMark | null, service: { word: string; title: string } | undefined, style: BoardStatusStyle): AppMark | null {
  if (!service) return own;
  const theirs: AppMark = { style: own?.style ?? style, state: "warning", ...service, label: service.title };
  if (!own) return theirs;
  return own.state === "up"
    ? { ...theirs, label: `${theirs.label}. Its own check: ${own.label}`, title: `${theirs.title}\nIts own check: ${own.title}` }
    : { ...own, label: `${own.label}. ${theirs.label}`, title: `${own.title}\n${theirs.title}` };
}

// How long an app's last check took (#1231).
export function useResponse(id: string): string | null {
  return tookWords(useContext(StatusContext)?.get(id));
}

// An app's, or null when status checks are disabled (no provider), when it
// isn't checked, or before the first poll resolves; but one that isn't checked
// has its maintenance. It says the state in the status page's words (#917),
// where it said "Online" and "Offline".
export function useAppMark(id: string): AppMark | null {
  const statuses = useContext(StatusContext);
  const who = useContext(WhoContext);
  const style = useContext(StyleContext);
  const status = statuses?.get(id);
  const state = useCardStates()(id);
  if (!state) return null;
  if (!status) return { style, state, label: style === "dot" ? "Under maintenance" : STATE_WORDS[state], title: style === "dot" ? "Under maintenance" : STATE_WORDS[state] };

  // One that still answers during its maintenance says both (#1486).
  const plain = inPlainWords(status);
  const words = state === "maintenance" && status.up ? `Under maintenance, ${plain[0].toLowerCase()}${plain.slice(1)}` : plain;
  const signedIn = who !== "visitor";
  const { warning } = status;
  // The time it took is for anyone signed in; a visitor reads the Status
  // page's plain words alone (#1191). The code and the reason only an admin
  // has (#1183). Why it's down is a keyword or JSON check's miss over the
  // code it got (#1071).
  const why =
    status.reason ? ` · ${status.reason}` : status.status ? ` · HTTP ${status.status}` : "";
  const title = status.up
    ? warning
      ? `${words} · ${warning}`
      : !signedIn
        ? words
        : `${words}${status.status ? ` · HTTP ${status.status}` : ""}${status.untimed ? "" : ` · ${status.ms}ms`}`
    : status.maintenance || !signedIn
      ? words
      : `${words}${why}`;
  if (style === "dot") return { style, state, label: warning ? `${words}, ${warning}` : words, title };
  // The other styles have a word of their own for it, so what's heard and what's
  // said under a pointer start with that one, not another for the same thing.
  const word = STATE_WORDS[state];
  const more = state === "warning" ? warning : [pastWord(words), warning].filter(Boolean).join(", ");
  const rest = pastWord(title);
  return { style, state, label: more ? `${word}: ${more}` : word, title: rest ? `${word} · ${rest}` : word };
}

// What an app's tile draws of its mark, beside the classes the tile itself
// takes (stateCard) and the ring around its icon (StateRing). A dot has its
// own corner. The others take none: anything but up has its word on the
// card's edge, as every state does in the pill style, and the tile says the
// rest under a pointer. `of`: the app, for the word of one that's down to
// lead to its status page.
export function TileMark({ mark, of }: { mark: AppMark; of?: { id: string; name: string } }) {
  const { style, state, word, label, title } = mark;
  if (style === "dot")
    return (
      // Smaller on a phone's tile, and above the name, whose first line runs
      // to the tile's edge: it covered a long name's last letter (#1332).
      <span className="app-dot absolute top-3 right-3 flex h-2.5 w-2.5 on-phone:top-1 on-phone:h-2 on-phone:w-2" title={title} role="img" aria-label={label}>
        {state === "up" && <span className="absolute inline-flex h-full w-full motion-safe:animate-ping rounded-full bg-status-up/60" />}
        <span className={`relative inline-flex h-full w-full rounded-full ${STATE_DOT[state]}`} />
      </span>
    );
  return (
    <>
      <span role="img" aria-label={label} className="sr-only" />
      {(style === "pill" || state !== "up") && <StateWord state={state} word={word} tag of={state === "down" ? of : undefined} />}
    </>
  );
}

// A health row linking to the /status page. As a "row" it renders beneath the
// time/weather row inside the header card (a hairline border separates them);
// as a "card" it stands alone on its own glass surface (the status widget).
// Shares the provider's context, so it renders nothing — and shows no divider —
// until the first poll resolves (avoiding a flash of "all systems operational").
const SUMMARY_VARIANTS: Record<"row" | "card", string> = {
  // In the header card; where the card is narrow enough to stack its
  // weather and clock at the right edge (TimeWeather), this follows them
  // there: the same padding, so the right edges meet, and as a line of
  // text, so the dot stays with the words when they wrap.
  // It spans the card, its line with it, keeping its words to the middle
  // 33rem past 36rem, under the weather and clock (#1027). Its height is a
  // line of text and its padding, 45px, which a theme's small text would
  // take under the 44 a finger needs (#824): it's 44 at least.
  row: "card-part card-wash group flex min-h-11 items-center gap-2 border-t border-fg/10 px-6 py-3 text-sm text-ink-70 transition-colors hover:bg-fg/[0.03] hover:text-fg focus-visible:-outline-offset-2 @max-[16rem]:block @max-[16rem]:px-4 @max-[16rem]:text-right [--card-center:calc(50%_-_16.5rem)] @min-[36rem]:px-(--card-center)",
  // On its own the card is what's narrow (toStatus).
  card: "group glass-card @container flex w-full items-center gap-2 px-6 py-4 text-sm text-ink-70 transition-colors hover:text-fg off-small:w-auto",
};

// A summary's tone as a tile's state: an incident in force is a warning, as its
// dot is.
const TONE_STATE: Record<StatusTone, State | null> = {
  checking: null,
  up: "up",
  warning: "warning",
  incident: "warning",
  maintenance: "maintenance",
  down: "down",
};

// Not in a header card narrower than 20rem either (a third of a small kiosk's
// width), where it squeezed what's down into six short lines (#1267), nor, with
// something wrong, in one under 32rem: "Old NAS is down · since 8:00 AM, for
// 5m" then took a second line, and the board under it moved as it came.
const toStatus = (wrong: boolean, to = "Uptime & outages") => (
  <span className={`ml-auto hidden ${wrong ? "@max-[32rem]:hidden!" : "@max-[20rem]:hidden!"} ps-3 text-xs whitespace-nowrap text-ink-40 transition-colors group-hover:text-ink-75 group-focus-visible:text-ink-75 off-small:inline`}>
    {to}
  </span>
);

export function StatusSummary({
  apps,
  variant = "row",
  some = false,
}: {
  apps: { id: string; name: string }[];
  variant?: "row" | "card";
  // `apps` are some of those the viewer could see (#1227).
  some?: boolean;
}) {
  const statuses = useContext(StatusContext);
  const health = useStatusHealth();
  const style = useContext(StyleContext);
  const incidents = useActiveIncidents();
  const trouble = useContext(TroubleContext);
  const { timezone, zoneTag, timeFormat } = useViewerZone();
  const now = useNow(60_000);
  // Until the first poll, its room, with nothing said in it: the card is its
  // full height from the first paint, so the board's layout doesn't move
  // when the words come (#957).
  // Unless nothing answers: both then say so, where the header card had an
  // empty strip (#1332).
  const unanswered = health.failing && health.at === null;
  if (!statuses || (statuses.size === 0 && !unanswered && (variant === "row" || health.at === null)))
    return apps.length > 0 ? (
      <div aria-hidden className={SUMMARY_VARIANTS[variant]}>
        <span className="invisible">{"\u00a0"}</span>
      </div>
    ) : null;
  const monitored = apps.filter((a) => statuses.has(a.id));
  // Answered, with nothing of the apps it's about: a card says why it has
  // nothing to say (#1227), under a heading of its own or not.
  if (monitored.length === 0) {
    // An incident the admin posted is still said while nothing answers, as on
    // the Status page.
    const said = unanswered && incidents.length > 0 ? emptySummary(incidents) : { tone: "checking" as const, text: unanswered ? CANT_CHECK_WORDS : waitingWords(apps.length) };
    return (variant === "card" || unanswered) && apps.length > 0 ? (
      <SiteLink href="/status" className={SUMMARY_VARIANTS[variant]}>
        <span aria-hidden className={`h-2.5 w-2.5 shrink-0 rounded-full ${TONE_DOT[said.tone]} ${variant === "row" ? "@max-[16rem]:mr-2 @max-[16rem]:inline-block" : ""}`} />
        <span className="min-w-0 font-medium">{said.text}</span>
        {toStatus(false)}
      </SiteLink>
    ) : null;
  }
  const downApps = monitored.filter((a) => isOutage(statuses.get(a.id)!));
  // Since when, in the Status page's words (#819): "Old NAS is down" said
  // nothing of it here, though the same poll brings it.
  const since = downSinceLine(
    downSince(downApps.map((a) => ({ name: a.name, downSince: statuses.get(a.id)!.downSince }))),
    now,
    timezone,
    zoneTag,
    timeFormat
  );
  // What it says, as the wall's ring and the Status page say it
  // (statusSummary): a warning as one, and everything down as that.
  const summary = statusSummary(
    monitored.map((a) => ({ name: a.name, status: statuses.get(a.id)! })),
    incidents,
    Infinity,
    some
  );
  // An admin's says what's wrong with an integration too (#916): in place of
  // "All systems operational", which it isn't, and beside anything else. Amber,
  // as an app's tile is for its integration (withIntegration): red is an app
  // that's down. Not on a card about some of the apps.
  const theirs = trouble && !some ? troubleWords(trouble) : null;
  const instead = theirs !== null && summary.tone === "up";
  const tone = instead ? "warning" : summary.tone;
  const message = instead ? theirs : wordsText(summary.forms[0]);
  // On a card of its own it's marked as a tile is (#833), but for the styles
  // that need an icon or say what the line does: those leave it its dot, as
  // the header card's line, one part of another card, always has it.
  const marked = variant === "card" ? stateCard(style, TONE_STATE[tone]) : "";
  return (
    <SiteLink
      href={instead ? PROBLEMS_HREF : "/status"}
      title={message}
      // No aria-label: the visible text ("All systems operational · Uptime &
      // outages") is the accessible name, so speech users can say what they
      // see (WCAG 2.5.3).
      className={`${SUMMARY_VARIANTS[variant]} ${marked}`}
    >
      {/* In the header card's stacked row, a dot inline with the words. */}
      <span
        className={`${marked ? "hidden" : ""} relative flex h-2.5 w-2.5 ${variant === "row" ? "@max-[16rem]:mr-2 @max-[16rem]:inline-flex @max-[16rem]:align-[0.05em]" : ""}`}
        aria-hidden
      >
        {/* Only all's well pulses: an incident in force is no "all
            clear" (#767), nor is a warning. */}
        {tone === "up" && (
          <span className="absolute inline-flex h-full w-full motion-safe:animate-ping rounded-full bg-status-up/60" />
        )}
        <span className={`relative inline-flex h-2.5 w-2.5 rounded-full ${TONE_DOT[tone]}`} />
      </span>
      {/* The words, with since when after them, wrap as one line of text. */}
      <span className="min-w-0">
        <span className="font-medium">{message}</span>
        {/* The dot keeps to the word before it: a line began with one (#1355). */}
        {since && <span className="text-ink-60">{"\u00a0"}· {since}</span>}
        {theirs && !instead && <span>{"\u00a0"}· {theirs}</span>}
      </span>
      {/* The glance is the home page's door to /status (#177): name the
          destination at rest so the row reads as a link, not just a status
          readout. Hidden on the narrowest widths — the combo card is the
          app's most fragile responsive surface (#78/#105/#154), and there
          the whole row already serves as the tap target. */}
      {/* On one line, not a word a line beside long words (#819's second
          try-out: "Uptime / & / outages" on a narrow header card). */}
      {instead ? toStatus(true, "Integrations") : toStatus(summary.tone !== "up")}
    </SiteLink>
  );
}
