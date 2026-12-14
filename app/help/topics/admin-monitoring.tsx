// The admin guide: monitoring. Moved from the one long
// help page (#277) into its topics; each Part is a section with its own
// heading and anchor (app/help/ui.tsx).
import { A, Code, Kbd, LIST_CLASS, P, Part, STEPS_CLASS } from "../ui";
import { ISSUES } from "../HelpChrome";
import { DOCS_PLACES } from "@/lib/docs-site";
import { LITE_CATALOG, LITE_IDS } from "@/lib/services/catalog";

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
            <strong>Ping.</strong> An ICMP echo (the container must be
            allowed to ping). A down one says why:{" "}
            <strong>Ping isn&apos;t allowed here (NET_RAW)</strong> when
            Docker doesn&apos;t let the container ping (add{" "}
            <Code>NET_RAW</Code> to its <Code>cap_add</Code>),{" "}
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
            run is missed. Set its interval to how often the job runs, up to
            a week: 1440 minutes for a nightly backup. A new
            one is <em>Waiting for its first check</em> until its job first
            calls, and down if a whole interval passes without it. A down
            one says why: <strong>No ping yet</strong> when none has come
            since CtrlCenter started, <strong>Ping overdue</strong> when the
            last one is older than its interval and a minute.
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
          <strong>Admin → Monitors</strong>, which also lists every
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
      </Part>
      <Part title="Checks and your DNS">
        <P>
          A check looks its app&apos;s name up afresh each time, through the
          CtrlCenter container&apos;s DNS server, and connects to the same
          address as the dashboard link. If your names resolve one way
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
          A check that gets no answer says why, on the status page, in the
          outage log, in its alert and under Admin → Monitors.{" "}
          <strong>Name not found</strong> or{" "}
          <strong>DNS server didn&apos;t answer</strong> is the case above.{" "}
          <strong>Connection refused</strong> means nothing listens on that
          port, and <strong>Timed out</strong> that the app didn&apos;t
          answer in time. <strong>Certificate not trusted</strong> means a
          self-signed or private certificate: check it over HTTP, or with a
          TLS or TCP check, which don&apos;t judge trust.{" "}
          <strong>Port not allowed for HTTP</strong> is one of the ports web
          requests refuse, such as a camera&apos;s 554: use a TCP check.
          A keyword or JSON query check that gets an answer, but not what
          it looks for, says that over the code: <strong>Keyword not
          found</strong>, <strong>The JSON query didn&apos;t match</strong>,{" "}
          <strong>The answer isn&apos;t JSON</strong>, or{" "}
          <strong>The page is too large to search</strong> (it reads the
          first 2 MB). <strong>The JSON query isn&apos;t valid</strong>{" "}
          means the check has no query it can read: fix its{" "}
          <strong>JSON query</strong> in the app&apos;s{" "}
          <strong>Monitoring</strong> section.
        </P>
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
            Choose its <strong>Service</strong>, give it a{" "}
            <strong>Name</strong>, and fill in its address and its key or
            login.
          </li>
          <li>
            Press <strong>Test connection</strong>, then{" "}
            <strong>Connect</strong>. With a key or password filled in,
            Connect asks the service first: if it turns that down, the form
            says so, and <strong>Add it anyway</strong> adds it all the
            same. A service that can&apos;t be reached yet is added.
          </li>
        </ol>
        <P>
          Connect TrueNAS, UniFi, Docker, Portainer, AdGuard Home, Nginx
          Proxy Manager, Plex, Jellyfin, Tautulli, Seerr, Sonarr, Radarr,
          qBittorrent or Gluetun on the private{" "}
          <A href="/admin/integrations">Integrations</A> page (
          <strong>Admin → Integrations</strong>) — as many of each as you
          run, each with its own name — and the same page shows them at a
          glance. A command
          deck at the top reads the whole system at once: a ring
          with one arc per service, green when it&apos;s fine, amber when
          something is worth a look (a Sonarr whose indexer is unavailable,
          a torrent in error) and red when it needs fixing, beside the
          totals across your services and a list of what needs attention,
          each linking to the page that explains it. A total that adds up
          more than one service (Library, with two Sonarrs and a Radarr)
          shows just their cards. A card&apos;s dot goes
          amber the same way, and says <em>Worth a look</em>.
        </P>
        <P>
          Under the deck
          sits a card per service, with{" "}
          <strong>Open</strong> for its own page and{" "}
          <strong>Configure</strong>, which opens its settings right under
          its row: its connection, the alerts it can send, and whether
          actions are allowed. Changes there save as you make them, and a
          stored key or password is never shown again: leave the field blank
          to keep it, or type to replace it. A new one the service turns
          down isn&apos;t saved: the one before stays in use, and the form
          says so, with <strong>Put back the key before</strong> and{" "}
          <strong>Save it anyway</strong>. <strong>Problems</strong>{" "}
          narrows the cards to the red and amber ones. The cards start
          out by kind (network, then storage and containers, then media, then
          downloads);
          drag one by the grip at the bottom left of its card to put it
          anywhere, or use <strong>Move earlier</strong> and{" "}
          <strong>Move later</strong> in its settings&apos;{" "}
          <strong>Page and tile</strong> section (<strong>Tile</strong> for a
          lighter one, which has no page).
          Services you haven&apos;t connected wait in one row below the cards.
        </P>
        <P>
          Everything updates live while the tab is open: every few
          seconds for the busiest services (Plex, Jellyfin, Tautulli,
          qBittorrent), up to
          half a minute for the slower ones (TrueNAS, Sonarr, Radarr).
        </P>
      </Part>
      <Part title="Lighter integrations">
        <P>
          Some services connect more lightly:{" "}
          {listOf(LITE_IDS.map((id) => LITE_CATALOG[id].label))}. Each gets a
          card with up to four of its numbers, the same test-connection
          button, a red ring and a line on the deck&apos;s list when it
          reports a problem (a system down, a drive failing its checks,
          blocking turned off), and an alert for that if you turn it on in
          its <strong>Alerts</strong> settings. They have no page of their
          own: <strong>Open</strong> takes you to the service itself, in a
          new tab, at your app&apos;s address for it when there&apos;s one
          (the app at the same host and port, or named for it), since the address
          CtrlCenter reads may be one a browser can&apos;t open. The
          full integrations are the ones people live in, with a page, the
          detail and, for some, actions.
        </P>
        <P>
          Missing a service you run? Ask for it on{" "}
          <A href={`${ISSUES}/new?template=feature.yml`} external>
            GitHub
          </A>
          , saying which service and what you&apos;d want to see from it:
          a lighter integration is a short description of where its numbers
          are, so a new one is quick to add.
        </P>
      </Part>
      <Part title="Each service's page">
        <P>
          Open a card for that service&apos;s own page: its headline
          numbers, then the detail. That&apos;s pools, alerts and apps for
          TrueNAS; clients and devices for UniFi; environments and their
          containers for Portainer; the containers on a Docker host, one
          failing its health check first, for Docker; the query trend and
          most-blocked domains for AdGuard Home; who&apos;s streaming,
          the libraries, what was added lately with its artwork, the
          version and any update waiting for Plex, which connects with the
          server owner&apos;s Plex token (in Plex Web, an item&apos;s{" "}
          <strong>Get Info → View XML</strong> shows it at the end of the
          address), and whose streams the totals count once when a
          Tautulli watches the same server; who&apos;s streaming for
          Tautulli; who&apos;s streaming, the libraries, what was
          added lately with its artwork, the version (and whether a newer
          one is out) and any scheduled task that failed for Jellyfin;
          each proxy host and when each certificate ends for Nginx Proxy
          Manager, which signs in as one of its users (by email and
          password, without two-factor); requests waiting for approval for
          Seerr; what&apos;s coming up, what was recently grabbed or
          imported, and what&apos;s downloading (for one that&apos;s stuck,
          what the service says is wrong, such as &ldquo;Import
          pending&rdquo;) for Sonarr and Radarr; and every torrent for
          qBittorrent.
          If a service stops
          answering, its page keeps showing the last data it had and says
          how old it is.
        </P>
      </Part>
      <Part title="Streams">
        <P>
          The deck&apos;s <strong>Streams</strong> number opens one page of
          everything playing now on Plex, Tautulli and Jellyfin together:
          what&apos;s on, who&apos;s watching, from which server, on which
          player and how far in. A server that both Plex and a Tautulli
          watch counts once. Each stream says how it plays, here and on its
          service&apos;s own page: <strong>Direct Play</strong> sends the
          file as it is; <strong>Direct Stream</strong> copies its video and
          audio into a container the player takes; <strong>Transcode</strong>{" "}
          has the server convert it, and says why: the video, the audio,
          the subtitles (burned into the picture), the container, or the
          bandwidth, when it plays at a lower quality than the file for a
          slow connection or because the player asked for less.
        </P>
      </Part>
      <Part title="Readings and history">
        <P>
          CtrlCenter takes a reading from each connected service once a
          minute, whether or not the page is open, and keeps the last
          day of them, so the pages can chart speeds, streams, clients and
          the like over the last hour or 24 hours, and the totals at the
          top show their trend. Point at a chart, or focus it and use the
          arrow keys, to read any moment.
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
          The address has to be https: TrueNAS 25.04 and later can revoke
          an API key that reaches them over plain http, and it then stays
          unusable until you reset it in TrueNAS. The card warns when the
          address is http.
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
            to <strong>Everyone</strong> for visitors to see it too.
          </li>
        </ol>
        <P>
          Admins only: the page, the data it polls and the stored
          credentials all sit behind your sign-in. The one exception is
          yours to make. A tile you put on a board is for admins too, unless
          you set its <strong>Who sees it</strong> to{" "}
          <strong>Everyone</strong>, and then it shows visitors counts and
          states, with no names, titles, hosts or errors.
        </P>
        <P>
          Any field can name an environment variable instead of holding the
          secret: write <Code>{"${JELLYFIN_KEY}"}</Code> and set that
          variable for the container. It&apos;s read on the server and never
          shown in the admin.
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
          containers, its alert can say when one stops or turns unhealthy,
          and the Apps page offers the services they run.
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
      <Part title="Actions from the page">
        <ol className={STEPS_CLASS}>
          <li>
            Turn on two-factor sign-in for the founding admin account,{" "}
            <strong>admin</strong>: signed in as it, under{" "}
            <A href="/account?section=sign-in">My account → Sign-in</A>.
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
          <strong>Seerr</strong> and <strong>qBittorrent</strong> you can turn on{" "}
          <strong>Allow actions from the dashboard</strong> per integration,
          in its settings under <strong>Page and tile</strong> (its page links
          there while they&apos;re off),
          to control them from the page — start, stop, or restart containers and
          read their logs; approve or decline requests; pause, resume, recheck or
          delete torrents. Actions stay off until you enable them, need the
          founding admin&apos;s two-factor sign-in on, ask before anything
          destructive, and are logged on the server. Leave the switch off
          and the dashboard can look but never touch.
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
          delivery went. The last 20 deliveries and the last 10 skips are
          kept, across restarts.
        </P>
        <P>
          A channel whose latest alert failed, or is being tried again, is
          listed on the Overview under <strong>Needs attention</strong>. So
          is a channel that&apos;s switched on but missing what it needs to
          send, such as a chat ID. Alerts carries a count of them in the
          sidebar. One whose alert failed stays there until a delivery gets
          through: once it&apos;s fixed, <strong>Send test</strong> clears
          it, and a test that gets through sends what was waiting for the
          channel within a minute.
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
          arrives without the other. When the window ends the channel gets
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
          Monitors, 5 minutes by default) for up to an hour, then dropped with
          a line in the log. A channel&apos;s alerts go out in the order they
          happened, so a down alert is never overtaken by its recovery, and
          when the app is back before its down alert got through, the
          channel gets one note instead: &ldquo;Plex was down from 10:02 AM
          to 10:07 AM&rdquo;. Inbound webhook events and security notices
          are tried again the same way. A refusal that waiting won&apos;t
          fix, such as a wrong address or a rejected token, isn&apos;t tried
          again, and neither is an Apprise server&apos;s answer that some of
          its services already have the message. What is waiting survives a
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
          while the bell counts as it happens. An email that fails is tried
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
            <strong>Docker:</strong> the same, for the containers on a host
            read through a socket proxy, within a minute.
          </li>
          <li>
            <strong>UniFi:</strong> an access point, switch, gateway or
            other adopted device that was connected goes offline. Gear that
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
          be reached these send nothing: to hear of that, give the service
          an app whose uptime check watches the same address. A channel narrowed to some apps lists the integrations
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
          an embed, its edge coloured by the event — blue for a grab, green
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
          <strong>Application URL</strong>, beside its webhook URL, is where
          the email&apos;s <em>Open in Seerr</em> button leads: Seerr sends
          no address with its events, and Sonarr and Radarr send their own,
          so for them it only fills in when that is blank. Left blank,
          it&apos;s the address the integration is connected at.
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
          the founding admin&apos;s two-factor authentication on.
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
          against uptime. An app still down when the window closes alerts as
          usual. A window whose end comes before its start, or can&apos;t be
          read, counts as over, so a typo can&apos;t hold alerts for good; the
          entry shows a warning until it&apos;s fixed.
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
          people about it while it lasts, post an <strong>incident</strong>{" "}
          under Status announcements, above.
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
          <code>24h</code>, <code>30d</code> (the default) or <code>90d</code>,
          and <code>&amp;label=</code> to change the
          left-hand text. A private app&apos;s badge only works while signed
          in.
        </P>
        <P>
          The <A href="/status/feed.xml">status feed</A> lists outages, with
          their incident notes, and status announcements, so a feed reader
          can tell you when something goes down. Like the status page, it
          leaves private apps out.
        </P>
      </Part>
    </>
  );
}
