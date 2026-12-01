import React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { readPublicConfig } from "@/lib/api-auth";
import { BUILTIN_BANGS } from "@/lib/search";
import PageNav from "@/components/PageNav";
import FloatingNav from "@/components/FloatingNav";
import { navPages } from "@/lib/nav";
import { WIDGET_DEFS } from "@/lib/widgets/defs";
import { SCENES } from "@/lib/theme";
import { P } from "./ui";
import { WIDGET_HELP } from "./widget-help";

export const metadata: Metadata = { title: "Help" };
export const dynamic = "force-dynamic";

// A short keyboard-key chip.
function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="rounded-md border border-fg/15 bg-fg/[0.06] px-1.5 py-0.5 font-mono text-xs text-ink-75">
      {children}
    </kbd>
  );
}

// A monospace inline snippet (bang keys, config values).
function Code({ children }: { children: React.ReactNode }) {
  return (
    <code className="rounded bg-fg/[0.06] px-1 py-0.5 font-mono text-[0.85em] text-ink-80">
      {children}
    </code>
  );
}

// A link that reads the same whether internal (Link) or external (<a>).
function A({
  href,
  external,
  children,
}: {
  href: string;
  external?: boolean;
  children: React.ReactNode;
}) {
  const className =
    "font-medium text-ink-85 underline underline-offset-2 hover:text-fg";
  if (external) {
    return (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className={className}
      >
        {children}
      </a>
    );
  }
  return (
    <Link href={href} className={className}>
      {children}
    </Link>
  );
}


// Shared class for the bulleted feature lists in the cards below.
const LIST_CLASS =
  "flex list-disc flex-col gap-1.5 pl-4 text-sm text-ink-70 marker:text-ink-30";

// Anchor id for a help section or card, so the table of contents (and anyone
// sharing a link) can point straight at it.
function helpAnchor(title: string): string {
  return title
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

function Card({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section
      id={helpAnchor(title)}
      className="glass-card mb-4 flex break-inside-avoid scroll-mt-6 flex-col gap-3 p-6"
    >
      <h3 className="text-sm font-semibold tracking-[0.15em] text-ink-60 uppercase">
        {title}
      </h3>
      {children}
    </section>
  );
}

// A labelled group of cards (e.g. "For everyone" vs "For admins").
function Section({
  title,
  note,
  children,
}: {
  title: string;
  note?: string;
  children: React.ReactNode;
}) {
  return (
    <section id={helpAnchor(title)} className="flex scroll-mt-6 flex-col gap-4">
      <div>
        <h2 className="text-xl font-bold tracking-tight">{title}</h2>
        {note && <p className="mt-1 text-sm text-ink-50">{note}</p>}
      </div>
      <div className="columns-1 gap-4 md:columns-2 xl:columns-3">{children}</div>
    </section>
  );
}

// The table of contents, read straight off the page's own tree: each Section
// element's title and the titles of the Cards inside it. Static server render,
// so there's no client script and no hand-kept list to drift (#277).
function tableOfContents(content: React.ReactElement<{ children?: React.ReactNode }>) {
  const titleOf = (el: React.ReactNode, type: unknown): string | null =>
    React.isValidElement<{ title?: string }>(el) && el.type === type
      ? (el.props.title ?? null)
      : null;
  return React.Children.toArray(content.props.children).flatMap((section) => {
    const title = titleOf(section, Section);
    if (!title || !React.isValidElement<{ children?: React.ReactNode }>(section)) {
      return [];
    }
    const cards = React.Children.toArray(section.props.children)
      .map((card) => titleOf(card, Card))
      .filter((t): t is string => t !== null);
    return [{ title, cards }];
  });
}

// In-app usage guide, mirroring /weather, /status and /calendar so the docs are
// discoverable without leaving the app. Static reference content; the only
// runtime reads are the built-in bang list and the settings flag that gates
// the floating navigation menu.
export default async function HelpPage() {
  const { config: site, viewer } = await readPublicConfig();
  const { settings } = site;
  const builtins = Object.entries(BUILTIN_BANGS);

  // Every section, kept as one tree so the table of contents can be read off
  // it (tableOfContents) before it renders below the header.
  const content = (
    <>
      <Section
        title="For everyone"
        note="Works in any browser. Nothing here needs the admin password."
      >
        <Card title="Getting around">
          <P>
            Every page outside the home dashboard opens with the same slim
            navigation strip: a link back to the dashboard, then the
            site&apos;s pages with the one you&apos;re on highlighted. The
            floating menu in the corner holds the same destinations and works
            everywhere, the dashboard included.
          </P>
          <P>
            The status glance in the dashboard&apos;s header card — the pulse
            dot with <em>Uptime &amp; outages</em> beside it — is the quick
            way into the <A href="/status">status page</A>.
          </P>
        </Card>

        <Card title="Search">
          <P>
            Start typing to filter your apps and bookmarks at once. It matches
            on name, subtitle, URL, an app&apos;s tags and a bookmark&apos;s group, and opening
            anything launches it in a new tab.
          </P>
          <ul className="flex flex-col gap-2 text-sm text-ink-70">
            <li className="flex items-baseline gap-3">
              <Kbd>/</Kbd>
              <span>
                Jump to the search box from anywhere on the page, as long as
                you&apos;re not already typing in a field.
              </span>
            </li>
            <li className="flex items-baseline gap-3">
              <Kbd>Enter</Kbd>
              <span>
                Open the top match, which is outlined while you type. A{" "}
                <Code>!bang</Code> takes priority, and if nothing matches it
                runs a web search instead.
              </span>
            </li>
            <li className="flex items-baseline gap-3">
              <Kbd>Esc</Kbd>
              <span>Clear the box and unfocus it.</span>
            </li>
            <li className="flex items-baseline gap-3">
              <Kbd>P</Kbd>
              <span>
                With an app card focused (<Kbd>Tab</Kbd> to it), pin it to or
                unpin it from your favorites.
              </span>
            </li>
          </ul>
        </Card>

        <Card title="Bang shortcuts">
          <P>
            Begin a query with <Code>!</Code> to jump straight to a site
            instead of filtering. <Code>!key term</Code> searches that site,
            and <Code>!key</Code> on its own opens its home page. An
            unrecognized bang falls back to a web search of your text.
          </P>
          <div>
            <p className="mb-1.5 text-xs tracking-wide text-ink-45 uppercase">
              Built-in
            </p>
            <div className="flex flex-wrap gap-1.5">
              {builtins.map(([key, b]) => (
                <span
                  key={key}
                  title={b.label}
                  className="rounded-md border border-fg/10 bg-fg/[0.04] px-2 py-1 text-xs text-ink-70"
                >
                  <span className="font-mono text-ink-90">!{key}</span>{" "}
                  <span className="text-ink-45">{b.label}</span>
                </span>
              ))}
            </div>
          </div>
          <P>
            Every app also gets its own bang from its name and subtitle, so an
            app named &ldquo;Plex&rdquo; answers to <Code>!plex</Code>. The
            admin can add custom bangs too, and those take priority over the
            built-ins.
          </P>
        </Card>

        <Card title="Favorites">
          <P>
            Hover an app card and click the star (
            <span
              className="align-middle text-[color:var(--accent-from)]"
              aria-hidden
            >
              ★
            </span>
            ) to pin it, then click again to unpin. Pinned apps collect in a{" "}
            <strong>Favorites</strong> row on the dashboard, in the order you
            pinned them. Favorites live in this browser only, so no account is
            needed.
          </P>
        </Card>

        <Card title="Your preferences">
          <P>
            Open <A href="/settings">Settings</A> (the gear in the corner) to
            tailor your view. Every option is saved in this browser only.
          </P>
          <ul className={LIST_CLASS}>
            <li>
              <strong>Appearance mode.</strong> Light, dark, or follow your
              device.
            </li>
            <li>
              <strong>Motion.</strong> <em>Reduced</em> stills the scene
              behind the page and the surface animations, whatever the theme
              says.
            </li>
            <li>
              <strong>Greeting name.</strong> The name shown in &ldquo;Good
              evening, …&rdquo;.
            </li>
            <li>
              <strong>Time zone.</strong> Used by the clock and the calendar.
            </li>
            <li>
              <strong>Weather location and units.</strong> Set a spot or tap{" "}
              <em>Use my location</em>, and switch between °F and °C (when the
              admin has weather on). On a first visit your browser asks
              ipwho.is for a rough location from its IP address, unless the
              admin has turned that off; <em>Use my location</em> asks
              bigdatacloud.net for the place name. Setting a location yourself
              stops both.
            </li>
            <li>
              <strong>Reset all settings.</strong> Wipe your personalizations
              back to the site defaults.
            </li>
          </ul>
        </Card>

        <Card title="Themes & looks">
          <P>
            The theme builder in <A href="/settings">Settings</A> makes the
            dashboard yours, with a live preview as you go: the page itself,
            and a miniature beside the controls. The theme, palette, design,
            scene and font in use are marked, and once you tweak a theme the
            builder says so and offers to revert.
          </P>
          <ul className={LIST_CLASS}>
            <li>
              <strong>Design.</strong> The card surface style, from Glass and
              Frost to Cyber, Emboss, and Sketch (18 in all).
            </li>
            <li>
              <strong>Tune.</strong> Sliders over the chosen design: corner
              radius, border weight, blur, shadow depth, card opacity and the
              scene glow, each as a percentage of the design&apos;s own value.
            </li>
            <li>
              <strong>Scene.</strong> The animated backdrop: Aurora,
              Starfield, Petals, Comets, and more ({SCENES.length - 1} in all), or none. The
              tab opens on the scene in use, with how strongly it shows,
              whether it moves at full speed, calmly or not at all, and a
              way to turn it off; below it the scenes sit in rows by kind —
              light, sky, water, land, lines — with the still ones marked.
              Put a wallpaper behind it, blurred and dimmed to taste: one of
              the bundled patterns (linen, hatch, honeycomb, grain or a
              vignette), a photo by its web address, or an upload if you are
              the admin; <em>None</em> in the same row takes it away again.
            </li>
            <li>
              <strong>Accent and colors.</strong> The accent gradient, custom
              surface colors, and the status colors: up, down, warning and
              info for the dots, errors and notices. Or pick one accent and
              let <em>Build a palette</em> derive the rest for both modes,
              with contrast checked.
            </li>
            <li>
              <strong>Font.</strong> Pick from twelve typefaces, from
              geometric sans to serif and mono, a separate face for headings
              if you like, and a density: compact, comfortable or spacious.
            </li>
          </ul>
          <P>
            Light and dark can carry wholly independent looks. Like the rest of
            your preferences, everything stays on your device, so each visitor
            gets their own. A site&apos;s admin may limit this to picking one
            of the site&apos;s themes, or lock the theme altogether; the
            Settings page says so when they have. A site that switches its
            theme by time of day shows a <em>Day &amp; night theme</em>
            switch in Settings, to follow it or keep the usual theme. To carry a look elsewhere, <em>Copy as code</em>{" "}
            puts it on the clipboard as a short code; <em>Paste a code</em> in
            another browser&apos;s builder applies and saves it, and a link of
            the form <Code>/settings#theme=&lt;code&gt;</Code> offers to do the
            same on arrival, naming any wallpaper host that isn&apos;t this
            site&apos;s, and changes nothing until you accept. Export and
            Import move your whole list as a file. Signed-in admins get two extra controls here: the
            globe on a saved theme makes that look the site-wide default every
            visitor starts from, and the grid adds it to the site&apos;s theme
            gallery for every visitor to pick — both copies, so editing the
            saved theme later doesn&apos;t change the site.
          </P>
        </Card>

        <Card title="The extra pages">
          <P>
            When the admin enables them, each gets a card or widget on the home
            page and a full page of its own.
          </P>
          <ul className={LIST_CLASS}>
            <li>
              <A href="/weather">Weather</A> shows current conditions with an
              hourly and 7-day forecast, sunrise and sunset, and detail tiles
              for your location and units.
            </li>
            <li>
              <A href="/status">Status</A> reports per-service uptime over a
              range you pick, with a 90-day timeline for each monitored
              service. Click anywhere on a service&apos;s card to open its
              detail view: a larger, finer-grained uptime graph,
              response-time analytics, every range&apos;s uptime at once, the
              outage log — exact start and end times, with any note the admin
              has attached to an incident — and how the check is configured.
            </li>
            <li>
              <A href="/calendar">Calendar</A> shows your full upcoming agenda
              in your own time zone. The home &ldquo;Upcoming&rdquo; card links
              here.
            </li>
          </ul>
        </Card>

        <Card title="Privacy & your data">
          <P>
            Everything you personalize (appearance, greeting, time zone,
            weather location, theme, and favorites) is stored in your
            browser&apos;s local storage. It never leaves your device and
            isn&apos;t tied to any account, so two people on the same
            ctrlcenter each see their own setup. <em>Reset all settings</em>{" "}
            clears it.
          </P>
        </Card>

        <Card title="Install it as an app">
          <P>
            ctrlcenter is a progressive web app, so you can install it from
            your browser&apos;s menu (&ldquo;Install&rdquo; on desktop, or
            &ldquo;Add to Home Screen&rdquo; on mobile). It then opens in its
            own window, using the name and icon the admin has set.
          </P>
        </Card>
      </Section>

      {/* The admin material is grouped by what the admin is trying to do —
          content, monitoring, the home page, operations — so each section
          stays a handful of comparable cards and a new feature lands as its
          own card in the group it belongs to (#178). */}
      <Section
        title="For admins: content & search"
        note="What the dashboard shows. Everything from here down needs the admin password."
      >
        <Card title="The admin portal">
          <P>
            The <A href="/admin">admin portal</A> (password-protected) opens
            on the <strong>Overview</strong>: what needs you across the site,
            worst first. An app that is down, an integration that can&apos;t
            be reached, an account that has to set up two-factor and
            hasn&apos;t, and anything red or amber on the security checklist
            are each listed with a link to where it is fixed, and it says{" "}
            <em>All clear</em> when there is nothing. Under that are the
            latest security activity and what is coming up: maintenance
            windows, and certificates near their end.
          </P>
          <P>
            Beside it, a sidebar has a page per subject, in five groups:{" "}
            <strong>Content</strong> (Apps, Bookmarks, Boards &amp; widgets),{" "}
            <strong>Monitoring</strong> (Checks, Integrations, Alerts,
            Announcements, Inbound webhooks), <strong>Appearance</strong>{" "}
            (Themes, Site look), <strong>People</strong> (Accounts &amp;
            groups, Sign-in methods, API tokens) and <strong>System</strong>{" "}
            (General, Security, Backup). Under them,{" "}
            <em>View dashboard</em> leads back to the home page and the
            account menu holds <em>Your account</em>, <em>Help</em> and{" "}
            <em>Sign out</em>; on a narrow screen all of it sits behind a menu
            button. A page with something to look at carries a count beside
            its name (<em>1 down</em> beside Checks, say), the same ones the
            Overview lists, so a problem shows from whichever page you are
            on. At the top, <strong>Jump to a setting</strong> finds a page
            or a setting by name: press <Kbd>/</Kbd>, type a few letters
            (<em>time zone</em>, <em>passkey</em>, <em>restore</em>), and
            Enter takes you there.
          </P>
          <P>
            Changes save automatically as you make them, and every
            page that saves this way has <strong>Save now</strong> beside its
            status (Ctrl/⌘+S does the same) for saving at once. The{" "}
            <strong>Backup</strong> page has <em>Export</em> and{" "}
            <em>Import</em> of the whole configuration. Import asks you to
            confirm first — showing how many apps and bookmarks the file holds,
            and the title it will set — and saves your previous configuration
            to <Code>config.yaml.bak</Code> beside the config file, so a
            mistaken import can be undone.
          </P>
        </Card>

        <Card title="Apps, bookmarks & icons">
          <P>
            <strong>Admin → Apps</strong> and <strong>Admin → Bookmarks</strong>{" "}
            hold the tiles on the dashboard. Click a row to edit it right
            there: it opens into an editor in the list, with its settings in
            sections down the side. Changes save as you make them;{" "}
            <strong>Save now</strong> (or Ctrl/⌘+S) saves at once, and a change
            that can&apos;t be saved yet, such as a half-typed address, says
            what is missing and asks before you leave it. <strong>Add</strong>{" "}
            opens a blank editor at the end of the list, which is where the new
            item stays. Drag a row by its handle to reorder it, or use its{" "}
            <strong>⋯</strong> menu, which also has Move to top and Move to
            end.
          </P>
          <ul className={LIST_CLASS}>
            <li>
              <strong>Apps</strong> carry a name, optional subtitle, URL, and
              icon. Under <strong>Visibility</strong>, choose who sees one:
              everyone, admins only, or admins and the members and groups you
              tick. A hidden app is off the dashboard and the status page for
              everyone else — it&apos;s still monitored and alerted on.
            </li>
            <li>
              <strong>Groups and tags.</strong> An app can belong to a{" "}
              <strong>group</strong> and carry <strong>tags</strong>; choose{" "}
              <strong>New group…</strong> to start one. <strong>Select</strong>{" "}
              lets you tick several apps to move them to a group or tag them
              at once. On{" "}
              <strong>Admin → Boards &amp; widgets</strong>, each
              Applications card&apos;s settings show one group, one tag, or everything, and
              can leave out the private apps or show only them, so a board can
              have separate Media and Infra cards, or a{" "}
              <strong>Private Applications</strong> card only you see.
            </li>
            <li>
              <strong>Bookmarks</strong> are listed under their groups, and
              each group ends with its own <strong>Add</strong>. The bookmarks
              and the groups are drag-sortable, and a group can be renamed from
              its heading; renaming one onto another&apos;s name merges the
              two. A Bookmarks card shows every group or just one. Bookmarks
              take the same <strong>Visibility</strong> choice as apps; a group
              whose bookmarks are all hidden from someone disappears for them
              too.
            </li>
            <li>
              <strong>Manage groups</strong>, on both pages, lists every
              group with what&apos;s in it: rename and reorder them there, give
              one an icon and a color (shown on its bookmark card&apos;s
              heading and its apps&apos; tags), and delete one once nothing
              uses it.
            </li>
            <li>
              <strong>Icons</strong> are matched by name against the
              dashboard-icons project. The server fetches each icon once and
              keeps a copy in its data folder, so every icon in use keeps
              rendering with no internet at all — only <em>browsing</em> the
              full set in the icon picker needs a connection. On a fully
              offline install you can still upload your own: PNG, JPG, WebP,
              GIF, SVG, or ICO up to 512&nbsp;KB, auto-squared so it sits
              cleanly. The browser-tab <strong>favicon</strong> is set the
              same way.
            </li>
          </ul>
        </Card>

        <Card title="Search engine & custom bangs">
          <P>
            On <strong>Admin → Boards &amp; widgets</strong>, open the{" "}
            <strong>Search</strong> widget and
            choose the web-search engine used when a query matches nothing:
            DuckDuckGo, Google, Bing, Brave, or a custom <Code>%s</Code> URL
            template.
          </P>
          <P>
            Add your own <strong>bangs</strong> too: map a <Code>!key</Code> to
            any <Code>%s</Code> template. Custom bangs override the built-ins,
            which override the automatic per-app bangs.
          </P>
        </Card>

        <Card title="Calendar feed">
          <P>
            Point the calendar at a published <Code>.ics</Code> feed or a
            CalDAV URL (a <Code>webcal://</Code> address works too), with
            optional Basic-auth credentials for a private feed. The{" "}
            <strong>Test feed</strong> button reports whether it&apos;s
            reachable and how many upcoming events it sees.
          </P>
          <P>
            A <em>Hide when no upcoming events</em> option drops the home
            &ldquo;Upcoming&rdquo; card entirely when the agenda is empty.
          </P>
          <P>
            Add a calendar widget per feed, for each person or each kind of
            event. The <A href="/calendar">calendar page</A> merges every
            calendar shown on the home page.
          </P>
        </Card>
      </Section>

      <Section
        title="For admins: monitoring"
        note="Health checks, the status page, and letting people know what happened."
      >
        <Card title="Uptime monitoring">
          <P>
            Give any app a health check and its results show on{" "}
            <A href="/status">/status</A>. Pick the method that fits the
            service.
          </P>
          <ul className={LIST_CLASS}>
            <li>
              <strong>HTTP.</strong> A request that can require a specific
              status code or a keyword in the response body.
            </li>
            <li>
              <strong>TCP.</strong> A port accepts a connection.
            </li>
            <li>
              <strong>DNS.</strong> The host resolves.
            </li>
            <li>
              <strong>Ping.</strong> An ICMP echo (the container must be
              allowed to ping).
            </li>
            <li>
              <strong>JSON query.</strong> Fetches a JSON endpoint and checks
              a field, e.g. <code>$.status == &quot;ok&quot;</code> or{" "}
              <code>$.queue.depth &lt; 50</code>. Without a comparison the
              field only has to be present and truthy.
            </li>
            <li>
              <strong>Push (heartbeat).</strong> For cron jobs and backups:
              the app gets a secret URL that your job calls each time it runs
              (<code>curl -fsS</code> is enough), and it counts as down when a
              run is missed. Set its interval to how often the job runs.
            </li>
            <li>
              <strong>TLS certificate.</strong> Reads the site&apos;s
              certificate and shows an amber warning a set number of days
              before it expires (14 by default), turning down once it has. An
              HTTPS check can watch its certificate the same way: set{" "}
              <strong>Certificate warning</strong> under Advanced.
            </li>
          </ul>
          <P>
            A background poller records history on its own schedule, so uptime
            accrues even when no one has the page open. Completed outages are
            recorded with the exact moment the check failed and the moment it
            recovered, and each service&apos;s detail page lists them for 90
            days.
          </P>
          <P>
            Every app is checked on the interval set in{" "}
            <strong>Admin → Checks</strong>, which also lists every
            app&apos;s check in one table: how it is checked, what counts as
            up, how often, and how it is doing now. Press an app there and its
            editor opens on <strong>Monitoring</strong>. Under{" "}
            <strong>Advanced check settings</strong> in an app&apos;s{" "}
            <strong>Monitoring</strong> section you can
            give it its own interval, a longer timeout for a slow service, and a
            few quick retries so a brief blip doesn&apos;t count as an outage.
            Switch off <strong>Monitor this app</strong> for anything that
            doesn&apos;t need watching; its history is kept for when it&apos;s
            back on.
          </P>
        </Card>

        <Card title="The Integrations page">
          <P>
            Connect qBittorrent, Sonarr, Radarr, AdGuard Home, Tautulli,
            Seerr, Portainer, TrueNAS, UniFi or Gluetun on the private{" "}
            <A href="/admin/integrations">Integrations</A> page (
            <strong>Admin → Integrations</strong>) — as many of each as you
            run, each with its own name — and the same page shows them at a
            glance. <strong>Connect a service</strong> asks for its address
            and its key or login, with a test-connection button. A command
            deck at the top reads the whole system at once: a ring
            with one arc per service, green when it&apos;s fine and red when
            it needs a look, beside the totals across your services and a
            list of what needs attention, each linking to the page that
            explains it. Under it sits a card per service, with{" "}
            <strong>Open</strong> for its own page and{" "}
            <strong>Configure</strong>, which opens its settings right under
            its row: its connection, the alerts it can send, and whether
            actions are allowed. Changes there save as you make them, and a
            stored key or password is never shown again: leave the field blank
            to keep it, or type to replace it. <strong>Problems</strong>{" "}
            narrows the cards to the ones that need a look.
            Services you haven&apos;t connected wait in one row below the cards.
            Everything updates live while the tab is open: every few
            seconds for the busiest services (qBittorrent, Tautulli), up to
            half a minute for the slower ones (Sonarr, Radarr, TrueNAS).
          </P>
          <P>
            Open a card for that service&apos;s own page: its headline
            numbers, then the detail. That&apos;s what&apos;s coming up and
            what was recently grabbed or imported for Sonarr and Radarr;
            requests waiting for approval for Seerr; who&apos;s streaming
            for Tautulli; every torrent for qBittorrent; environments and
            their containers for Portainer; pools, alerts and apps for
            TrueNAS; the query trend and most-blocked domains for AdGuard
            Home; and clients and devices for UniFi. If a service stops
            answering, its page keeps showing the last data it had and says
            how old it is.
          </P>
          <P>
            <strong>Gluetun</strong> is the VPN container qBittorrent is
            often run behind, and connecting it adds a guard. Its card and
            page show whether the tunnel is up, the address it comes out at
            and the port it forwards. Beside a qBittorrent it also says what
            a healthy-looking qBittorrent hides: torrents moving while the
            tunnel is down, or from an address that isn&apos;t the
            VPN&apos;s. The comparison needs qBittorrent 5.1 or later, which
            reports the address it last saw itself at; that address trails a
            change of VPN server by a few minutes, so a difference only
            counts while data is moving. Its settings choose which
            qBittorrent runs behind it (the first one, unless you say
            otherwise, or none). Gluetun&apos;s control server listens on
            port 8000 and, since 3.40, answers only to a role in its auth
            config: give CtrlCenter an <Code>apikey</Code> role with the
            routes <Code>GET /v1/vpn/status</Code>,{" "}
            <Code>GET /v1/publicip/ip</Code> and{" "}
            <Code>GET /v1/portforward</Code>, and paste the key into the
            integration. CtrlCenter only reads; it never pauses a torrent or
            restarts the VPN.
          </P>
          <P>
            CtrlCenter takes a reading from each connected service once a
            minute, whether or not the page is open, and keeps the last
            day of them, so the pages can chart speeds, streams, clients and
            the like over the last hour or 24 hours, and the totals at the
            top show their trend. Point at a chart, or focus it and use the
            arrow keys, to read any moment.
          </P>
          <P>
            Give TrueNAS its https address: TrueNAS 25.04 and later revoke an
            API key the first time it arrives over plain http, and it stays
            unusable until you reset it in TrueNAS. The card warns when the
            address is http.
          </P>
          <P>
            CtrlCenter reads TrueNAS 25.04 and later over its WebSocket API,
            which replaces the REST API TrueNAS 27 removes. Set{" "}
            <strong>Key&apos;s user</strong> beside the API key to the TrueNAS
            user the key belongs to, such as <code>truenas_admin</code>:
            that is how TrueNAS wants a key signed in, and TrueNAS 28 will
            need it. <strong>Test connection</strong> names the user when
            the field is empty. A TrueNAS older than 25.04, one behind a
            reverse proxy that doesn&apos;t pass WebSockets on, and one at a
            plain http address are read over REST as before, and Test
            connection says so. TrueNAS revokes a key that reaches its
            WebSocket API without https, so a reverse proxy in front of
            TrueNAS has to reach it over https too. A proxy&apos;s access
            list has to let CtrlCenter&apos;s own address through: to the
            proxy it is one more client, often on a Docker network rather
            than your LAN.
          </P>
          <P>
            Everything about it is admin-only: the page, the data it polls,
            and the stored credentials all sit behind your sign-in, and
            nothing from an integration ever appears on the public dashboard.
            Any field can name an environment variable instead of holding the
            secret: write <Code>{"${SONARR_4K_KEY}"}</Code> and set that
            variable for the container. It&apos;s read on the server and never
            shown in the admin.
          </P>
          <P>
            Connections are read-only by default. For{" "}
            <strong>qBittorrent</strong>, <strong>Seerr</strong>, and{" "}
            <strong>Portainer</strong> you can turn on{" "}
            <strong>Allow actions from the dashboard</strong> per integration
            to control them from the page — pause, resume, or delete torrents;
            approve or deny requests; start, stop, or restart containers and
            read their logs. Actions stay off until you enable them, need
            two-factor sign-in turned on, ask before anything destructive, and
            are logged on the server. Leave the switch off and the dashboard
            can look but never touch.
          </P>
        </Card>

        <Card title="Incident notes">
          <P>
            Explain an outage where people will look for the explanation.
            While signed in, open a service&apos;s detail page from{" "}
            <A href="/status">/status</A>: every recorded outage in the log
            offers <em>Add note</em> (or a pencil beside an existing note).
            Type the reason — &ldquo;planned maintenance&rdquo;, &ldquo;ISP
            fault&rdquo; — and press <Kbd>Enter</Kbd>; clearing the text
            deletes the note after a confirmation. Visitors see a note
            wherever they can see the service itself.
          </P>
          <P>
            Notes are stored with the recorded uptime history, not the
            configuration, but <strong>Export</strong> in Admin → Backup
            bundles them with the outages they describe, and{" "}
            <strong>Import</strong> puts them back, so a move to a new host
            keeps them. The rest of the
            history starts over there.
          </P>
        </Card>

        <Card title="Alerts">
          <P>
            Get notified when a monitored service goes down and when it
            recovers. On <strong>Admin → Alerts</strong>, turn on the master{" "}
            <strong>Alerts</strong> switch and add as
            many <strong>channels</strong> as you like: a webhook (Discord,
            Slack, ntfy or a generic JSON endpoint), email through your SMTP
            server, <strong>Telegram</strong>, <strong>Gotify</strong>,{" "}
            <strong>Pushover</strong>, or an <strong>Apprise</strong> API
            server, which forwards to dozens of other services.
          </P>
          <P>
            Each channel chooses what it sends (downs, recoveries, warnings
            such as a certificate near expiry, inbound webhook events) and for
            which apps, so the outage of something
            critical can go to your phone while everything else goes to a chat
            room. The channels are a list: press one and it opens in place,
            with <strong>Where it goes</strong>,{" "}
            <strong>What it hears</strong> and <strong>Quiet hours</strong>,
            saved as you change it. A channel&apos;s switch in the list turns
            it off without losing its settings, and <strong>Send test</strong>{" "}
            in its editor fires a sample alert through it straight away.
          </P>
          <P>
            <strong>Quiet hours</strong> hold some of a channel&apos;s events
            back during a daily window, by the site&apos;s time zone: say no
            grab or import notices from 11 PM to 7 AM. By default warnings
            and inbound webhook events wait, while outages and security
            notices still come through; you choose which. An outage waits
            with its recovery, and a warning with its clearing, so neither
            arrives without the other. When the window ends the channel gets
            one summary of what it held, with like events merged as a burst
            is (a season imported overnight is one line), or, if you prefer,
            nothing. What is held survives a restart. A test or a sample is
            always sent.
          </P>
          <P>
            An <strong>API widget</strong> can alert too: turn on its{" "}
            <strong>Send alerts</strong> switch and its number going past the
            warn threshold sends a warning, past critical a down alert, and
            coming back a recovery, checked on the server whether or not a
            page is open. It takes as many readings in a row as an outage
            takes failed checks. A channel narrowed to some apps lists these
            widgets beside them. Set the <strong>Site address</strong> in
            Admin → General and such an alert links to the widget&apos;s board.
          </P>
          <P>
            Your <strong>integrations</strong> can alert on their health.
            Open one in Admin → Integrations with{" "}
            <strong>Configure</strong>, and its <strong>Alerts</strong>{" "}
            section has a switch for each thing it can tell you about:
          </P>
          <ul className={LIST_CLASS}>
            <li>
              <strong>TrueNAS:</strong> a pool isn&apos;t healthy, TrueNAS
              raises an alert of its own, or an app stops or crashes.
            </li>
            <li>
              <strong>Sonarr and Radarr:</strong> one of their health checks
              fails, such as an indexer or a download client they can&apos;t
              reach. Their inbound webhooks pass on health issues as well, so
              with both on you hear of each twice; the switch says so when
              that service&apos;s webhook is on.
            </li>
            <li>
              <strong>Portainer:</strong> a container that was running stops
              with an error, or one fails its health check. One that finishes
              its job or is stopped cleanly (exit code 0) says nothing, so a
              nightly backup container doesn&apos;t alert every night.
              Portainer counts its containers every few minutes, so this can
              follow a little behind.
            </li>
            <li>
              <strong>UniFi:</strong> an access point, switch, gateway or
              other adopted device that was connected goes offline.
            </li>
            <li>
              <strong>qBittorrent:</strong> a download gets no data for
              longer than the time you set there (half an hour to begin
              with).
            </li>
            <li>
              <strong>Gluetun:</strong> the VPN tunnel goes down, or the
              qBittorrent behind it moves data from an address that
              isn&apos;t the VPN&apos;s for longer than the time you set
              (five minutes to begin with). The message never carries the
              addresses themselves.
            </li>
          </ul>
          <P>
            Each problem sends a warning, and a cleared warning when
            it&apos;s over. Several found at once arrive as one message. A
            switch says nothing about what was already stopped or offline
            when you turned it on: it tells you when something that was fine
            stops being fine. All of it is read from the Integrations
            page&apos;s data once a minute, so it adds next to nothing to
            what is asked of the service, and it takes as many readings in a
            row as an outage takes failed checks. While a service can&apos;t
            be reached these send nothing; its app&apos;s uptime check covers
            that. A channel narrowed to some apps lists the integrations
            with a switch on.
          </P>
          <P>
            A webhook or email set up before channels existed (2.12 and
            earlier) became a regular channel in the list when you upgraded
            to 3.0, sending as before.
          </P>
        </Card>

        <Card title="Inbound webhooks">
          <P>
            The Integrations page <em>polls</em> your services; inbound
            webhooks let{" "}
            <strong>Sonarr</strong>, <strong>Radarr</strong>, and{" "}
            <strong>Seerr</strong> push events the moment they happen — a
            grab, an import, a request awaiting approval, a health issue —
            relayed straight out through the alert channels above. An
            Overseerr or Jellyseerr install from before they merged into
            Seerr sends the same events. An email channel gets the event as
            a short report — subject <code>[App] Event: Title</code>, with
            the poster, the key facts and a link back into the app. The
            chat and push channels get the same report, each in its
            service&apos;s own formatting: a <strong>Discord</strong> embed
            with the facts as fields and the poster as its thumbnail,{" "}
            <strong>Slack</strong> blocks, a <strong>Telegram</strong>{" "}
            photo under a formatted caption, <strong>Pushover</strong> with
            the poster attached, and Markdown on <strong>ntfy</strong> and{" "}
            <strong>Gotify</strong> with the poster and a tap that opens
            the app. An <strong>Apprise</strong> channel gets it as
            Markdown with the poster attached, and Apprise renders it for
            each service behind it; one it can&apos;t send a file to, such
            as Nextcloud Talk, gets the report without the poster. Uptime,
            widget and integration alerts arrive laid out the same way,
            with what the alert knows as its facts: a pool and its status,
            a widget&apos;s number and its thresholds.
          </P>
          <P>
            Each of those channels has a <strong>Full report</strong>{" "}
            switch, on by default. Turn it off for a channel that should
            send one line instead — the ntfy app on iOS, for one, shows
            Markdown as typed. A <strong>generic webhook</strong> always
            sends its own JSON, unchanged, for a handler of your own to
            read. Pushover takes no image by address, so CtrlCenter fetches
            the poster itself to send along, and only from TMDB or TheTVDB.
          </P>
          <P>
            Nextcloud Talk can still show the poster as a link preview.
            Turn on the Apprise channel&apos;s{" "}
            <strong>TMDB link for a poster preview</strong> and each relayed
            movie or series ends with its TMDB page as a plain link; Talk
            previews the first plain link in a message as a card with the
            poster, the title and TMDB&apos;s overview. Your Nextcloud server
            fetches the preview, so it needs to reach themoviedb.org. The
            link is left out while the report&apos;s Poster or Synopsis
            switch is off, and the switch is off by default: the link goes
            to every service behind the Apprise URL, and Discord and Slack
            preview it too.
          </P>
          <P>
            Apprise passes Markdown to ntfy and Gotify as plain text unless
            their URL asks for it: add <code>?format=markdown</code> to it in
            Apprise. On a Discord URL the same switch turns the message into
            an embed, its edge coloured by the event — blue for a grab, green
            for an import, yellow for a warning, red for a failure. Should
            the Apprise server refuse the poster (attachments turned off, or
            the image out of reach), the event goes again without it. A
            mention in relayed text, such as a Seerr comment&apos;s{" "}
            <code>@all</code>, reaches Apprise broken by an invisible space,
            so it notifies no one.
          </P>
          <P>
            Turn on <strong>Admin → Inbound webhooks</strong>, enable a
            service, and copy its URL. In that app&apos;s{" "}
            <strong>Connect → Webhook</strong> settings paste the URL, set the
            method to <strong>POST</strong>, and pick which events to send. Each
            service has its own token in the URL — <strong>Regenerate</strong>{" "}
            rotates it if one leaks — and events need an alert channel that
            sends inbound webhooks to land anywhere. A service&apos;s{" "}
            <strong>Application URL</strong>, beside its webhook URL, is where
            the email&apos;s <em>Open in Seerr</em> button leads: Seerr sends
            no address with its events, and Sonarr and Radarr send their own,
            so for them it only fills in when that is blank.
          </P>
          <P>
            A season import arrives as one event per episode. CtrlCenter waits
            for the burst to go quiet — <strong>Group bursts for</strong>, a
            minute by default; a burst that never goes quiet is sent after
            five windows, ten minutes at most — and sends one notification:
            &ldquo;Sonarr imported 8 episodes of The Bear (S04E01-E08)&rdquo;
            with the episodes listed. A batch of movies in Radarr and a run of
            Seerr requests merge the same way. Set it to <strong>Off</strong>{" "}
            for one message per event. Health issues, updates, failed
            downloads and a sender&apos;s Test are never held. The delete
            Sonarr posts for the file an upgrade replaced goes with the
            import, not as a deletion of its own. Events still waiting when
            CtrlCenter restarts are kept beside the config and sent once it
            is back.
          </P>
          <P>
            <strong>Group together</strong> decides what shares a burst.{" "}
            <em>Like events</em> keeps kinds apart, as above. <em>Everything
            from an app</em> sends all that one app posted in the window as
            one notification — &ldquo;Sonarr: 2 updates&rdquo;, listing the
            import and the grab before it, each with its own line and facts.{" "}
            <em>Everything</em> does the same across
            every service: &ldquo;Sonarr and Radarr: 4 updates&rdquo;. The
            preview offers <em>A busy minute</em> to show what that looks
            like.
          </P>
          <P>
            <strong>Report</strong> chooses what every channel shows for
            a relayed event: the poster, the facts table and the synopsis
            can each be switched off, and a <strong>Subject prefix</strong>{" "}
            goes in front of every email subject and push title for a mail
            rule to file on. The <strong>Preview</strong> at the foot of
            the card renders a sample event — a season import, a movie
            grab, a request, a health warning — as the email, as the
            Markdown an Apprise, ntfy or Gotify channel gets (once you have
            one) and as the one-line summary, in light and dark mode,
            changing as you type. <strong>Send sample</strong> delivers
            that event through a channel for real, with the options as
            saved, which is how to see it in Discord, Slack, Telegram or
            Pushover.
          </P>
        </Card>

        <Card title="Announcement banner">
          <P>
            A banner across the top of every page for notices, maintenance
            windows, or a heads-up for the household. It is the first row on{" "}
            <strong>Admin → Announcements</strong>: its switch turns it on,
            and pressing it opens it in place. Write the message
            using inline <strong>bold</strong>, <em>italic</em> and{" "}
            <span className="underline underline-offset-2">links</span>{" "}
            (http/https only; raw HTML is never rendered). Pick a tone — info,
            warning, success, or your accent color — and optionally let
            visitors dismiss it, in which case it reappears whenever you change
            the message.
          </P>
        </Card>

        <Card title="Badges and the status feed">
          <P>
            Each monitored app has a shields-style badge for a README or wiki
            at <code>/api/status/badge/&lt;id&gt;.svg</code> (the id is in
            the app&apos;s status page address). It shows whether the app is up,
            or with <code>?type=uptime</code> or <code>?type=response</code> its
            uptime or average response time; add <code>&amp;range=</code>
            <code>1h</code>, <code>24h</code>, <code>30d</code> (the default)
            or <code>90d</code>, and <code>&amp;label=</code> to change the
            left-hand text. A private app&apos;s badge only works while signed
            in.
          </P>
          <P>
            The <A href="/status/feed.xml">status feed</A> lists outages, with
            their incident notes, and status announcements, so a feed reader
            can tell you when something goes down. Like the status page, it
            leaves private apps out.
          </P>
        </Card>

        <Card title="Status announcements">
          <P>
            Tell your household about maintenance and upcoming changes right on
            the <A href="/status">status page</A>, separate from the site-wide
            banner. On <strong>Admin → Announcements</strong>,{" "}
            <strong>Add announcement</strong> starts
            an entry with a kind (maintenance, incident, or notice — it
            tints the card), a title, and a message in the same inline markdown
            subset. An optional start and end schedule it: an entry with a
            future start shows as <em>scheduled</em> until its window opens,
            then drops off on its own once the end passes. Times display in
            each visitor&apos;s own time zone, and the section appears even when
            status checks are off.
          </P>
          <P>
            A <strong>maintenance</strong> entry can also name the apps it
            covers, which makes it a maintenance window. While it runs, those
            apps&apos; alerts are held, and if they go down they show as{" "}
            <em>Under maintenance</em> in blue rather than as an outage: the
            timeline marks the time in blue too, and it doesn&apos;t count
            against uptime. An app still down when the window closes alerts as
            usual. A window whose end comes before its start, or can&apos;t be
            read, counts as over, so a typo can&apos;t hold alerts for good; the
            entry shows a warning until it&apos;s fixed.
          </P>
        </Card>
      </Section>

      <Section
        title="For admins: the home page"
        note="Arranging the dashboard and the cards that can live on it."
      >
        <Card title="Boards">
          <P>
            A board is one dashboard: its own arrangement of widgets. The
            first board is the home page; add more with <strong>New board</strong> on{" "}
            <strong>Admin → Boards &amp; widgets</strong> (a Media
            board, an Infra board…), and each gets its own address, /b/ and the
            board&apos;s id. <strong>Board settings</strong> there renames and
            reorders them, gives one an icon
            to show beside its name in the menus, and pins one of the site&apos;s
            themes on it (an Infra board in Circuit while the home board
            stays as it is; visitors&apos; own choices still apply over it);{" "}
            <strong>Arrange on the board</strong> opens one in the layout editor.
          </P>
          <P>
            Set a board to <strong>Private</strong> and it&apos;s for admins, and for the members and groups you tick under it:
            visitors who aren&apos;t signed in get a &ldquo;not found&rdquo;
            page, and it never shows up in their menu. If the first board is
            private, signed-out visitors land on the first board open to
            everyone instead.
          </P>
          <P>
            With more than one board, the floating corner menu lists them, and
            the keyboard switches between them: <Kbd>1</Kbd>–<Kbd>9</Kbd> open
            a board by its place in the list, and <Kbd>[</Kbd> and{" "}
            <Kbd>]</Kbd> step to the previous and next one.
          </P>
          <P>
            Widgets are shared between boards: the same notes card can sit on
            two of them, and editing it changes both. A new board starts
            empty, with every widget waiting in the editor&apos;s tray;
            deleting a board keeps its widgets.
          </P>
        </Card>

        <Card title="Home-page components">
          <P>
            The dashboard is a grid of widgets you arrange in place. Choose
            what appears — the greeting, clock, search box, apps, bookmarks,
            the favorites row — then shape
            the layout directly on the page. (The floating navigation menu
            is switched on and off on <strong>Admin → General</strong>.)
          </P>
          <P>
            Any widget can appear more than once, each with its own content:
            a notes card for the household and another for the homelab, a
            calendar per person, a feed per topic.{" "}
            <strong>Admin → Boards &amp; widgets</strong> shows one board at a
            time: a small picture of its layout, then its widgets in page
            order. <strong>Add widget</strong> puts another of a kind at the
            end of that board and opens it; each widget&apos;s{" "}
            <strong>Shown</strong> switch takes it off the board or puts it
            back; press a widget (in the list or in the picture) and its
            settings open in place, saved as you type, with its width under{" "}
            <strong>Placement</strong>; drag the rows to reorder. A
            widget&apos;s menu has <strong>Remove widget</strong>, which
            takes it away from every board with its content.
          </P>
          <ul className={LIST_CLASS}>
            <li>
              <strong>Select a card.</strong> The editor shows the page just
              as visitors see it, each card outlined with its name. Click a
              card (or Tab to it and press <Kbd>Enter</Kbd>) and its
              controls appear in a small toolbar above it — on a phone, in
              the bar at the bottom. <Kbd>Esc</Kbd> deselects it.
            </li>
            <li>
              <strong>Reorder.</strong> Drag a card anywhere on it — on a
              phone, press and hold it first. The page shows where everything
              lands before you let go, scrolls when you reach the edge, and{" "}
              <Kbd>Esc</Kbd> cancels. The move arrows and the arrow keys on a
              selected card do the same one step at a time.
            </li>
            <li>
              <strong>Add a widget.</strong> <strong>Add widget</strong> in the
              editor bar lists every kind with what it shows. Pick one and it
              goes after the selected card, with its settings open beside the
              page (a sheet from the bottom on a phone) — the same settings as
              in Admin → Boards &amp; widgets, saved as you type.
            </li>
            <li>
              <strong>Configure a widget.</strong> <strong>Configure</strong>{" "}
              in a selected card&apos;s toolbar, or on its chip in the tray,
              opens the same settings for a widget that&apos;s already there.
              <strong> Remove widget</strong> at their foot deletes it for
              good, from every board; to take it off just this board, hide it
              instead.
            </li>
            <li>
              <strong>Boards.</strong> The <strong>Board</strong> menu in the
              editor bar switches to another board&apos;s editor; renames,
              reorders or deletes this one, sets who can open it or pins a
              theme on it; and starts a new board. Deleting a board keeps its
              widgets.
            </li>
            <li>
              <strong>Hide or place from the tray.</strong> Drag a card onto
              the tray below the page to hide it, or a hidden widget from the
              tray to exactly where you want it.
            </li>
            <li>
              <strong>Resize.</strong> Drag a card&apos;s right edge to set its{" "}
              <strong>width</strong> in columns (the columns show while you
              drag), its bottom edge to set its <strong>height</strong>, or any
              corner for both. Heights snap to 20px steps, and back to
              automatic when you drag near the content&apos;s own height. The
              steppers do the same in exact steps,
              and so do <Kbd>Shift</Kbd>+arrow keys on a selected card.
              A <strong>Fill</strong> button widens a card to close the gap
              when it doesn&apos;t reach the end of its row.
            </li>
            <li>
              <strong>Explicit height.</strong> Making a card taller than its
              content gives it presence — the greeting and header card center
              in it, restoring the classic header — while a shorter height
              keeps the heading in place and scrolls the content inside the
              card or the app grid.
            </li>
            <li>
              <strong>The More menu</strong> in a card&apos;s toolbar adds{" "}
              <strong>space on any side</strong> (above, below, or beside a
              card sharing its row), sets <strong>cards per row</strong> for
              the app and bookmark grids, and hides a section&apos;s heading.
            </li>
            <li>
              <strong>Toolbar controls</strong> set the{" "}
              <strong>card gap</strong> between all cards, the{" "}
              <strong>top gap</strong> above the first row, and the{" "}
              <strong>UI scale</strong> that sizes the whole dashboard up or
              down. These apply to every board.
            </li>
            <li>
              <strong>Undo any misstep.</strong> <strong>Undo</strong> (
              <Kbd>Ctrl</Kbd>+<Kbd>Z</Kbd>) takes back the last change — a
              whole drag counts as one — and <strong>Redo</strong> (
              <Kbd>Ctrl</Kbd>+<Kbd>Shift</Kbd>+<Kbd>Z</Kbd> or{" "}
              <Kbd>Ctrl</Kbd>+<Kbd>Y</Kbd>) puts it back,{" "}
              <strong>Revert</strong> restores the layout you started the
              session with, and <strong>Reset</strong> returns the whole
              arrangement to its out-of-the-box defaults (on a board other
              than the home board, it clears the board instead).
            </li>
          </ul>
          <P>
            The editor previews exactly what the live page shows, keeping cards
            in the order you place them. Weather and the status row have their
            own switches alongside their setup.
          </P>
        </Card>

        {WIDGET_DEFS.flatMap(({ id }) => {
          const help = WIDGET_HELP[id];
          return help
            ? [
                <Card key={id} title={help.title}>
                  {help.body}
                </Card>,
              ]
            : [];
        })}

      </Section>

      <Section
        title="For admins: appearance & operations"
        note="Site-wide looks, backups, and running the instance safely."
      >
        <Card title="Themes">
          <P>
            The <strong>Themes</strong> page is the gallery visitors choose
            from in their theme builder, in the order shown: a tile for each
            theme, with its dark and light looks side by side. Click a tile
            and its editor opens under that row, with a preview that follows
            every change: <strong>Look</strong> (name, design, scene and
            colors, for the Dark or the Light look picked in its header),{" "}
            <strong>Fonts</strong>, <strong>Fine-tune</strong> (the
            design&apos;s sliders and a wallpaper) and{" "}
            <strong>Gallery</strong> (whether visitors are offered it, and
            whether it is the site default). Changes save as you make them.
            Reset a built-in to its original, duplicate a theme as a starting
            point, add one of your own with <strong>New theme</strong>, and
            drag a tile by its handle, or use its menu, to reorder. The site
            default follows edits to the theme it was taken from. In your own
            theme builder, a saved theme
            can be added to the gallery from its card. <em>Visitors can
            change</em> in Admin → Site look decides how much of this
            visitors get: the whole builder, the gallery and the light/dark
            mode only, or nothing at all (for kiosks and shared screens);
            signed-in admins are never limited. <em>Day &amp; night
            schedule</em> there switches the site between two gallery themes
            by time of day: at sunrise and sunset, worked out for the weather
            location with no network, or at fixed times in the site&apos;s
            time zone, each with its own appearance mode if you like. An open
            page switches on time without a reload; visitors&apos; own
            choices still win, and they can turn the schedule off. <em>Uploaded
            wallpapers</em> lists every wallpaper uploaded to the site, says
            which theme uses it, and deletes the ones you no longer need; the
            bundled patterns ship with the app, so they are not listed there.
          </P>
        </Card>

        <Card title="Backup: export & import">
          <P>
            In <strong>Admin → Backup</strong>, <em>Export</em> downloads your
            whole configuration as a single JSON file, and <em>Import</em>{" "}
            restores it. The admin password is never
            included in the export, and importing a file can&apos;t change or
            clear it. Password changes only happen through the flow below.
          </P>
          <P>
            <strong>Treat a backup file as a secret.</strong> A default export
            leaves your credentials out: integration passwords and keys,
            calendar addresses and their credentials, email credentials and
            webhook tokens are blanked, and restoring that file onto this
            instance keeps the ones stored here. Tick <em>Include secrets</em>{" "}
            for a complete copy, which asks for your password first. Either
            way, an API widget&apos;s address and request body are included as
            written, so keep a token there in a header or a{" "}
            <Code>{"${NAME}"}</Code> reference. The admin password is never
            included.
          </P>
          <P>
            Icons and wallpapers you uploaded are bundled into the export
            and restored on import, so a backup moved to a new instance keeps
            them. Backups made before bundling still import fine. Incident
            notes ride along too, with the outages they describe.
          </P>
        </Card>

        <Card title="Upgrading from 2.x">
          <P>
            3.0 organizes the config differently — boards, widgets with their
            own content, groups, integrations — and converts a 2.x file by
            itself on first start. The 2.x file is kept beside it as{" "}
            <Code>config.v2.bak.yaml</Code>, never overwritten: if a different
            copy from an earlier upgrade already has that name, this one is
            dated instead (<Code>config.v2.bak.YYYY-MM-DD.yaml</Code>). The admin
            portal shows a one-time banner saying what moved where, and which
            file to roll back to, until you dismiss it.
          </P>
          <P>
            To go back, stop the container, copy the backup over the live
            config and run the <Code>:2.13</Code> image; 2.x refuses a 3.0
            file rather than guessing at it, and anything changed since the
            upgrade is lost. The{" "}
            <A href="https://github.com/boostctrl/ctrlcenter#upgrading-to-30" external>
              README
            </A>{" "}
            has the full table of what moved.
          </P>
        </Card>

        <Card title="Password & sessions">
          <P>
            The corner menu&apos;s <strong>Sign in</strong> opens the form (at{" "}
            <strong>/login</strong>): the username <strong>admin</strong> and
            the password, or an account&apos;s own name.
            <strong>Admin → Accounts &amp; groups</strong> adds more accounts: an <em>admin</em>
            runs this portal, a <em>member</em> signs in to see the boards, apps
            and bookmarks shared with them. <strong>Add account</strong>{" "}
            makes an <strong>invite link</strong> by default: you pass it on,
            and the person chooses their own password from it. It works once,
            for 72 hours, and is shown once. (You can set a first password to
            hand over instead.) Press an account and it opens in place:{" "}
            <strong>Profile</strong> for its name, role and groups;{" "}
            <strong>Sign-in</strong> to send a reset link, require two-factor,
            turn off a lost authenticator or remove a lost passkey; and{" "}
            <strong>Sessions &amp; tokens</strong> to sign it out or revoke a
            token. Every account, admins included, keeps its own display name,
            password, second factor, passkeys, sessions and tokens on its
            account page (<strong>Your account</strong> in the menus).
            Under <strong>Groups</strong> on the same page you keep the list of
            groups an account can join and a board or item can be shared
            with. Renaming a group, or merging it into another, changes it on
            every account and everything shared with it; removing one makes
            what was shared with that group alone visible to admins only.
          </P>
          <P>
            <strong>Sign in with a provider</strong>, in{" "}
            <strong>Admin → Sign-in methods</strong>, puts a &ldquo;Sign in
            with &hellip;&rdquo; button on the sign-in page through an OpenID
            Connect provider — Nextcloud&apos;s
            OIDC Identity Provider app, Authentik, Authelia, Pocket ID.
            Register CtrlCenter there as a client with the redirect address
            the card shows, then fill in the issuer (for Nextcloud, its own
            address), the client ID and the secret. Each person then connects
            their account once, from its account page, and the button signs
            in to the account connected to that provider account, never to
            one that merely shares its username. A provider account connected
            to nothing is refused, unless you let it make a member account for
            a new name that isn&apos;t taken here. The provider&apos;s
            groups that are on the groups list count for that sign-in. An
            account with its own second factor still enters its code, unless
            the provider says it used one or you tell CtrlCenter the provider
            requires one. &ldquo;Confirm it&apos;s you&rdquo; can go through
            the provider too.
          </P>
          <P>
            <strong>Sign in through the reverse proxy</strong>, on the same
            page, is for a proxy that signs people in itself — Authelia, Authentik,
            oauth2-proxy — and passes who they are in headers
            (<Code>Remote-User</Code>, <Code>Remote-Groups</Code>). A page
            load then signs in to the account of that name. The headers are
            believed only on a connection from the proxy&apos;s own address,
            which you add there (the card shows the address the page came
            from), so nobody reaching CtrlCenter another way can send them;
            this needs the Docker image. The proxy must set or remove these
            headers on every request it passes on, paths it lets through
            without signing in included, or anyone could send their own
            through it. Signing out goes to the proxy&apos;s
            sign-out address when you set one; otherwise the headers
            don&apos;t sign anyone back in until they choose{" "}
            <strong>Continue as &hellip;</strong> on the sign-in page.
            Change your password on your account page. Until the founding
            admin has set one there, its sign-in falls back to the{" "}
            <Code>ADMIN_PASSWORD</Code> environment
            variable. Changing a password signs out that account&apos;s other
            sessions.
          </P>
          <P>
            <strong>Passkeys</strong>, on each account&apos;s page
            (<strong>Your account</strong> in the corner menu and the
            admin&apos;s sidebar), sign in with a
            fingerprint, face or device PIN instead of the password and code:
            add one there, then choose <strong>Sign in with a
            passkey</strong> (or the browser&apos;s offer in the username
            field). A passkey counts as two-factor on its own, works at the
            address it was added at, and the password stays as the way back
            in. Browsers offer passkeys only over HTTPS at a domain name, not
            over plain http or at an IP address; behind a reverse proxy, it
            must pass on <Code>X-Forwarded-Proto</Code> and{" "}
            <Code>X-Forwarded-Host</Code>.
          </P>
          <P>
            <strong>API tokens</strong>, on each account&apos;s page, let a
            script, Home Assistant or an assistant read CtrlCenter as that
            account with <Code>Authorization: Bearer &lt;token&gt;</Code>: the
            status APIs, the Integrations page&apos;s data and the app and
            bookmark lists, seeing what the account sees. An admin&apos;s token
            can also take the dashboard actions. A token never changes settings
            or accounts, is shown once when made, and can expire; Admin → API
            tokens lists every account&apos;s for an admin to revoke.
          </P>
          <P>
            <strong>Sessions</strong>, on your account page, lists the
            browsers you are signed in on and lets you end any of them, or
            sign out everywhere else after using a shared device.{" "}
            <strong>Admin → Security</strong> lists everyone&apos;s.
            A session unused for a day ends on its own (<em>Sign out
            after</em> sets how long), and every session ends seven days after
            it signed in.
          </P>
          <P>
            <strong>Two-factor authentication</strong>, on your account
            page, adds a time-based code from
            an authenticator app to sign-in. Turning it on shows one-time
            recovery codes — keep them somewhere safe, they are the way back
            in without the app — and turning it off asks for a current code.
            It is optional for signing in, but dashboard actions on
            integrations need it: the opt-in can only be turned on once it
            is, and turning it off turns actions off too.
          </P>
          <P>
            Some changes ask for your password again, and the authenticator
            code when the second factor is on: changing the password, turning
            two-factor authentication on or off, editing an integration&apos;s
            address or credentials or turning its actions on, exporting with
            secrets, restoring a backup, and the destructive dashboard
            actions. Signing in counts for ten minutes; after that a{" "}
            <strong>Confirm it&apos;s you</strong> dialog asks once.
          </P>
          <P>
            <strong>Recent activity</strong>, in Admin → Security, lists
            sign-ins and failed attempts, sign-outs, sessions ended, password
            and two-factor changes, confirmations, exports with secrets,
            credential edits and dashboard actions, each with where it came
            from. Alert channels with <em>Security</em> on are told about a
            sign-in from a new address, a lockout, the second factor or
            password changing, and actions turned on.
          </P>
          <P>
            Admin → Security is about the site rather than about you. It
            opens with a <strong>checklist</strong> of
            what the app can see of your deployment — the second factor,
            where the password comes from, whether sign-ins arrive over
            HTTPS and through the proxy you configured, the session secret,
            the stored credentials, dashboard actions, the idle timeout, and a
            sign-in provider or TrueNAS reached over plain http —
            each green, amber or red with the fix. Clear the red rows before
            putting the portal on a public port; they are also logged when the
            server starts.
          </P>
          <P>
            <strong>Stored credentials</strong> — the passwords, keys and
            tokens kept for integrations, alert channels, inbound webhooks,
            API widgets and calendars — are
            encrypted in <Code>config.yaml</Code>, so a copy of the file on its
            own gives none of them away. The key is <Code>CONFIG_KEY</Code> when
            you set one, otherwise a random key kept in{" "}
            <Code>config.key</Code> beside the config: back the two up
            together. <strong>Encrypt now</strong> encrypts any still in
            plaintext (a value typed into the file by hand works, and is
            encrypted at the next save), and <strong>Replace key</strong> saves
            every credential again under a new key. A <Code>{"${NAME}"}</Code>{" "}
            reference stays as it is. An older version of ctrlcenter can&apos;t
            read the encrypted values: export a backup with secrets before
            going back to one.
          </P>
        </Card>

        <Card title="Deployment & security">
          <P>
            ctrlcenter is meant to run <strong>behind a reverse proxy</strong>{" "}
            (for TLS and a stable address). Login attempts are rate-limited per
            client IP — the one your proxy reports in{" "}
            <Code>X-Forwarded-For</Code>, or the connection&apos;s own address
            when there&apos;s no proxy.
          </P>
          <P>
            Set <Code>TRUSTED_PROXY_HOPS</Code> to how many proxies sit in
            front of the app (default <Code>1</Code>). If you expose ctrlcenter{" "}
            <strong>directly, with no proxy</strong>, set it to <Code>0</Code>{" "}
            so each visitor is limited by their actual connection. Otherwise a
            visitor can spoof <Code>X-Forwarded-For</Code> to forge a fresh IP
            on each request and slip past the per-IP login throttle.
          </P>
          <P>
            Installation, environment variables, and the full configuration
            reference live in the{" "}
            <A href="https://github.com/boostctrl/ctrlcenter#readme" external>
              project README
            </A>
            .
          </P>
        </Card>
      </Section>
    </>
  );
  const toc = tableOfContents(content);

  return (
    <>
      <main id="main-content" className="mx-auto flex min-h-screen w-full max-w-8xl flex-col gap-8 px-6 pt-12 pb-24 sm:px-10 lg:pt-16">
        <div>
          <PageNav current="help" {...navPages(site, viewer)} />
          <h1 className="mt-3 text-3xl font-bold">Help</h1>
          <p className="mt-1 text-sm text-ink-50">
            Everything ctrlcenter can do, plus setup notes for admins. Some
            features below appear only when the admin has turned them on.
          </p>
        </div>

        <nav aria-label="On this page" className="glass-card p-5">
          <p className="mb-3 text-xs font-semibold tracking-[0.15em] text-ink-60 uppercase">
            On this page
          </p>
          <div className="grid gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-5">
            {toc.map((group) => (
              <div key={group.title} className="flex flex-col gap-1.5">
                <a
                  href={`#${helpAnchor(group.title)}`}
                  className="text-sm font-semibold text-ink-90 hover:underline"
                >
                  {group.title}
                </a>
                <ul className="flex flex-col gap-1">
                  {group.cards.map((card) => (
                    <li key={card}>
                      <a
                        href={`#${helpAnchor(card)}`}
                        className="text-sm text-ink-60 hover:text-fg hover:underline"
                      >
                        {card}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </nav>
        {content}
      </main>
      {settings.settingsButton && <FloatingNav {...navPages(site, viewer)} />}
    </>
  );
}
