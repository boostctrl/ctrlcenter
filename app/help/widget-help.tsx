// Each widget's help card for /help (#285), keyed by widget id beside the
// widget registry (lib/widgets/defs.ts) and listed there in registry order,
// in the Boards and widgets topic (app/help/topics/admin-content.tsx).
import type { ReactNode } from "react";
import type { WidgetType } from "@/lib/layout";
import { A, P } from "./ui";

export const WIDGET_HELP: Partial<Record<WidgetType, { title: string; body: ReactNode }>> = {
  notes: {
    title: "Notes card",
    body: (
      <>
        <P>
          A free-form card for anything worth keeping in view — maintenance
          reminders, runbook snippets, a message for the household. Write it
          in the card&apos;s settings on <strong>Admin → Boards &amp; widgets</strong> using a safe markdown subset
          (headings, bold and italic, links, lists, quotes, and code
          blocks), then show the card from the home-page layout editor. Raw
          HTML is displayed as text, never rendered.
        </P>
      </>
    ),
  },
  feed: {
    title: "RSS feed card",
    body: (
      <>
        <P>
          Show the latest headlines from one or more RSS, Atom, or JSON
          feeds — news sites, blogs, release notes — merged into a single list,
          newest-first. Add feed URLs in the card&apos;s settings on{" "}
          <strong>Admin → Boards &amp; widgets</strong> (the{" "}
          <strong>Test feed</strong> button confirms each is readable, and
          if you paste a site&apos;s home page it offers to fill in the
          feed it links to), pick how many entries to show, then show the
          card from the home-page layout editor. Add several cards for
          topical sources — a News card and a Releases card, say — and
          place each one separately on the dashboard. With several feeds each entry is labelled by its
          source; entries are fetched server-side and cached for a few
          minutes, and a slow or unreachable feed drops out rather than
          emptying the card. A <strong>Show summaries</strong> toggle adds
          a short snippet from each entry under its headline.
        </P>
        <P>
          The <A href="/reading">Reading</A> page brings every feed card
          together, with more of each feed, its summaries and its pictures.
          It follows the boards: a feed card on a private board is read
          there only for the people who can open that board. A
          feed&apos;s pictures come through CtrlCenter, from the
          public internet or the feed&apos;s own address (not another port
          on its machine); one the feed names anywhere else in your network
          isn&apos;t fetched.
        </P>
      </>
    ),
  },
  countdown: {
    title: "Countdown card",
    body: (
      <>
        <P>
          Labeled dates shown as &ldquo;in N days&rdquo; rows — domain
          renewals, birthdays, deadlines. Add them in the card&apos;s settings on{" "}
          <strong>Admin → Boards &amp; widgets</strong>, then show the card from
          the home-page layout editor. Days count in each visitor&apos;s
          own time zone; today and tomorrow get an accent chip, and past
          dates dim and sink below the upcoming ones.
        </P>
      </>
    ),
  },
  worldClocks: {
    title: "World clocks card",
    body: (
      <>
        <P>
          Live clocks for the time zones you follow — one row each with its
          current time and its own local date. Add zones in the card&apos;s settings on{" "}
          <strong>Admin → Boards &amp; widgets</strong> (each takes an
          optional label; leave it blank to use the zone&apos;s city name),
          then show the card from the home-page layout editor.
        </P>
      </>
    ),
  },
  integration: {
    title: "Integration tiles",
    body: (
      <>
        <P>
          Put any service from <strong>Admin → Integrations</strong> on a
          board as a tile, like its card on that page. The quickest way is
          the integration&apos;s own editor there: under{" "}
          <strong>Page and tile</strong> (<strong>Tile</strong> for a lighter
          one), switch it on for each board. Or, on{" "}
          <strong>Admin → Boards &amp; widgets</strong>, <strong>Add widget</strong>{" "}
          → <strong>Integration</strong> and pick the service.
        </P>
        <P>
          A tile is for admins by default (<strong>Who sees it</strong>:{" "}
          <strong>Admins only</strong>): nobody else gets it at all, and for
          an admin it opens the integration&apos;s own page, or the service
          itself, in a new tab, for a lighter one, which has no page. Set it
          to <strong>Members</strong> and anyone signed in gets it too; set
          it to <strong>Everyone</strong> and visitors do as well. It&apos;s
          the tile&apos;s setting, not the board&apos;s: on a tile that&apos;s
          on several boards, it changes who sees it on each, and its editor
          names them. While its integration is turned off, only an admin
          gets the tile.
        </P>
        <P>
          Each sees a tile at their own level, whatever it&apos;s set to. A
          visitor, and a wall screen, which is signed out, see a reduced
          tile made only of counts and states — torrents downloading,
          streams playing, queries blocked — never a name, title, host, user
          or error message. Anyone signed in sees that with a few safe
          details besides: a Plex, Jellyfin or Tautulli tile says what&apos;s
          playing, without who&apos;s watching or the server&apos;s name; a
          Sonarr or Radarr tile how many health problems it has; and it
          turns amber when something is worth a look, saying how many things
          (&ldquo;2 errored torrents&rdquo;) without naming them. An admin
          sees all of it, as on the Integrations page. Every tile carries
          the name you
          gave the integration, and only an admin&apos;s leads anywhere. To
          see a board as a member does, use <strong>View as</strong> under
          their account; as a visitor does, <strong>Open as a kiosk</strong>.
        </P>
      </>
    ),
  },
  api: {
    title: "API widgets",
    body: (
      <>
        <P>
          Show a number or a few values from any JSON endpoint — a NAS, a
          router, a home-automation hub, your own script. Add one with{" "}
          <strong>Add widget</strong> on <strong>Admin → Boards &amp; widgets</strong>: give it the URL
          (and any headers or a POST body it needs), pick how to show it — a
          single stat, a gauge, label/value rows, or a list — and point each
          value at its place in the response with a JSONPath like{" "}
          <code>$.pool.used_pct</code>. <strong>Test</strong> fetches the
          endpoint right away and shows the raw response beside what the
          widget would show, so you can get the paths right before saving.
        </P>
        <P>
          The server does the fetching, every refresh interval (60 seconds by
          default), so the endpoint only has to be reachable from CtrlCenter.
          A header value can name an environment variable — write{" "}
          <code>Bearer ${"{"}API_TOKEN{"}"}</code> — to keep a token out of the
          config file; it&apos;s only sent to the widget&apos;s saved URL.
          Warning and critical thresholds tint a stat or gauge amber or red,
          and with <strong>Send alerts</strong> on, crossing them sends an
          alert through your channels.
        </P>
        <P>
          A widget is for admins by default (<strong>Admins only</strong>).
          Set it to <strong>Everyone</strong> and visitors see the values you
          picked out — never the URL, the headers, or the rest of the
          response.
        </P>
      </>
    ),
  },
  systemStats: {
    title: "System stats card",
    body: (
      <>
        <P>
          CPU load, memory pressure, and disk fill of whatever runs the
          app, refreshed on each page load. Show the card from the
          home-page layout editor; its title and extra disk rows live in its settings on{" "}
          <strong>Admin → Boards &amp; widgets</strong>.
        </P>
        <P>
          The card names what it measures, because the two are genuinely
          different. In a container (the usual Docker install) it reads{" "}
          <em>this container&apos;s</em> CPU and memory against its
          configured limits — a container can&apos;t see the rest of the
          machine, and the card won&apos;t pretend it does. Run directly on
          a machine and it reads the whole host. To get host numbers from
          inside a container, add{" "}
          <code>/proc:/host/proc:ro</code> to its <code>volumes:</code> and
          run <code>docker compose up -d</code>: the card switches to host
          mode by itself.
        </P>
        <P>
          Disks are per-path either way: the app&apos;s data volume is
          always listed, and any extra path you add has to be mounted into
          the container to be measurable. If the card is on a public
          dashboard, remember signed-out visitors see these numbers too.
        </P>
      </>
    ),
  },
};
