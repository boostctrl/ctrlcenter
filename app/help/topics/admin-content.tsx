// The admin guide: the portal, content and appearance. Moved from the one long
// help page (#277) into its topics; each Part is a section with its own
// heading and anchor (app/help/ui.tsx).
import { A, Code, Kbd, LIST_CLASS, P, Part, STEPS_CLASS } from "../ui";
import { WIDGET_DEFS } from "@/lib/widgets/defs";
import { WIDGET_HELP } from "../widget-help";

export function AdminPortal() {
  return (
    <>
      <Part title="The guided setup">
        <P>
          The first time you sign in to a new install, the admin opens on a{" "}
          <strong>guided setup</strong> of five short steps: where you are,
          your first apps, status checks and alerts, a second factor to
          protect the portal, and a theme. Skip any step you like, or the
          lot with <strong>Skip setup</strong>, which opens the Overview;
          everything it sets is in the admin afterwards, and{" "}
          <strong>Go back to setup</strong> there takes you back, in the
          browser you skipped it in. Until it is
          finished or skipped, the admin opens on the setup again, at the
          furthest step it reached, and your home page shows you a line
          saying so, with <strong>Continue setup</strong> (or{" "}
          <strong>Start setup</strong>, before a step is saved). It ends on
          your dashboard, with a note on where everything else is.
        </P>
      </Part>
      <Part title="The Overview and the sidebar">
        <P>
          The <A href="/admin">admin portal</A> (password-protected) opens
          on the <strong>Overview</strong>: what needs you across the site,
          worst first. An app that is down, an integration that can&apos;t
          be reached or that reports a problem of its own (an expired
          certificate, an unhealthy container, a pool nearly full: what
          turns its tile red on Integrations), an alert channel that
          can&apos;t send or whose last alert didn&apos;t get through, an
          account that has to set up two-factor and hasn&apos;t, and
          anything red or amber on the
          security checklist are each listed with a link to where it is fixed, and it says{" "}
          <em>All clear</em> when there is nothing. So is a mix-up in{" "}
          <Code>config.yaml</Code>: an entry that can&apos;t be read, a
          setting this version doesn&apos;t know, with what a misspelled one
          was probably meant to be, two things with one id, or a board naming
          a card that isn&apos;t there. When one failure takes
          many apps or integrations down with it, the first three of each
          are listed and the rest fold into one row, &ldquo;5 more apps are
          down&rdquo;, that names them and opens them in place. Under that are the
          latest security activity and what is coming up: maintenance
          windows, and certificates near their end.
        </P>
        <P>
          Beside it, a sidebar has a page per subject, in five groups:{" "}
          <strong>Content</strong> (Apps, Bookmarks, Boards &amp; widgets),{" "}
          <strong>Monitoring</strong> (Monitors, Integrations, Alerts,
          Announcements, Inbound webhooks), <strong>Appearance</strong>{" "}
          (Themes, Site look), <strong>People</strong> (Accounts &amp;
          groups, Sign-in methods, API tokens) and <strong>System</strong>{" "}
          (General, Security, Backup); on a phone the list sits
          behind the <strong>Admin pages</strong> button.
        </P>
        <P>
          A page with something to look at carries a
          count beside its name (<em>1 down</em> beside Monitors, say), the
          same ones the Overview lists, so a problem shows from whichever
          page you are on.
        </P>
        <P>
          Above it all is the <strong>site bar</strong>{" "}
          every page has (the bottom bar on a phone): its menu holds your
          boards, the other pages, <em>My account</em> and <em>Sign out</em>, and
          its search finds the admin&apos;s pages and settings by name, first
          in the admin itself: press <Kbd>/</Kbd>, type a few letters
          (<em>time zone</em>, <em>passkey</em>, <em>restore</em>), and Enter
          takes you there. Something to add (<em>add an app</em>,{" "}
          <em>maintenance windows</em>) opens its form.
        </P>
        <P>
          Your own integrations,
          alert channels and groups are there by the names you gave them: type{" "}
          <em>sonarr</em> for Sonarr&apos;s page, with its settings next in the
          list, <em>sonarr api key</em> to change that, or{" "}
          <em>phone quiet hours</em> to open the channel called Phone there.
          A kind of card (<em>status card</em>) leads to what this Help says
          of it.
          It finds them from a board too. With the site
          bar&apos;s search field turned off, the sidebar keeps its own{" "}
          <strong>Jump to a setting</strong> field instead.
        </P>
        <P>
          A page of settings is a column of cards, one to a row. On a wide
          screen each card says what it is for on the left, with its
          settings on the right; narrower, the one sits over the other.
          Changes save automatically as you make them, and every
          page that saves this way has <strong>Save now</strong> beside its
          status (Ctrl/⌘+S does the same) for saving at once. With the server
          away, as while it restarts, a change waits on the page and is saved
          once it answers. The{" "}
          <strong>Backup</strong> page has <em>Export</em> and{" "}
          <em>Import</em> of the whole configuration. Import asks you to
          confirm first — showing how many apps and bookmarks the file holds,
          and the title it will set — and saves your previous configuration
          to <Code>config.yaml.bak</Code> beside the config file, and
          what&apos;s on your to-do lists to <Code>todo.bak</Code>.{" "}
          <em>Earlier versions</em> there takes you back to how it was before
          an import, or before a change you regret (see{" "}
          <A href="/help/backup#earlier-versions">Earlier versions</A>).
        </P>
      </Part>
      <Part title="The General page">
        <P>
          <A href="/admin/general">General</A> holds what is the
          site&apos;s as a whole, a card each: the <strong>Site</strong>{" "}
          (its name and icon in the browser&apos;s tab, the address
          CtrlCenter is opened at, whether search engines are asked not to
          list it, the time zone its clocks and schedules
          keep, whether its times read 9:00 PM or 21:00, the day its weeks
          start on, and whether apps open in a new tab or the same one); the <strong>Weather</strong>&apos;s place and
          units, which a visitor starts from until they set their own; the{" "}
          <strong>Calendar page</strong>&apos;s holidays, in{" "}
          <A href="/help/calendar-feeds#the-calendar-page">The calendar page</A>; the{" "}
          <strong>Media page</strong>, which shows the household what&apos;s
          new on Plex and Jellyfin and what&apos;s coming from Sonarr and
          Radarr, in <A href="/help/integrations#the-media-page">The Media page</A>; and{" "}
          <strong>Search</strong>, in{" "}
          <A href="/help/search-engine#search-engine-and-custom-bangs">Search engine and custom bangs</A>.
        </P>
      </Part>
    </>
  );
}

export function Apps() {
  return (
    <>
      <Part title="Apps, bookmarks and icons">
        <P>
          <strong>Admin → Apps</strong> and <strong>Admin → Bookmarks</strong>{" "}
          hold the tiles on the dashboard. Click a row to edit it right
          there: it opens into an editor in the list, with its settings in
          sections down the side. Changes save as you make them, what you
          type about an app&apos;s check once you leave the field;{" "}
          <strong>Save now</strong> (or Ctrl/⌘+S) saves at once, and a change
          that can&apos;t be saved yet, such as a half-typed address, says
          what is missing and asks before you leave it. Two of you can edit
          one app at once, or a bookmark or an integration: what each changes
          is kept, tags too, and where you both changed the same field, the
          second to save sees both and chooses <strong>Show the newer one</strong> or{" "}
          <strong>Keep mine</strong>. <strong>Add</strong>{" "}
          opens a blank editor at the end of the list, which is where the new
          item stays. Drag a row by its handle to reorder it, or use its{" "}
          <strong>⋯</strong> menu, which also has Move to top and Move to
          end.
        </P>
        <ul className={LIST_CLASS}>
          <li>
            <strong>Apps</strong> carry a name, optional subtitle, URL, and
            icon. Under <strong>Visibility</strong>, choose who sees one:
            everyone, signed-out visitors included; <strong>Members</strong>,
            every account that signs in; admins and the members and groups
            you tick; or admins only. A new app starts at Members, whether
            you add it, find it, paste it in at setup or import it, so
            nothing new is public by accident: set it to Everyone for a wall
            tablet or kiosk that isn&apos;t signed in. A hidden app is off
            the dashboard and the status page for everyone else — it&apos;s
            still monitored and alerted on. A card of its service&apos;s
            stays: that has its own <em>Who sees it</em>.
            Turn <strong>On boards</strong> off for an app that is a check
            alone, such as a router&apos;s ping or a DNS server: it&apos;s
            still checked, alerted on and listed on the status page and on
            Monitors, but no Applications card, favorite or search shows it,
            for anyone. Its row says <em>Not on boards</em>. A{" "}
            <strong>Push</strong> check, such as a nightly backup&apos;s,
            needs no URL: choose Push under <strong>Monitoring</strong> and
            leave it empty. With nothing to open, it&apos;s a check alone.
          </li>
          <li>
            <strong>Groups and tags.</strong> An app can belong to a{" "}
            <strong>group</strong> and carry <strong>tags</strong>; choose{" "}
            <strong>New group…</strong> to start one. On{" "}
            <strong>Admin → Boards &amp; widgets</strong>, each
            Applications card&apos;s settings show one group, one tag, or everything, and
            can leave out the private apps (the ones signed-out visitors
            don&apos;t see) or show only them, so a board can have separate
            Media and Infra cards, or a{" "}
            <strong>Private Applications</strong> card visitors never see.
            An app that none of your cards shows says so: as you add it, under
            its <strong>Group</strong> and on its row, as{" "}
            <em>No card shows it</em>. Give it a group that has a card, or add
            a card for it. A bookmark does the same.
          </li>
          <li>
            <strong>Bookmarks</strong> are listed under their groups, and
            each group ends with its own <strong>Add</strong>. The bookmarks
            and the groups are drag-sortable, and a group can be renamed from
            its heading; renaming one onto another&apos;s name merges the
            two. A Bookmarks card shows every group or just one. Bookmarks
            take the same <strong>Visibility</strong> choice as apps; a group
            whose bookmarks are all hidden from someone disappears for them
            too. A new bookmark starts at Members, as an app does.
          </li>
          <li>
            <strong>Select</strong>, on both pages, lets you tick several
            rows (or <strong>Select all</strong> that the filter shows) and
            change them at once: move them to a group, add a tag (apps),
            choose <strong>Who sees them</strong>, take apps off boards or
            put them back on, or delete them. A delete
            asks once, naming how many, and its <strong>Undo</strong> puts
            them all back where they were. The filter also finds them by who
            sees them: type <em>everyone</em>, <em>members</em> or{" "}
            <em>admins</em>.
          </li>
          <li>
            <strong>Manage groups</strong>, on both pages, lists every
            group with what&apos;s in it: rename and reorder them there, give
            one an icon and a color (shown on its bookmark card&apos;s
            heading and its apps&apos; tags), and delete one once nothing
            uses it.
          </li>
          <li>
            <strong>Icons</strong> come from three sets, by name: Dashboard
            Icons (<Code>plex</Code>), selfh.st/icons, whose names start with{" "}
            <Code>sh-</Code>, and Material Design Icons, which start with{" "}
            <Code>mdi-</Code> and are for things with no logo, such as a
            printer or a router (<Code>mdi-printer</Code>, or{" "}
            <Code>mdi:printer</Code> as Home Assistant writes it).{" "}
            <strong>Browse icons</strong> shows the first set, and a search
            there finds icons in all three, by its words in any order. A new
            app or bookmark has the icon of its name when a set has one, till
            you pick another, or <strong>Use a letter instead</strong>. The
            server fetches each icon once
            and keeps a copy in its data folder, so every icon in use keeps
            rendering with no internet at all — only one it hasn&apos;t
            shown before, and the icon picker&apos;s list the first time,
            need a connection. An icon too dark
            to show on a dark card, or too pale for a light one, has a thin
            edge there. On a fully offline install you can still upload your
            own: PNG, JPG, WebP, GIF, SVG, or ICO up to 512&nbsp;KB,
            auto-squared so it sits cleanly, and shown as it is. The
            browser-tab <strong>favicon</strong> is set the
            same way.
          </li>
        </ul>
        <P>
          Apps and bookmarks aren&apos;t all a signed-out visitor can see:{" "}
          <A href="/help/boards#boards">a board</A> and{" "}
          <A href="/help/integrations#the-media-page">the Media page</A>{" "}
          each have their own choice of who sees them.
        </P>
      </Part>
      <Part title="Found on your servers">
        <P>
          With a TrueNAS, a Portainer, a Docker host or an Nginx Proxy Manager connected
          under{" "}
          <strong>Admin → Integrations</strong>, the top of{" "}
          <strong>Admin → Apps</strong> says what they run that isn&apos;t an
          app yet, and <strong>Show</strong> lists it. <strong>Add</strong> adds one as it was found,{" "}
          <strong>Edit first</strong> opens it in a new app&apos;s editor, and{" "}
          <strong>Ignore</strong> puts it away for good. The ignored ones
          wait, folded, behind the <strong>ignored</strong> link at the
          bottom. From there each can still be connected, brought back, or
          added, as it is or edited first, which takes it off the list. Nothing
          reaches a board until you add it, and one at the address of an
          app you have, or with its name on the same machine, isn&apos;t
          listed. <strong>Look again</strong> reads the servers afresh;
          otherwise what they hold is read at most once a minute.
        </P>
        <P>
          The servers are also read every half hour in the background, so
          something new shows without anyone opening the page: the
          Overview&apos;s <strong>Needs attention</strong> names what waits,
          and the sidebar counts it beside <strong>Apps</strong>. What you
          ignored is never counted there.
        </P>
        <ul className={LIST_CLASS}>
          <li>
            <strong>TrueNAS</strong>: every app, at its web portal on the
            TrueNAS&apos;s address. One without a portal is offered at the
            first port it publishes, checked by whether that port answers.
          </li>
          <li>
            <strong>Docker, through Portainer</strong>: each container
            labeled for a dashboard, in every Docker environment Portainer
            manages. The labels are <Code>ctrlcenter.name</Code>,{" "}
            <Code>ctrlcenter.url</Code>, <Code>ctrlcenter.icon</Code>,{" "}
            <Code>ctrlcenter.group</Code> and{" "}
            <Code>ctrlcenter.description</Code>; Homepage&apos;s{" "}
            <Code>homepage.*</Code> labels are read the same way. A container
            Traefik routes (a router&apos;s <Code>Host</Code> rule) or
            caddy-docker-proxy serves (its <Code>caddy</Code> label) is
            found at that address with no labels at all, and so is one
            running the image of a service CtrlCenter has an integration
            for, at the port its page is on. An Edge agent&apos;s
            containers are offered at a port only when the environment has
            a public IP set in Portainer.{" "}
            <Code>ctrlcenter.enable=false</Code> leaves a container out.
          </li>
          <li>
            <strong>Docker, through a socket proxy</strong>: the same, for
            the containers on a host Portainer doesn&apos;t manage, read
            through its <strong>Docker</strong> integration.
          </li>
          <li>
            <strong>Nginx Proxy Manager</strong>: a service found at a port,
            on TrueNAS or Docker, that one of its proxy hosts forwards to
            (by the container&apos;s name on a Docker network, or by host
            or address and port; for a TrueNAS app, at any address the NAS
            reports having, whatever name its integration uses) is offered
            at that host&apos;s domain, over https when it has a
            certificate. A proxy host that forwards to nothing found is
            offered as a service of its own, named for its domain. Behind
            one of NPM&apos;s access lists, its check counts the sign-in
            page as up. Turned-off hosts and wildcards are left out, an
            address from a label or a Traefik or Caddy route stays as
            written, and an app added at its port before NPM was connected
            isn&apos;t offered again.
          </li>
          <li>
            A labeled container with no address in its labels is offered at
            the first port it publishes, on the environment&apos;s{" "}
            <strong>Public IP</strong> as Portainer has it, else the address
            Portainer reaches it at. On a Docker host, it&apos;s the
            integration&apos;s <strong>Address of its published ports</strong>,
            else the proxy&apos;s own address when that isn&apos;t a
            container&apos;s name.
          </li>
          <li>
            <strong>Integrations</strong>: a service CtrlCenter has an
            integration for, found by its image (Home Assistant, Plex,
            Sonarr, qBittorrent, Nginx Proxy Manager, Seerr or Overseerr or
            Jellyseerr, or a lighter one such as Pi-hole, Immich or Mealie),
            whoever publishes the image,
            is offered <strong>Connect</strong>, even once it&apos;s an app.
            That opens a new integration on{" "}
            <strong>Admin → Integrations</strong> with its address filled
            in: add its key or sign-in, and it&apos;s kept once its
            connection check passes. Behind Nginx Proxy Manager, its address
            is the one the proxy forwards to, which an API reaches without
            the proxy&apos;s sign-in. One already connected isn&apos;t
            offered again.
          </li>
        </ul>
      </Part>
      <Part title="Figures on an app's card">
        <P>
          An app&apos;s card can show a row of figures from the integration
          that reads the same service: what a Sonarr imported this week, a
          Pi-hole&apos;s share of queries blocked. Open the app under{" "}
          <strong>Admin → Apps</strong>, then its <strong>Figures</strong>{" "}
          section. An integration that looks like this app&apos;s, by its
          address or name, is offered there with{" "}
          <strong>Show its figures</strong>, or choose one yourself.
        </P>
        <ul className={LIST_CLASS}>
          <li>
            The kind&apos;s first few show unless you tick others, up to
            four, each with what it says now. The arrows under them change
            their order. A narrow card shows as many as fit on one line: on a
            phone, the first one or two, or the one its dot is amber for.
          </li>
          <li>
            <strong>Response time of its check</strong> is the app&apos;s
            own, for any app that&apos;s checked, with an integration or
            without. Visitors never get it.
          </li>
          <li>
            <strong>Who sees them</strong> is admins only until you change
            it. As on an integration tile, members and visitors get what{" "}
            <strong>Permissions</strong>, in{" "}
            <strong>Admin → Accounts &amp; groups</strong>, gives them, and
            nothing tells them of the rest.
          </li>
          <li>
            The card&apos;s dot turns amber when the integration has
            something to fix or worth a look, for those who can see its
            figures. A few words beside them say what, such as
            &ldquo;1&nbsp;download stuck&rdquo;, and lead you to it; where a
            figure says it already, that&apos;s <strong>Details</strong>.
            Anyone else reads the words alone. The Status page has the same
            words under the app, for the same people. Red is still an app
            that&apos;s down: uptime and alerts stay about the app&apos;s own
            check.
          </li>
          <li>
            When the integration can&apos;t be read, the card says why to
            you, and that its figures can&apos;t be read right now, or are
            from a while ago, to anyone else. One
            that&apos;s off leaves them an ordinary app&apos;s card. A
            favorite shows no figures, only the dot and why it&apos;s amber.
            A folded group on a phone says how many need a look.
          </li>
        </ul>
      </Part>
      <Part title="Wake-on-LAN">
        <P>
          An app&apos;s <strong>Wake-on-LAN</strong> section takes the MAC
          address of the machine it runs on, and the broadcast address its
          packet goes to (empty for the local network&apos;s). With one set,
          your search offers <em>Wake</em> and the app&apos;s name, which
          sends the machine a magic packet. Its network card must have
          Wake-on-LAN on. Nothing answers a magic packet, so CtrlCenter says
          it sent one and no more. From a container, the packet reaches the
          network only with host networking (<Code>network_mode: host</Code>),
          or through a relay that forwards it to the network&apos;s
          broadcast address. Like the integrations&apos; actions, Wake is an
          admin&apos;s, and needs two-factor authentication on your own
          account, or a sign-in with a passkey.
        </P>
      </Part>
    </>
  );
}

export function Boards() {
  return (
    <>
      <Part title="Boards">
        <ol className={STEPS_CLASS}>
          <li>
            On <strong>Admin → Boards &amp; widgets</strong>, press{" "}
            <strong>New board</strong>, name it (a Media board, an Infra
            board…), choose what it starts from, and press{" "}
            <strong>Add board</strong>.
          </li>
          <li>
            Press <strong>Board settings</strong> to rename it, give it an
            icon, choose <strong>Who can open it</strong>, pin one of the
            site&apos;s themes on it, or move it earlier or later in the
            list.
          </li>
          <li>
            Press <strong>Arrange on the board</strong> to open it in the
            layout editor.
          </li>
        </ol>
        <P>
          A board is one dashboard: its own arrangement of widgets. The
          first board is the home page, and each one you add gets its own
          address, /b/ and the board&apos;s id. Its icon shows beside its
          name in the menus. A theme pinned on a board is for that board
          alone (an Infra board in Circuit while the home board stays as it
          is); visitors&apos; own choices still apply over it.
        </P>
        <P>
          Set a board to <strong>Members</strong> and it&apos;s for every account that signs in; set it to{" "}
          <strong>Private</strong> and it&apos;s for admins, and for the members and groups you tick under it. Either way,
          visitors who aren&apos;t signed in get a &ldquo;not found&rdquo;
          page, and it never shows up in their menu. If the first board is
          private, signed-out visitors land on the first board open to
          everyone instead, or on the sign-in page while there&apos;s none.
        </P>
        <P>
          A board with nothing on it yet is only the admins&apos; to see,
          whoever it&apos;s set for: it joins everyone else&apos;s menu, and
          opens for them, once it has a widget on show. A wall screen already
          on it stays there, says there&apos;s nothing here for visitors
          without naming the board, and shows what you add within a minute. Your
          menu marks it <strong>Empty</strong>, as it does one whose cards
          have nothing in them. It marks <strong>Only admins</strong> a board
          with something on it that nobody else sees: one set for admins
          alone, or whose cards all are.
        </P>
        <P>
          With more than one board, the site bar&apos;s menu (the bottom
          bar&apos;s <strong>Menu</strong> on a phone) lists them under{" "}
          <strong>Boards</strong>, and
          the keyboard switches between them: <Kbd>1</Kbd>–<Kbd>9</Kbd> open
          a board by its place in the list, and <Kbd>[</Kbd> and{" "}
          <Kbd>]</Kbd> step to the previous and next one.
        </P>
        <P>
          Widgets are shared between boards: the same notes card can sit on
          two of them, and editing it changes both. Deleting a board keeps
          its widgets, unless you tick to delete the ones on no other board.
          Those on no board are at the foot of{" "}
          <strong>Boards &amp; widgets</strong>, where{" "}
          <strong>Remove all</strong> clears them at once.{" "}
          <strong>Undo</strong>, in the message after, puts them back.
        </P>
      </Part>
      <Part title="Start a board from a template">
        <P>
          Under <strong>Start from</strong>, a new board can be{" "}
          <strong>Empty</strong>, with every widget waiting in the
          editor&apos;s tray, or come with cards made for it from what your
          site has, which the form draws before you make it:
        </P>
        <ul className={LIST_CLASS}>
          <li>
            <strong>Media</strong>: a tile for each of up to six media
            servers and download clients from your integrations, the Media
            page&apos;s rows when that page is on, and your media apps, when
            a group or a tag holds them.
          </li>
          <li>
            <strong>Lab</strong>: every checked app with its uptime, this
            server&apos;s figures, up to six tiles for your storage,
            containers, network and smart home, and the group or tag of apps
            for them. It&apos;s private until you change <strong>Who can open it</strong>.
          </li>
          <li>
            <strong>Family</strong>: the next days&apos; weather, a clock, a
            calendar, a card for notes, favorites and your apps. When your
            apps are in groups, the groups that are mostly the lab&apos;s are
            left out.
          </li>
          <li>
            <strong>Office</strong>: a card for announcements, a clock for
            each office (three to change to yours), a calendar, whether
            everything is up, and your bookmarks.
          </li>
        </ul>
        <P>
          It opens in the layout editor. All but Lab are open to everyone
          until you change that. A card with nothing to show yet,
          such as an empty note, waits under{" "}
          <strong>Not on the live page</strong>, which says what it needs.
          The cards are the new board&apos;s own, so changing one changes no
          other board. A calendar that everyone can see already, and that
          needs no sign-in, is used on Family and Office too; without one,
          the form says why, and theirs starts with no events.
          Integrations&apos; tiles are for admins until you choose who sees
          each one, in its settings, or for Media&apos;s all at once, under{" "}
          <strong>Who sees its tiles</strong> in the form.
        </P>
      </Part>
      <Part title="A board as a kiosk">
        <ol className={STEPS_CLASS}>
          <li>
            On <strong>Admin → Boards &amp; widgets</strong>, open the
            board&apos;s <strong>Board settings</strong>, set{" "}
            <strong>Who can open it</strong> to <strong>Everyone</strong>,
            and choose how it looks under <strong>On a kiosk</strong>:{" "}
            <strong>As laid out</strong> or <strong>Ambient</strong>.
          </li>
          <li>
            Set the apps you want on it to <strong>Everyone</strong>, under{" "}
            <strong>Visibility</strong> on Admin → Apps: a kiosk is signed
            out.
          </li>
          <li>
            Sign the tablet out: a kiosk shows what a visitor sees, but
            leaving it lands on the board as whoever is signed in.
          </li>
          <li>
            On the tablet, open the board&apos;s address with{" "}
            <Code>?kiosk</Code> added: <Code>/?kiosk</Code> for the first
            board, <Code>/b/kitchen?kiosk</Code> for another.{" "}
            <strong>Open as a kiosk</strong>, on Admin → Boards &amp;
            widgets, opens the same address in a new tab, to try it or copy
            it.
          </li>
          <li>
            To leave, hold any corner for three seconds: the screen says
            so once it&apos;s been touched a few times to no end. A tap on what
            opens a page, such as the weather or the calendar, leaves too.
            Every board and page on that tablet, but the one to sign in, then says which is its wall screen, and offers{" "}
            <strong>Back to the wall screen</strong>; with nobody signed in
            there, that stays in sight down the page, and it goes back by
            itself after ten minutes untouched.{" "}
            <strong>Forget the wall screen</strong> stops it, with{" "}
            <strong>Undo</strong> beside what it then says. A kiosk opened
            while someone is signed in, to try it out, keeps their theme and
            isn&apos;t remembered, so set up the wall tablet signed out.
          </li>
        </ol>
        <P>
          Any board for everyone opens on a wall tablet as a kiosk.
          It shows the board as a signed-out visitor sees it, on the
          site&apos;s 12- or 24-hour clock and units whoever opened it, with no site
          bar or bottom bar and no editing. The pointer hides while it
          rests, the screen is kept awake where the browser allows it,
          what the server drew (a calendar, a feed) is drawn again every
          minute, as on any open board, with any change to the board or
          its cards, and the page reloads itself after CtrlCenter is
          upgraded or restarted. Against burn-in, the layout drifts a few pixels now
          and then, and the screen dims from 10 PM to 7 AM by the clock it
          shows, over ten minutes each way, saying{" "}
          <em>Dimmed for the night</em> at the top, with its paler text
          made stronger so it still reads. A touch lights it for a minute,
          and presses nothing until it&apos;s lit.
        </P>
        <P>
          <strong>As laid out</strong> is the board as you arranged it.{" "}
          <strong>Ambient</strong> is made to read from across a room, and
          fills the screen with what the board shows, each part in a form to
          read from there:
        </P>
        <ul className={LIST_CLASS}>
          <li>
            <strong>A large clock and the date</strong>, always. The
            board&apos;s world clocks sit beside it, then the weather, where
            it has a weather card or the header card, and status as a ring,
            where it has a status card or the header card. When something
            is down, the ring counts what&apos;s down in red, and names it
            in red under it, with since when where one app is down, or
            several went down together, and what one app is for (its
            subtitle) where that fits; a long
            list is its first name and how many more, or how many, and a
            name too long for its two lines is cut short on a line of its
            own. Until the first answer the ring says it&apos;s checking,
            where it can&apos;t check it says so, and once what it shows is
            more than a couple of minutes old it says when it was last
            checked. At night its red is made stronger, as the paler text is,
            so it still reads. An app with a
            warning is amber on the ring, and named as needing a look. On a tablet on
            its side they share the clock&apos;s row, a long place name cut
            short to keep it one row; upright, the ring sits across from the
            clock, with the weather and the world clocks under them. With
            none of them on the board, the date stands across from the
            time, larger. On a board with no panels and nothing on its
            week, the clock is larger still: upright it has a row to
            itself, with the others under it, and where it&apos;s all the
            board has, it stands in the middle of the screen.
          </li>
          <li>
            <strong>The week as seven days</strong>, from today: each day
            by its weekday, with its forecast, where the board shows the
            weather, and its events, from the board&apos;s calendars. On a
            tablet on its side the days run across, and a week with
            something on has close to half the room under the clock;
            upright, the days run down. A day with more on than fits lists
            a few of its events at a time and turns to the rest, saying
            which are on show (<em>3–4 of 10</em>). A long name is
            shortened, less so where its day has room. A drop beside a day
            is its chance of rain or snow, from 20%. A quiet week is a
            week of weather, each day&apos;s sky said in words on a tablet
            upright; with no weather either, a line under the date says{" "}
            <em>Nothing on this week</em>, and on a board with nothing for
            a wall screen, that there&apos;s nothing here for visitors. On
            a board with no panels, a
            week of weather takes the rest of the screen, each day with
            its sky in words and its high and low.
          </li>
          <li>
            <strong>The rest as panels</strong>: a feed&apos;s headlines,
            large, each with its feed&apos;s name and its age; a card of
            the Media page&apos;s, its titles large, each with when; the
            sun, the moon and the next holidays, the holidays left to the
            week and Coming up where a calendar on the board shows them;{" "}
            <strong>Coming up</strong>, the board&apos;s countdowns and its
            calendars past this week, episodes aside; a notes card; an API
            card&apos;s long text, or its list of them; and its integration
            tiles, API cards and system stats together as large numbers with
            their names, under <strong>At a glance</strong>, where an API
            card has its first four values and how many more there are. One panel
            fills the width, and two or three share it. A panel&apos;s text
            is set as large as fills it, so a short note is larger than a
            long list, and never smaller than reads from across a room:
            what doesn&apos;t fit at that size turns pages, which on a small
            panel can be a headline at a time. One that misses a single
            page by a little is set a little smaller instead, so a second
            page doesn&apos;t hold a line alone. What room a list has left
            over is shared out between its items, and a wide panel sets
            them side by side.
          </li>
          <li>
            <strong>Favorites</strong>, large, to open from the wall: the
            apps pinned in the tablet&apos;s own browser, so pin them there
            before opening the kiosk. They keep to one row, and more than it
            holds take turns, a row at a time. With status checks on, one
            whose app is down has a red ring round its tile, and one under
            maintenance a broken blue one. Applications and bookmarks cards
            are for pressing, so they aren&apos;t drawn: the favorites
            stand in for the apps. A tablet with none of the board&apos;s
            apps pinned shows none, and its boards, once you&apos;ve left the
            kiosk, say how to pin some. On a board with apps cards and no
            favorites row, the favorites shown are the pinned apps those
            cards hold.
          </li>
        </ul>
        <P>
          When there are more panels than fit, they take turns, a few at a
          time, and a list longer than its panel turns its own pages
          rather than dropping what doesn&apos;t fit. Lists side by side
          turn together, and a group that comes back starts from its first
          page. A very long title is shortened, and the clock shows the
          first six world clocks. On a screen too short for both, the week
          takes its turn with the panels, and so does a week too full to
          read in the room it has beside them. Dots show which is on: under
          the panels for their pages, beside a panel&apos;s heading for its
          list&apos;s, and under the favorites for their rows.
        </P>
        <P>
          <strong>Tap anywhere on them to hold</strong> what&apos;s on show,
          or press <strong>Hold</strong>, the large button at the foot of
          the screen, and tap again to let it move on; a hold lets go by
          itself after two minutes, and says so under the panels while it
          lasts. <strong>Swipe across the screen</strong> to turn to the next
          yourself, or back, or tap the dots for the next; it&apos;s held
          there. Over the favorites, it&apos;s their rows that turn. On a keyboard the arrows do it, from Hold. The Hold button keeps clear of the corners, so holding it
          never leaves the kiosk. While it&apos;s held the screen stays
          as it is, but for the clocks, the status ring and a power cut: what a calendar
          or a feed brings meanwhile joins it when the hold is let go. With
          reduced motion, or a theme set to Still, they swap without
          sliding. On a phone nothing takes turns: everything is listed,
          and the page scrolls.
        </P>
        <P>
          When something can&apos;t be read, the view says so in place of
          leaving it out: <em>Can&apos;t read the calendar</em> in a line
          under the clock, rather than a quiet week, the same for a feed,
          and a <em>!</em> for an integration, an API card or the system
          stats. A feed with nothing in it yet isn&apos;t one that
          can&apos;t be read: it has no panel until it has a headline.
        </P>
        <P>
          A power cut is said in red under the clock too, on a board with a
          card of the PeaNUT that reads the UPS: that it&apos;s on battery
          power, how full the battery is and how long that would last, and
          never a UPS&apos;s name. It waits for neither a turn nor a hold.
        </P>
        <P>
          The clock is on the screen at once, and on a tablet on its side
          so are the week&apos;s and the panels&apos; cards, in their places.
          What&apos;s in them, and the favorites, follow a moment later,
          once they&apos;ve been laid out for the tablet&apos;s screen, so
          they&apos;re first shown as they&apos;ll stay. Nothing waits for a
          calendar, a feed or a service that&apos;s slow to answer: after a
          second the screen is drawn without it.
        </P>
        <P>
          A calendar or a feed keeps
          its place meanwhile, saying{" "}
          <em>Reading the calendar…</em>: the week stands as tall as an
          ordinary week, and stays that tall when its events arrive, its
          days turning through what doesn&apos;t fit, so the panels under
          it don&apos;t move; only its days make room for what came. One that turns out to have nothing on takes its own room
          when the pages next turn, and <strong>Coming up</strong> leaves
          then if nothing is, as does a feed that answers with nothing to
          show.
        </P>
        <P>
          A board left with little on it is laid out for that,
          its clock larger, at that turn too. Where nothing takes turns
          there&apos;s no turn to wait for, and all of this happens as the
          answer arrives. The foot of the screen has its room from the start
          too: for the favorites, or on a tablet with none of the
          board&apos;s apps pinned, for the Hold button. While
          a calendar or a feed is still being read, the favorites&apos;
          room is a row whose names take two lines; where theirs take one,
          it closes up to them when the pages next turn.
        </P>
        <P>
          A kiosk is signed out, so an integration tile or an API card set
          to <strong>Admins only</strong>, or a tile set to{" "}
          <strong>Members</strong>, isn&apos;t on it, nor are the Media
          page&apos;s cards while that page is for members. With{" "}
          <strong>Ambient</strong> chosen, the board&apos;s settings list
          what it shows of this board and what it leaves out, each with why,
          and <strong>See the ambient view</strong> opens it. It draws its
          own panels in the board&apos;s theme, so a look given to one card
          shows only on a kiosk laid out as the board is.
        </P>
      </Part>
      <Part title="Home-page components">
        <ol className={STEPS_CLASS}>
          <li>
            Open the board, choose <strong>Customize</strong> from the menu,
            and press <strong>For everyone</strong> at its start, or press{" "}
            <strong>Arrange on the board</strong> on{" "}
            <strong>Admin → Boards &amp; widgets</strong>. Customize opens
            on the side you were on last; <strong>Just for me</strong>{" "}
            changes only what you see.
          </li>
          <li>
            Click a card to select it, then drag it to move it, or drag its
            edges to resize it.
          </li>
          <li>
            Press <strong>Add widget</strong> in the editor bar for another
            card, or <strong>Configure</strong> on a selected card for its
            settings.
          </li>
          <li>
            Press <strong>Done</strong>. What you change is saved as you go.
            If something can&apos;t be, <strong>Try again</strong> is
            beside where it says so, and you&apos;re asked before you leave
            without it, a card&apos;s settings included.
          </li>
        </ol>
        <P>
          The dashboard is a grid of widgets you arrange in place. Choose
          what appears — the greeting, clock, apps, bookmarks,
          the favorites row — then shape
          the layout directly on the page.
        </P>
        <ul className={LIST_CLASS}>
          <li>
            <strong>Select a card.</strong> The editor shows the page as
            you see it, every card on it, each outlined with its name. Click a
            card (or Tab to it and press <Kbd>Enter</Kbd>) and its
            controls appear in a small toolbar above it — on a phone, in
            the bar at the bottom. <Kbd>Esc</Kbd> deselects it.
          </li>
          <li>
            <strong>Reorder.</strong> Drag a card anywhere on it — on a
            touch screen, press and hold it first. The page shows where everything
            lands before you let go, scrolls when you reach the edge, and{" "}
            <Kbd>Esc</Kbd> cancels. The move arrows and the arrow keys on a
            selected card do the same one step at a time: <Kbd>←</Kbd>{" "}
            and <Kbd>→</Kbd> one place along, <Kbd>↑</Kbd> and{" "}
            <Kbd>↓</Kbd> to where the card above or below it is. Opened
            from the menu, the keyboard is on <strong>For everyone</strong>,
            and the next <Kbd>Tab</Kbd> offers{" "}
            <strong>Skip to the editor&apos;s tools</strong>, which goes
            straight to <strong>Add widget</strong> and the bar. On a wide
            screen, the first <Kbd>Tab</Kbd> on a selected card skips its
            controls.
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
            <strong>Choose who sees a card.</strong> Every widget&apos;s
            settings have <strong>Who sees it</strong>:{" "}
            <strong>Everyone</strong>, <strong>Members</strong> (anyone
            signed in) or <strong>Admins only</strong>, on every board
            it&apos;s on. It only takes people away: a card never shows
            anyone what their permissions, an app&apos;s own Who sees it or
            the board&apos;s wouldn&apos;t. Nobody else is sent what&apos;s
            on it, or told it&apos;s there, on the calendar and Reading
            pages too: a board of nothing but cards that aren&apos;t for
            someone isn&apos;t in their menu. The apps and bookmarks on a
            card go by their own Who sees it, so search still finds them.
            The <strong>Layout preview</strong> marks a card that&apos;s
            for fewer than can open the board.
          </li>
          <li>
            <strong>Give a card its own look.</strong> Under{" "}
            <strong>Look</strong> in a widget&apos;s settings, choose its{" "}
            <strong>Fill</strong> (solid, glass or none), its{" "}
            <strong>Border</strong>, its <strong>Accent</strong> (one of
            five colors) and the size of its <strong>Heading</strong>. The
            card on the page follows as you choose. With no fill and no
            border you get a floating clock, with only the backdrop behind
            it, and what&apos;s in the card stays readable. The look goes with the widget to
            every board it&apos;s on; hiding its heading is for the board
            you&apos;re on. <strong>As themed</strong> gives a part back to
            the theme. <strong>Undo</strong> and <strong>Revert</strong> are
            for the layout, and leave a widget&apos;s settings and look as
            you made them.
          </li>
          <li>
            <strong>Boards.</strong> The <strong>Board</strong> menu in the
            editor bar switches to another board&apos;s editor; renames,
            reorders or deletes this one, sets who can open it or pins a
            theme on it; and starts a new board, empty or from a template. Deleting a board keeps its
            widgets, unless you tick to delete the ones on no other board. On a board open to everyone,{" "}
            <strong>View as a visitor</strong> there, as in Boards &amp;
            widgets, shows it as someone who isn&apos;t signed in gets it,
            read-only, with <strong>Done</strong> to come back.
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
            corner for both; <Kbd>Esc</Kbd> while you drag puts it back.
            A card goes no narrower than it still reads at: a third of the
            board for a greeting, a sixth for a clock, the weather, the
            header card or an API card, and a quarter for the rest.
            Heights snap to 20px steps, to end level with a card beside it
            (a line shows it), and back to automatic when you drag near the
            content&apos;s own height. A height is a number, so if the card
            beside it changes its own later, set it level again. In the
            toolbar, <strong>¼</strong>, <strong>⅓</strong>,{" "}
            <strong>½</strong>, <strong>⅔</strong> and <strong>Full</strong>{" "}
            set the width in one press (on a wide screen), and the steppers
            beside them go a step at a time. So do <Kbd>Shift</Kbd>+arrow keys on a selected card, as
            if moving its right and bottom edges: <Kbd>Shift</Kbd>+
            <Kbd>→</Kbd> wider, <Kbd>Shift</Kbd>+<Kbd>↓</Kbd> taller. A{" "}
            <strong>Fill row</strong> button, there when a card has empty
            space to its right, widens it to take all of it.
          </li>
          <li>
            <strong>On a tablet held upright</strong> a board has two
            columns: cards up to half the board wide go side by side, and
            wider ones have the whole row, as does a card on its own
            between two of those. There&apos;s nothing to set there, and on
            a phone each card has the whole row.
          </li>
          <li>
            <strong>Several at once.</strong> Press more cards with{" "}
            <Kbd>Shift</Kbd> or <Kbd>Ctrl</Kbd> held (<Kbd>Cmd</Kbd> on a
            Mac), or <Kbd>Shift</Kbd>+<Kbd>Enter</Kbd> on each from the
            keyboard. On a touch screen, select one, then{" "}
            <strong>More → Select more</strong>, and press the others. Drag
            one and they all land together, side by side in the order they
            were in; a width like <strong>½</strong>, or an edge you drag, sets
            them all the same, <strong>+</strong> and <strong>−</strong>{" "}
            change each from its own size, and{" "}
            <strong>Hide</strong> hides them all. Their{" "}
            <strong>More</strong> copies them all, moves them to the top or
            the end, or puts them in a section. <strong>Undo</strong> takes
            it back in one go, and <Kbd>Esc</Kbd> deselects them.
          </li>
          <li>
            <strong>Duplicate a card.</strong> <strong>More → Duplicate</strong>{" "}
            puts a copy right after it, with the same settings and size: a
            second calendar or notes card to change. The copy is a widget of
            its own, so changing it leaves the first alone, and{" "}
            <strong>Undo</strong> right after takes it away. Two calendars
            on one board list a holiday or an announcement once between
            them. A copied API
            card doesn&apos;t send alerts until you turn them on.
          </li>
          <li>
            <strong>Explicit height.</strong> Making a card taller than its
            content gives it presence — the greeting and header card center
            in it, restoring the classic header — while a shorter height
            keeps the heading in place and scrolls the content inside the
            card or the app grid, fading it at the edge there&apos;s more
            past, with a small arrow on that edge. A wall screen says there how
            many more there are. A phone keeps the height of a card that
            scrolls, but for one of apps or bookmarks that needs less; the
            greeting, the header, the weather or an API card is as tall there
            as what&apos;s in it, so the editor offers it no height.
          </li>
          <li>
            <strong>The More menu</strong> in a card&apos;s toolbar has{" "}
            <strong>Move to top</strong> and <strong>Move to end</strong>, a
            long way at once on a big board. It adds{" "}
            <strong>space on any side</strong> (above, below, or beside a
            card sharing its row), sets <strong>cards per row</strong> for
            the app and bookmark grids, hides the card&apos;s heading, and
            puts it in a section (see <strong>Sections</strong>, below).
          </li>
          <li>
            <strong>Toolbar controls</strong> set the{" "}
            <strong>card gap</strong> between all cards, the{" "}
            <strong>top gap</strong> above the first row, and the{" "}
            <strong>UI scale</strong> that sizes the whole dashboard up or
            down. Scaled down, the page keeps its full width. These apply to
            every board. Where the bar is short of room, they&apos;re
            under its <strong>More</strong> with <strong>Revert</strong> and{" "}
            <strong>Reset</strong>, or on an upright tablet under{" "}
            <strong>Size and spacing</strong>.
          </li>
          <li>
            <strong>Undo any misstep.</strong> <strong>Undo</strong> (
            <Kbd>Ctrl</Kbd>+<Kbd>Z</Kbd>) takes back the last change — a
            whole drag counts as one, as do presses of the same key one after
            another — and says what it took back; <strong>Redo</strong> (
            <Kbd>Ctrl</Kbd>+<Kbd>Shift</Kbd>+<Kbd>Z</Kbd> or{" "}
            <Kbd>Ctrl</Kbd>+<Kbd>Y</Kbd>) puts it back,{" "}
            <strong>Revert</strong> restores the layout you started the
            session with, and <strong>Reset</strong> returns the whole
            arrangement to its out-of-the-box defaults (on a board other
            than the home board, it clears the board instead).
          </li>
        </ul>
        <P>
          The editor lays the board out as you see it, keeping cards in the
          order you place them. Others may see it differently: favorites are
          each person&apos;s own, with no row on a larger screen for someone
          who hasn&apos;t pinned any, and a card or an app that&apos;s only
          for members or admins isn&apos;t there for a visitor. The
          card&apos;s name tag says who the card is for, where that&apos;s
          fewer than can open the board (&ldquo;for admins&rdquo;), or how
          many of its apps aren&apos;t for them (&ldquo;2 not for
          visitors&rdquo;, or on a board for members &ldquo;2 not for
          members&rdquo;), and the top of its settings which they are.
          What&apos;s below then moves up to fill the gap, at times in another column, so
          check a board open to everyone with{" "}
          <strong>View as a visitor</strong>.
        </P>
        <P>
          Cards go along a row in your order, then down to the next. Each
          starts as high as what&apos;s above it allows, but level with the
          one beside it if they&apos;d be nearly so. If
          three in a row come out as steps, put a card as wide as the board
          above them, but not favorites, which not everyone has. Weather
          and the status row have their own switches alongside their setup.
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
          settings open in place, saved as you type, with a look of its own
          under <strong>Look</strong> and its width and section under{" "}
          <strong>Placement</strong>; drag the rows to reorder, into a
          section or out of it too. A
          section&apos;s title is over its rows, to type over, with a menu
          that moves it, has it start closed or takes it apart. A section
          goes with its last widget: <strong>Undo</strong> in the message, or{" "}
          <Kbd>Ctrl</Kbd>+<Kbd>Z</Kbd> while that&apos;s up, has it back. A
          widget&apos;s menu has <strong>Remove widget</strong>, which
          takes it away from every board with its content;{" "}
          <strong>Undo</strong> brings it all back.
        </P>
      </Part>
      <Part title="Sections">
        <ol className={STEPS_CLASS}>
          <li>
            Open the board, choose <strong>Customize</strong>, then{" "}
            <strong>For everyone</strong>.
          </li>
          <li>
            Select a card, or several (<Kbd>Shift</Kbd> and press the
            others).
          </li>
          <li>
            Press <strong>More</strong>, then <strong>New section</strong>.
          </li>
          <li>
            Type its title and press <strong>Done</strong>.
          </li>
        </ol>
        <P>
          A section is a title over some of a board&apos;s cards, such as
          Films or The lab. Press the title on the board to fold its cards
          away, and again to have them back. Each device remembers which you
          left open.
        </P>
        <ul className={LIST_CLASS}>
          <li>
            <strong>Moving it.</strong> Drag it by the bar its title is in, or
            use the arrows there, and its cards go with it. It&apos;s always
            as wide as the board, so a card beside it moves above or below.
          </li>
          <li>
            <strong>Cards in and out.</strong> Drag a card into the section
            or out of it. From the keyboard, or for several,
            choose where under <strong>Section</strong>, in the same menu.
            Arrow keys move a card within its section. A section goes when
            its last card leaves.
          </li>
          <li>
            <strong>Starts closed.</strong> Turn this on and only the title
            shows, with how many apps and cards it has and how many of the
            apps are down, until someone opens it. On a kiosk every section
            stays open, and an ambient view, which draws panels of its own,
            has none.
          </li>
          <li>
            <strong>Hide</strong> takes the whole section off the board, and{" "}
            <strong>Show section</strong> in the tray puts it back.{" "}
            <strong>Ungroup</strong> takes away the title and leaves the
            cards.
          </li>
          <li>
            <strong>On a phone.</strong> A section stays together, wherever a
            phone&apos;s own layout has it. Its title, Starts closed and
            Ungroup are set under <strong>Wide screen</strong>.
          </li>
          <li>
            <strong>Who sees it.</strong> Anyone who can see at least one of
            its cards sees its title.
          </li>
        </ul>
      </Part>
      <Part title="A phone's own layout">
        <ol className={STEPS_CLASS}>
          <li>
            Open the board, choose <strong>Customize</strong>, then{" "}
            <strong>For everyone</strong>, and press <strong>Phone</strong>{" "}
            under it. On a phone it&apos;s pressed already.
          </li>
          <li>
            Drag the cards into the order you want on phones.
          </li>
          <li>
            Select a card and press <strong>Hide on phones</strong>, or drag
            it to <strong>Not on phones and upright tablets</strong>, to
            leave it out there.
          </li>
          <li>
            Press <strong>Done</strong>.
          </li>
        </ol>
        <P>
          A phone shows a board in one column, in the wide screen&apos;s
          order until you change it here. <strong>Phone</strong> shows the
          board at a phone&apos;s width, on a computer too.
        </P>
        <ul className={LIST_CLASS}>
          <li>
            <strong>What follows it.</strong> Every screen under 1024
            pixels wide: a phone in one column, and in two a tablet held
            upright (all but the largest) or a browser window as narrow. A
            kiosk doesn&apos;t: it shows the whole board in the wide
            screen&apos;s order, however narrow it is.
          </li>
          <li>
            <strong>What stays shared.</strong> A card&apos;s height, the
            space around it, its heading and its section are the same everywhere. A card
            you hide under <strong>Wide screen</strong> is on neither, and a
            new card goes on both.
          </li>
          <li>
            <strong>Going back.</strong> Once phones have their own order,
            moving a card under <strong>Wide screen</strong> doesn&apos;t
            move it there. <strong>Reset phone layout</strong> makes phones
            follow the wide screen again.
          </li>
        </ul>
      </Part>
      {WIDGET_DEFS.flatMap(({ id }) => {
        const help = WIDGET_HELP[id];
        return help
          ? [
              <Part key={id} title={help.title}>
                {help.body}
              </Part>,
            ]
          : [];
      })}
    </>
  );
}

export function SearchEngine() {
  return (
    <>
      <Part title="Search engine and custom bangs">
        <P>
          Search is part of the site bar on every page, not a widget a board
          places. On <strong>Admin → General</strong>, the{" "}
          <strong>Search</strong> card chooses the web-search engine used
          when a query matches nothing: DuckDuckGo, Google, Bing, Brave, or
          a custom <Code>%s</Code> URL template. Its switch hides the field;
          the bar and its menu stay. On <strong>Admin → Site look</strong>,
          the <strong>Site bar</strong> card puts the field in the middle of
          the bar, at its left end or on the right next to the menu, or turns
          it off, and sets how the bar sits on the page: faded into the top
          edge or as a blurred toolbar.
        </P>
        <P>
          Add your own <strong>bangs</strong> too: map a <Code>!key</Code> to
          any <Code>%s</Code> template. Custom bangs override the built-ins,
          which override the automatic per-app bangs.
        </P>
      </Part>
    </>
  );
}

export function CalendarFeeds() {
  return (
    <>
      <Part title="A calendar feed">
        <P>
          Point the calendar at a published <Code>.ics</Code> feed or a
          CalDAV URL (a <Code>webcal://</Code> address works too), with
          optional Basic-auth credentials for a private feed. The{" "}
          <strong>Test feed</strong> button reports whether it&apos;s
          reachable and how many upcoming events it sees.
        </P>
        <P>
          Beside its own events the card shows the{" "}
          <A href="#the-calendar-page">calendar page&apos;s</A> public
          holidays, announcements and maintenance, and, where you switch
          them on in its settings, countdowns, Sonarr&apos;s episodes for
          the week and Radarr&apos;s films, each to the people that page
          shows it to and up to a month ahead. They need no calendar: a
          card with no address yet is there while it has any of them to
          show, unless a calendar with one, on the same board, is set to
          show the same. With several calendars on a board, each of them is listed once, on the first card with room
          for it. A kiosk&apos;s ambient view has them on its week too,
          saying what each episode, film and announcement is.
        </P>
        <P>
          A card about half the board&apos;s width is a list of what&apos;s
          next, episodes and films at most half of it while there&apos;s
          enough else, and an announcement for the coming week always on
          it. From about two thirds it&apos;s the next seven days,
          in two rows or, on a wide screen, side by side: four things to a
          day, or more where a card you made taller has room, episodes and
          films the first left out, then the next three things after them.
          Pressing one opens its day on the calendar page, and each
          calendar has the same colour in both.{" "}
          <em>Hide when no upcoming events</em> leaves the card out while
          the calendar has none and there&apos;s nothing beside them this
          week. If the calendar can&apos;t be read, admins still see the
          card, saying so.
        </P>
        <P>
          Add a calendar widget per feed, for each person or each kind of
          event, and give each a <strong>Name</strong>{" "}
          (&ldquo;Family&rdquo;, &ldquo;Bins&rdquo;): it heads the card, and
          the calendar page calls it that. Left blank, the card says
          Upcoming and the page goes by what the feed calls itself.
        </P>
      </Part>
      <Part title="The calendar page">
        <P>
          The <A href="/calendar">calendar page</A> is in the menu, for
          everyone unless you change that under{" "}
          <A href="/admin/people?view=permissions">Permissions</A>. It
          shows every calendar that is on a board, to the people who can
          open that board and see the card: one placed only on a private
          board, or kept to members by its <strong>Who sees it</strong>,
          stays off the page for everyone else. The same goes for a Countdown
          card&apos;s dates. Announcements and maintenance windows are on
          their dates for everyone, as on the status page.
        </P>
        <P>
          With no calendar yet, the page offers you (and only an admin) a
          field to paste one&apos;s iCal address into. A calendar is a
          Calendar card on a board, and everyone who can open that board
          sees its events and their notes, so before you add it the page
          names the board it will go on and who can open it: the first board
          with an empty Calendar card, else the first board. With more than
          one board, you can choose another there. It checks the address
          answers with a calendar, then puts it on that board&apos;s empty
          Calendar card, or adds one at the board&apos;s end. A card with a
          username or password of its own, or the one a new install starts
          with, isn&apos;t used for it: a calendar pasted here is read with
          no sign-in. It asks you to confirm
          it&apos;s you, as changing a calendar&apos;s address always does.
        </P>
        <P>
          <strong>Public holidays</strong> are on{" "}
          <strong>Admin → General → Calendar page</strong>: choose Australia,
          Canada, Ireland, New Zealand, South Africa, the United Kingdom or
          the United States. They&apos;re a country&apos;s national days off,
          worked out on your server from rules, with no request to anyone.
          The sun&apos;s times and the moon are worked out the same way, for
          the site&apos;s weather location, and told by that place&apos;s own
          clock: its time zone as the forecast names it, or the site&apos;s
          when there&apos;s no forecast. The forecast is the one the weather
          page already reads.
        </P>
        <P>
          <strong>Upcoming episodes and films</strong> from Sonarr and
          Radarr go by the{" "}
          <A href="/help/integrations#the-media-page">Media page&apos;s</A>{" "}
          setting, on the same page of the admin: nobody sees them until
          it&apos;s on, then members or everyone as you chose, from the
          Sonarrs and Radarrs you picked there. On the calendar each is its
          title and its time, with an episode&apos;s number and name, or how
          a film comes out (&ldquo;Digital release&rdquo;); pressed, its
          details say no more than that. There&apos;s no poster, and nothing
          that names a server.
        </P>
      </Part>
    </>
  );
}

export function Themes() {
  return (
    <>
      <Part title="The site's themes">
        <P>
          The <strong>Themes</strong> page is the gallery visitors choose
          from in their theme builder, in the order shown: a tile for each
          theme, with its dark and light looks side by side. A tag says where
          the site wears one: as its default, in light mode, by day or by
          night.
        </P>
        <P>
          Press a tile and its editor opens under that row, with a preview
          that follows every change. Changes save as you make them.
        </P>
        <ul className={LIST_CLASS}>
          <li>
            <strong>Look</strong>: its name, its design, a scene picked from
            pictures, and the colors of the Dark or the Light look picked in
            its header, with an accent of one color or two. A{" "}
            <em>Palette</em> colors both looks at once; the colors the theme
            had stay the first of them in this browser, to go back to.
          </li>
          <li>
            <strong>Fonts</strong>, <strong>Fine-tune</strong> (the
            design&apos;s sliders, the density and a wallpaper) and{" "}
            <strong>Icons</strong> (how it draws them, in both looks).
          </li>
          <li>
            <strong>Gallery</strong>: whether visitors are offered it, and
            whether it&apos;s the site&apos;s default.
          </li>
        </ul>
        <P>
          <strong>New theme</strong> starts a blank one (Mono&apos;s grays,
          Soft cards and no scene), added once it has a name. Or duplicate a
          theme as a starting point, and reset a built-in to its original.
          Drag a tile by its handle, or use its menu, to reorder. From your
          own theme builder, a saved theme can be added to the gallery from
          its card.
        </P>
        <P>
          The site follows edits to the theme it wears, as its default or as
          its light mode look. Someone who had put that theme on themselves
          keeps it as it was until they press it again, unless visitors can
          choose a theme and nothing more.
        </P>
      </Part>
      <Part title="The default look, and what visitors can change">
        <P>
          Both are on Admin → Site look&apos;s <em>Theme</em> card.{" "}
          <em>Visitors can change</em> decides how much they get: the whole
          builder, the gallery and the light or dark mode only, or nothing at
          all, for kiosks and shared screens. Signed-in admins are never
          limited.
        </P>
        <P>
          The rest of the card is what a visitor sees before choosing: the{" "}
          <em>Default theme</em>, a <em>Light mode look</em> of its own or
          the same as the default, the <em>Default mode</em> (system, light
          or dark) and the <em>Density</em>. The <em>App status</em> card is{" "}
          <A href="/help/checks#how-status-shows">how the site shows that an
          app is up or down</A>.
        </P>
      </Part>
      <Part title="The site's fonts and icons">
        <P>
          Site look&apos;s <em>Fonts</em> card sets the <em>Default font</em>{" "}
          and a <em>Heading font</em> for titles and section headings. Press
          one to see every font in its own face, by kind, and search them. It
          also has a <em>Number font</em> for the clock, stats and counts,
          the <em>Text size</em> (the text alone, where the board
          editor&apos;s UI scale sizes everything), and the headings&apos;
          weight, letter spacing and the case of section labels. Light mode
          has the same until <em>In light mode</em> is set to{" "}
          <em>Its own</em>.
        </P>
        <P>
          Its <em>Icons</em> card sets how icons are drawn, one set for dark
          and light: their color (their own, two tones of the text&apos;s, or
          of the accent), a shape behind every one or nothing, and their
          size. It goes for apps, bookmarks and integrations on the boards,
          in search, on the Status page and heading an integration&apos;s own
          page; the admin&apos;s lists show them as they come.
        </P>
        <P>
          A theme can carry all of this too, in its editor. One without a
          font, or without a heading font, is worn in the site&apos;s. Its
          number font, text size and headings go together, as do its density
          and its icons: as <em>The site&apos;s own</em> the theme is worn in
          the site&apos;s, and as <em>Its own</em> in what you set there. A
          theme&apos;s light look follows its dark one until it&apos;s given
          fonts of its own. What the default theme brought is that
          theme&apos;s, until you change it on Site look, and leaves with it
          when another becomes the default.
        </P>
      </Part>
      <Part title="Day and night, and wallpapers">
        <P>
          Site look&apos;s <em>Day and night</em> card switches the site
          between two gallery themes by time of day: at sunrise and sunset,
          worked out for the weather location with no network, or at fixed
          times in the site&apos;s time zone, each with its own appearance
          mode if you like. An open page switches on time without a reload.
          Visitors&apos; own choices still win, and they can turn the
          schedule off.
        </P>
        <P>
          Under its <em>Wallpaper</em> card, <em>Uploaded wallpapers</em>{" "}
          lists every wallpaper uploaded to the site, says which theme uses
          it, and deletes the ones you no longer need. The bundled patterns
          ship with the app, so they aren&apos;t listed there.
        </P>
      </Part>
      <Part title="Themes to look at, and when one changes">
        <P>
          For what a theme can do with its cards and icons, look at{" "}
          <em>Halftone</em> (printed posters, icons in two tones of gray),{" "}
          <em>Bloom</em> (cards cut like petals, a round behind each icon)
          and <em>Observatory</em> (marks at each card&apos;s corners, icons
          in the accent). An update can give a built-in theme another look, as
          it did these three in 3.9. A site that has one as its default or
          its light mode look keeps it as it was: Site look says so under
          that theme, with a button for the new look, which leaves the rest
          of what you set there, icons of the site&apos;s own too, and another
          to go back. Chosen anew, the theme has its new look. Someone who had put one on keeps it too,
          until they press it again under Look. A board or a schedule set to it
          changes with the update, as does the look of visitors who can
          choose a theme and nothing more.
        </P>
        <P>
          Three of the built-in themes are made for an office, and are
          plainer than the rest: <em>Ledger</em> is squared paper in gray
          and teal, <em>Letterhead</em> navy with serif headings,
          and <em>Envelope</em> a warm brown paper. Each is light first,
          with a dark side: solid cards, easy-to-read type and a background
          that never moves, set compact to fit more on the screen. Make
          one the <em>Default theme</em> on Site look, or pin one on a
          board of its own, such as one started from the Office template.
        </P>
      </Part>
      <Part title="Your own fonts">
        <P>
          Beside the fonts that come with CtrlCenter, you can use one of
          your own. On Site look, under <em>Uploaded fonts</em>, press{" "}
          <strong>Upload a font</strong>, choose a <Code>.woff2</Code> file
          of up to 2 MB, and give it the name it goes by here. There can be
          20 of them. It&apos;s
          then ahead of the others wherever a font is chosen, for the text,
          the headings and the numbers: in Site look&apos;s <em>Fonts</em>{" "}
          card, in a theme&apos;s editor, and in the theme builder of
          anyone who may make their own theme.
        </P>
        <P>
          <strong>Upload only a font you&apos;re allowed to use on a
          website</strong>, such as one under the SIL Open Font License.
          The browser of everyone who opens a page set in it downloads the
          file from your CtrlCenter, signed in or not, and it goes into
          your backups.
        </P>
        <P>
          A variable font has every weight in one file, from light to bold,
          and suits the text best. One with a single weight works too: for
          the text, the browser thickens it where words are bold, and for
          the headings or the numbers it&apos;s shown as it&apos;s drawn.
          Letters a font doesn&apos;t have are shown in the standard one. A font that comes as <Code>.ttf</Code>,{" "}
          <Code>.otf</Code> or <Code>.woff</Code> has to be converted to
          WOFF2 first; many have a WOFF2 beside it where you got them.
        </P>
        <P>
          The list says what uses each font: the site&apos;s look, the
          themes in the gallery, and how many accounts. Delete one
          that&apos;s in use and its text
          goes back to the standard font, and headings and numbers to the
          text&apos;s, until you choose another. A theme you share or
          export carries the font&apos;s name and not the font: where
          it&apos;s brought in, that&apos;s said, and the standard one shows
          until the font is uploaded there too, and chosen again.
        </P>
      </Part>
    </>
  );
}
