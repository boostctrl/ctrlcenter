"use client";

import { Fragment, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { FONT_ROWS, HEADING_FACE, fontMatches, fontVar, isUploadedFontId, uploadedMatches, type FontId } from "@/lib/fonts";
import { useUploadedFonts } from "@/components/UploadedFonts";
import { useRovingFocus } from "@/components/useRovingFocus";
import { OptionCard } from "./OptionCard";
import { FontSpecimen, useFontSpecimens } from "./FontSpecimen";

// The fonts to pick from (#823): every font in its group, each tile its name
// and a short sample in its own face, with a search over them. One Tab stop
// for the lot, as the builder's other grids have (#795): the arrow keys go
// from tile to tile and across the groups, Up and Down by the rows on
// screen, and Enter or Space picks.
//
// It knows nothing of what the choice is for, so the same picker sets a
// theme's text and its headings, and can set whatever else takes a font.
// `lead` is a choice ahead of the fonts that is none of them: headings that
// follow the text. `note` is what's to be said of the chosen font: it's put
// under its tile where there's one across, as on a phone, whose bars covered
// it at the end of its kind, and there where there are more.
// `boxed` keeps the fonts in a box that scrolls, for a field of a form,
// where 36 of them would push the next field three screens down a phone.

// A tile's name and sample. One tile across, on a phone, they share a line,
// the sample at its end, so 36 fonts are a third shorter to scroll; in
// columns the sample is under the name. The tile is as tall before the
// pictures come as after, and 44px at least on a phone.
const FACE =
  "flex min-h-7 flex-wrap items-center justify-between gap-x-3 gap-y-1 @[20.75rem]:min-h-[2.375rem] @[20.75rem]:flex-col @[20.75rem]:flex-nowrap @[20.75rem]:items-start @[20.75rem]:justify-start @[20.75rem]:gap-y-1.5";

// An uploaded font's tile (#825). No picture of it was drawn ahead of time,
// so it's text in the font itself, once it's in sight: twenty of 2 MB were
// all fetched as the list opened. One whose file is gone says so where its
// sample would be (#1340): it was drawn in the standard font, as if that
// were the face.
function UploadedSpecimen({ id, name, sample, missing }: { id: FontId; name: string; sample: string; missing?: boolean }) {
  const tile = useRef<HTMLSpanElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    if (seen || missing || !tile.current) return;
    const watch = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) setSeen(true);
    });
    watch.observe(tile.current);
    return () => watch.disconnect();
  }, [seen, missing]);
  const face = seen ? { fontFamily: `${fontVar(id)}, system-ui, sans-serif` } : undefined;
  return (
    <>
      <span ref={tile} aria-hidden className="max-w-full min-w-0 text-base leading-tight [overflow-wrap:anywhere] text-ink-90" style={face}>
        {name}
      </span>
      {missing ? (
        <span className="text-xs text-ink-60">Its file can&apos;t be read</span>
      ) : (
        <span aria-hidden className="text-[0.8125rem] leading-none text-ink-55" style={face}>
          {sample}
        </span>
      )}
    </>
  );
}

export function FontPicker({
  label,
  value,
  onPick,
  lead,
  note,
  boxed = false,
}: {
  // What the fonts are for, naming the group: "Fonts for the text".
  label: string;
  // The font chosen, or null when it's the lead.
  value: FontId | null;
  onPick: (font: FontId) => void;
  lead?: { name: string; hint: string; onPick: () => void };
  note?: ReactNode;
  boxed?: boolean;
}) {
  const [query, setQuery] = useState("");
  const specimens = useFontSpecimens();
  const rove = useRovingFocus({ grid: true });
  const ids = useId();
  const q = query.trim();
  // The ones uploaded here (#825) come first: someone went to the trouble of
  // adding them.
  const uploaded = useUploadedFonts();
  const rows: { id: string; name: string; description: string; fonts: readonly { id: FontId; name: string; missing?: boolean }[] }[] = [
    {
      id: "uploaded",
      name: "Uploaded",
      description: "This site's own",
      fonts: uploaded.filter((f) => !q || uploadedMatches(f, q)).sort((a, b) => a.name.localeCompare(b.name)),
    },
    ...FONT_ROWS.map((row) => ({ ...row, fonts: row.fonts.filter((f) => !q || fontMatches(f, q)) })),
  ].filter((row) => row.fonts.length > 0);
  const found = rows.reduce((n, row) => n + row.fonts.length, 0);
  // As many across as fit with the widest name whole (nine ems of the
  // name's size, which scripts/font-specimens.mjs keeps a line within), so
  // every name is drawn at the one size and the faces can be told apart by
  // it: one across on a phone, where the builder leaves the picker under
  // 300px, and four beside its preview. Two fit from 20.75rem, which is
  // where FACE turns.
  const tiles = "grid grid-cols-[repeat(auto-fill,minmax(min(100%,10.125rem),1fr))] gap-2";

  // A box opens on the font chosen, as a list does. But where fonts were
  // uploaded, it opens on those unless one of them is chosen: one just added
  // was out of sight above the chosen one, as if it hadn't been. The field
  // the box is under says which is chosen.
  const start = uploaded.length > 0 && !uploaded.some((f) => f.id === value);
  const opensAtTop = useRef(start);
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = box.current;
    const tile = el?.querySelector('[aria-pressed="true"]');
    if (!boxed || !el || !tile || opensAtTop.current) return;
    el.scrollTop += tile.getBoundingClientRect().top - el.getBoundingClientRect().top - (el.clientHeight - tile.clientHeight) / 2;
  }, [boxed]);

  return (
    <div className="@container space-y-3">
      <label className="accent-focus-within flex h-11 items-center gap-2.5 rounded-lg border border-fg/10 bg-fg/5 px-3 transition-colors md:not-pointer-coarse:h-9">
        <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0 text-ink-60" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
          <circle cx="11" cy="11" r="7" />
          <path d="M20 20l-3.5-3.5" />
        </svg>
        <span className="sr-only">Search the fonts</span>
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          // Down goes to the fonts it found, and Enter picks the only one.
          // In the admin, Enter in a new item's field would add the item
          // (InPlaceEditor).
          onKeyDown={(e) => {
            if (e.key !== "Enter" && e.key !== "ArrowDown") return;
            e.preventDefault();
            if (e.key === "ArrowDown") box.current?.querySelector<HTMLElement>('[data-rove-item][tabindex="0"]')?.focus();
            else if (q && found === 1) onPick(rows[0].fonts[0].id);
          }}
          maxLength={40}
          placeholder="Search the fonts"
          className="h-full min-h-0 min-w-0 flex-1 bg-transparent text-base text-fg outline-none placeholder:text-ink-50 md:text-sm"
        />
      </label>
      {/* How many a search left, for a screen reader, which can't see the
          grid shorten. */}
      <p role="status" className={found === 0 ? "text-xs text-ink-60" : "sr-only"}>
        {q ? (found === 0 ? `No font matches “${q}”.` : `${found} ${found === 1 ? "font" : "fonts"} found.`) : ""}
      </p>
      {/* The box's padding is room for the chosen tile's tick, which stands
          out over its corner. */}
      <div ref={box} className={boxed ? "-mx-2 max-h-[min(26rem,60dvh)] overflow-y-auto overscroll-contain px-2 py-2" : undefined}>
        <div role="group" aria-label={label} {...rove.props} className="space-y-4">
          {rove.hint}
          {/* Across the picker, so what it says is whole: it's a different
              kind of choice from the fonts under it. */}
          {lead && !q && (
            <OptionCard selected={value === null} onClick={lead.onPick} name={lead.name} desc={lead.hint}>
              {null}
            </OptionCard>
          )}
          {rows.map((row) => {
            const rowLabel = `${ids}-${row.id}`;
            return (
              <div key={row.id} role="group" aria-labelledby={rowLabel} className="space-y-1.5">
                <div className="flex flex-wrap items-baseline gap-x-2">
                  {/* A heading, in the heading font: what a pick for the
                      headings does is seen where it's made. */}
                  <span id={rowLabel} className="type-heading text-sm font-semibold text-ink-70" style={HEADING_FACE}>
                    {row.name}
                  </span>
                  <span className="text-xs text-ink-40 md:text-[length:calc(11px*var(--text-grow))]">{row.description}</span>
                </div>
                <div className={tiles}>
                  {row.fonts.map((f) => (
                    <Fragment key={f.id}>
                      <OptionCard
                        selected={value === f.id}
                        onClick={() => onPick(f.id)}
                        name={f.name}
                        title={f.name}
                        label={
                          <span className={FACE}>
                            {isUploadedFontId(f.id) ? (
                              <UploadedSpecimen id={f.id} name={f.name} sample={specimens?.sample ?? ""} missing={f.missing} />
                            ) : specimens ? (
                              <>
                                <span className="max-w-full min-w-0">
                                  <FontSpecimen specimens={specimens} font={f.id} line="name" className="text-base text-ink-90" />
                                </span>
                                <FontSpecimen specimens={specimens} font={f.id} line="sample" className="text-[0.8125rem] text-ink-55" />
                              </>
                            ) : (
                              // Until the pictures have come, and if they can't,
                              // the name in words; the tile says it already.
                              <span aria-hidden className="max-w-full text-sm leading-snug text-ink-90">
                                {f.name}
                              </span>
                            )}
                          </span>
                        }
                      >
                        {null}
                      </OptionCard>
                      {note && f.id === value && <div className="col-span-full empty:hidden @[20.75rem]:order-last">{note}</div>}
                    </Fragment>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
