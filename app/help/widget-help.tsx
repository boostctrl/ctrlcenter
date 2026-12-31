// Each widget's help card for /help (#285), keyed by widget id beside the
// widget registry (lib/widgets/defs.ts) and listed there in registry order,
// in the Boards and widgets topic (app/help/topics/admin-content.tsx).
import type { ReactNode } from "react";
import type { WidgetType } from "@/lib/layout";
import { A, P } from "./ui";

export const WIDGET_HELP: Partial<Record<WidgetType, { title: string; body: ReactNode }>> = {
  greeting: {
    title: "Greeting card",
    body: (
      <P>
        Good morning, afternoon or evening, by the clock, and to whoever is
        there: the name on their account, or the one a visitor gave under
        Settings. On a board other than the first it&apos;s the
        board&apos;s name instead. A kiosk&apos;s{" "}
        <strong>Ambient view</strong> leaves it out, as it has the clock and
        the date.
      </P>
    ),
  },
  headerCard: {
    title: "Header card and clock",
    body: (
      <>
        <P>
          The <strong>header card</strong> has the weather now, the date and
          the clock, and a line on how your apps are. Its settings can leave
          the date and clock out. The <strong>clock</strong> is a card of
          its own with the date and the time. On either, and on world clocks,
          turn off <strong>Seconds</strong> for the hour and the minute alone.
        </P>
        <P>
          Whether a time reads 9:00 PM or 21:00 isn&apos;t a card&apos;s to
          say: <strong>Clock</strong>, on <strong>Admin → General</strong>{" "}
          under Site, sets it everywhere at once, a kiosk&apos;s{" "}
          <strong>Ambient view</strong> and the alerts you&apos;re sent
          included, and anyone can choose the other in Preferences.
        </P>
      </>
    ),
  },
  weather: {
    title: "Weather card",
    body: (
      <>
        <P>
          The weather now, with today&apos;s high and low, what it feels
          like and the humidity. Press it for the{" "}
          <A href="/weather">weather page</A>. Its place and units are the
          site&apos;s, on <strong>Admin → General</strong>, until someone
          sets their own in Preferences.
        </P>
        <P>
          <strong>Shows</strong>, in its settings, adds what&apos;s ahead
          under it: the next 6 or 12 hours, or 3, 5 or 7 days from today,
          each day with its high and low. Both have the chance of rain or
          snow. Where the card is wide (two thirds of the board on a large screen,
          or the whole width of most tablets) it has room for the hours and
          the days, and shows both. The hours are by the place&apos;s clock,
          so the time there is beside its name where that isn&apos;t yours.
          The header card keeps to the weather now. A kiosk&apos;s <strong>Ambient view</strong> has the weather
          now beside its clock and each day&apos;s in its week, whichever
          the card shows.
        </P>
      </>
    ),
  },
  sky: {
    title: "Sun, moon & holidays card",
    body: (
      <>
        <P>
          Today&apos;s sunrise and sunset and how long the day is, the
          moon&apos;s phase with the next full or new moon, and the next
          three public holidays, or up to six on a large screen on a card
          made tall enough. It needs no calendar, and your server works
          all of it out. Its settings say which of the three it has.
        </P>
        <P>
          The place is the site&apos;s, under Weather on{" "}
          <strong>Admin → General</strong>, whether the weather is on or
          off. The times are by the clock there, which the weather&apos;s
          forecast says, or with the weather off by the site&apos;s time
          zone, whose clock the card names where it can&apos;t be the
          place&apos;s. The holidays are those
          of the country chosen under Calendar page, on the same page; with
          none chosen, the card has only the sun and the moon. A
          kiosk&apos;s <strong>Ambient view</strong> has it as a panel, and
          leaves the holidays to a calendar on the board while that has one
          coming up.
        </P>
      </>
    ),
  },
  status: {
    title: "Status card",
    body: (
      <>
        <P>
          Whether your apps are up. As <strong>One line</strong> it says
          what&apos;s down and since when, or that all&apos;s well. As{" "}
          <strong>A list of apps</strong>, under <strong>Shows</strong> in
          its settings, each app has a row: whether it&apos;s up, its uptime
          over 24 hours, 7 days or 30 days, and how long its last answer
          took. What&apos;s down comes first, then what&apos;s under
          maintenance, then what needs a look. A list holds 12 apps, and
          says how many more there are on the{" "}
          <A href="/status">Status page</A>; press an app for its history
          over the same time.
        </P>
        <P>
          Where the card is wide enough (half the board on a large screen)
          each row also has 24 bars of its history, the newest on the right:
          an hour each over 24 hours, 7 over 7 days, 30 over 30 days. A
          green bar is time it was up, paler or amber where it missed some
          checks and red where it missed most; blue is maintenance, and
          gray is time it wasn&apos;t checked. An app checked for less time than
          that says since when.
        </P>
        <P>
          <strong>Which apps</strong> keeps either to a group or a tag, or
          to the apps you pick, so a board can have one card for Media and
          another for the servers. A title tells them apart. Everyone sees
          the apps they see on the Status page, and a card with none of them
          isn&apos;t there. On a kiosk&apos;s <strong>Ambient view</strong>{" "}
          the ring counts the apps the board&apos;s status cards are about.
        </P>
      </>
    ),
  },
  attention: {
    title: "Needs a look card",
    body: (
      <>
        <P>
          One list of what wants you, across your apps and integrations: a
          line each, with the worst of what&apos;s wrong and how much more
          there is, or how long an app has been down. A pool, a drive or
          an alert a service calls critical comes first, then what&apos;s
          down, then what&apos;s broken, then an integration whose last reading is
          all there is, then what&apos;s only worth a look. It&apos;s what{" "}
          <A href="/admin/integrations">Integrations</A> has in red or amber,
          and your apps&apos; status checks. Press a line for its page, for its
          card on the Integrations page when it has none, or for its settings
          when it can&apos;t be read. It has 8 lines, and says how
          many more there are; with nothing wrong it&apos;s one that says so.
        </P>
        <P>
          Only admins get it, until <strong>Who sees it</strong> in its
          settings says Members or Everyone. Each of them then sees the apps
          they see on the Status page, and the integrations whose tile a
          board shows them, or whose figures are on an app&apos;s card of
          theirs. It tells them no more than those do, with no link. A
          kiosk&apos;s <strong>Ambient view</strong> leaves the card out: the
          ring a Status card gives it says which apps are down.
        </P>
      </>
    ),
  },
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
  todo: {
    title: "To-do list card",
    body: (
      <>
        <P>
          A list everyone who sees the card shares, for the shopping or the
          chores. Anyone signed in types into it, ticks things off and
          removes them, on the board itself; a visitor only reads it. A list
          pasted from a note goes on as a thing to a line. Two
          people can change one list at once: each change is made to the list
          as it is by then, and a board left open shows the other&apos;s
          within half a minute.
        </P>
        <P>
          What&apos;s ticked stays on the list, struck through, until someone
          presses <strong>Clear</strong> under it. <strong>Undo</strong> puts
          back what you&apos;ve just removed or cleared. A list holds 100 things.
          It goes with the card when the card is removed, and a copy of the
          card starts with an empty one. An export has what&apos;s on it. A
          kiosk shows only what&apos;s still to do; its{" "}
          <strong>Ambient view</strong> in large letters, with how many are
          left.
        </P>
      </>
    ),
  },
  // All three of the Media page's cards (#1202).
  mediaAdded: {
    title: "The Media page's cards",
    body: (
      <>
        <P>
          Each row of the <A href="/media">Media</A> page can go on a board
          as a card: Recently added as <strong>Added lately</strong>{" "}
          (what&apos;s new on Plex and Jellyfin, and which has it), This week
          on TV as <strong>This week&apos;s episodes</strong> (from Sonarr)
          and Coming soon as <strong>Films coming</strong> (from Radarr).
          <strong> View all</strong> opens that row on the Media page.
        </P>
        <P>
          The card&apos;s width decides how it looks. Wide enough for about
          four posters (half the board on a large screen), it&apos;s a row of
          them, twelve at most, which scrolls sideways. Narrower, and on
          every phone, it&apos;s a list of five with small posters. Past
          those, either says how many more there are. A kiosk&apos;s{" "}
          <strong>Ambient view</strong> has the titles in large letters,
          without posters.
        </P>
        <P>
          They&apos;re for whoever the{" "}
          <A href="/help/integrations#the-media-page">Media page</A> is for,
          and what feeds it feeds them: while it&apos;s for members, a
          visitor&apos;s board, and a kiosk, leaves them out. A card&apos;s
          own <strong>Who sees it</strong> can keep it to fewer. With the page
          off, <strong>Add widget</strong> doesn&apos;t offer them, and one
          already on a board shows only you a line saying why.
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
          <strong>Test feed</strong> button confirms each is readable and says
          whether its stories open here, in Reading, or on their own site, and
          if you paste a site&apos;s home page it offers to fill in the
          feed it links to), pick how many entries to show, then show the
          card from the home-page layout editor. Add several cards for
          topical sources — a News card and a Releases card, say — and
          place each one separately on the dashboard. With several feeds each entry is labeled by its
          source; entries are fetched server-side and cached for a few
          minutes, and a slow or unreachable feed drops out rather than
          emptying the card. A <strong>Show summaries</strong> toggle adds
          a short snippet from each entry under its headline, and{" "}
          <strong>Show pictures</strong> a small picture beside each entry
          that has one, where the card is wide enough: half the board on a
          large screen.
        </P>
        <P>
          The <A href="/reading">Reading</A> page brings every feed card
          together, with more of each feed (a card&apos;s newest 30
          stories), its summaries and its pictures, and a chip for each
          feed. <strong>More in Reading</strong>, in a card&apos;s heading,
          opens it on that card&apos;s feeds. A card&apos;s <strong>On the Reading page</strong>{" "}
          setting keeps its pictures, or the whole card, off the page; the
          card on its board stays as it is. What you&apos;ve read on this
          device is set back on both: opening a story on a card marks it
          read, and the page is where one is marked unread again. On a card
          that&apos;s kept off the page, a story you&apos;ve opened stays set
          back, as a link you&apos;ve followed does. It follows the boards: a feed
          card is read there only by the people who can open a board
          it&apos;s on and whom its <strong>Who sees it</strong> lets see
          it. A feed&apos;s pictures come through CtrlCenter, from the
          public internet or the feed&apos;s own address (not another port
          on its machine); one the feed names anywhere else in your network
          isn&apos;t fetched.
        </P>
        <P>
          Many feeds carry only a summary of each story, or its first
          paragraphs. Where a feed doesn&apos;t say whether that&apos;s all
          of one, the story says that this is all its feed has, over the way
          to its site.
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
          <strong>Page and tile</strong>, switch it on for each board. Each switch says who will see
          the tile there, and, on a board whose wall screen is Ambient, that
          it won&apos;t show there unless its Who sees it is Everyone. Or, on{" "}
          <strong>Admin → Boards &amp; widgets</strong>, <strong>Add widget</strong>{" "}
          → <strong>Integration</strong> and pick the service.
        </P>
        <P>
          A tile is for admins by default (<strong>Who sees it</strong>:{" "}
          <strong>Admins only</strong>): nobody else gets it at all, and for
          an admin it opens the integration&apos;s own page. Set it
          to <strong>Members</strong> and anyone signed in gets it too; set
          it to <strong>Everyone</strong> and visitors do as well. It&apos;s
          the tile&apos;s setting, not the board&apos;s: on a tile that&apos;s
          on several boards, it changes who sees it on each, and its editor
          names them. While its integration is turned off, or has no address
          yet, only an admin gets the tile.
        </P>
        <P>
          Each sees a tile at their own level, whatever it&apos;s set to. A
          visitor, and a wall screen, which is signed out, see a reduced
          tile made only of counts and states — torrents downloading,
          streams playing, queries blocked — never a name, title, host, user
          or error message. Anyone signed in sees that with a few safe
          details besides: a Plex, Jellyfin, Emby, Tautulli,
          Audiobookshelf or Navidrome tile says what&apos;s playing, without who&apos;s
          watching or listening, or the server&apos;s name; a
          Sonarr or Radarr tile how many health problems it has; and it
          turns amber when something is worth a look, saying how many things
          (&ldquo;2 errored torrents&rdquo;) without naming them. An admin
          sees all of it, as on the Integrations page. What visitors and
          members see is yours to change, under <strong>Permissions</strong>{" "}
          on <strong>Admin → Accounts &amp; groups</strong>. Every tile
          carries the name you
          gave the integration, and only an admin&apos;s leads anywhere. To
          see a board as a member does, use <strong>View as</strong> under
          their account; as a visitor does, <strong>View as a visitor</strong>{" "}
          in the layout editor&apos;s <strong>Board</strong> menu.
        </P>
        <P>
          Some can be a list instead of a tile, under <strong>Shows</strong> in
          the card&apos;s editor: what&apos;s playing on a media server or
          Tautulli, what&apos;s coming up on Sonarr or Radarr, Proxmox
          VE&apos;s nodes and busiest guests, Unraid&apos;s array, parity and
          disks, and the containers that are stopped, unhealthy or keep
          restarting on Docker or Portainer. It takes a card a third of the
          board wide or more; a narrower one stays a tile. Its rows are names, so only admins get
          the list, but for two: whoever may see what&apos;s playing gets its
          titles, and members who may see Sonarr&apos;s or Radarr&apos;s
          releases on the calendar get what&apos;s coming up. Anyone else gets
          the tile.
        </P>
      </>
    ),
  },
  sensors: {
    title: "Home Assistant sensors card",
    body: (
      <>
        <P>
          What up to 12 things in your Home Assistant say just now: a
          temperature, a door, a lock, who&apos;s home. Connect it on{" "}
          <A href="/admin/integrations">Admin → Integrations</A> first, then
          add the card and, in its settings, search for each entity and tick
          it. Under <strong>On the card</strong> you can put them in order and
          give any of them a name of your own; one without goes by Home
          Assistant&apos;s.
        </P>
        <P>
          They&apos;re in Home Assistant&apos;s own words (<em>Open</em>,{" "}
          <em>Locked</em>, <em>Wet</em>), with a figure to as many decimals as
          it shows there. One it has lost touch with reads{" "}
          <em>Unavailable</em>. When Home Assistant itself can&apos;t be read
          the card says so and when its states are from, and stops showing
          them after half an hour. The card only reads: nothing on it can
          switch, lock or open anything.
        </P>
        <P>
          Only admins get the card until its <strong>Who sees it</strong> says
          more. Whoever that is sees every state on it as it is, so think
          before you put a lock or a door on one for <strong>Everyone</strong>.
          Like a tile, it takes <strong>Counts and states</strong> under
          Permissions. What you didn&apos;t pick, Home Assistant&apos;s address
          and its token stay on the server.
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
          Many services answer with a list, and the figure you want is how many
          it has: end the path with <code>.length</code>, as in{" "}
          <code>$.due_products.length</code>. When a path reaches a list,{" "}
          <strong>Test</strong> says so, and <strong>Add .length</strong> does it
          for you. A number in brackets takes one item from a list instead,
          counting from 0: <code>$.due_products[0].name</code> is the first
          one&apos;s name.
        </P>
        <P>
          A value shows as it comes unless you say what it is: a size, a speed,
          a percentage, a duration, a date, or the time since one. So{" "}
          <code>1288490188800</code> reads as 1.2 TiB, and a backup&apos;s last
          run as 3h ago.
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
  embed: {
    title: "Embedded page card",
    body: (
      <>
        <P>
          Another page in a frame on the board: a graph, a map, a page of
          your wiki. Give it the page&apos;s address in the card&apos;s
          settings, on <strong>Admin → Boards &amp; widgets</strong>, and
          drag the card&apos;s lower edge while you edit the board to set how
          tall it is, up to 800 pixels. On a phone it leaves some of the
          board in sight. <strong>Open</strong>, beside its heading, opens
          the page by itself.
        </P>
        <P>
          The page may do nothing but show itself until you tick more:{" "}
          <strong>Run its scripts</strong>, which nearly every app needs,{" "}
          <strong>Keep its cookies and settings</strong>,{" "}
          <strong>Send forms</strong> and <strong>Open new tabs</strong>. The
          last two are for pages you do something on.
        </P>
        <P>
          Some pages don&apos;t let themselves be shown inside another, and
          the card says so. That&apos;s set in the app itself: Grafana, for
          one, has <code>allow_embedding</code>. Your browser opens the
          page, so it has to be reachable from where you are, and on https if
          your dashboard is. CtrlCenter only asks it whether it can be shown.
          A page that needs you signed in stays signed in only where your
          browser lets it, which is mostly when it shares your
          dashboard&apos;s domain.
        </P>
        <P>
          The card shows only the address you gave it: a link to another one
          is for <strong>Open new tabs</strong>. A page that comes light and
          dark goes by your device, not by your dashboard&apos;s look; many
          take one in their address, as Grafana does with{" "}
          <code>?theme=dark</code>. A kiosk&apos;s <strong>Ambient view</strong>{" "}
          leaves the card out.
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
          app, kept current while the page is open. Show the card from the
          home-page layout editor; its title and extra disk rows live in its settings on{" "}
          <strong>Admin → Boards &amp; widgets</strong>, and so does what
          it <strong>Shows</strong>: the load average, the CPU&apos;s
          temperature, the network in and out, and the uptime are there to
          switch on. The temperature is left out where the server has no
          sensor for it that CtrlCenter can read, as in most virtual
          machines.
        </P>
        <P>
          The card names what it measures, because the two are genuinely
          different. In a container (the usual Docker install) it reads{" "}
          <em>this container&apos;s</em> CPU and memory against its
          configured limits, and its own network: a container can&apos;t
          see the rest of the machine&apos;s, and the card won&apos;t
          pretend it does. The load, the temperature and the uptime are the
          whole machine&apos;s even there, and the line under them says
          which is whose. Run directly on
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
  apps: {
    title: "Applications card",
    body: (
      <P>
        Your apps, a tile each to open one from, with how it&apos;s doing if
        it&apos;s checked. It shows all of them, or those of one{" "}
        <strong>Group</strong> or one <strong>Tag</strong>, with the private
        ones among them, left out or alone, so <em>Media</em> and{" "}
        <em>Servers</em> can be cards of their own, each with its{" "}
        <strong>Card title</strong>. Everyone gets the apps that are for
        them, and no card where none is. Apps are added on{" "}
        <A href="/admin/apps">Admin → Apps</A>: one with{" "}
        <strong>On boards</strong> off is only checked, and on no card.
      </P>
    ),
  },
  bookmarks: {
    title: "Bookmarks card",
    body: (
      <P>
        Your bookmarks as links under their groups: every group, or the one
        you choose under <strong>Group</strong>. A group&apos;s icon and
        color are on its heading here. Everyone gets the bookmarks that are
        for them. They&apos;re added on{" "}
        <A href="/admin/bookmarks">Admin → Bookmarks</A>, where{" "}
        <strong>Manage groups</strong> has the groups&apos; order.
      </P>
    ),
  },
};
