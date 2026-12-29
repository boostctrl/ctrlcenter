"use client";

import { useEffect, useId } from "react";
import { entryWhen, type CalendarEntry } from "@/lib/calendar-page";
import { withZone } from "@/lib/datetime";
import { linkParts } from "@/lib/link-text";
import { parseInline } from "@/lib/markdown";
import { buttonClasses } from "@/lib/buttons";
import InlineMarkdown from "@/components/InlineMarkdown";
import { useFocusTrap } from "@/components/admin/useFocusTrap";
import { useLocalePrefs } from "@/components/PrefsProvider";
import { SourceDot, useCalendar } from "./parts";

// An entry's details (#839), opened by pressing it: when, in the reader's
// own zone, where, its notes, and the calendar it's from. A dialog: the
// keyboard stays in it, Escape or a press outside closes it, and the focus
// goes back to what opened it.
export default function EntryDetails({ entry, onClose }: { entry: CalendarEntry; onClose: () => void }) {
  const { sources, timezone } = useCalendar();
  const { zoneTag, timeFormat } = useLocalePrefs();
  const trap = useFocusTrap<HTMLDivElement>(true);
  const titleId = useId();
  const source = sources.get(entry.source);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  // A time is told in the reader's zone, named where it isn't the site's
  // (#747); a date is the same date everywhere.
  const when = entry.allDay ? entryWhen(entry, timezone, timeFormat) : withZone(entryWhen(entry, timezone, timeFormat), zoneTag ? `(${zoneTag} time)` : "");
  const row = "grid grid-cols-[4.5rem_minmax(0,1fr)] gap-3 text-sm";
  const term = "text-ink-55";

  return (
    <div
      className="fixed inset-0 z-[70] flex items-end justify-center bg-black/60 p-3 backdrop-blur-sm sm:items-center sm:p-6"
      onMouseDown={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
    >
      {/* An opaque base under the glass card: the glass alone takes its
          colour from the scrim, which leaves light-mode text unreadable
          (#680). */}
      <div className="w-full max-w-lg rounded-[var(--surface-radius)] bg-background">
        <div
          ref={trap}
          onMouseDown={(e) => e.stopPropagation()}
          className="glass-card flex max-h-[80vh] flex-col gap-4 overflow-y-auto p-6 text-left [--surface-lift:0px]"
        >
          <div className="flex flex-col gap-1.5">
            {/* What it is, where the page was told: an episode's number,
                "Maintenance", whose public holiday. */}
            {entry.detail && <p className="text-xs text-ink-60">{entry.detail}</p>}
            <h2 id={titleId} className="text-xl font-semibold [overflow-wrap:anywhere]">
              {entry.title}
            </h2>
          </div>
          <dl className="flex flex-col gap-2.5">
            <div className={row}>
              <dt className={term}>When</dt>
              <dd suppressHydrationWarning>{when}</dd>
            </div>
            {entry.where && (
              <div className={row}>
                <dt className={term}>Where</dt>
                <dd className="[overflow-wrap:anywhere]">
                  <Linked text={entry.where} />
                </dd>
              </div>
            )}
            {entry.notes && (
              <div className={row}>
                <dt className={term}>Notes</dt>
                <dd className="whitespace-pre-line text-ink-80 [overflow-wrap:anywhere]">
                  {entry.markdown ? <InlineMarkdown tokens={parseInline(entry.notes)} /> : <Linked text={entry.notes} />}
                </dd>
              </div>
            )}
            <div className={row}>
              {/* Not "Calendar": it may be the episodes, or a calendar with
                  no name, which is called just that. */}
              <dt className={term}>From</dt>
              <dd className="flex items-center gap-2">
                <SourceDot source={source} className="h-2.5 w-2.5" />
                {source?.label}
              </dd>
            </div>
          </dl>
          <div className="flex justify-end">
            <button type="button" autoFocus onClick={onClose} className={buttonClasses("ghost")}>
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// Text with its web and email addresses as links.
function Linked({ text }: { text: string }) {
  return linkParts(text).map((p, i) =>
    p.href ? (
      <a key={i} href={p.href} {...(p.href.startsWith("mailto:") ? {} : { target: "_blank", rel: "noreferrer" })} className="underline decoration-fg/40 underline-offset-2 hover:decoration-fg">
        {p.text}
      </a>
    ) : (
      p.text
    )
  );
}
