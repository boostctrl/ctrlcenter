// The admin guide: monitoring. Moved from the one long
// help page (#277) into its topics; each Part is a section with its own
// heading and anchor (app/help/ui.tsx).
import { A, Code, Kbd, LIST_CLASS, P, Part, STEPS_CLASS } from "../ui";
import { DOCS_PLACES, FEATURE_FORM } from "@/lib/docs-site";
import { LITE_CATALOG, LITE_IDS } from "@/lib/services/catalog";
import { MAX_INTEGRATIONS } from "@/lib/schema/integrations";

// "A, B and C".
const listOf = (names: string[]) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

export function Checks() {
  return (
    <>
      <Part title="Uptime monitoring">
        <P>
          Give any app a health check and its results show on{" "}
          <A href="/status">/status</A>. Pick the method that fits the
          service.
        </P>
        <ul className={LIST_CLASS}>
          <li>
            <strong>HTTP.</strong> A request, with what counts as up:{" "}
            <strong>2xx &amp; 3xx</strong> (a success or a redirect, where a
            new app starts), <strong>2xx &amp; 3xx + sign-in</strong> (a 401
            or 403 as well, for an app behind a login or a proxy&apos;s
            access list), <strong>Any response</strong>, or codes you list.
            Under Any response, a proxy&apos;s 502 or 504 (the app behind it
            isn&apos;t answering) still counts as up, but shows amber with
            a warning, so a stopped app doesn&apos;t pass as healthy.
            It can also require a keyword in the response body. The
            app&apos;s Monitoring section and Admin → Monitors show the code
            each check got last.
          </li>
          <li>
            <strong>TCP.</strong> A port accepts a connection.
          </li>
          <li>
            <strong>DNS.</strong> Asks the DNS server at the app&apos;s
            address (a Pi-hole, AdGuard Home or your router) for a name.
            With <strong>Name to look up</strong> empty it asks for{" "}
            <code>example.com</code>, and any answer counts. Name one of
            yours, such as <code>home.lan</code>, and it&apos;s up only
            while the server gives that name an address (IPv4, or IPv6 when
            there&apos;s none), so a local record that goes missing shows.
            It asks on port 53, whatever port the app&apos;s address has;
            set <strong>Port</strong> for a server that listens elsewhere.
          </li>
          <li>
            <strong>Ping.</strong> An ICMP echo, which Docker lets the
            container send. A down one says why:{" "}
            <strong>Ping isn&apos;t allowed here</strong> when the container
            may not ping (set the <Code>net.ipv4.ping_group_range</Code>{" "}
            sysctl to <Code>0 2147483647</Code>),{" "}
            <strong>No ping command here</strong> when CtrlCenter runs
            somewhere without one (its image has one: install your
            system&apos;s, or use a TCP check), <strong>Name not found</strong>{" "}
            as below, and <strong>No reply</strong> when the host is off or
            set not to answer pings, as many firewalls and Windows are.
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
            run is missed. Say how often the job runs, up to a week. A job
            that failed can say so by adding <code>?status=down</code>, as
            one written for Uptime Kuma may already. It needs no URL:
            without one, no Applications card shows it, and an alert about
            it opens its page here instead, once <strong>Site address</strong>{" "}
            is set under General. A new
            one is <em>Waiting for its first check</em> until its job first
            calls, and down if a whole interval, an hour at least, passes
            without it. A down one stays down until its job calls, and
            says why: <strong>No ping yet</strong> when none has come,{" "}
            <strong>Ping overdue</strong> when the last one is older than
            its interval and a minute,{" "}
            <strong>Its job said it failed</strong> until its next call. A
            run that was due while CtrlCenter was off isn&apos;t counted as
            missed: its job has a whole interval more from when CtrlCenter is
            back, twice in a row at most. Monitors, its page under Status
            and the app&apos;s own editor say when its last ping came and
            when the next is due, to admins alone.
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
          A check asks the app&apos;s own address. An app that opens through
          a reverse proxy can be checked where it runs instead: under{" "}
          <strong>Monitoring</strong>, set <strong>Address to check</strong>{" "}
          to its address on your network, such as{" "}
          <Code>http://192.168.1.20:2283</Code>. The check then says how the
          app is, and not how the proxy is. Every kind of check but Push
          takes one, and only admins ever see it.
        </P>
        <P>
          A background poller records history on its own schedule, so uptime
          accrues even when no one has the page open. Completed outages are
          recorded with the exact moment the check failed and the moment it
          recovered, and each service&apos;s detail page lists them for 90
          days.
        </P>
        <P>
          Change what an app&apos;s check asks (its kind, address, port, or
          what it looks for) and its history marks it. The old results stay,
          the charts draw a line where it changed, and the uptime and the
          average response time count from there. Under them it says{" "}
          <em>check changed</em> and when, and an app&apos;s Outages say
          which are from before.
        </P>
        <P>
          Every app is checked on the interval set in{" "}
          <strong>Admin → Monitors</strong>, which also lists every
          app&apos;s check in one table, what&apos;s down first: how it is
          checked, what counts as up, how often, and how it is doing now. Press an app there and its
          editor opens on <strong>Monitoring</strong>;{" "}
          <strong>Add a check</strong> opens a new app there. Under{" "}
          <strong>Advanced check settings</strong> in an app&apos;s{" "}
          <strong>Monitoring</strong> section you can
          give it its own interval, a longer timeout for a slow service, and a
          few quick retries so a brief blip doesn&apos;t count as an outage.{" "}
          <strong>Retries</strong> are quick tries inside one check, while{" "}
          <strong>Confirmations before down</strong>, on{" "}
          <strong>Admin → Alerts</strong>, counts whole checks: Retries 2 makes
          each check try three times, and Confirmations 2 needs two such checks
          in a row, so six failed tries before an alert fires. Both places
          say how long an app can be down before you hear, as they&apos;re set.
          Switch off <strong>Monitor this app</strong> for anything that
          doesn&apos;t need watching; its history is kept for when it&apos;s
          back on.
        </P>
      </Part>
      <Part title="How status shows">
        <P>
          An app&apos;s tile has a dot in its corner. <em>App status</em>, on{" "}
          <strong>Admin → Site look</strong>, changes that on every board:
        </P>
        <ul className={LIST_CLASS}>
          <li>
            <strong>Border.</strong> The tile&apos;s own border takes the
            color, so it needs no room for a dot.
          </li>
          <li>
            <strong>Ring.</strong> A ring around the app&apos;s icon.
          </li>
          <li>
            <strong>Pill.</strong> The word on the tile&apos;s top edge:{" "}
            <em>Up</em>, <em>Down</em>, <em>Needs a look</em> (a certificate
            about to expire, say) or <em>Maintenance</em>.
          </li>
          <li>
            <strong>Bar.</strong> A bar along the tile&apos;s left edge.
          </li>
          <li>
            <strong>Glow.</strong> A glow around the tile.
          </li>
        </ul>
        <P>
          With any of them, an app that isn&apos;t simply up has that word on
          its tile, in place of what the app is where it has the dot, and all
          but the pill are heavier when it&apos;s down, so
          you never have to go by the color. Point at a tile to read what the
          check got. A card with one line on how everything is takes the
          border, the bar or the glow; a card that lists your apps takes the
          pill or the bar. Otherwise they keep their dots, as the header card
          does. A kiosk&apos;s ambient view has marks of its own.
        </P>
        <P>
          The <A href="/status">Status page</A> has a choice of its own, the
          dot, the pill or the bar, and stays on the dot whatever the boards
          have. No theme changes either. The colors are the theme&apos;s: in
          the theme builder, <em>Color-blind safe</em>, under Colors, sets
          four easier to tell apart with any kind of color vision.
        </P>
      </Part>
      <Part title="Checks and your DNS">
        <P>
          A check looks its app&apos;s name up afresh each time, through the
          CtrlCenter container&apos;s DNS server, and connects to the same
          address as the dashboard link, or to the app&apos;s <em>Address to check</em>. If your names resolve one way
          outside (a public record, perhaps behind Cloudflare) and another at
          home (a rewrite in AdGuard Home or Pi-hole pointing at your reverse
          proxy), the container must ask your local DNS server, or every check
          goes out through the internet: a WAN outage then marks every app
          down while the apps are fine. Set <Code>dns:</Code> on the container
          to your local DNS server;{" "}
          <A href={DOCS_PLACES.splitDns} external>
            Troubleshooting
          </A>
          , in the documentation, shows how, and how to see what a name resolves to inside the
          container.
        </P>
        <P>
          A check that gets no answer, or an HTTP error, says why to an admin, on the status page,
          in the outage log and under Admin → Monitors, and in its alert.
          Everyone else reads it in plain words, such as &ldquo;Unreachable&rdquo;.
        </P>
        <ul className={LIST_CLASS}>
          <li>
            <strong>Name not found</strong>, or{" "}
            <strong>DNS server didn&apos;t answer</strong>: the case above.
          </li>
          <li>
            <strong>Connection refused</strong>: nothing listens on that
            port.
          </li>
          <li>
            <strong>Timed out</strong>: the app didn&apos;t answer in time.
          </li>
          <li>
            <strong>Certificate not trusted</strong>: a self-signed or
            private certificate. Check it over HTTP, or with a TLS or TCP
            check, which don&apos;t judge trust.
          </li>
          <li>
            <strong>Port not allowed for web requests</strong>: one of the
            ports web requests refuse, such as a camera&apos;s 554. Use a TCP
            check, or an address on another port.
          </li>
          <li>
            <strong>Keyword not found</strong>,{" "}
            <strong>The JSON query didn&apos;t match</strong>,{" "}
            <strong>The answer isn&apos;t JSON</strong>, or{" "}
            <strong>The page is too large to search</strong>: it answered,
            but not with what the check looks for, in the first 2 MiB.
          </li>
          <li>
            <strong>The JSON query isn&apos;t valid</strong>: fix its{" "}
            <strong>JSON query</strong> in the app&apos;s{" "}
            <strong>Monitoring</strong> section.
          </li>
        </ul>
      </Part>
    </>
  );
}

export function Integrations() {
  return (
    <>
      <Part title="Connecting a service">
        <ol className={STEPS_CLASS}>
          <li>
            On <strong>Admin → Integrations</strong>, press{" "}
            <strong>Connect a service</strong>.
          </li>
          <li>
            Under <strong>Service</strong>, type its name, or what it does,
            such as <Code>dns</Code> or <Code>backup</Code>, and choose it.
            Give it a <strong>Name</strong>, and fill in its address and its
            key or login. <strong>How to connect</strong> and the service&apos;s
            name, above the fields, opens its page in the documentation in
            a new tab, which says where to find its address and its key or
            sign-in.
          </li>
          <li>
            Press <strong>Test connection</strong>, then{" "}
            <strong>Connect</strong>. With a key or password filled in,
            Connect asks the service first: if it turns that down, the form
            says so, and <strong>Add it anyway</strong> adds it all the
            same. A service that can&apos;t be reached yet, or that answers but
            not as it should, is added, and Connect says which.
          </li>
        </ol>
        <P>
          Connect TrueNAS, Unraid, Proxmox VE, Home Assistant, UniFi, Docker,
          Portainer, AdGuard Home, Nginx Proxy Manager, Plex, Jellyfin,
          Tautulli, Seerr, Sonarr, Radarr, qBittorrent or Gluetun on the
          private{" "}
          <A href="/admin/integrations">Integrations</A> page (
          <strong>Admin → Integrations</strong>) — as many of each as you
          run, up to {MAX_INTEGRATIONS} in all, each with its own name — and
          the same page shows them at a
          glance. A command
          deck at the top reads the whole system at once: a ring
          with one arc per service, green when it&apos;s fine, amber when
          something is worth a look (a Sonarr whose indexer is unavailable,
          a torrent in error) and red when it needs fixing, beside the
          totals across your services and a list of what needs attention,
          each linking to the page that explains it. A total that adds up
          more than one service (Library, with two Sonarrs and a Radarr)
          shows just their cards. <strong>Streams</strong> and{" "}
          <strong>Downloads</strong>, which say what&apos;s happening now,
          count only the services that answered this time, and say how
          many didn&apos;t. <strong>Library</strong> keeps a service&apos;s
          last reading of the week, and says how many it has none from.
          The ring counts a stale service as not answering. A card&apos;s
          dot goes
          amber or red the same way, and says <em>Worth a look</em> or{" "}
          <em>Needs fixing</em>.
        </P>
        <P>
          Under the deck
          sits a card per service, with{" "}
          <strong>Open</strong> for its own page and{" "}
          <strong>Configure</strong>, which opens its settings right under
          its row: its connection, the alerts it can send, and whether
          actions are allowed. Changes there save as you make them, but for
          a new address, username, key or password, or a change to{" "}
          <strong>Allow self-signed certificate</strong> or actions turned
          on: saving one can ask you
          to confirm it&apos;s you, and the question shouldn&apos;t come
          mid-typing, so it waits until you press <strong>Save now</strong>{" "}
          (or Ctrl/⌘+S) or <strong>Close</strong>, and closing the tab
          before then asks first. A stored key or password is never shown
          again: leave the field blank to keep it, or type to replace it. A
          new one is tried against the service as it&apos;s saved, and so is
          a new username or address. One the service turns down, or an
          address it doesn&apos;t answer at, isn&apos;t saved: the one before
          stays in use, and the form says so, with{" "}
          <strong>Put back the key before</strong> and{" "}
          <strong>Save it anyway</strong>.
        </P>
        <P>
          <strong>Problems</strong> narrows the cards to the red and amber
          ones, the red first, under a
          heading that says how many of how many with <strong>Show all</strong>;
          it stays in the page&apos;s address, so a reload keeps it. The cards start
          out by kind (network, then storage and containers, then the smart
          home, then media, then downloads, then the household);
          drag one by the grip at the bottom left of its card to put it
          anywhere, or use <strong>Move earlier</strong> and{" "}
          <strong>Move later</strong> in its settings&apos;{" "}
          <strong>Page and tile</strong> section.
        </P>
        <P>
          Services you haven&apos;t connected wait in one row below the cards.
        </P>
        <P>
          Everything updates live while the tab is open: every few
          seconds for the busiest services (Plex, Jellyfin, Tautulli,
          qBittorrent), every half a minute to a minute for the slower ones
          (TrueNAS, Unraid, Proxmox VE, Home Assistant, Sonarr, Radarr,
          Prometheus, Healthchecks), and every five minutes for what changes
          slowly (Scrutiny, Immich, Komga, Nextcloud, Kavita, Mealie,
          Changedetection.io, Speedtest Tracker).
        </P>
      </Part>
      <Part title="Lighter integrations">
        <P>
          Some services connect more lightly:{" "}
          {listOf(LITE_IDS.map((id) => LITE_CATALOG[id].label))}. Each gets a
          card with up to four of its numbers, the first one&apos;s last 24
          hours as a line where it moved, and the same test-connection
          button.
        </P>
        <P>
          A problem it reports (a system down, a drive failing its checks,
          blocking turned off) gives the card a red ring, and a line on the
          deck&apos;s list. Amber is for what&apos;s often chosen or passes by
          itself (downloads paused, a subtitle provider resting).
        </P>
        <P>
          Either sends an alert if you turn it on in its{" "}
          <strong>Alerts</strong> settings:
        </P>
        <ul className={LIST_CLASS}>
          <li>
            Where a problem can pass by itself, such as a check that failed
            once or a server that&apos;s restarting, the alert waits until it
            has lasted two minutes, or as long as you set under{" "}
            <strong>Alert after</strong> there. It&apos;s ten for Pi-hole,
            whose own pause is five, and for Prowlarr, which sets an indexer
            aside for a few minutes at a time. The card says so at once.
          </li>
          <li>
            When a second check goes down while the alert stands, even as the
            first comes back, the alert is sent again once that one has lasted
            as long. When one problem clears beside another, the message says
            what&apos;s still wrong.
          </li>
          <li>
            Lidarr&apos;s warnings that may hold up downloads are shown and
            not sent, as Sonarr&apos;s and Radarr&apos;s are.
          </li>
        </ul>
        <P>
          Where the service names what&apos;s down (a server behind Traefik, a
          check, a drive), its card, the deck and the alert name the first
          three and count the rest, for admins alone: anyone else sees only
          how many, as a name can be an address in your network.
        </P>
        <P>
          A lighter integration&apos;s own page has every figure CtrlCenter
          reads of it, what&apos;s playing on a media server, and each thing
          it checks in words, with everything a problem is about rather than
          the first three, and what the service says that&apos;s routine.
          Which torrents errored in Deluge, which providers rest in Bazarr and
          which alerts Netdata raised are asked for when you open it. Uptime
          Kuma&apos;s, Gatus&apos;s and Healthchecks&apos; list each check and
          how it is, those that are down first. Once something has moved, the
          last 24 hours, or the last hour, are under that: a chart of each
          figure that did, and a line for those that hardly did.{" "}
          <strong>Open</strong> at its top leads to the service
          itself; Caddy and the node exporter have nothing there to open. The
          full integrations are the ones people live in, with their lists,
          the detail and, for some, actions.
        </P>
        <P>
          Traefik, Caddy and the node exporter are read from their
          Prometheus metrics. Traefik and Caddy keep theirs off until you
          turn them on (Traefik&apos;s <Code>metrics.prometheus</Code>,
          Caddy&apos;s <Code>metrics</Code> option); each one&apos;s page in
          the documentation says how. Give the address the metrics are
          served at, with or without <Code>/metrics</Code>. A rate, such as
          requests a second, shows once CtrlCenter has read them twice, a
          moment apart. Test connection names the machine a node exporter is
          about, and says when it&apos;s in a container that can&apos;t see
          the host&apos;s disk.
        </P>
        <P>
          Missing a service you run? If it has an API that answers in JSON,
          an <A href="/help/boards#api-widgets">API card</A> can show a
          figure or a list from it on a board: <strong>Connect a
          service</strong> offers one when it finds nothing for what you
          typed. Or ask for the service on{" "}
          <A href={FEATURE_FORM} external>
            GitHub
          </A>
          , saying which it is and what you&apos;d want to see from it: a
          lighter integration is a short description of where its numbers are,
          so a new one is quick to add.
        </P>
      </Part>
      <Part title="Where Open leads">
        <P>
          The address CtrlCenter reads a service at may be one a browser
          can&apos;t open, such as a container&apos;s name. So{" "}
          <strong>Open</strong> takes you to your app&apos;s address for it,
          when you have one: the app at the same address, or checked there, or
          named as the integration is. With two apps of that name, it takes
          neither. The links on its page go there too. To send them somewhere
          else, set <strong>Address to open</strong> under the
          integration&apos;s <strong>Configure</strong>; connecting a service
          by its container&apos;s name asks for it at once. A report from an inbound webhook that
          names no address of its own leads there too.
        </P>
      </Part>
      <Part title="Each service's page">
        <P>
          Open a card for that service&apos;s own page: its headline
          numbers, then the detail.
        </P>
        <ul className={LIST_CLASS}>
          <li>
            <strong>TrueNAS</strong>: pools, alerts and apps.
          </li>
          <li>
            <strong>Unraid</strong>: the array and its space, the parity
            check, each disk with its temperature and errors, the
            containers, the VMs, and the alerts and warnings still unread.
          </li>
          <li>
            <strong>Proxmox VE</strong>: the cluster, each node, storage, VM
            and container, and the backups and tasks that failed.
          </li>
          <li>
            <strong>Home Assistant</strong>: the repairs, the notifications,
            the integrations that didn&apos;t set up, the entities by domain
            and those unavailable or unknown, the automations, updates
            waiting and low batteries.
          </li>
          <li>
            <strong>UniFi</strong>: clients and devices.
          </li>
          <li>
            <strong>Portainer</strong>: environments and their containers.
          </li>
          <li>
            <strong>Docker</strong>: the containers on a host, any that fail
            their health check or keep restarting first.
          </li>
          <li>
            <strong>AdGuard Home</strong>: the query trend and the
            most-blocked domains.
          </li>
          <li>
            <strong>Plex</strong>: who&apos;s streaming, the libraries, what
            was added lately with its artwork, the version and any update
            waiting. It connects with the server owner&apos;s Plex token: in
            Plex Web, an item&apos;s <strong>Get Info → View
            XML</strong> shows it at the end of the address.
          </li>
          <li>
            <strong>Jellyfin</strong>: who&apos;s streaming, the libraries,
            what was added lately with its artwork, the version and whether a
            newer one is out, and any scheduled task that failed.
          </li>
          <li>
            <strong>Tautulli</strong>: who&apos;s streaming.
          </li>
          <li>
            <strong>Nginx Proxy Manager</strong>: each proxy host, and when
            each certificate ends. It signs in as one of its users, by email
            and password, without two-factor.
          </li>
          <li>
            <strong>Seerr</strong>: the requests waiting for approval.
          </li>
          <li>
            <strong>Sonarr and Radarr</strong>: what&apos;s coming up, what
            was lately grabbed or imported, and what&apos;s downloading. For
            one that&apos;s stuck, what the service says is wrong, such as
            &ldquo;Import pending&rdquo;.
          </li>
          <li>
            <strong>qBittorrent</strong>: every torrent.
          </li>
        </ul>
        <P>
          If a service stops
          answering, its page keeps showing the last data it had, from when
          it was last open, and says how old it is. Its card says why, and
          when it was read
          (&ldquo;Can&rsquo;t reach · last reading 12m ago&rdquo;).
        </P>
        <P>
          The pages of AdGuard Home, Nginx Proxy Manager, Plex, Jellyfin,
          Seerr and UniFi say which of their alerts are on, and lead to
          them. While one that&apos;s on finds something (a scheduled task
          that failed, more requests waiting than you allow), the page says
          so at its top, and its status reads{" "}
          <strong>Worth a look</strong> or <strong>Needs fixing</strong>.
        </P>
      </Part>
      <Part title="Streams">
        <P>
          The deck&apos;s <strong>Streams</strong> number opens one page of
          everything playing now on Plex, Tautulli, Jellyfin and Emby together:
          what&apos;s on, who&apos;s watching, from which server, on which
          player and how far in. A server that two integrations read, such as
          Plex and the Tautulli watching it, counts once. Emby&apos;s streams
          are listed by title, as who&apos;s watching isn&apos;t read from
          it. A server that can&apos;t be read is named at the top, with when
          it last was, and its streams aren&apos;t counted. Each stream says
          how it plays, here and on its service&apos;s own page: <strong>Direct Play</strong> sends the
          file as it is; <strong>Direct Stream</strong> copies its video and
          audio into a container the player takes; <strong>Transcode</strong>{" "}
          has the server convert it, and says why: the video, the audio,
          the subtitles (burned into the picture), the container, or the
          bandwidth, when it plays at a lower quality than the file for a
          slow connection or because the player asked for less.
        </P>
        <P>
          Under a stream is as much as its server says of the rest: the
          quality of its video and, when it&apos;s converted, the one it&apos;s
          sent in; whether that&apos;s done <strong>in hardware</strong> or{" "}
          <strong>in software</strong>, which keeps the processor busy and is
          the likeliest to stutter; and its bandwidth.{" "}
          <strong>Bandwidth</strong>, at the top, adds up the streams that say
          theirs, and says how much of it goes <strong>outside home</strong>:
          compare that with your upload speed when someone away from home has
          trouble. Emby&apos;s isn&apos;t split that way.
        </P>
        <P>
          The servers don&apos;t all say the same. Plex and Tautulli give the
          bandwidth Plex sets aside for a stream, which can be more than it
          takes. Emby gives it for what it converts or copies, and Jellyfin
          only for what it converts. Jellyfin doesn&apos;t say whether a
          stream uses its hardware, so it&apos;s <strong>in software</strong>{" "}
          when hardware is turned off on that server, and{" "}
          <strong>set to use hardware</strong> when it&apos;s on.
        </P>
      </Part>
      <Part title="Readings and history">
        <P>
          CtrlCenter takes a reading from each connected service once a
          minute, whether or not the page is open, and keeps the last
          day of them, so the pages can chart speeds, streams, clients and
          the like over the last hour or 24 hours, and the totals at the
          top show their trend. To read any moment, point at a chart, tap it
          or drag along it with a finger, or focus it and use the arrow keys.
          Over 24 hours, each point is the average of 15 minutes, and where
          that hides how high something went, its peak is under the chart.
        </P>
        <P>
          TrueNAS&apos;s and Unraid&apos;s pages chart how busy the NAS is, its
          memory in use and its disks&apos; temperatures, the five that ran
          hottest where there are more. A hard drive is marked as warm from
          45°C and as hot from 55°C, an SSD from 60°C and 70°C. Unraid, and TrueNAS before 25.10, leave
          a sleeping disk asleep, so its line stops until something else wakes
          it; later versions of TrueNAS read their disks as they see fit. A NAS
          that doesn&apos;t say one of these has no chart of it, as TrueNAS
          before 25.04 doesn&apos;t its memory in use.
        </P>
      </Part>
      <Part title="TrueNAS">
        <ol className={STEPS_CLASS}>
          <li>
            In TrueNAS, add an API key: your user menu (top right) →{" "}
            <strong>My API Keys</strong> → <strong>Add</strong>.
          </li>
          <li>
            Behind a reverse proxy, check first that the proxy reaches
            TrueNAS over https, passes WebSockets on, and lets
            CtrlCenter&apos;s own address through its access list.
          </li>
          <li>
            On <strong>Admin → Integrations</strong>, press{" "}
            <strong>Connect a service</strong>, choose{" "}
            <strong>TrueNAS</strong>, and fill in its https address and the
            key. Set <strong>Key&apos;s user</strong>, beside the API key, to
            the TrueNAS user the key belongs to, such as{" "}
            <code>truenas_admin</code>.
          </li>
          <li>
            Press <strong>Test connection</strong>, then{" "}
            <strong>Connect</strong>.
          </li>
        </ol>
        <P>
          Use the https address. TrueNAS 25.04 and later revoke an API key
          that signs in to their WebSocket API over plain http, and it then
          stays unusable until you reset it in TrueNAS. At an http address
          CtrlCenter reads the older REST API instead, which doesn&apos;t
          cost the key but which later versions of TrueNAS remove. Another
          tool given the same key over http can still cost it. The
          integration&apos;s settings warn under its address when it&apos;s
          http, and so does the Security checklist.
        </P>
        <P>
          CtrlCenter reads TrueNAS 25.04 and later over its WebSocket API,
          which replaces the REST API TrueNAS 27 removes. The key&apos;s
          user is how TrueNAS wants a key signed in, and TrueNAS 28 will
          need it. <strong>Test connection</strong> names the user when
          the field is empty. A TrueNAS older than 25.04, one behind a
          reverse proxy that doesn&apos;t pass WebSockets on, and one at a
          plain http address are read over REST as before, and Test
          connection says so.
        </P>
        <P>
          To a reverse proxy in front of TrueNAS, CtrlCenter is one more
          client, often on a Docker network rather than your LAN, so an
          access list made for your own devices may turn it away.
        </P>
      </Part>
      <Part title="Unraid">
        <ol className={STEPS_CLASS}>
          <li>
            In Unraid 7.2 or later, open{" "}
            <strong>Settings → Management Access → API Keys</strong>, press{" "}
            <strong>Create</strong>, and give the key the{" "}
            <strong>Viewer</strong> role. On Unraid 7.0 or 7.1, install the{" "}
            <strong>Unraid Connect</strong> plugin first: it adds the same
            API, and you don&apos;t need to sign in to Unraid Connect for it.
          </li>
          <li>
            On <strong>Admin → Integrations</strong>, press{" "}
            <strong>Connect a service</strong>, choose{" "}
            <strong>Unraid</strong>, and fill in its address, the one you
            open its web page at, and the key.
          </li>
          <li>
            If Unraid sends its http address on to https (Use SSL/TLS, under{" "}
            <strong>Settings → Management Access</strong>), fill in the{" "}
            <Code>https://</Code> address instead, and if Unraid made its
            certificate itself, turn on{" "}
            <strong>Allow self-signed certificate</strong>: it applies to an
            https address alone. Over plain http the key crosses your
            network readable, as the form and the Security checklist say.
          </li>
          <li>
            Press <strong>Test connection</strong>, then{" "}
            <strong>Connect</strong>.
          </li>
        </ol>
        <P>
          CtrlCenter reads Unraid&apos;s own API, the one built into Unraid
          7.2 and later. The Viewer role reads everything the page shows and
          changes nothing. If Unraid sends you on to its myunraid.net
          address, use the address its own page opens at. A key can instead
          be given read permission on
          just what CtrlCenter reads: Array, Vars (the parity check&apos;s
          errors), Docker, VMs, Notifications and Info. A part the key
          can&apos;t read, Docker while it&apos;s off, or the VMs while the
          VM Manager is, is left out, and the page says so. When that&apos;s
          the disks, the parity check&apos;s errors or the notifications,
          the card and the page are worth a look, in amber, as a problem
          there would go unseen.
        </P>
        <P>
          Its card shows how full the array is, and turns red, saying why,
          when the array isn&apos;t started, a disk is disabled, the wrong
          one or reports errors, the parity check finds errors, a VM
          crashed, or Unraid raises an alert you haven&apos;t read; a warning
          you haven&apos;t read is worth a look. Archive a notification in Unraid once
          it&apos;s dealt with, and the card lets it go. A server with no
          array set up yet isn&apos;t red. The deck&apos;s{" "}
          <strong>Storage</strong> and <strong>Containers</strong> totals
          count its free space and its containers.
        </P>
        <P>
          Its sizes are in <strong>GB</strong> and <strong>TB</strong>, counted
          in 1,000s as Unraid shows them, so an 18 TB disk reads 18 TB. Sizes
          elsewhere are counted in 1,024s and say so, as{" "}
          <strong>GiB</strong> and <strong>TiB</strong>, which is what
          TrueNAS, Proxmox VE and qBittorrent show.
        </P>
        <P>
          A disk that&apos;s pulled, or drops off, isn&apos;t in Unraid&apos;s
          API&apos;s lists, so it isn&apos;t on its page. It reaches you
          through Unraid&apos;s own alert about it (&ldquo;Disk N in error
          state&rdquo;), which the card shows while it&apos;s unread, and
          which the notification alert sends.
        </P>
        <P>
          With <strong>Allow actions from the dashboard</strong> on, its
          page starts, stops and restarts Docker containers. The key then
          needs Docker&apos;s update permission as well, or the Admin role.
          The VMs and the array are only ever read.
        </P>
      </Part>
      <Part title="Proxmox VE">
        <ol className={STEPS_CLASS}>
          <li>
            In Proxmox VE, open{" "}
            <strong>Datacenter → Permissions → API Tokens</strong>, press{" "}
            <strong>Add</strong>, choose a user (<Code>root@pam</Code>, or
            one of its own), name the token, and leave{" "}
            <strong>Privilege Separation</strong> ticked. Copy its{" "}
            <strong>Token ID</strong> and <strong>Secret</strong>: the secret
            is shown once.
          </li>
          <li>
            Under <strong>Datacenter → Permissions</strong>, press{" "}
            <strong>Add → API Token Permission</strong>: path{" "}
            <Code>/</Code>, the token, and the role{" "}
            <strong>PVEAuditor</strong>, with <strong>Propagate</strong>{" "}
            ticked. A user other than <Code>root@pam</Code> needs{" "}
            <strong>PVEAuditor</strong> on <Code>/</Code> too
            (<strong>Add → User Permission</strong>), as a separated token
            may do only what both it and its user may.
          </li>
          <li>
            On <strong>Admin → Integrations</strong>, press{" "}
            <strong>Connect a service</strong>, choose{" "}
            <strong>Proxmox VE</strong>, and fill in its address, such as{" "}
            <Code>https://192.168.1.10:8006</Code>, the{" "}
            <strong>Token ID</strong>, such as{" "}
            <Code>root@pam!ctrlcenter</Code>, and the{" "}
            <strong>Token secret</strong>. Turn on{" "}
            <strong>Allow self-signed certificate</strong> unless you gave
            Proxmox VE a certificate of your own.
          </li>
          <li>
            Press <strong>Test connection</strong>, then{" "}
            <strong>Connect</strong>.
          </li>
        </ol>
        <P>
          The PVEAuditor role reads everything the page shows and changes
          nothing: CtrlCenter only ever reads Proxmox VE, and starts or stops
          nothing. One address reads the whole cluster: any node&apos;s will
          do. Proxmox VE answers on https, at port 8006, with a certificate
          it makes itself. A part the token can&apos;t read isn&apos;t
          watched, and no alert about it can be sent: its card and page are
          worth a look, in amber, and say what to give the token, as{" "}
          <strong>Test connection</strong> does, rather than showing
          none.
        </P>
        <P>
          Its card shows how many guests are running, and turns red, saying
          why, when the cluster loses quorum, a node goes offline, a guest
          is in the HA manager&apos;s error state, a storage is over 90%
          full, or a backup task failed in the last day. With the alert
          for a day that passes with no backup on, it&apos;s worth a look
          then, too. A backup that failed stays red for a day, whatever runs after it: Proxmox VE
          doesn&apos;t say which job a backup ran for, so CtrlCenter
          doesn&apos;t guess whether a later one that succeeded was the
          same. A guest you&apos;ve stopped isn&apos;t a problem. Its page
          lists each node with its CPU, memory, uptime and version, each
          storage (a shared one once), the backup tasks of the last day,
          the tasks that failed in the last two weeks, older backups among
          them (for information: what failed may have been done since),
          and every VM
          and container, the first 200 of a large cluster&apos;s. Its
          storage isn&apos;t in the deck&apos;s <strong>Storage</strong>{" "}
          total: a storage Proxmox VE uses is often a TrueNAS or Unraid
          share counted there already, and two of its own can sit on one
          disk.
        </P>
      </Part>
      <Part title="Home Assistant">
        <ol className={STEPS_CLASS}>
          <li>
            In Home Assistant, open your profile (bottom left), then its{" "}
            <strong>Security</strong> tab, and under{" "}
            <strong>Long-lived access tokens</strong> press{" "}
            <strong>Create token</strong>. Name it CtrlCenter, and copy it:
            Home Assistant shows it once.
          </li>
          <li>
            On <strong>Admin → Integrations</strong>, press{" "}
            <strong>Connect a service</strong>, choose{" "}
            <strong>Home Assistant</strong>, and fill in its address, the one
            you open it at without a page&apos;s path after it (
            <Code>http://192.168.1.10:8123</Code>), and the token.
          </li>
          <li>
            Press <strong>Test connection</strong>, then{" "}
            <strong>Connect</strong>.
          </li>
        </ol>
        <P>
          A token made by a user that isn&apos;t an administrator reads
          everything CtrlCenter shows: add a user for it under{" "}
          <strong>Settings → People</strong> if you&apos;d rather not use
          your own. CtrlCenter only reads: it never turns anything on or
          off, runs an automation or calls a service. Behind a reverse
          proxy, the proxy has to pass WebSocket connections on to{" "}
          <Code>/api/websocket</Code>, which is where the repairs, the
          notifications and the integrations are read, and Home Assistant
          has to trust the proxy (<Code>trusted_proxies</Code> in its{" "}
          <Code>http</Code> settings), or it turns CtrlCenter away.
        </P>
        <P>
          A token Home Assistant refuses is sent once. Each refusal is a
          failed sign-in to Home Assistant, which shows a &ldquo;Login
          attempt failed&rdquo; notification and, with{" "}
          <Code>login_attempts_threshold</Code> set, bans the address it
          came from, perhaps your reverse proxy&apos;s. So the card says the
          token was refused, and CtrlCenter stops asking until you save a
          new token or address, press <strong>Test connection</strong>, or
          restart it.
        </P>
        <P>
          Its card counts the entities, and turns red, saying why, when Home
          Assistant raises a repair at error or critical, an integration
          fails to set up, or Home Assistant starts in recovery mode. A
          repair at warning, a notification it shows (such as one your
          automations raise), an integration that keeps retrying or
          couldn&apos;t be unloaded (it&apos;s still running until Home
          Assistant restarts), safe mode, and repairs, notifications or
          integrations it couldn&apos;t read are worth a look. Entities unavailable, low batteries and
          updates waiting are shown and counted but don&apos;t color the
          card, since most homes have a few of each all the time; the
          alerts can tell you of an entity that stays unavailable. Visitors
          see counts alone, of what needs fixing, and nothing of what&apos;s
          on, which would say whether anyone&apos;s home.
        </P>
        <P>
          While Home Assistant starts or stops, or runs in recovery mode
          (its configuration didn&apos;t load) or safe mode, its page and
          card say so, and CtrlCenter takes nothing it says as it stands:
          its alerts wait, none of them clears, and its history pauses
          until it&apos;s running as itself again.
        </P>
      </Part>
      <Part title="Who can see it">
        <ol className={STEPS_CLASS}>
          <li>
            To show a service on a board, press <strong>Add widget</strong>{" "}
            on <strong>Admin → Boards &amp; widgets</strong> and choose{" "}
            <strong>Integration</strong>.
          </li>
          <li>
            In its settings, pick the service under{" "}
            <strong>Integration</strong>, and set <strong>Who sees it</strong>{" "}
            to <strong>Members</strong> for anyone signed in to see it, or{" "}
            <strong>Everyone</strong> for visitors to see it too.
          </li>
        </ol>
        <P>
          Admins only: the page, the data it polls and the stored
          credentials all sit behind your sign-in. The exceptions are yours
          to make. A tile you put on a board is for admins only, unless
          you set its <strong>Who sees it</strong> to{" "}
          <strong>Members</strong> or <strong>Everyone</strong>. Each who
          gets it sees it at their level: a visitor counts and states, with
          no names, titles, hosts or errors; anyone signed in the same, but
          a Plex, Jellyfin, Emby, Tautulli, Audiobookshelf or Navidrome tile
          also says what&apos;s playing, without who&apos;s watching or listening, or
          the server&apos;s name, a Sonarr
          or Radarr tile how many health problems it has and how many
          downloads are stuck, and an amber one how many things are worth a
          look, naming none; you, all of it.
          What visitors and members see of that is yours to change, under{" "}
          <A href="/admin/people?view=permissions">Permissions</A>.
          For anyone but an admin, it doesn&apos;t lead anywhere.
        </P>
        <P>
          A board
          whose cards are all for someone else isn&apos;t in that
          person&apos;s board menu, and says so if they open it. While a
          board is open, its tiles are brought up to date every 30 seconds,
          and at once when you come back to its tab. The{" "}
          <strong>Media page</strong>, below, shows titles and posters to
          the people you choose.
        </P>
        <P>
          Any field can name an environment variable instead of holding the
          secret: write <Code>{"${JELLYFIN_KEY}"}</Code> and set that
          variable for the container. It&apos;s read on the server and never
          shown in the admin.
        </P>
      </Part>
      <Part title="The Media page">
        <P>
          A page for the household at <A href="/media">/media</A>: what was
          added lately on Plex and Jellyfin, with its poster, title and
          year and which of them has it; this week&apos;s episodes from
          Sonarr; and the films coming from Radarr, with how each comes out.
          On a phone, or a tablet held upright, each row scrolls sideways,
          as a streaming app&apos;s do.
        </P>
        <ol className={STEPS_CLASS}>
          <li>
            On <strong>Admin → General</strong>, turn on the{" "}
            <strong>Media page</strong> card.
          </li>
          <li>
            Choose <strong>Who sees it</strong>: <strong>Members</strong>,
            everyone signed in, or <strong>Everyone</strong>, visitors too.
            Admins always do. To give it to a group alone, untick it for
            members under{" "}
            <A href="/admin/people?view=permissions">Permissions</A>.
          </li>
          <li>
            Under <strong>What feeds it</strong>, switch on each Plex,
            Jellyfin, Sonarr and Radarr it should show. Turned on with none
            chosen, it takes them all. A Plex or a Jellyfin has{" "}
            <strong>Choose libraries</strong> under it: untick one, such as
            home videos, and nothing from it is shown. A library you make
            later is shown until you untick it. Music and photos never are,
            nor is a Jellyfin library of the home videos kind.
          </li>
        </ol>
        <P>
          Each of its rows can also go on a board, as a card, for the same
          people: see{" "}
          <A href="/help/boards#the-media-page-s-cards">The Media page&apos;s cards</A>.
        </P>
        <P>
          It only reads: there&apos;s nothing on it to press, and it shows
          no file paths, users, or server&apos;s name or address. Its
          posters come through CtrlCenter, which fetches each from the
          integration that listed it with that integration&apos;s key, so
          the browser never reaches your media server. However many people
          open it, it asks each of them again at most every two minutes, so
          something just added can take a few minutes to show. The site bar&apos;s
          menu lists it for whoever may open it (on a phone, under{" "}
          <strong>Menu</strong> in the bottom bar), once something feeds
          it. While it&apos;s for members, a link to it opened by someone
          who isn&apos;t signed in asks them to sign in, and comes back to
          it once they have: the address says there&apos;s a page there,
          though nothing of what&apos;s on it. For everyone while nothing
          feeds it, it isn&apos;t there, nor are its posters to anyone who
          may not open it. You can still open it, to be told what it
          needs.
        </P>
        <P>
          When one of them can&apos;t be read, the row says so and shows
          what the others have: by its kind where the cards name it
          (&ldquo;Jellyfin can&apos;t be read just now&rdquo;), and without
          naming any server otherwise. One that answered before keeps its
          list, which the row says is from its last read. One slower than
          a couple of seconds isn&apos;t waited for: the page is drawn
          without it, saying it&apos;s slow, and has it on the next visit.
          On your own page, each row also says which integration it was and
          why, with a link to it in Integrations, and names one chosen for
          it that&apos;s switched off or has no address, which feeds
          nothing; the card on General says so beside it too.
        </P>
      </Part>
      <Part title="A Docker host without Portainer">
        <ol className={STEPS_CLASS}>
          <li>
            On that host, run a Docker socket proxy, such as{" "}
            <Code>lscr.io/linuxserver/socket-proxy</Code>, with{" "}
            <Code>CONTAINERS=1</Code>.
          </li>
          <li>
            Publish its port only where CtrlCenter can reach it, or put the
            two on one Docker network.
          </li>
          <li>
            Connect <strong>Docker</strong> with the proxy&apos;s address as
            its <strong>Socket proxy URL</strong> (
            <Code>http://192.168.1.10:2375</Code>, or the proxy&apos;s name
            on a shared network).
          </li>
        </ol>
        <P>
          A host whose stacks run with plain <Code>docker compose</Code>,
          Dockge or Komodo is read through a Docker socket proxy on that
          host. It asks for no key: whoever
          reaches the proxy can do what it allows, so publish its port only
          where CtrlCenter can reach it, or put the two on one Docker
          network and use the proxy&apos;s name. Its page then lists the
          containers, its alert can say when one stops, turns unhealthy or
          keeps restarting, and the Apps page offers the services they run.
        </P>
        <P>
          Starting, stopping and restarting take{" "}
          <Code>ALLOW_START=1</Code>, <Code>ALLOW_STOP=1</Code> and{" "}
          <Code>ALLOW_RESTARTS=1</Code> on the proxy as well; LinuxServer&apos;s
          honours them with <Code>POST=0</Code>. When the proxy refuses one,
          the page says which of them to set. Never set{" "}
          <Code>POST=1</Code>: with <Code>CONTAINERS=1</Code> it lets
          anything that reaches the proxy create a container, and so run as
          root on the host.
        </P>
        <P>
          A service found at a published port is offered at the address
          under <strong>Address of its published ports</strong>, such as
          the host&apos;s own IP. Left blank, it&apos;s the proxy&apos;s
          address, unless that&apos;s a container&apos;s name; then only the
          services a label or a Traefik or Caddy route gives an address
          are offered.
        </P>
      </Part>
      <Part title="What each container takes">
        <P>
          Docker&apos;s page, and an open environment on Portainer&apos;s, show
          each running container&apos;s CPU and memory, a moment after the
          list. Portainer&apos;s environments open once actions are turned on
          for it. <strong>Sort by</strong> puts the most of either first, and this
          browser remembers it. In any order, the three that take the most stand
          out, from half a CPU up. 100% is all of one CPU, as{" "}
          <Code>docker stats</Code> counts it, so a container that uses several
          goes past it; a line over the list says how many the host has. Memory
          leaves out the files Linux keeps there while there&apos;s room.
        </P>
        <P>
          With more than 20 running, each refresh reads the ten busiest and
          those on your screen. The rest are read when you sort by CPU or
          memory, filter the list or show all of it. A socket proxy that passes
          on the list but not these leaves the list without them, and it says
          so; with <Code>CONTAINERS=1</Code>, LinuxServer&apos;s passes on both.
        </P>
      </Part>
      <Part title="A container that keeps restarting">
        <P>
          One that Docker starts again each time it stops, over and over, is
          listed first and in red on Docker&apos;s page, and in an open
          environment on Portainer&apos;s, as one failing its health check is.
          Its card and Admin&apos;s Overview say so too. One you restart, or
          that an update does, isn&apos;t called that. It takes a minute or two
          to notice, up to ten for one that runs a few minutes each time.
        </P>
        <P>
          Portainer doesn&apos;t count these. One that stops as soon as it
          starts is found all the same; one that runs for a while each time is
          found once you open its environment.
        </P>
      </Part>
      <Part title="Actions from the page">
        <ol className={STEPS_CLASS}>
          <li>
            Turn on two-factor sign-in for your own account, under{" "}
            <A href="/account?section=sign-in">My account → Sign-in</A>, or
            sign in with a passkey. Each admin who runs actions needs one.
          </li>
          <li>
            On <strong>Admin → Integrations</strong>, press{" "}
            <strong>Configure</strong> on the service&apos;s card, and turn
            on <strong>Allow actions from the dashboard</strong> under{" "}
            <strong>Page and tile</strong>.
          </li>
        </ol>
        <P>
          Connections are read-only by default. For{" "}
          <strong>Portainer</strong>, <strong>Docker</strong>,{" "}
          <strong>Unraid</strong>, <strong>Seerr</strong> and{" "}
          <strong>qBittorrent</strong> you can turn on{" "}
          <strong>Allow actions from the dashboard</strong> per integration,
          in its settings under <strong>Page and tile</strong> (its page links
          there while they&apos;re off),
          to control them from the page — start, stop, or restart containers and
          read their logs; approve or decline requests; pause, resume, recheck or
          delete torrents. Actions stay off until you enable them, need
          two-factor sign-in on the account of the admin who runs them (or
          a sign-in with a passkey), ask before anything destructive, and
          are logged on the server. Leave the switch off and the dashboard
          can look but never touch.
        </P>
        <P>
          With <strong>Seerr</strong>&apos;s on, each request waiting says
          which of its Radarrs or Sonarrs it goes to, and{" "}
          <strong>Approve</strong> sends it there. Press{" "}
          <strong>Change</strong> beside that to pick another server, or
          another quality profile, and approve it from there: a 4K request
          can go only to a 4K server, as in Seerr. One that goes nowhere has
          no default server in Seerr. A request you decide stays in its
          place and says what came of it, until you leave the page. If it was
          decided or changed in Seerr since the page read it, nothing is sent:
          its row says what became of it, or where it goes now. Only the
          admins who can approve see where requests go.
        </P>
      </Part>
      <Part title="Gluetun, the VPN guard">
        <ol className={STEPS_CLASS}>
          <li>
            In Gluetun&apos;s auth config, give CtrlCenter an{" "}
            <Code>apikey</Code> role with the routes{" "}
            <Code>GET /v1/vpn/status</Code>,{" "}
            <Code>GET /v1/publicip/ip</Code> and{" "}
            <Code>GET /v1/portforward</Code>.
          </li>
          <li>
            Connect <strong>Gluetun</strong> with its{" "}
            <strong>Control server URL</strong> (port 8000), and paste the
            key into the integration.
          </li>
          <li>
            Under <strong>qBittorrent behind it</strong>, choose which
            qBittorrent runs behind it (the first one, unless you say
            otherwise, or none).
          </li>
        </ol>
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
          counts while data is moving.
        </P>
        <P>
          It also compares the port the VPN forwards with the one
          qBittorrent listens on. When they differ, others can&apos;t connect
          to it, so downloads can be slower and less is shared. Gluetun&apos;s
          card turns amber for it, and both pages say what to do: set{" "}
          <strong>Port used for incoming connections</strong>, in
          qBittorrent&apos;s options under <strong>Connection</strong>, to the
          forwarded one. The VPN may forward another port the next time it
          connects. Only admins are told, and qBittorrent is asked at most
          every 30 seconds, while a page that shows it is open.
        </P>
        <P>
          Gluetun&apos;s control server listens on
          port 8000 and, since 3.40, answers only to a role in its auth
          config. CtrlCenter only reads; it never pauses a torrent or
          restarts the VPN.
        </P>
      </Part>
    </>
  );
}

export function Alerts() {
  return (
    <>
      <Part title="Channels">
        <ol className={STEPS_CLASS}>
          <li>
            On <strong>Admin → Alerts</strong>, turn on the master{" "}
            <strong>Alerts</strong> switch.
          </li>
          <li>
            Press <strong>New channel</strong>, choose its{" "}
            <strong>Service</strong>, fill in where it goes, and press{" "}
            <strong>Add channel</strong>.
          </li>
          <li>
            Open the channel from the list and press{" "}
            <strong>Send test</strong>.
          </li>
        </ol>
        <P>
          Get notified when a monitored service goes down and when it
          recovers. Add as
          many <strong>channels</strong> as you like: a webhook (Discord,
          Slack, ntfy or a generic JSON endpoint), email through your SMTP
          server, <strong>Telegram</strong>, <strong>Gotify</strong>,{" "}
          <strong>Pushover</strong>, or an <strong>Apprise</strong> API
          server, which forwards to dozens of other services.
        </P>
      </Part>
      <Part title="What a channel hears">
        <ol className={STEPS_CLASS}>
          <li>
            Press a channel in the list: it opens in place, with{" "}
            <strong>Where it goes</strong>, <strong>What it hears</strong>{" "}
            and <strong>Quiet hours</strong>, saved as you change it.
          </li>
          <li>
            Under <strong>What it hears</strong>, choose what it sends and
            for which apps.
          </li>
          <li>
            Press <strong>Send test</strong> in its editor to fire a sample
            alert through it straight away.
          </li>
        </ol>
        <P>
          Each channel chooses what it sends (downs, recoveries, warnings
          such as a certificate near expiry, inbound webhook events) and for
          which apps, so the outage of something
          critical can go to your phone while everything else goes to a chat
          room. A channel&apos;s switch in the list turns
          it off without losing its settings.
        </P>
        <P>
          When a channel stays quiet, its <strong>Recent deliveries</strong>{" "}
          section says why: what it was sent lately and what became of each
          (sent, being tried again, held for quiet hours, dropped), and the
          alerts it skipped and the reason, such as switched off, not one of
          the events it sends, or narrowed to other apps. A test or a
          sample is listed too. Its row in the list says how its last
          delivery went, and what stopped it when it failed: a name that
          can&apos;t be found, or a port web requests refuse, such as 25 or
          6000. For a refused port, enter the channel&apos;s URL again with
          another one. The last 20 deliveries and the last 10 skips are
          kept, across restarts.
        </P>
        <P>
          A channel whose latest alert failed, or is being tried again, is
          listed on the Overview under <strong>Needs attention</strong>. So
          is a channel that&apos;s switched on but missing what it needs to
          send, such as a chat ID. Alerts carries a count of them in the
          sidebar. One whose alert failed stays there until a delivery gets
          through: once it&apos;s fixed, <strong>Send test</strong> clears
          it, and what the channel missed in the last day goes out within a
          minute.
        </P>
      </Part>
      <Part title="Quiet hours">
        <ol className={STEPS_CLASS}>
          <li>
            Open the channel, and under <strong>Quiet hours</strong> turn on
            its switch.
          </li>
          <li>
            Set <strong>From</strong> and <strong>Until</strong>.
          </li>
          <li>
            Under <strong>Hold back</strong>, choose which events wait.
          </li>
          <li>
            Under <strong>When quiet hours end</strong>, choose{" "}
            <strong>Send a summary</strong> or <strong>Send nothing</strong>.
          </li>
        </ol>
        <P>
          <strong>Quiet hours</strong> hold some of a channel&apos;s events
          back during a daily window, by the site&apos;s time zone: say no
          grab or import notices from 11 PM to 7 AM. By default warnings
          and inbound webhook events wait, while outages and security
          notices still come through; you choose which. An outage waits
          with its recovery, and a warning with its clearing, so neither
          arrives without the other. A power cut that PeaNUT reports is an
          outage here, so it reaches you at night as well, on a channel that
          is sent warnings. When the window ends the channel gets
          one summary of what it held, with like events merged as a burst
          is (a season imported overnight is one line), or, if you prefer,
          nothing. What is held survives a restart. A test or a sample is
          always sent.
        </P>
      </Part>
      <Part title="When a channel can't be reached">
        <P>
          An alert a channel can&apos;t take, say while the internet
          connection is down along with the app it&apos;s about, isn&apos;t
          lost: it is tried again at the status-check interval (Admin →
          Monitors, 5 minutes by default) for up to an hour. One it still
          couldn&apos;t take is kept for a day, and so is one it refused, as
          with a wrong address or a rejected token: the last 20 go out once a
          test, or any other alert, gets through, unless they&apos;re no
          longer so, such as a warning that has cleared. One the channel keeps
          turning down while it takes others is dropped.
        </P>
        <P>
          Several that waited go out as one message, or as few as the channel
          has room for, a line each with when it happened; a single one goes as
          itself. A webhook whose format is Generic JSON still gets each alone,
          for the program that reads them. A channel&apos;s alerts keep the order they happened in, so a
          down alert is never overtaken by its recovery, and when the app is
          back before its down alert got through, the channel gets one note
          instead: &ldquo;Plex was down from 10:02 AM to 10:07 AM&rdquo;.
          Inbound webhook events and security notices are tried again the same
          way. An Apprise server that answers too late, or that some of its
          services didn&apos;t take a message, may have passed it on, so a
          single alert isn&apos;t sent again. A message about several is, once:
          better told twice than not at all. What is waiting survives a
          restart.
        </P>
      </Part>
      <Part title="Members' notifications">
        <ol className={STEPS_CLASS}>
          <li>
            On <strong>Admin → Alerts</strong>, turn on{" "}
            <strong>Members&apos; notifications</strong>.
          </li>
          <li>
            To offer email too, pick an email channel under{" "}
            <strong>Their email goes through</strong>.
          </li>
          <li>
            Each person then chooses what they hear about under{" "}
            <strong>My account → Notifications</strong>.
          </li>
        </ol>
        <P>
          <strong>Members&apos; notifications</strong> on{" "}
          <strong>Admin → Alerts</strong> gives everyone who signs in a bell
          of their own. Each chooses on their account page which apps to
          follow, from the ones they can see that have a status check, and
          whether they want maintenance and announcements. They&apos;re told
          when a followed app goes down and when it comes back, after the
          same confirmations as your channels, and of maintenance on it;
          and, if they want them, of maintenance for the whole site and of
          the status page&apos;s announcements and the banner, each once,
          when it begins. Warnings stay with your channels. It needs the
          status checks but no channel, and the Alerts switch can stay off.
          Off, which it is until you turn it on, nobody sees the bell or the
          section.
        </P>
        <P>
          Email is a second way, offered once you pick an email channel
          under <strong>Their email goes through</strong>. It uses that
          channel&apos;s server and From, with each person&apos;s own address
          in place of its To, and needs only the server and From set; the
          channel&apos;s own switch can stay off. Each person enters their
          address and the code it&apos;s sent (good for 30 minutes and five
          tries, one a minute and five a day), and it stays off until they
          turn it on. Their quiet hours are their own, by their own time
          zone: their email waits and comes as one when the window ends,
          while the count in the app goes up as it happens. An email that fails is tried
          again for an hour, as an alert is.
        </P>
      </Part>
      <Part title="API widgets">
        <ol className={STEPS_CLASS}>
          <li>
            In the API widget&apos;s settings, on{" "}
            <strong>Admin → Boards &amp; widgets</strong>, with{" "}
            <strong>Show it as</strong> set to a number or a gauge, set{" "}
            <strong>Warn at</strong>, <strong>Critical at</strong>, or both.
          </li>
          <li>
            Turn on its <strong>Send alerts</strong> switch.
          </li>
          <li>
            Set the <strong>Site address</strong> in Admin → General, so its
            alerts link to the widget&apos;s board.
          </li>
        </ol>
        <P>
          An <strong>API widget</strong> can alert too: with its{" "}
          <strong>Send alerts</strong> switch on, its number going past the
          warn threshold sends a warning, past critical a down alert, and
          coming back a recovery, checked on the server whether or not a
          page is open. It takes as many readings in a row as an outage
          takes failed checks. A channel narrowed to some apps lists these
          widgets beside them.
        </P>
      </Part>
      <Part title="Integrations' health">
        <ol className={STEPS_CLASS}>
          <li>
            On <strong>Admin → Integrations</strong>, press{" "}
            <strong>Configure</strong> on a service&apos;s card.
          </li>
          <li>
            Under <strong>Alerts</strong>, turn on the switch for each thing
            you want to hear about.
          </li>
        </ol>
        <P>
          Your <strong>integrations</strong> can alert on their health.
          Each one&apos;s <strong>Alerts</strong>{" "}
          section has a switch for each thing it can tell you about:
        </P>
        <ul className={LIST_CLASS}>
          <li>
            <strong>TrueNAS:</strong> a pool isn&apos;t healthy, TrueNAS
            raises an alert of its own, or an app stops or crashes.
          </li>
          <li>
            <strong>Unraid:</strong> the array isn&apos;t started, a disk is
            disabled, the wrong one or reports errors, a parity check finds
            errors or fails, Unraid raises a notification at warning or
            alert, a container stops with an error or fails its health
            check, or a VM crashes. Each notification is sent while it&apos;s unread, those
            already unread when you turn the switch on included, and is over
            once it&apos;s archived in Unraid. A pulled disk isn&apos;t in
            Unraid&apos;s API&apos;s lists, so the disk alert says nothing
            of it: it reaches you as Unraid&apos;s own alert (&ldquo;Disk N
            in error state&rdquo;), sent when the notification alert is on.
          </li>
          <li>
            <strong>Proxmox VE:</strong> the cluster loses quorum, a node
            goes offline, a guest fails under HA (the HA manager puts it in
            its error state), a storage is over 90% full (cleared under
            88%), or a backup task fails (each failed task is sent once,
            and dropped a day after it failed: a later backup that succeeds
            doesn&apos;t clear it), or a day passes with no backup, for a
            job that was switched off or never ran: said once CtrlCenter
            has seen it so for three hours, as one night&apos;s backup may
            take longer than the last, or for as long as you set. A node
            that&apos;s offline isn&apos;t counted. What&apos;s
            already wrong when you turn a switch on is sent too. A guest you stop yourself
            says nothing.
          </li>
          <li>
            <strong>Home Assistant:</strong> it isn&apos;t running normally
            (recovery or safe mode) or can&apos;t be read (it turns
            CtrlCenter&apos;s token down, say), it raises a repair, shows a
            notification, an integration fails to set up or keeps retrying,
            or an entity stays unavailable. Each says what it is
            (&ldquo;Repair (critical): …&rdquo;, &ldquo;Notification:
            …&rdquo;), the worst first where several arrive together. What
            it finds already there when you turn a switch on is sent too:
            repairs and notifications at the first reading that sees them,
            and the rest once they&apos;ve lasted the time you set, counted
            from when you turn the switch on, so an entity already
            unavailable waits the whole of it (5 minutes for Home Assistant
            itself, 15 for an integration and 30 for an entity, to begin
            with). Each is over once it has stayed gone five minutes, or
            fifteen just after Home Assistant has started, when its
            integrations raise their repairs again as they set up. A
            reading that fails now and then (slow, an error page, or a
            hiccup on CtrlCenter&apos;s side of the network) changes
            nothing, but a connection its server refused or dropped, as
            while it restarts, or more than five minutes without a reading,
            is taken as a start: the time then counts from when it&apos;s
            read again. The clear says only what it can know
            (&ldquo;no longer on Home Assistant&apos;s Repairs page&rdquo;,
            an entity &ldquo;no longer in Home Assistant&rdquo;,
            &ldquo;available again&rdquo; or, with no value yet, &ldquo;no
            longer unavailable, but hasn&apos;t reported a value
            yet&rdquo;).
            While it starts, stops or runs in recovery or safe mode, nothing
            else is sent or cleared.
          </li>
          <li>
            <strong>Sonarr and Radarr:</strong> one of their health checks
            fails, such as an indexer or a download client they can&apos;t
            reach, or a download gets stuck: it failed, or can&apos;t be
            imported, for longer than the time you set (15 minutes to begin
            with, so one they put right themselves says nothing). A season
            that came as one download is one alert. It clears when the
            download leaves the queue, whether it was imported or removed.
            Their inbound webhooks
            pass on both as well, so with those on too you may hear of the
            same thing twice; the switches say so when that service&apos;s
            webhook is on.
          </li>
          <li>
            <strong>Portainer:</strong> a container that was running stops
            with an error, one fails its health check, or one{" "}
            <A href="/help/integrations#a-container-that-keeps-restarting">
              keeps restarting
            </A>
            . One that finishes its job or is stopped cleanly (exit code 0)
            says nothing, so a nightly backup container doesn&apos;t alert
            every night, nor does one that&apos;s restarted once.
            Portainer counts its containers every few minutes, so this can
            follow a little behind.
          </li>
          <li>
            <strong>Docker:</strong> the same, for the containers on a host
            read through a socket proxy, within a minute.
          </li>
          <li>
            <strong>UniFi:</strong> the internet goes down, or an access
            point, switch, gateway or
            other adopted device that was connected goes offline. With the
            internet down, a channel on it gets the message once it&apos;s
            back. Gear that
            comes and goes, like Wi-Fi cameras, can be let off: set{" "}
            <em>Devices allowed offline</em> under its Page and tile settings,
            and until more than that many are offline its tile, the Overview
            and this alert say nothing.
          </li>
          <li>
            <strong>qBittorrent:</strong> a download gets no data for
            longer than the time you set there (half an hour to begin
            with), or a torrent errors or loses its files. The
            Integrations page lists errored torrents under its problems
            too.
          </li>
          <li>
            <strong>AdGuard Home:</strong> its protection is off for longer
            than the time you set (ten minutes to begin with), so a short
            pause sends nothing.
          </li>
          <li>
            <strong>Nginx Proxy Manager:</strong> a certificate has 14 days
            or less left, and once more when it has expired.
          </li>
          <li>
            <strong>Plex:</strong> an update is waiting, once for each
            version. Only the token of the server&apos;s owner can see it.
          </li>
          <li>
            <strong>Jellyfin:</strong> a scheduled task fails, such as a
            library scan. It clears when the task next finishes.
          </li>
          <li>
            <strong>Seerr:</strong> more requests are waiting for approval
            than the number you set (five to begin with). To hear of each
            one, turn on its inbound webhook.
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
          it&apos;s over. Several found at once under one switch arrive as
          one message; each switch sends its own, so a repair and a
          notification seen together are two. A switch about something
          that stops (a container, a device) says nothing about what was
          already stopped or offline when you turned it on: it tells you
          when something that was fine stops being fine. One about a
          problem the service reports (a pool, its own alerts, a crashed VM,
          a repair, a notification, an entity unavailable) sends what&apos;s already
          there when you turn it on.
        </P>
        <P>
          All of it is read from the
          Integrations page&apos;s data once a minute (a UPS&apos;s every
          twenty seconds, so a short power cut is seen), so it adds next to
          nothing to what is asked of the service, and it takes as many
          readings in a row as an outage takes failed checks, but for Home
          Assistant&apos;s repairs and notifications, and a power cut that
          PeaNUT reports, sent at the first. While a
          service can&apos;t be reached these send nothing: to hear of
          that, give the service an app whose uptime check watches the
          same address. A channel narrowed to some apps lists the integrations
          with a switch on.
        </P>
      </Part>
      <Part title="Channels from 2.12 and earlier">
        <P>
          A webhook or email set up before channels existed (2.12 and
          earlier) became a regular channel in the list when you upgraded
          to 3.0, sending as before.
        </P>
      </Part>
    </>
  );
}

export function InboundWebhooks() {
  return (
    <>
      <Part title="What they relay">
        <P>
          The Integrations page <em>polls</em> your services; inbound
          webhooks let{" "}
          <strong>Sonarr</strong>, <strong>Radarr</strong>, and{" "}
          <strong>Seerr</strong> push events the moment they happen — a
          grab, an import, a request awaiting approval, a health issue —
          relayed straight out through your alert channels (see{" "}
          <A href="/help/alerts">Alerts</A>). An
          Overseerr or Jellyseerr install from before they merged into
          Seerr sends the same events.
        </P>
        <P>
          An email channel gets the event as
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
      </Part>
      <Part title="Full report or one line">
        <P>
          Each of those channels has a <strong>Full report</strong>{" "}
          switch, on by default. Turn it off for a channel that should
          send one line instead — the ntfy app on iOS, for one, shows
          Markdown as typed. A <strong>generic webhook</strong> always
          sends its own JSON, unchanged, for a handler of your own to
          read. Pushover takes no image by address, so CtrlCenter fetches
          the poster itself to send along, and only from TMDB or TheTVDB.
        </P>
      </Part>
      <Part title="Posters in Nextcloud Talk">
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
      </Part>
      <Part title="Markdown in ntfy and Gotify">
        <P>
          Apprise passes Markdown to ntfy and Gotify as plain text unless
          their URL asks for it: add <code>?format=markdown</code> to it in
          Apprise. On a Discord URL the same switch turns the message into
          an embed, its edge colored by the event — blue for a grab, green
          for an import, yellow for a warning, red for a failure. Should
          the Apprise server refuse the poster (attachments turned off, or
          the image out of reach), the event goes again without it. A
          mention in relayed text, such as a Seerr comment&apos;s{" "}
          <code>@all</code>, reaches Apprise broken by an invisible space,
          so it notifies no one.
        </P>
      </Part>
      <Part title="Setting one up">
        <P>
          Connect the service on <strong>Admin → Integrations</strong>{" "}
          first. Then turn on <strong>Admin → Inbound webhooks</strong>,
          turn on the service&apos;s webhook, and copy its URL. In Sonarr
          and Radarr, add a webhook
          under <strong>Settings → Connect</strong>, paste the URL, set the
          method to <strong>POST</strong>, and pick which events to send. In
          Seerr it&apos;s <strong>Settings → Notifications → Webhook</strong>:
          paste the URL, leave the JSON payload as it starts, tick the
          notification types to send, and turn on the agent. Each
          service has its own token in the URL — <strong>Regenerate</strong>{" "}
          rotates it if one leaks — and events need an alert channel that
          sends inbound webhooks to land anywhere. A service&apos;s{" "}
          <strong>Address to open</strong>, beside its webhook URL, is where
          the email&apos;s <em>Open in Seerr</em> button leads: Seerr sends
          no address with its events, and Sonarr and Radarr send the{" "}
          <em>Application URL</em> in their own settings, so for them it only
          fills in when that is blank. Left blank, it&apos;s where the integration&apos;s own <strong>Open</strong>{" "}
          leads.
        </P>
      </Part>
      <Part title="Two of a kind">
        <P>
          With two Sonarrs (or Radarrs, or Seerrs), such as one for 4K,
          each integration has its own webhook, with its own URL to paste
          into that one. Its reports carry the integration&apos;s name
          (&ldquo;Sonarr 4K imported …&rdquo;), its bursts are grouped
          apart from the other&apos;s, and regenerating one&apos;s token
          leaves the other&apos;s working. A webhook set up before each
          integration had its own moved to the first integration of its
          kind, so the URL already pasted keeps working. If there was no
          integration of that kind yet, it stays on the page as it was,
          and moves to the first one you connect.
        </P>
      </Part>
      <Part title="Outbound buttons">
        <P>
          The <strong>Outbound buttons</strong> card on the same page holds
          requests you send from the search: a name, a method, an address
          and a body (sent as JSON when it is JSON). Type{" "}
          <em>run</em> and the name (&ldquo;run goodnight&rdquo;) and{" "}
          <Kbd>Enter</Kbd> sends it, to start a Home Assistant scene or a
          script on another box. The address is kept like an API key:
          hidden in the form, and left out of a backup without secrets.
          Turn on <strong>Ask first</strong> for one that can&apos;t be
          undone, and it waits to be pressed again, and for you to confirm
          it&apos;s you if you haven&apos;t lately. Like the
          integrations&apos; actions, buttons are an admin&apos;s, and need
          two-factor authentication on your own account, or a sign-in with a
          passkey.
        </P>
      </Part>
      <Part title="Bursts">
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
      </Part>
      <Part title="What shares a burst">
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
      </Part>
      <Part title="The report">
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
      </Part>
    </>
  );
}

export function Announcements() {
  return (
    <>
      <Part title="The announcement banner">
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
      </Part>
      <Part title="Status announcements">
        <P>
          Tell your household about maintenance and upcoming changes right on
          the <A href="/status">status page</A>, separate from the site-wide
          banner. On <strong>Admin → Announcements</strong>,{" "}
          <strong>New announcement</strong> starts
          an entry with a kind (maintenance, incident, or notice — it
          tints the card), a title, and a message in the same inline markdown
          subset. An optional start and end schedule it: an entry with a
          future start shows as <em>scheduled</em> until its window opens,
          then drops off on its own once the end passes. You enter its
          times in your own time zone, the one in Preferences or else your
          browser&apos;s, and the form says which. They display in each
          visitor&apos;s own, named after the time where that isn&apos;t the
          site&apos;s, and the section appears even when status checks are
          off.
        </P>
        <P>
          A <strong>maintenance</strong> entry can also name the apps it
          covers, which makes it a maintenance window. While it runs, those
          apps&apos; alerts are held, and if they go down they show as{" "}
          <em>Under maintenance</em> in blue rather than as an outage: the
          timeline marks the time in blue too, and it doesn&apos;t count
          against uptime. One that still answers counts as up, and its card on
          a board says <em>Maintenance</em> to anyone signed in. So does the
          card of an app that isn&apos;t monitored. An app still
          down when the window closes alerts as usual. With no apps chosen it only tells people: no alerts are held.
          An integration&apos;s own alerts, such as a full pool on TrueNAS,
          still go out during a window. A window whose end comes before its
          start, or can&apos;t be read, counts as over, so a typo can&apos;t
          hold alerts for good; the entry shows a warning until it&apos;s
          fixed.
        </P>
      </Part>
      <Part title="Incident notes">
        <P>
          Explain an outage where people will look for the explanation.
          While signed in, open a service&apos;s detail page from{" "}
          <A href="/status">/status</A>: every recorded outage in the log
          that has ended offers <em>Add note</em> (or a pencil beside an
          existing note). Type the reason — &ldquo;planned
          maintenance&rdquo;, &ldquo;ISP fault&rdquo; — and press{" "}
          <Kbd>Enter</Kbd>; clearing the text deletes the note after a
          confirmation. Visitors see a note wherever they can see the
          service itself. An outage still going on has no note yet: to tell
          people about it while it lasts, press{" "}
          <strong>Post an incident</strong> under it, which opens a new
          announcement of that kind with the app&apos;s name and when it
          went down.
        </P>
        <P>
          Notes are stored with the recorded uptime history, not the
          configuration, but <strong>Export</strong> in Admin → Backup
          bundles them with the outages they describe, and{" "}
          <strong>Import</strong> puts them back, so a move to a new host
          keeps them. The rest of the
          history starts over there.
        </P>
      </Part>
    </>
  );
}

export function Badges() {
  return (
    <>
      <Part title="Badges and the status feed">
        <P>
          Each monitored app has a shields-style badge for a README or wiki
          at <code>/api/status/badge/&lt;id&gt;.svg</code> (the id is in
          the app&apos;s status page address). It shows whether the app is up,
          or with <code>?type=uptime</code> or <code>?type=response</code> its
          uptime or average response time; add <code>&amp;range=1h</code>,{" "}
          <code>24h</code>, <code>7d</code>, <code>30d</code> (the default) or <code>90d</code>,
          and <code>&amp;label=</code> to change the
          left-hand text. A private app&apos;s badge only works while signed
          in.
        </P>
        <P>
          The <A href="/status/feed.xml">status feed</A> lists outages, with
          their incident notes, and status announcements, so a feed reader
          can tell you when something goes down. The Status page gives the
          address to add to yours. Like the status page, it leaves private
          apps out.
        </P>
      </Part>
    </>
  );
}
