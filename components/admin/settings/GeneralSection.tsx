"use client";

import { useConfirm } from "../Confirm";
import Link from "next/link";
import { useId, type CSSProperties } from "react";
import type { ThemePack } from "@/lib/theme";
import { TIME_FORMATS, TIME_FORMAT_NAMES, WEEK_STARTS, WEEK_START_NAMES, type TimeFormat } from "@/lib/datetime";
import { OPEN_APPS, OPEN_APPS_NAMES } from "@/lib/open-apps";
import { clockLabel } from "@/lib/quiet-hours";
import type { Units } from "@/lib/weather";
import { DEFAULT_DENSITY, DENSITIES, VISITOR_THEMING, newParts, packByRef, packKey, type Density } from "@/lib/theme";
import { siteOwnType } from "@/lib/theme-schedule";
import { isShippedLook, siteBefore, siteRenewed, siteThemeKey } from "@/lib/site-theme";
import { Card, ControlRow, SelectField, TextField, ToggleRow, fieldLabelClasses } from "../ui";
import { ChipGroup } from "@/components/ChipGroup";
import { focusWhereLost } from "@/components/focusWhereLost";
import { buttonClasses } from "@/lib/buttons";
import IconField from "../IconField";
import { FontField } from "../FontField";
import { HEADING_FACE, displayFontVar, fontVar } from "@/lib/fonts";
import { typeScope } from "@/lib/theme-paint";
import { iconsEqual, iconsSummary, withIcons } from "@/lib/icon-style";
import { typographyEqual, withTypography, type Typography } from "@/lib/typography";
import { IconFields, LookIcons } from "@/components/theme-builder/IconFields";
import { HeadingFields, OwnTextSizeNote, TextSizeField } from "@/components/theme-builder/TypeFields";
import { WallpaperFields } from "@/components/theme-builder/WallpaperFields";
import { behind } from "@/components/theme-builder/ThemeTile";
import { isHidden } from "@/components/theme-builder/tuneNotes";
import { deepenForLight } from "@/components/scenes/color";
import { TimeZoneField } from "./TimeZoneField";
import { WallpaperLibrary } from "./WallpaperLibrary";
import { FontLibrary } from "./FontLibrary";
import StatusStyleCard from "./StatusStyleCard";
import type { SettingsDraft } from "./useSettingsDraft";

// The site's fonts as they go together, set as the site sets its type
// (#824): a section's label and a greeting as headings are, the text at its
// size, the numbers in their font, the temperature and the time as the site
// tells them (#1268). It shows a choice at once, and the page around the
// fields once it's saved, unless the admin wears a look of their own. Two
// samples only where light mode's differ.
function FontSample({ theme, units, timeFormat }: { theme: SettingsDraft["theme"]; units: Units; timeFormat: TimeFormat }) {
  const faces = {
    dark: { text: theme.font, heading: theme.headingFont, type: theme.typography },
    light: {
      text: theme.fontLight ?? theme.font,
      heading: theme.headingFontLight ?? theme.headingFont,
      type: theme.typographyLight ?? theme.typography,
    },
  };
  const one =
    faces.dark.text === faces.light.text && faces.dark.heading === faces.light.heading && typographyEqual(faces.dark.type, faces.light.type);
  const n = (figure: string) => <span className="tabular-nums">{figure}</span>;
  return (
    // For the eye: each field says its font's name.
    <div aria-hidden data-font-sample className={`grid gap-2 ${one ? "" : "sm:grid-cols-2"}`}>
      {(one ? (["dark"] as const) : (["dark", "light"] as const)).map((m) => {
        // The fonts and the type settings on the sample itself, so the
        // page's own don't reach inside it (lib/theme-paint.ts typeScope).
        const type = typeScope(faces[m].type);
        const style = {
          "--font-sans": fontVar(faces[m].text),
          "--font-heading": faces[m].heading ? displayFontVar(faces[m].heading) : "var(--font-sans)",
          ...type.style,
          fontFamily: "var(--font-sans), system-ui, sans-serif",
        } as CSSProperties;
        return (
          <div key={m} {...type.attrs} style={style} className="type-scope min-w-0 rounded-lg border border-fg/10 bg-fg/5 px-3 py-2.5 [overflow-wrap:anywhere]">
            {!one && <p className="mb-1 text-xs text-ink-60">{m === "dark" ? "Dark mode" : "Light mode"}</p>}
            <p className="section-label text-xs font-semibold tracking-[0.2em] text-ink-60" style={HEADING_FACE}>
              Favorites
            </p>
            <p className="type-heading text-lg font-semibold text-ink-90" style={HEADING_FACE}>
              Good evening
            </p>
            <p className="text-sm text-ink-70">
              Clear, {n(units === "metric" ? "24°" : "75°")} until {n(clockLabel("19:45", timeFormat))}. {n("16")} of {n("17")} apps are up.
            </p>
          </div>
        );
      })}
    </div>
  );
}

// Its two cards are two pages now (#584): General (the site's identity)
// and Site look (the default appearance). `only` says which this one is.
export default function GeneralSection({
  d,
  themePacks,
  only,
}: {
  d: SettingsDraft;
  themePacks: ThemePack[];
  only: "site" | "look";
}) {
  const {
    settings,
    setSettings,
    theme,
    updateTheme,
    applyDefaultTheme,
    applyLightDefault,
    applyLookOf,
  } = d;
  const confirm = useConfirm();
  // A look the admin made, which names no theme, is kept nowhere else: once a
  // theme takes its place it's gone (#1299), so it asks first, as My account
  // does (#760). Light mode's half is the same, unless a theme has it.
  // The look a new install starts in names none either, and is no one's.
  const custom = !packByRef(themePacks, theme.preset) && !isShippedLook(theme);
  const over = async (ref: string, light: boolean, apply: () => void) => {
    const name = packByRef(themePacks, ref)?.name;
    if (
      custom &&
      name &&
      !(light && theme.presetLight) &&
      !(await confirm({
        title: `Use ${name}?`,
        message: `The site's ${light ? "light " : ""}look now is one of your own, not one of the site's themes, and can't be brought back from here once replaced. If you still have it under Your themes on My account, Add to site themes there keeps it in this list.`,
        confirmLabel: `Use ${name}`,
        danger: true,
      }))
    )
      return;
    apply();
  };
  const schedule = settings.themeSchedule;
  const updateSchedule = (patch: Partial<typeof schedule>) =>
    setSettings({ ...settings, themeSchedule: { ...schedule, ...patch } });
  // A pack is stored by its gallery key (#395 for the schedule's phases,
  // #446 for the default theme), so a rename keeps it; one saved before keys
  // were stored names it, and still selects it here.
  const phasePackKey = (ref: string) => {
    const pack = packByRef(themePacks, ref);
    return pack ? packKey(pack) : "";
  };
  // The site's theme by the name Themes gives it: Default on a new install,
  // which names none (#937: Custom, here).
  const wornKey = siteThemeKey(theme, themePacks) ?? "";
  // One it still has as it was before an update (#1381): said here, as it's
  // the one that's chosen already. And one it has the new look of, which is
  // what choosing it again brings: with the way back.
  const before = siteBefore(theme, themePacks);
  const renewed = siteRenewed(theme, themePacks);
  const newLook = (which: "theme" | "light", id: string) => {
    const [old, now] = [before[which], renewed[which]];
    const pack = old ?? now;
    if (!pack) return null;
    const whole = which === "theme";
    const has = `${pack.name} has ${whole ? newParts(pack) : "new cards"} since 3.9`;
    return (
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-fg/10 bg-fg/5 px-3 py-2.5 text-xs text-ink-70">
        <p role="status" className="min-w-0 flex-1 basis-56 leading-relaxed">
          {old
            ? `${has}. ${whole ? "The site" : "Light mode"} still has the ones from before, until you change it here.${whole ? ` A board or a schedule set to ${pack.name} has the new ones already.` : ""}`
            : `${has}, and ${whole ? "the site" : "light mode"} has them.`}
        </p>
        <button
          type="button"
          className={buttonClasses("ghost", "sm")}
          onClick={() => {
            applyLookOf(which, old ? "now" : "before");
            // The button stays, for the other way, but where the theme has
            // since been given another card.
            focusWhereLost(() => document.getElementById(id));
          }}
        >
          {/* As a visitor's says it (ThemeBuilder). */}
          Use its {old ? "new look" : "look from before 3.9"}
          {!whole && " in light mode"}
        </button>
      </div>
    );
  };
  const [themeId, lightId] = [useId(), useId()];
  const modeOptions = (["system", "light", "dark"] as const).map((m) => ({ value: m, label: m }));
  // How the type is set (#824). Light mode follows the default's until it
  // has its own, which is every part of it at once: `{}` there is light set
  // standard under a default that isn't.
  const type = theme.typography ?? {};
  const setType = (patch: Typography) => updateTheme({ typography: withTypography(type, patch) ?? undefined });
  const ownLight = theme.typographyLight !== undefined;
  const typeLight = theme.typographyLight ?? {};
  // The density the site has and its own, and the default theme where it's
  // that theme's (#1297).
  const ownDensity = siteOwnType(theme, themePacks).density ?? DEFAULT_DENSITY;
  const defaultPack = theme.preset ? packByRef(themePacks, theme.preset) : undefined;
  const broughtDensity = ownDensity !== (theme.density ?? DEFAULT_DENSITY) && defaultPack?.density === theme.density ? defaultPack : undefined;
  // And whose its icons are (#832), the same way.
  const ownIcons = siteOwnType(theme, themePacks).icons;
  const broughtIcons = !iconsEqual(ownIcons, theme.icons) && iconsEqual(defaultPack?.icons, theme.icons) ? defaultPack : undefined;
  const setTypeLight = (patch: Typography) => updateTheme({ typographyLight: withTypography(typeLight, patch) ?? {} });
  return (
    <>
      {only === "site" && (
      <Card
        title="Site"
        intro="The name and icon in the browser tab, the address CtrlCenter is opened at, whether search engines may list it, the time zone its clocks and schedules keep, how times are written, the day weeks start on, and where apps open."
      >
        <TextField
          label="Page title"
          value={settings.title}
          onChange={(e) => setSettings({ ...settings, title: e.target.value })}
        />
        <IconField
          label="Favicon (slug or image URL)"
          name={settings.title || "favicon"}
          value={settings.favicon}
          onChange={(favicon) => setSettings({ ...settings, favicon })}
        />
        <TextField
          label="Site address"
          type="url"
          placeholder="https://home.example.com"
          value={settings.siteUrl}
          onChange={(e) => setSettings({ ...settings, siteUrl: e.target.value })}
          hint="Where you open CtrlCenter. An alert about an integration or a widget links to its page here; leave blank for no link."
        />
        <ToggleRow
          label="Ask search engines not to list this site"
          hint="Google, Bing and the like, if they can reach it. It hides nothing: whoever has the address still sees what's for everyone."
          checked={settings.hideFromSearchEngines}
          onChange={(hideFromSearchEngines) => setSettings({ ...settings, hideFromSearchEngines })}
        />
        <TimeZoneField value={settings.timezone} onChange={(timezone) => setSettings({ ...settings, timezone })} />
        <ControlRow label="Clock" hint="9:00 PM or 21:00, on the pages and in what CtrlCenter sends. Each person can choose their own under Preferences. A field you type a time into follows your browser.">
          <ChipGroup
            label="Clock"
            options={TIME_FORMATS.map((f) => ({ value: f, label: TIME_FORMAT_NAMES[f] }))}
            value={settings.timeFormat}
            onChange={(timeFormat) => setSettings({ ...settings, timeFormat })}
          />
        </ControlRow>
        <ControlRow label="Weeks start on" hint="On the calendar. Each person can choose their own under Preferences.">
          <ChipGroup
            label="Weeks start on"
            options={WEEK_STARTS.map((d) => ({ value: d, label: WEEK_START_NAMES[d] }))}
            value={settings.weekStart}
            onChange={(weekStart) => setSettings({ ...settings, weekStart })}
          />
        </ControlRow>
        <ControlRow label="Open apps in" hint="Apps, bookmarks and searches of the web. Each person can choose their own under Preferences. A kiosk always uses a new tab.">
          <ChipGroup
            label="Open apps in"
            options={OPEN_APPS.map((o) => ({ value: o, label: OPEN_APPS_NAMES[o] }))}
            value={settings.openApps}
            onChange={(openApps) => setSettings({ ...settings, openApps })}
          />
        </ControlRow>
      </Card>
      )}

      {only === "look" && (
      <>
      {/* Five cards, not one long one (#670): the theme, its fonts, its icons
          (#832), the wallpaper and the day-and-night schedule. */}
      <Card
        title="Theme"
        intro={
          <>
            The look visitors see before they choose their own. Edit the
            themes themselves on the{" "}
            <Link href="/admin/themes" className="underline underline-offset-2 hover:text-ink-80">
              Themes
            </Link>{" "}
            page.
          </>
        }
      >
        <SelectField
          id={themeId}
          label="Default theme"
          value={wornKey}
          onChange={(e) => {
            const ref = e.target.value;
            void over(ref, false, () => applyDefaultTheme(ref));
          }}
        >
          {!wornKey && (
            <option value="" disabled>
              Custom
            </option>
          )}
          {themePacks.map((p) => (
            <option key={packKey(p)} value={packKey(p)}>
              {p.name}
            </option>
          ))}
        </SelectField>

        {newLook("theme", themeId)}
        <SelectField
          id={lightId}
          label="Light mode look"
          value={phasePackKey(theme.presetLight ?? "")}
          onChange={(e) => {
            const ref = e.target.value;
            void over(ref, true, () => applyLightDefault(ref));
          }}
          hint={
            <>
              Give light mode another theme: its design, scene, colors, fonts and density. Icons are one set for both modes, the default theme&apos;s. Leave on{" "}
              <span className="text-ink-60">Same as default</span> to mirror
              the theme above.
            </>
          }
        >
          <option value="">Same as default</option>
          {themePacks.map((p) => (
            <option key={packKey(p)} value={packKey(p)}>
              {p.name}
            </option>
          ))}
        </SelectField>
        {newLook("light", lightId)}

        <ControlRow label="Default mode">
          <ChipGroup
            label="Default mode"
            capitalize
            shrink
            options={(["system", "light", "dark"] as const).map((m) => ({
              value: m,
              label: m,
            }))}
            value={theme.mode}
            onChange={(mode) => updateTheme({ mode })}
          />
        </ControlRow>

        {/* What visitors may change (#335); signed-in admins always may. */}
        <ControlRow
          label="Visitors can change"
          // As tall as the longest of them, so the cards under it stay where
          // they are as one is chosen (#1371).
          hint={
            <span className="grid">
              {VISITOR_THEMING.map((v) => (
                <span key={v.id} className={`[grid-area:1/1] ${v.id === settings.visitorTheming ? "" : "invisible"}`}>
                  {v.description}
                </span>
              ))}
            </span>
          }
        >
          <ChipGroup
            label="What visitors can change about the theme"
            shrink
            options={VISITOR_THEMING.map((v) => ({ value: v.id, label: v.name }))}
            value={settings.visitorTheming}
            onChange={(visitorTheming) => setSettings({ ...settings, visitorTheming })}
          />
        </ControlRow>

        <ControlRow label="Density" hint={`${
          broughtDensity ? `${broughtDensity.name} brings this one. The site's own, ${ownDensity}, is back with a theme that sets none.` : "A default theme can bring its own, which goes with it."
        }${
          // One control for both modes, and it shows dark's.
          theme.densityLight && theme.densityLight !== (theme.density ?? "comfortable") ? ` Light mode is ${theme.densityLight}, as its look has it.` : ""
        }`}>
          <ChipGroup
            label="Density"
            shrink
            options={DENSITIES.map((d) => ({ value: d.id, label: d.name }))}
            value={(theme.density ?? "comfortable") as Density}
            onChange={(density) =>
              // For both modes, a light theme's own included.
              updateTheme({ density: density === "comfortable" ? undefined : density, densityLight: undefined })
            }
          />
        </ControlRow>

        {/* The default look's page in each mode: its scene over its color, as
            a theme's preview draws it. It was a glow in the accent whatever
            the scene, or with none (#1371). */}
        <div data-look-strips className="grid grid-cols-2 gap-2">
          {(["dark", "light"] as const).map((m) => {
            const light = m === "light";
            const bg = light ? theme.backgroundLight ?? "#eceef3" : theme.background ?? "#06070d";
            const [from, to] = light
              ? [theme.accentFromLight ?? theme.accentFrom, theme.accentToLight ?? theme.accentTo].map((c) => `rgb(${deepenForLight(c)})`)
              : [theme.accentFrom, theme.accentTo];
            const scene = (light && theme.sceneLight) || theme.scene;
            const hidden = isHidden((light && theme.designLight) || theme.design, scene, (light ? theme.tuneLight ?? theme.tune : theme.tune)?.glow);
            return (
              <div
                key={m}
                className="flex h-12 items-end justify-start overflow-hidden rounded-lg p-1.5 ring-1 ring-fg/10 forced-color-adjust-none"
                style={{
                  ["--background" as string]: bg,
                  background: hidden ? bg : behind((light && theme.designLight) || theme.design, scene, from, to),
                }}
              >
                <span className="rounded bg-black/60 px-1 text-[9px] text-white capitalize">
                  {m}
                </span>
              </div>
            );
          })}
        </div>
      </Card>

      <Card
        title="Fonts"
        intro="The site's typefaces and how its type is set, until a visitor picks their own. Open a font to see them all, each in its own face."
      >
        <FontSample theme={theme} units={settings.weather.units} timeFormat={settings.timeFormat} />
        {/* A pack may carry fonts (#330) but most don't, so the default font
            is its own control beside the pack selects above. */}
        <FontField text numberFont={type.numberFont} label="Default font" value={theme.font} onChange={(font) => font && updateTheme({ font })} />

        <FontField
          text
          numberFont={(theme.typographyLight ?? type).numberFont}
          label="Light mode font"
          value={theme.fontLight}
          onChange={(fontLight) => updateTheme({ fontLight })}
          none={{ name: "Same as default", hint: "Light mode in the default font" }}
        />

        {/* The heading face (#330): titles and section headings in their own
            font, or the body's. */}
        <FontField
          label="Heading font"
          value={theme.headingFont}
          onChange={(headingFont) => updateTheme({ headingFont })}
          none={{ name: "Same as the body font", hint: "Headings in the body font too" }}
        />
        {/* A theme of someone's own set as the site's can bring one, which
            nothing here showed or changed. */}
        <FontField
          label="Light mode heading font"
          value={theme.headingFontLight}
          onChange={(headingFontLight) => updateTheme({ headingFontLight })}
          none={{ name: "Same as the heading font", hint: "Light mode follows the heading font above" }}
        />

        {/* How the type is set (#824): a font for the numbers, the text's
            size and the headings, with the fonts they go with. */}
        <FontField
          numbers
          label="Number font"
          value={type.numberFont}
          onChange={(numberFont) => setType({ numberFont })}
          none={{ name: "Same as the text", hint: "The clock, stats and counts in the text's font" }}
        />
        <ControlRow label="Text size" hint="For the text alone. The UI scale, in a board's layout editor, sizes everything.">
          <TextSizeField value={type} onChange={setType} />
        </ControlRow>
        <OwnTextSizeNote />
        <div className="flex flex-col gap-1.5 text-sm">
          <span className={fieldLabelClasses}>Headings</span>
          <HeadingFields value={type} onChange={setType} />
        </div>
        <ControlRow label="In light mode" hint="The number font, text size and headings of light mode.">
          <ChipGroup
            label="Light mode's number font, text size and headings"
            shrink
            options={[
              { value: "same", label: "Same as default" },
              { value: "own", label: "Its own" },
            ]}
            value={ownLight ? "own" : "same"}
            onChange={(v) => updateTheme({ typographyLight: v === "own" ? type : undefined })}
          />
        </ControlRow>
        {ownLight && (
          <>
            <FontField
              numbers
              label="Light mode number font"
              value={typeLight.numberFont}
              onChange={(numberFont) => setTypeLight({ numberFont })}
              none={{ name: "Same as the text", hint: "Light mode's numbers in its text's font" }}
            />
            <ControlRow label="Light mode text size">
              <TextSizeField value={typeLight} onChange={setTypeLight} label="Light mode text size" />
            </ControlRow>
            <div className="flex flex-col gap-1.5 text-sm">
              <span className={fieldLabelClasses}>Light mode headings</span>
              <HeadingFields value={typeLight} onChange={setTypeLight} prefix="Light mode" />
            </div>
          </>
        )}
      </Card>

      {/* Fonts of the admin's own (#825), under the ones they join. */}
      <Card
        title="Uploaded fonts"
        intro="Fonts of your own, beside the built-in ones wherever a font is chosen: in the card above, in the themes, and in the theme builder."
      >
        <FontLibrary theme={theme} themePacks={themePacks} />
      </Card>

      {/* How icons are drawn (#832), one set for both modes. */}
      <Card
        title="Icons"
        intro="How the icons of apps, bookmarks and integrations are drawn, in dark and light alike."
      >
        <LookIcons
          icons={theme.icons}
          dark={theme}
          light={{
            background: theme.backgroundLight,
            foreground: theme.foregroundLight,
            accentFrom: theme.accentFromLight ?? theme.accentFrom,
            accentTo: theme.accentToLight ?? theme.accentTo,
          }}
        />
        <IconFields value={theme.icons} onChange={(patch) => updateTheme({ icons: withIcons(theme.icons, patch) ?? undefined })} />
        <p className="text-xs text-ink-60">
          {broughtIcons
            ? `${broughtIcons.name} brings these. The site's own (${iconsSummary(ownIcons).join(", ").toLowerCase() || "standard"}) are back with a theme that sets none.`
            : "A default theme can bring its own, which go with it."}
        </p>
      </Card>

      <StatusStyleCard d={d} />

      {/* The site wallpaper (#333): behind every visitor's scene, for both
          modes unless the light look has one of its own. */}
      <Card
        title="Wallpaper"
        intro="An image behind every visitor's scene: one of the patterns CtrlCenter ships with, or your own."
      >
        <div className="flex flex-col gap-2">
          <span className={fieldLabelClasses}>Both modes</span>
          <WallpaperFields
            value={theme.wallpaper ?? null}
            onChange={(wp) => updateTheme({ wallpaper: wp ?? undefined })}
            idPrefix="site-wallpaper"
            canUpload
            compact
          />
        </div>
        <div className="flex flex-col gap-2">
          <span className={fieldLabelClasses}>
            Light mode
            <span className="block text-xs font-normal text-ink-45">
              None here keeps the wallpaper above in light mode too.
            </span>
          </span>
          <WallpaperFields
            value={theme.wallpaperLight ?? null}
            onChange={(wp) => updateTheme({ wallpaperLight: wp ?? undefined })}
            idPrefix="site-wallpaper-light"
            canUpload
            compact
          />
        </div>
        {/* Every wallpaper uploaded to the site, and what uses it (#339). */}
        <details className="text-sm">
          <summary className="cursor-pointer text-ink-60">Uploaded wallpapers</summary>
          <div className="mt-3">
            <WallpaperLibrary
              used={[theme.wallpaper?.src, theme.wallpaperLight?.src]}
              themePacks={themePacks}
            />
          </div>
        </details>
      </Card>

      {/* A day theme and a night theme by time of day (#336). */}
      <Card
        title="Day and night"
        intro="Switch the site between a day theme and a night theme from the gallery. Visitors' own choices still win, and they can turn it off."
        toggle={{
          checked: schedule.enabled,
          onChange: (enabled) => updateSchedule({ enabled }),
          label: "Switch the site theme by time of day",
        }}
      >
        {schedule.enabled && (
          <>
            <ControlRow label="Switch at">
              <ChipGroup
                label="When the theme switches"
                shrink
                options={[
                  { value: "sun", label: "Sunrise & sunset" },
                  { value: "fixed", label: "Fixed times" },
                ]}
                value={schedule.mode}
                onChange={(mode) => updateSchedule({ mode })}
              />
            </ControlRow>
            {schedule.mode === "sun" ? (
              <p className="text-xs text-ink-40">
                At the weather location ({settings.weather.latitude.toFixed(2)},{" "}
                {settings.weather.longitude.toFixed(2)}), set under General → Weather.
              </p>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <TextField
                  label="Day from"
                  type="time"
                  value={schedule.dayStart}
                  onChange={(e) => updateSchedule({ dayStart: e.target.value })}
                />
                <TextField
                  label="Night from"
                  type="time"
                  value={schedule.nightStart}
                  onChange={(e) => updateSchedule({ nightStart: e.target.value })}
                />
              </div>
            )}
            <div className="grid grid-cols-2 gap-2">
              <SelectField
                label="Day theme"
                value={phasePackKey(schedule.day)}
                onChange={(e) => updateSchedule({ day: e.target.value })}
              >
                <option value="">The default theme</option>
                {themePacks.map((p) => (
                  <option key={packKey(p)} value={packKey(p)}>
                    {p.name}
                  </option>
                ))}
              </SelectField>
              <SelectField
                label="Night theme"
                value={phasePackKey(schedule.night)}
                onChange={(e) => updateSchedule({ night: e.target.value })}
              >
                <option value="">The default theme</option>
                {themePacks.map((p) => (
                  <option key={packKey(p)} value={packKey(p)}>
                    {p.name}
                  </option>
                ))}
              </SelectField>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <SelectField
                label="Day mode"
                value={schedule.dayMode ?? ""}
                onChange={(e) =>
                  updateSchedule({ dayMode: (e.target.value || undefined) as typeof schedule.dayMode })
                }
              >
                <option value="">The default mode</option>
                {modeOptions.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </SelectField>
              <SelectField
                label="Night mode"
                value={schedule.nightMode ?? ""}
                onChange={(e) =>
                  updateSchedule({ nightMode: (e.target.value || undefined) as typeof schedule.nightMode })
                }
              >
                <option value="">The default mode</option>
                {modeOptions.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </SelectField>
            </div>
          </>
        )}
      </Card>
      </>
      )}
    </>
  );
}
