import CardScroll from "./CardScroll";
import SectionTitle from "../SectionTitle";
import type { ApiResult, ApiRow, ApiTone, ApiView } from "@/lib/api-widget";
import { sayError } from "@/lib/service-errors";

// The generic API widget (#302): the view the server mapped out of a JSON
// endpoint — a headline stat, a gauge, key/value rows or a list. Purely
// presentational; nothing here ever saw the raw response.
const TONE: Record<ApiTone, string> = {
  ok: "text-ink-90",
  warn: "text-status-warning",
  critical: "text-status-down",
};

export default function ApiWidget({
  title,
  result,
  showTitle = true,
}: {
  title: string;
  result: ApiResult;
  showTitle?: boolean;
}) {
  const { view, error } = result;
  return (
    <section>
      {showTitle && <SectionTitle>{title}</SectionTitle>}
      {/* The least height is the content's on a small screen, as a card with a
          height on a large one has no other there (sizing.ts). */}
      <div className="glass-card flex min-h-[6rem] flex-col px-5 py-4 [--scroll-pad:1rem]">
        <CardScroll className="flex min-h-15.5 flex-col justify-center gap-2 off-tablet:min-h-0">
          {!view ? (
            // What it means, as an integration's page says it: "HTTP 404" alone
            // was no help (#1335). An admin's; a visitor is told less.
            <p className={`text-sm ${error ? "text-ink-70" : "text-ink-55"}`}>{error ? sayError(error) : "No data"}</p>
          ) : view.display === "stat" ? (
            <div className="flex min-w-0 flex-col [overflow-wrap:anywhere]">
              <span className={`text-3xl font-bold tabular-nums ${TONE[view.tone]}`}>
                {view.value}
                {view.unit && <span className="ml-1 text-base font-medium text-ink-55">{view.unit}</span>}
              </span>
              {view.label && <span className="text-sm text-ink-55">{view.label}</span>}
            </div>
          ) : view.display === "gauge" ? (
            <div className="flex items-center gap-4">
              <Ring ratio={view.ratio} tone={view.tone} />
              <div className="flex min-w-0 flex-col [overflow-wrap:anywhere]">
                <span className={`text-2xl font-bold tabular-nums ${TONE[view.tone]}`}>
                  {view.value}
                  {view.unit && <span className="ml-1 text-sm font-medium text-ink-55">{view.unit}</span>}
                </span>
                {view.label && <span className="text-sm text-ink-55">{view.label}</span>}
              </div>
            </div>
          ) : view.rows.length === 0 ? (
            <p className="text-sm text-ink-55">Nothing to list.</p>
          ) : (
            <>
              <ul data-rows className="flex flex-col divide-y divide-fg/10">
                {view.rows.map((row, i) => (
                  <li key={i} className="py-1.5">
                    <ApiRowLine {...row} />
                  </li>
                ))}
              </ul>
              <ApiMore view={view} />
            </>
          )}
          {view && error && <p className="text-xs text-ink-45">Showing the last good data — {error}</p>}
        </CardScroll>
      </div>
    </section>
  );
}

// Longer than this, a value is text more than a figure.
const FIGURE = 40;

// A row of a card, in its editor's Test too. A figure keeps to one line, and
// its label gives way to it, down to about a third of the row. A text past the
// rest of it goes on over more lines, beside a label that's whole: it ran on
// under the next card, over its own label, and a phone's page slid sideways.
export function ApiRowLine({ label, value }: ApiRow) {
  const text = value.length > FIGURE;
  return (
    <div className="flex items-baseline gap-4 text-sm">
      <span
        className={`min-w-0 shrink-0 grow text-ink-70 ${text ? "[overflow-wrap:anywhere]" : "truncate"}`}
        // Its share is its own width when that's less, by its letters.
        style={{ flexBasis: value ? `min(${label.length + 1}ch, 35%)` : "100%" }}
        title={text ? undefined : label}
      >
        {label}
      </span>
      {value && <span className="min-w-0 font-medium [overflow-wrap:anywhere] text-ink-90 tabular-nums">{value}</span>}
    </div>
  );
}

// How many more a list has than it shows, in its editor's Test too.
export function ApiMore({ view }: { view: ApiView }) {
  return view.display === "list" && view.more ? <p className="text-sm text-ink-60">And {view.more.toLocaleString("en-US")} more.</p> : null;
}

// A ring gauge, as on the Monitor tiles: r = 15.9155 makes the circumference
// about 100, so the dash array is the percentage.
function Ring({ ratio, tone }: { ratio: number; tone: ApiTone }) {
  const pct = Math.round(ratio * 100);
  const color = tone === "critical" ? "text-status-down" : tone === "warn" ? "text-status-warning" : "text-[var(--accent-from)]";
  return (
    <svg viewBox="0 0 36 36" className="h-14 w-14 shrink-0 -rotate-90" role="img" aria-label={`${pct}%`}>
      <circle cx="18" cy="18" r="15.9155" fill="none" className="text-fg/10" stroke="currentColor" strokeWidth="3" />
      <circle
        cx="18"
        cy="18"
        r="15.9155"
        fill="none"
        className={color}
        stroke="currentColor"
        strokeWidth="3"
        strokeLinecap="round"
        strokeDasharray={`${pct} 100`}
      />
    </svg>
  );
}
