"use client";

import Link from "next/link";
import type { ThemePack } from "@/lib/theme";
import { FONTS, fontVar, type FontId } from "@/lib/fonts";
import { DENSITIES, VISITOR_THEMING, packByRef, packKey, type Density } from "@/lib/theme";
import { Card, ControlRow, SelectField, TextField, controlClasses, fieldLabelClasses } from "../ui";
import { ChipGroup } from "@/components/ChipGroup";
import IconField from "../IconField";
import { WallpaperFields } from "@/components/theme-builder/WallpaperFields";
import { WallpaperLibrary } from "./WallpaperLibrary";
import type { SettingsDraft } from "./useSettingsDraft";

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
  } = d;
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
  const modeOptions = (["system", "light", "dark"] as const).map((m) => ({ value: m, label: m }));
  return (
    <>
      {only === "site" && (
      <Card
        title="Site"
        intro="The name and icon in the browser tab, the address CtrlCenter is opened at, and the time zone its clocks and schedules keep."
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
          hint="Where you open CtrlCenter. An alert about a widget links to its board here; leave blank for no link."
        />
        <label className="flex flex-col gap-1.5 text-sm">
          <span className={fieldLabelClasses}>Default time zone</span>
          <input
            list="settings-tz"
            value={settings.timezone}
            onChange={(e) =>
              setSettings({ ...settings, timezone: e.target.value })
            }
            placeholder="Search a time zone…"
            className={controlClasses}
          />
        </label>
      </Card>
      )}

      {only === "look" && (
      <>
      {/* Four cards, not one long one (#670): the theme, its fonts, the
          wallpaper and the day-and-night schedule. */}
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
          label="Default theme"
          value={phasePackKey(theme.preset ?? "")}
          onChange={(e) => applyDefaultTheme(e.target.value)}
        >
          {!packByRef(themePacks, theme.preset) && (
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

        <SelectField
          label="Light mode look"
          value={phasePackKey(theme.presetLight ?? "")}
          onChange={(e) => applyLightDefault(e.target.value)}
          hint={
            <>
              Give light mode its own design, scene &amp; colors — leave on{" "}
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
          hint={VISITOR_THEMING.find((v) => v.id === settings.visitorTheming)?.description}
        >
          <ChipGroup
            label="What visitors can change about the theme"
            shrink
            options={VISITOR_THEMING.map((v) => ({ value: v.id, label: v.name }))}
            value={settings.visitorTheming}
            onChange={(visitorTheming) => setSettings({ ...settings, visitorTheming })}
          />
        </ControlRow>

        <ControlRow label="Density">
          <ChipGroup
            label="Density"
            shrink
            options={DENSITIES.map((d) => ({ value: d.id, label: d.name }))}
            value={(theme.density ?? "comfortable") as Density}
            onChange={(density) =>
              updateTheme({ density: density === "comfortable" ? undefined : density })
            }
          />
        </ControlRow>

        {/* Preview of the default look's dark + light surfaces with the accent. */}
        <div className="grid grid-cols-2 gap-2">
          {(["dark", "light"] as const).map((m) => {
            const bg =
              m === "light"
                ? theme.backgroundLight ?? "#eceef3"
                : theme.background ?? "#06070d";
            return (
              <div
                key={m}
                className="flex h-12 items-end justify-start overflow-hidden rounded-lg p-1.5 ring-1 ring-fg/10"
                style={{
                  background: `radial-gradient(120% 100% at 50% -10%, ${theme.accentFrom}, transparent 60%), ${bg}`,
                }}
              >
                <span className="rounded bg-black/20 px-1 text-[9px] text-white/80 capitalize">
                  {m}
                </span>
              </div>
            );
          })}
        </div>
      </Card>

      <Card
        title="Fonts"
        intro="The site's typefaces until a visitor picks their own. Each one shows in the list in its own face."
      >
        {/* A pack may carry fonts (#330) but most don't, so the default font
            is its own control beside the pack selects above. Each option
            renders in its own face (every font is loaded up front in the
            root layout, so the variables exist here too). */}
        <SelectField
          label="Default font"
          value={theme.font}
          onChange={(e) => updateTheme({ font: e.target.value as FontId })}
          style={{ fontFamily: fontVar(theme.font) }}
        >
          {FONTS.map((f) => (
            <option key={f.id} value={f.id} style={{ fontFamily: fontVar(f.id) }}>
              {f.name}
            </option>
          ))}
        </SelectField>

        <SelectField
          label="Light mode font"
          value={theme.fontLight ?? ""}
          onChange={(e) =>
            updateTheme({
              fontLight: (e.target.value || undefined) as FontId | undefined,
            })
          }
          style={
            theme.fontLight
              ? { fontFamily: fontVar(theme.fontLight) }
              : undefined
          }
        >
          <option value="">Same as default</option>
          {FONTS.map((f) => (
            <option key={f.id} value={f.id} style={{ fontFamily: fontVar(f.id) }}>
              {f.name}
            </option>
          ))}
        </SelectField>

        {/* The heading face (#330): titles and section headings in their own
            font, or the body's. */}
        <SelectField
          label="Heading font"
          value={theme.headingFont ?? ""}
          onChange={(e) =>
            updateTheme({
              headingFont: (e.target.value || undefined) as FontId | undefined,
            })
          }
          style={theme.headingFont ? { fontFamily: fontVar(theme.headingFont) } : undefined}
        >
          <option value="">Same as the body font</option>
          {FONTS.map((f) => (
            <option key={f.id} value={f.id} style={{ fontFamily: fontVar(f.id) }}>
              {f.name}
            </option>
          ))}
        </SelectField>

      </Card>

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
