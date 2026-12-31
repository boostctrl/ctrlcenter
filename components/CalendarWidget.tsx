import Link from "next/link";
import { SiteLink } from "./SiteHref";
import CardScroll from "./widgets/CardScroll";
import AgendaList from "./AgendaList";
import CalendarWeek from "./CalendarWeek";
import { MiniMonth } from "./CalendarMonth";
import SectionTitle from "./SectionTitle";
import LateRedraw from "./LateRedraw";
import { RELEASE_WORDS, type CalendarEntry, type CalendarSource } from "@/lib/calendar-page";

// A calendar on a board: what's next on it, with what its settings show
// beside it (#1224). A list where the card is narrow and the next seven days
// side by side where it's wide; or, with view="month", a compact month whose
// days open on /calendar, with what's next beside it where there's room. Its heading is the calendar's own name, when an admin
// gave it one. With nothing on it says so, unless `hideWhenEmpty` leaves it
// out, which it doesn't when it couldn't be read; a disabled calendar always
// renders nothing.

// A calendar whose feed couldn't be read, without its address (#954).
const UNREADABLE = "This calendar couldn't be read just now.";

// The same of Sonarr's episodes and Radarr's films beside it.
const missingWords = (sources: readonly CalendarSource[]): string =>
  sources
    .filter((s) => s.unread || s.late)
    .map((s) => `${s.unread ? "Couldn't read" : "Still waiting for"} ${RELEASE_WORDS[s.id] ?? s.label}${s.unread ? " just now" : ""}.`)
    .join(" ");

export default function CalendarWidget({
  title = "",
  named = false,
  entries,
  sources = [],
  now,
  enabled,
  pageOpen = true,
  view = "agenda",
  count = 5,
  hideWhenEmpty = false,
  showTitle = true,
  unreadable = false,
  setUp,
}: {
  // What the calendar is called, "" when it hasn't been.
  title?: string;
  // Whether that's a calendar's own name, which the card then says has
  // nothing coming up, over what's beside it (#1248).
  named?: boolean;
  entries: CalendarEntry[];
  // Where they come from: the calendar, then what's shown beside it. One of
  // those that couldn't be read, or hasn't answered yet, is said.
  sources?: CalendarSource[];
  // Its feed couldn't be read (#954): said in place of "No upcoming
  // events", which a quiet week keeps.
  unreadable?: boolean;
  // Where an admin gives it an address, while it has none and is as it was made
  // (#1294: a board made from a template had a calendar without one event).
  setUp?: string;
  now: number;
  enabled: boolean;
  // Whether the calendar page is theirs to open (#1183).
  pageOpen?: boolean;
  view?: "agenda" | "month";
  // How many it lists; the wide card shows seven days whatever it is.
  count?: number;
  hideWhenEmpty?: boolean;
  // Show the section heading; the layout editor's per-widget label toggle turns
  // it off. Hiding it also drops the "View calendar" action that lives in it.
  showTitle?: boolean;
}) {
  if (!enabled) return null;
  if (hideWhenEmpty && !unreadable && entries.length === 0) return null;
  const missing = missingWords(sources);
  const quiet = !unreadable && !missing;
  const late = sources.filter((s) => s.late).map((s) => s.id).join(" ");
  const own = named && !unreadable ? title : "";
  // A finger's 44px on a phone (#819: 16px of 12px text).
  const toPage = pageOpen && (
    <SiteLink
      href="/calendar"
      className="inline-flex shrink-0 items-center text-xs text-ink-45 transition-colors hover:text-ink-80 on-phone:min-h-11 on-phone:text-sm off-phone:pointer-coarse:-my-3.5 off-phone:pointer-coarse:min-h-11"
    >
      View calendar
    </SiteLink>
  );

  const unset = setUp && (
    <p className="mt-4 text-xs text-ink-60">
      Seen by admins only: it has no events of its own until you{" "}
      <Link href={setUp} className="accent-focus rounded-sm underline decoration-fg/25 underline-offset-4 outline-none hover:text-ink-90 hover:decoration-current">
        give it an address
      </Link>
      .
    </p>
  );

  // Over the list, so the days in it aren't taken for free ones.
  const unread = unreadable && <p className={`text-sm text-ink-70 ${entries.length > 0 ? "mb-4" : ""}`}>{UNREADABLE}</p>;
  const lacks = missing && <p className={`text-sm text-ink-60 ${entries.length > 0 ? "mt-4" : unreadable ? "mt-2" : ""}`}>{missing}</p>;

  if (view === "month") {
    const list = { entries, sources, now, count, quiet, pageOpen };
    return (
      <section>
        {showTitle && <SectionTitle action={toPage}>{title || "Calendar"}</SectionTitle>}
        {/* What's next is beside the month, which was left half empty
            (#1476), where a list has room for its titles there: some 17rem,
            half the card on an upright tablet, whose month gives way to it.
            Where there's room for two such lists it's two columns, from a
            small laptop's board. A card no wider than half the board is the
            month alone, however much room it has (Dashboard's half-board):
            it's chosen for its large month, and on a large screen has as
            much as a whole one on a small tablet. */}
        <div className="glass-card @container/month off-tablet:in-[.half-board]:[container-name:none] p-6">
          <CardScroll className="relative">
            <div className="@min-[38rem]/month:grid @min-[38rem]/month:grid-cols-2 @min-[38rem]/month:gap-6 @min-[48rem]/month:grid-cols-[minmax(0,24rem)_minmax(0,1fr)] @min-[48rem]/month:gap-8">
              <MiniMonth entries={entries} sources={sources} now={now} pageOpen={pageOpen} quiet={quiet} />
              {/* Over the month's own link, which has the whole card. */}
              <div className="relative hidden border-l border-fg/10 pl-6 @min-[38rem]/month:block @min-[48rem]/month:pl-8">
                <p className="mb-3 text-sm font-semibold tracking-tight text-ink-80">Next</p>
                {unread}
                <div className="@min-[65rem]/month:hidden">
                  <AgendaList {...list} />
                </div>
                <div className="hidden @min-[65rem]/month:block">
                  <AgendaList {...list} columns />
                </div>
                {lacks}
              </div>
            </div>
            {!quiet && <p className="mt-3 text-xs text-ink-60 @min-[38rem]/month:hidden">{[unreadable && UNREADABLE, missing].filter(Boolean).join(" ")}</p>}
            {unset}
            {late && <LateRedraw late={late} drawnAt={now} />}
          </CardScroll>
        </div>
      </section>
    );
  }

  return (
    <section>
      {showTitle && (
        <SectionTitle action={toPage}>{title || "Upcoming"}</SectionTitle>
      )}
      <div className="glass-card @container p-6">
        <CardScroll>
          {unread}
          {/* By the card's own width, so the board editor shows what the board
              will, whatever width it's dragged to. */}
          <div className="@2xl:hidden">
            <AgendaList entries={entries} sources={sources} now={now} count={count} quiet={quiet} own={own} pageOpen={pageOpen} />
          </div>
          <div className="hidden @2xl:block">
            <CalendarWeek entries={entries} sources={sources} now={now} quiet={quiet} own={own} pageOpen={pageOpen} />
          </div>
          {lacks}
          {unset}
          {late && <LateRedraw late={late} drawnAt={now} />}
        </CardScroll>
      </div>
    </section>
  );
}
