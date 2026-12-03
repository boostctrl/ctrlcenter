"use client";

import { useLookPrefs } from "@/components/PrefsProvider";
import { ChipGroup } from "@/components/ChipGroup";
import ThemeBuilder from "@/components/ThemeBuilder";
import { DENSITIES, type ThemePack, type VisitorTheming } from "@/lib/theme";
import { Row } from "./Row";

// Your look (#638): the mode, motion and density at the top, then the
// theme. What may be changed follows the site's theming policy (#335): an
// admin, anything.
export default function LookSection({
  packs,
  policy,
  promote,
}: {
  packs: ThemePack[];
  policy: VisitorTheming;
  promote?: { siteMode: "system" | "light" | "dark" };
}) {
  const { theme, setTheme, reduceMotion, setReduceMotion, themeSchedule, resolvedMode, densityFor, setDensity } = useLookPrefs();
  const density = densityFor(resolvedMode);
  return (
    <>
      {policy !== "none" && (
        <Row label="Mode" hint="Light, dark, or follow your device.">
          <ChipGroup
            label="Mode"
            size="md"
            fit
            capitalize
            options={(["system", "light", "dark"] as const).map((m) => ({ value: m, label: m }))}
            value={theme}
            onChange={setTheme}
          />
        </Row>
      )}
      <Row label="Motion" hint="Reduced stills the scene behind the page and the surface animations, whatever the theme says.">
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
        <Row label="Density" hint="How much room there is around everything, in both modes. Compact fits more on a phone.">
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
        <Row>
          <ThemeBuilder packs={packs} policy={policy} promote={promote} />
        </Row>
      )}
    </>
  );
}
