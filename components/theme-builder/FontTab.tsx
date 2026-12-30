"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { DEFAULT_FONT, asHeadingsNote, asNumbersNote, asTextNote, fontName, fontVar, goneFontNote, isDisplayFont, type FontId } from "@/lib/fonts";
import { adminPage } from "@/lib/admin-nav";
import { settingsCardId } from "@/lib/nav";
import { DENSITIES } from "@/lib/theme";
import { TEXT_SIZES, withTypography, type Typography } from "@/lib/typography";
import { buttonClasses } from "@/lib/buttons";
import { useRovingFocus } from "@/components/useRovingFocus";
import { useUploadedFonts } from "@/components/UploadedFonts";
import { ChipGroup } from "../ChipGroup";
import { FontPicker } from "./FontPicker";
import { SectionHeading } from "./SectionHeading";
import { HeadingFields, OwnTextSizeNote } from "./TypeFields";
import { fontFailedNote, useFontFailed } from "./useFontFailed";
import type { Mode } from "../prefs/themeApply";
import type { ThemeDraft } from "./useThemeDraft";

// The Font tab (#823): the typefaces of a theme, its text's, its headings'
// and its numbers' (#824), then the fonts to pick from, then the density.
// One picker serves them all: the row at the top says which it's setting.
// Two grids of 36 made the tab some 60 tiles long, and what takes a font is
// one more of the row, not one more grid. How each is set is with its font
// (#824): the text's size, the headings' weight, spacing and case.

// What a typeface is for, as the row names it.
type Part = "text" | "headings" | "numbers";

const PARTS: { id: Part; name: string; what: string }[] = [
  { id: "text", name: "Text", what: "Everything but the headings" },
  { id: "headings", name: "Headings", what: "Titles and section names" },
  { id: "numbers", name: "Numbers", what: "The clock, stats and counts" },
];

const PICK: Record<Part, { eyebrow: string; label: string }> = {
  text: { eyebrow: "Choose the text's font", label: "Fonts for the text" },
  headings: { eyebrow: "Choose the headings' font", label: "Fonts for the headings" },
  numbers: { eyebrow: "Choose the numbers' font", label: "Fonts for the numbers" },
};

export default function FontTab({ d, canUpload = false }: { d: ThemeDraft; canUpload?: boolean }) {
  const { fontFor, setFont, defaultFontFor, headingFontFor, setHeadingFont, densityFor, setDensity, typographyFor, defaultTypographyFor, setTypography, editMode } = d;
  const [part, setPart] = useState<Part>("text");
  const rove = useRovingFocus();
  const uploaded = useUploadedFonts();
  const nameOf = (font: FontId) => fontName(font, uploaded);
  const text = fontFor(editMode);
  const heading = headingFontFor(editMode);
  const density = densityFor(editMode);
  // The mode's type settings, and one part of them set. Once that leaves
  // them all standard it's "none", which holds over a site default's; where
  // the site's are standard too, it's no choice at all.
  const type = typographyFor(editMode) ?? {};
  const setType = (patch: Typography) => setTypography(withTypography(type, patch) ?? (defaultTypographyFor(editMode) ? "none" : null), editMode);
  const numbers = type.numberFont ?? null;
  const failed = { text: useFontFailed(text), headings: useFontFailed(heading ?? text), numbers: useFontFailed(numbers ?? text) };
  // An uploaded font that isn't here, or whose file isn't, couldn't be
  // downloaded either, and loading the page again won't bring it.
  const trouble = (p: Part, font: FontId) => goneFontNote(font, uploaded) ?? (failed[p] ? fontFailedNote(font, nameOf(font)) : "");
  // Said by the part, and by the font pressed too, which can be screens below
  // it, and heard (#1353).
  const picked = part === "text" ? text : part === "headings" ? heading : numbers;
  const failedNote = picked !== null ? trouble(part, picked) : "";
  const display = isDisplayFont(text);
  // What the text of each look was in before a display face: a theme's own
  // font, or one picked here.
  const [before, setBefore] = useState<Partial<Record<Mode, FontId>>>({});
  const pickText = (font: FontId) => {
    if (!display) setBefore({ ...before, [editMode]: text });
    setFont(font, editMode);
  };
  // A display face as the text can go where it's made for: the headings,
  // with the text back in what it was, or else in the site's font, or the
  // app's when the site's is a display face too.
  const site = defaultFontFor(editMode);
  const back = before[editMode] ?? (isDisplayFont(site) ? DEFAULT_FONT : site);
  const headingsButton = useRef<HTMLButtonElement>(null);
  const toHeadings = () => {
    setHeadingFont(text, editMode);
    setFont(back, editMode);
    setPart("headings");
    // The button pressed goes with the text's picker.
    headingsButton.current?.focus();
  };
  const said = asTextNote(text, numbers);
  const failedLine = failedNote && <p className="pt-1 text-xs text-ink-60">{failedNote}</p>;
  const textNote = said && (
    <div className="space-y-2 pt-1">
      <p className="text-xs text-ink-60">
        {said}
        {display && ` Used for the headings instead, it leaves the text in ${nameOf(back)}.`}
      </p>
      {display && (
        <button type="button" onClick={toHeadings} className={`${buttonClasses("ghost", "sm")} w-fit`}>
          Use it for the headings instead
        </button>
      )}
    </div>
  );
  return (
    <div role="tabpanel" id="tb-panel-font" aria-labelledby="tb-tab-font" className="space-y-6">
      <section aria-labelledby="tb-font-pair" className="@container space-y-3">
        <SectionHeading id="tb-font-pair" eyebrow="Typefaces">
          The text of your {editMode} theme, its headings and its numbers. Choose which to set, then a font.
        </SectionHeading>
        {/* Which of the two the picker sets, each showing its font in use.
            One Tab stop, on the one being set (#795). Side by side where a
            font's name fits beside the other; one under the other on a
            phone. */}
        <div role="group" aria-label="Which font to set" {...rove.props} className="grid grid-cols-1 gap-2 @[22rem]:grid-cols-2 @[36rem]:grid-cols-3">
          {rove.hint}
          {PARTS.map((p) => {
            const font = p.id === "text" ? text : ((p.id === "headings" ? heading : numbers) ?? text);
            const same = p.id === "headings" ? heading === null : p.id === "numbers" && numbers === null;
            const on = part === p.id;
            return (
              <button
                key={p.id}
                ref={p.id === "headings" ? headingsButton : undefined}
                type="button"
                data-rove-item
                aria-pressed={on}
                onClick={() => setPart(p.id)}
                title={p.what}
                className={`marks-chosen flex min-h-11 min-w-0 flex-col gap-0.5 rounded-lg border px-3 py-2 text-left transition-colors ${
                  on ? "border-[color:var(--accent-from)] bg-fg/5" : "border-fg/10 hover:border-fg/30"
                }`}
              >
                <span className={`text-[10px] font-semibold tracking-[0.15em] section-label ${on ? "text-ink-70" : "text-ink-50"}`}>{p.name}</span>
                <span className="block text-base leading-snug [overflow-wrap:anywhere] text-ink-90" style={{ fontFamily: `${fontVar(font)}, system-ui, sans-serif` }}>
                  {nameOf(font)}
                </span>
                {same && <span className="text-xs text-ink-50 md:text-[length:calc(11px*var(--text-grow))]">Same as the text</span>}
                {!same && trouble(p.id, font) && <span className="text-xs text-ink-60">{trouble(p.id, font)}</span>}
                {/* The figures themselves, in the font chosen for them. */}
                {p.id === "numbers" && !same && (
                  <span aria-hidden className="text-xs text-ink-60 tabular-nums" style={{ fontFamily: `${fontVar(font)}, system-ui, sans-serif` }}>
                    12:45 · 99.98%
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </section>

      {/* How the chosen part is set (#824), with its font: the text's size,
          the headings' weight, spacing and case. The numbers have a font
          alone. */}
      {part === "text" && (
        <section aria-labelledby="tb-font-size" className="space-y-2">
          <SectionHeading id="tb-font-size" eyebrow="Text size">
            {TEXT_SIZES.find((x) => x.id === (type.textSize ?? "standard"))?.description}. Paddings and icons keep their size.
          </SectionHeading>
          <ChipGroup
            label="Text size"
            fit
            options={TEXT_SIZES.map((x) => ({ value: x.id, label: x.name }))}
            value={type.textSize ?? "standard"}
            onChange={(textSize) => setType({ textSize })}
          />
          <OwnTextSizeNote account />
        </section>
      )}
      {part === "headings" && (
        <section aria-labelledby="tb-font-headings" className="space-y-2">
          <SectionHeading id="tb-font-headings" eyebrow="Headings">
            How titles and section names are set, in whichever font.
          </SectionHeading>
          <HeadingFields value={type} onChange={setType} />
          {asHeadingsNote(heading ?? text) && <p className="pt-1 text-xs text-ink-60">{asHeadingsNote(heading ?? text)}</p>}
        </section>
      )}

      <p role="status" className="sr-only">
        {failedNote}
      </p>
      <section aria-labelledby="tb-font-pick" className="space-y-3">
        <SectionHeading id="tb-font-pick" eyebrow={PICK[part].eyebrow}>
          {part === "numbers"
            ? "For the clock, stats and counts, with figures of one width where the font has them. Each is shown in its own face."
            : "Each is shown in its own face. Picking one applies it at once."}
          {canUpload && (
            <>
              {" "}
              A font of your own is added on{" "}
              <Link href={`${adminPage("look").href}#${settingsCardId("Uploaded fonts")}`} className="underline underline-offset-2 hover:text-fg">
                Site look
              </Link>
              .
            </>
          )}
        </SectionHeading>
        {part === "text" ? (
          <FontPicker
            key="text"
            label={PICK.text.label}
            value={text}
            onPick={pickText}
            note={
              <>
                {failedLine}
                {textNote}
              </>
            }
          />
        ) : part === "headings" ? (
          <FontPicker
            key="headings"
            label={PICK.headings.label}
            value={heading}
            onPick={(f) => setHeadingFont(f, editMode)}
            lead={{ name: "Same as the text", hint: `Headings in ${nameOf(text)} too`, onPick: () => setHeadingFont("body", editMode) }}
            note={failedLine}
          />
        ) : (
          <FontPicker
            key="numbers"
            label={PICK.numbers.label}
            value={numbers}
            onPick={(numberFont) => setType({ numberFont })}
            lead={{ name: "Same as the text", hint: `Numbers in ${nameOf(text)} too`, onPick: () => setType({ numberFont: undefined }) }}
            note={
              <>
                {failedLine}
                {numbers && asNumbersNote(numbers) && <p className="pt-1 text-xs text-ink-60">{asNumbersNote(numbers)}</p>}
              </>
            }
          />
        )}
      </section>

      {/* Density (#330): every padding and gap scales, text doesn't. */}
      <section aria-labelledby="tb-font-density" className="space-y-2 border-t border-fg/10 pt-5">
        <SectionHeading id="tb-font-density" eyebrow="Density">
          {DENSITIES.find((x) => x.id === density)?.description}. Paddings and gaps scale; text keeps its size.
        </SectionHeading>
        <ChipGroup
          label="Density"
          fit
          options={DENSITIES.map((x) => ({ value: x.id, label: x.name }))}
          value={density}
          onChange={(v) => setDensity(v, editMode)}
        />
      </section>
    </div>
  );
}
