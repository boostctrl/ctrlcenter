import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { getSettings } from "@/lib/config";
import { readConfigAs, readPublicConfig } from "@/lib/api-auth";
import { DEFAULT_UI_SCALE } from "@/lib/layout";
import { resolveIconUrl } from "@/lib/icons";
import { serializeForScript } from "@/lib/serialize";
import {
  DENSITY_IDS,
  DESIGN_IDS,
  SCENE_IDS,
  packFields,
  packKey,
  resolveThemeGallery,
  type VisitorTheming,
} from "@/lib/theme";
import { weatherPlace } from "@/lib/schema/widgets";
import { inlineThemeScript } from "@/lib/theme-paint";
import { accountPrefsScript } from "@/lib/account-prefs-keys";
import { PREFS_KEY, firstPrefsOf } from "@/lib/prefs";
import { OWN_PREFS_COOKIE, VISITORS, readOwnPrefsCookie, readWaitingPrefsCookie } from "@/lib/own-prefs-cookie";
import { ownPrefsMark } from "@/lib/own-prefs-mark";
import { readStoredPrefs, startBoardOf } from "@/lib/account-prefs";
import { boardDefaultTheme, boardForPath } from "@/lib/board-theme";
import { startWorthOpening } from "@/lib/nav";
import { viewAsPath } from "@/lib/what-they-see";
import { siteLookOf } from "@/components/prefs/siteLook";
import { FONT_IDS } from "@/lib/fonts";
import { uploadedFontCss, uploadedFontNames } from "@/lib/uploaded-fonts";
import { markMissingFonts } from "@/lib/uploads";
import { PrefsProvider } from "@/components/PrefsProvider";
import { UploadedFontsProvider } from "@/components/UploadedFonts";
import IconTones from "@/components/IconTones";
import SceneLayer from "@/components/scenes/SceneLayer";
import AnnouncementBanner from "@/components/AnnouncementBanner";
import { HeldBack } from "@/components/useHeldPage";
import { fontVariables } from "./fonts";
import "./font-letters.css";
import "./globals.css";

export async function generateMetadata(): Promise<Metadata> {
  const settings = await getSettings();
  // The browser-tab favicon: a configured value (icon slug, bundled local icon,
  // or URL) when set, else the bundled default served from /public. We emit it
  // here rather than via the app/ file conventions (app/favicon.ico,
  // app/icon.svg) on purpose: those conventions always render their own <link>
  // tags that take precedence over metadata, so a configured favicon would never
  // win. Keeping the default in /public means this is the only icon link.
  const favicon =
    (settings.favicon && resolveIconUrl(settings.favicon)) || "/icon.svg";
  return {
    title: settings.title || "Home",
    description: "Personal dashboard",
    icons: { icon: favicon },
    ...(settings.hideFromSearchEngines && { robots: { index: false, follow: false } }),
  };
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // The settings and, for the theming policy (#335), whether this is an
  // admin: admins are never limited, so the policy the page carries is the
  // effective one for this visitor.
  const { config, isAdmin, viewer, access } = await readPublicConfig();
  const settings = config.settings;
  const weather = settings.weather;
  const visitorTheming: VisitorTheming = isAdmin ? "all" : settings.visitorTheming;
  const { defaultTheme: siteTheme, schedule, packs } = siteLookOf(settings, config.themes);
  // Per-request CSP nonce from the proxy, so our inline theme script is allowed
  // without script-src 'unsafe-inline'. Reading headers() also opts pages into
  // dynamic rendering, which is required for a per-request nonce to match.
  const requestHeaders = await headers();
  const nonce = requestHeaders.get("x-nonce") ?? undefined;
  // A hidden pack can be a board's too.
  const gallery = resolveThemeGallery(config.themes).map((r) => r.pack);
  // A board's own theme (#337), when the request shows a board that pins
  // one: it stands in for the site theme on that page, schedule included
  // (the pin is the board's whole look). The proxy passes the path along.
  // It paints the first load and seeds PrefsProvider's board theme, which
  // BoardTheme clears on the way out — never the site default, since this
  // layout doesn't re-render on a client-side move and the pin then stayed
  // on every page after it (#385).
  // `/` is a member's start board when they chose one (#643).
  // View as (#786) is a member's board, picked as they'd see it.
  const pathname = requestHeaders.get("x-pathname");
  const viewAs = isAdmin ? viewAsPath(pathname) : null;
  const as = viewAs ? await readConfigAs(viewAs.account) : null;
  const board =
    viewAs && as
      ? boardForPath(viewAs.path, as.config.boards, as.viewer, null)
      : boardForPath(pathname, config.boards, viewer, startWorthOpening(config, access, await startBoardOf(viewer)));
  const pinned = board?.theme ? boardDefaultTheme(settings.theme, board, gallery) : null;

  // Apply the effective theme before first paint — imperatively, so React never
  // controls the <html> color variables (which would otherwise clobber it on
  // hydration). The script is the shared theme resolver's own source
  // (lib/theme-paint.ts, #325), run against localStorage and the serialized
  // site default: precedence (visitor wins, then the admin default theme), the
  // --scene-* deepen for light, the --accent-fg contrast pick and the per-theme
  // ink lift are therefore exactly what PrefsProvider paints after hydration.
  // Runs in <head>, before there's a body to paint.
  // serializeForScript (not raw JSON.stringify) escapes `<`/`>`/`&` so a config
  // string value like a `preset` of `</script>…` can't break out of this inline
  // script and inject HTML into the page served to every visitor.
  // Under "themes only" the script needs the site's themes, since what's
  // stored is a chosen pack's name; otherwise just the policy rides along.
  const themeScript = inlineThemeScript(
    // A pinned board's theme stands in for the site default here, and shows
    // whatever the visitor's schedule switch says (as in PrefsProvider), so
    // no unscheduled theme rides along with it.
    serializeForScript({
      ...(pinned ?? siteTheme),
      policy: visitorTheming,
      ...(visitorTheming === "packs" ? { packs: packs.map((p) => ({ ...packFields(p), key: packKey(p) })) } : {}),
      ...(schedule && !pinned ? { unscheduled: schedule.base } : {}),
    }),
    {
    design: DESIGN_IDS,
    scene: SCENE_IDS,
    font: FONT_IDS,
    density: DENSITY_IDS,
    }
  );

  // A signed-in account's preferences (#637): its copy goes into this
  // browser's storage before the theme script reads it, so the first paint
  // is the account's; a visitor's page puts back the visitor's own choices
  // if an account had been signed in here. A person's stored strings only
  // ever reach their own page, escaped like the defaults above.
  const account = viewer && !viewer.token ? { id: viewer.account.id, name: viewer.account.name, mark: await ownPrefsMark(viewer.account.id), admin: isAdmin } : null;
  // A copy that couldn't be read (#654) isn't taken for none: the page
  // leaves this browser's alone and doesn't sync. With when each of its
  // keys last changed (#1055), so a change that waited here can tell it's
  // older than one made since elsewhere.
  const read = account ? await readStoredPrefs(account.id).catch(() => undefined) : null;
  const stored = read === undefined ? undefined : (read?.values ?? null);
  const prefsScript = accountPrefsScript(
    serializeForScript({
      id: account?.id ?? null,
      values: stored ?? null,
      ...(account ? { changed: read?.changed ?? {} } : {}),
      ...(stored === undefined ? { unavailable: true } : {}),
    })
  );
  // And drawn with them (#1030): the page was first drawn with the site's
  // units and no favorites, then jumped to the account's. Only from a copy
  // the browser will take: one with nothing kept takes the browser's own.
  // A browser keeping its own zone, clock and units says them (#1108), as a
  // visitor's does (#1473), and one with a change to them still to send
  // (#1362) says that.
  const said = (await cookies()).get(OWN_PREFS_COOKIE)?.value;
  const own = readOwnPrefsCookie(said, account?.mark ?? VISITORS);
  const waiting = account && stored !== undefined ? readWaitingPrefsCookie(said, account.mark, read?.changed?.[PREFS_KEY] ?? 0) : null;
  const first = own || waiting || (stored && Object.keys(stored).length > 0) ? firstPrefsOf(stored ?? {}, own, waiting) : null;

  // The names of the fonts uploaded here, for someone who may choose one, and
  // which have lost their file (#1340).
  const fonts = await markMissingFonts(uploadedFontNames(config.fonts, visitorTheming));

  // suppressHydrationWarning on <html>: the inline theme script below mutates its
  // classes/inline styles (theme-light, design-*, scene-*, font-*, color vars)
  // before hydration from values the server can't know (visitor localStorage), so
  // the SSR/client diff on <html> is expected — scope the suppression to it so
  // React doesn't log #418.
  // The admin UI scale, as font-size on <html>: the whole UI is rem-based, so
  // one percentage scales text, paddings and cards uniformly. Server-rendered
  // (no flash); the layout editor live-updates the same property while tuning.
  const scale = settings.layout.scale;
  return (
    <html
      lang="en"
      className={`${fontVariables} h-full`}
      style={
        scale !== DEFAULT_UI_SCALE ? { fontSize: `${scale}%` } : undefined
      }
      suppressHydrationWarning
    >
      {/* In the head, not at the top of the body: there, a cold load could
          paint the body before the script had arrived, and every page
          started black for a moment in light mode (#1386). */}
      <head>
        {/* The fonts the admin uploaded (#825), before the script that picks
            one. Made from their ids and weights alone, never from what
            anyone typed (lib/uploaded-fonts.ts). */}
        {config.fonts.length > 0 && <style data-uploaded-fonts dangerouslySetInnerHTML={{ __html: uploadedFontCss(config.fonts) }} />}
        <script nonce={nonce} dangerouslySetInnerHTML={{ __html: prefsScript }} />
        <script nonce={nonce} dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="relative min-h-full overflow-x-hidden antialiased">
        <IconTones />
        {/* First Tab stop on every page (#274); every page's <main> carries
            id="main-content", and tabIndex -1 so the focus moves there
            (#947). Visible only while focused. On a kiosk it's tucked into
            the corner, small (.skip-link, #905). */}
        <a
          href="#main-content"
          className="skip-link sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[60] focus:rounded-lg focus:bg-[var(--background)] focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:shadow-lg"
        >
          Skip to content
        </a>
        <HeldBack />
        <PrefsProvider
          weatherEnabled={weather.enabled}
          ipLocation={weather.ipLocation}
          defaultTheme={siteTheme}
          initialBoardTheme={pinned}
          visitorTheming={visitorTheming}
          packs={packs}
          schedule={schedule}
          account={account}
          first={first}
          defaults={{
            timezone: settings.timezone || "UTC",
            timeFormat: settings.timeFormat,
            weekStart: settings.weekStart,
            openApps: settings.openApps,
            latitude: weather.latitude,
            longitude: weather.longitude,
            place: weatherPlace(weather),
            units: weather.units,
          }}
        >
          {/* Their names, for someone who may choose a font. */}
          <UploadedFontsProvider fonts={fonts}>
            <SceneLayer />
            {settings.announcement.enabled &&
              settings.announcement.message.trim() !== "" && (
                <AnnouncementBanner
                  message={settings.announcement.message}
                  tone={settings.announcement.tone}
                  dismissible={settings.announcement.dismissible}
                />
              )}
            {children}
          </UploadedFontsProvider>
        </PrefsProvider>
      </body>
    </html>
  );
}
