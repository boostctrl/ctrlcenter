"use client";

import { useLookPrefs } from "@/components/PrefsProvider";
import { ChipGroup } from "@/components/ChipGroup";
import ThemeBuilder from "@/components/ThemeBuilder";
import { densitySetBy } from "@/components/theme-builder/wornTheme";
import { DENSITIES, type ThemePack, type VisitorTheming } from "@/lib/theme";
import type { SiteThemeTile } from "@/lib/site-theme";
import type { Promote } from "@/lib/prefs";
import { TEXT_SIZES, type TextSize } from "@/lib/typography";
import { Row } from "./Row";

// Your look (#638): the mode, motion, text size (#824) and density at the
// top, then the theme. What may be changed follows the site's theming
// policy (#335): an admin, anything. Motion and the text size are the
// reader's own whatever the theme, so they're offered under every policy.
export default function LookSection({
  packs,
  policy,
  promote,
  siteTheme,
}: {
  packs: ThemePack[];
  policy: VisitorTheming;
  promote?: Promote;
  siteTheme?: SiteThemeTile;
}) {
  const look = useLookPrefs();
  const { theme, setTheme, reduceMotion, setReduceMotion, textSize, setTextSize, themeSchedule, resolvedMode, densityFor, setDensity } = look;
  const density = densityFor(resolvedMode);
  // The theme the density is from, where the one worn has its own (#1297).
  const setBy = densitySetBy(look, packs, resolvedMode);
  const inBoth = setBy === densitySetBy(look, packs, resolvedMode === "dark" ? "light" : "dark");
  return (
    <>
      {policy !== "none" && (
        <Row at="mode" label="Mode" hint="Light, dark, or follow your device.">
          <ChipGroup
            label="Mode"
            size="md"
            fit
            options={[
              { value: "system", label: "System" },
              { value: "light", label: "Light" },
              { value: "dark", label: "Dark" },
            ]}
            value={theme}
            onChange={setTheme}
          />
        </Row>
      )}
      <Row at="motion" label="Motion" hint="Reduced stills the scene behind the page and the surface animations, whatever the theme says.">
        <ChipGroup
          label="Motion"
          size="md"
          fit
          options={[
            { value: "theme", label: "As themed" },
            { value: "reduce", label: "Reduced" },
          ]}
          value={reduceMotion ? "reduce" : "theme"}
          onChange={(v) => setReduceMotion(v === "reduce")}
        />
      </Row>
      {/* The text's size (#824): the reader's own, as Motion is. It's used
          whatever the theme, in both modes, and is no part of one, so
          choosing it changes no theme. */}
      <Row at="text-size" label="Text size" hint="How large the text is on your pages, whatever the theme says. Paddings and icons keep their size.">
        <ChipGroup<TextSize | "theme">
          label="Text size"
          size="md"
          fit
          options={[{ value: "theme", label: "As themed" }, ...TEXT_SIZES.map((x) => ({ value: x.id, label: x.name }))]}
          value={textSize ?? "theme"}
          onChange={(v) => setTextSize(v === "theme" ? null : v)}
        />
      </Row>
      {/* The site's day/night schedule (#336): follow it, or keep the
          site's usual theme under your own choices. */}
      {themeSchedule && policy !== "none" && (
        <Row
          label="Day and night"
          hint={`This site switches its theme by time of day; it's ${themeSchedule.phase} now. Off keeps the site's usual theme under your own choices.`}
        >
          <ChipGroup
            label="Day and night theme"
            size="md"
            fit
            options={[
              { value: "follow", label: "Follow the site" },
              { value: "off", label: "Off" },
            ]}
            value={themeSchedule.follow ? "follow" : "off"}
            onChange={(v) => themeSchedule.setFollow(v === "follow")}
          />
        </Row>
      )}
      {policy === "all" && (
        <Row
          at="density"
          label="Density"
          hint={
            setBy
              ? `How much room there is around everything. ${setBy} sets it${inBoth ? "" : ` in ${resolvedMode} mode`}; choose one here to have your own in both modes.`
              : "How much room there is around everything, in both modes. Compact fits more on a phone."
          }
        >
          <ChipGroup
            label="Density"
            size="md"
            fit
            options={DENSITIES.map((d) => ({ value: d.id, label: d.name }))}
            value={density}
            onChange={(d) => {
              setDensity(d, "dark");
              setDensity(d, "light");
            }}
          />
        </Row>
      )}
      {policy === "none" ? (
        <Row label="Theme" hint="The look of this site is set by its admin and can't be changed here." />
      ) : (
        // The builder names itself. The admin session unlocks "set as site
        // theme" on saved themes; the current default's mode rides along so
        // promotion keeps it.
        <Row at="theme">
          <ThemeBuilder packs={packs} policy={policy} promote={promote} siteTheme={siteTheme} />
        </Row>
      )}
    </>
  );
}
