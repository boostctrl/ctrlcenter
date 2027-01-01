// The admin guide: people and the system. Moved from the one long
// help page (#277) into its topics; each Part is a section with its own
// heading and anchor (app/help/ui.tsx).
import { A, Code, LIST_CLASS, P, Part, STEPS_CLASS } from "../ui";
import { DOCS, DOCS_PLACES } from "@/lib/docs-site";

export function Accounts() {
  return (
    <>
      <Part title="Signing in">
        <ol className={STEPS_CLASS}>
          <li>
            Choose <strong>Sign in</strong>, in the site bar&apos;s menu or
            on the <strong>Settings</strong> page, to open the form (at{" "}
            <strong>/login</strong>).
          </li>
          <li>
            Enter the username <strong>admin</strong> and the password, or
            an account&apos;s own name and password.
          </li>
          <li>
            Set your own password under{" "}
            <A href="/account?section=sign-in">My account → Sign-in</A>.
          </li>
        </ol>
        <P>
          The <Code>ADMIN_PASSWORD</Code> from your <Code>.env</Code> file
          signs in the founding admin, and is only a starting point. Your
          own password is stored with the app, so it can be changed without
          a restart, and from then on <Code>ADMIN_PASSWORD</Code> no longer
          signs you in. Changing a password signs out that account&apos;s
          other sessions.
        </P>
      </Part>
      <Part title="Accounts and groups">
        <ol className={STEPS_CLASS}>
          <li>
            On <strong>Admin → Accounts &amp; groups</strong>, press{" "}
            <strong>New account</strong>.
          </li>
          <li>
            Under <strong>Profile</strong>, give it a{" "}
            <strong>Sign-in name</strong>, a <strong>Role</strong> and its
            groups; under <strong>Access</strong>, choose{" "}
            <strong>Send an invite link</strong> or{" "}
            <strong>Set a first password</strong>.
          </li>
          <li>
            Press <strong>Add account</strong>, and pass on the invite link
            it shows you (or the password you set).
          </li>
          <li>
            To see what a member gets, open their account and press{" "}
            <strong>View as</strong> under <strong>What they see</strong>.
          </li>
        </ol>
        <P>
          <strong>Admin → Accounts &amp; groups</strong> adds more accounts: an{" "}
          <em>admin</em> runs this portal, a <em>member</em> signs in to see the boards, apps
          and bookmarks shared with them. <strong>New account</strong>{" "}
          makes an <strong>invite link</strong> by default: you pass it on,
          and the person chooses their own password from it. It works once,
          for 72 hours, and is shown once. (You can set a first password to
          hand over instead.)
        </P>
        <P>
          A new account&apos;s first sign-in leads it
          through a few quick steps: its own password, when you set the
          first one; a look; the apps it uses; and a passkey, where one can
          work. One you gave no display name is asked for one at the end,
          for its greeting. A second factor you require comes before them.
        </P>
        <P>
          Press an
          account and it opens in place:{" "}
          <strong>Profile</strong> for its name, role and groups;{" "}
          <strong>What they see</strong> for the boards it can open, the
          apps and bookmarks it gets under each heading and its
          permissions, naming what it doesn&apos;t get and who each is for
          instead;{" "}
          <strong>Sign-in</strong> to send a reset link, require two-factor,
          turn off a lost authenticator or remove a lost passkey; and{" "}
          <strong>Sessions &amp; tokens</strong> to sign it out or revoke a
          token. Every account, admins included, keeps its own display name,
          password, second factor, passkeys, sessions and tokens under{" "}
          <strong>My account</strong> (in the menus).
        </P>
        <P>
          Choose another role or group and <strong>What they see</strong>{" "}
          shows what it would give them. It&apos;s theirs once you press{" "}
          <strong>Save role and groups</strong>; close the account without,
          and nothing has changed.
        </P>
        <P>
          From an account&apos;s menu, or the foot of its editor,{" "}
          <strong>Disable</strong> signs it out everywhere and keeps it from
          signing in until you <strong>Enable</strong> it again; what it
          sees is kept. <strong>Remove account</strong> deletes it, with its
          sessions and API tokens, after asking, and asks you to confirm
          it&apos;s you if you haven&apos;t lately. Boards, apps and
          bookmarks shared with it stay as they are. Neither is offered for
          your own account, and the founding admin can&apos;t be removed.
        </P>
        <P>
          <strong>View as</strong>, under a member&apos;s{" "}
          <strong>What they see</strong> or in its row&apos;s menu, opens
          their home board as they see it, with a bar across the top naming
          them, their other boards and pages, and <strong>Done</strong> to
          come back. Their status, weather, calendar, media and reading pages, and the links
          to them on a board, stay in View as too. On a phone their bottom
          bar is there, with Home, Menu, Search and Status, and its search
          finds what theirs would: their apps, bookmarks, boards and pages.
          On a larger screen, <strong>Search</strong> in the bar, or Ctrl K,
          opens the same search.
          It is read-only and only for you: nothing there can be changed,
          and it leaves out what is theirs alone: the start board, My board,
          their favorites (the card says so in its place) and the apps and
          cards they hid. The look, and the time and the
          weather&apos;s place, are your own browser&apos;s. To see a board
          as someone who isn&apos;t signed in, use{" "}
          <strong>View as a visitor</strong> in the layout editor&apos;s{" "}
          <strong>Board</strong> menu, or under <strong>Permissions</strong>.
        </P>
        <P>
          Under <strong>Groups</strong> on the same page you keep the list of
          groups an account can join and a board or item can be shared
          with. Renaming a group, or merging it into another, changes it on
          every account and everything shared with it; removing one makes
          what was shared with that group alone visible to admins only. What
          a group is given under <strong>Permissions</strong> follows its
          new name, but isn&apos;t passed on to a group it&apos;s merged
          into: tick it there if they should all have it.
        </P>
      </Part>
      <Part title="Permissions: what people see">
        <P>
          Who gets a board, an app, a bookmark or a tile is set on each one.
          What they see on it, and which pages they can open, is under{" "}
          <A href="/admin/people?view=permissions">Admin → Accounts &amp; groups → Permissions</A>:
        </P>
        <ol className={STEPS_CLASS}>
          <li>
            Tick what <strong>Everyone</strong> sees, visitors who
            aren&apos;t signed in and wall screens included, and what{" "}
            <strong>Members</strong> do, anyone signed in. Members have
            whatever everyone has.
          </li>
          <li>
            To give only some people something, untick it for members and
            give it to their group underneath. Someone in several groups
            sees what any of them gives.
          </li>
          <li>
            See what that does before anyone gets it: beside{" "}
            <strong>Save</strong>, pick a visitor or a member at{" "}
            <strong>See the site as</strong> and press{" "}
            <strong>View</strong>. The bar across the top says
            it&apos;s with permissions not saved yet, and{" "}
            <strong>Done</strong>, or Back in the browser, takes you back to
            your changes. Only you see them, in the browser you made them
            in, and they&apos;re kept for half an hour.
          </li>
          <li>
            Press <strong>Save</strong>. <strong>Use the defaults</strong>{" "}
            gives everyone and members what they have on a new install, once
            you save it.
          </li>
        </ol>
        <P>
          <strong>Counts and states</strong> are what an integration&apos;s
          tile says, a card of Home Assistant&apos;s sensors, and the figures
          on an app&apos;s card; without them, none of these is shown.{" "}
          <strong>What&apos;s playing</strong> adds the titles on a Plex,
          Jellyfin, Emby, Tautulli, Audiobookshelf or Navidrome tile, and{" "}
          <strong>Health</strong> how many
          problems a service such as Sonarr reports, with its tile in amber
          for something worth a look, so neither does anything without
          Counts and states. Something broken turns a tile red for anyone
          who has its counts, and a few services, such as Proxmox, have
          what&apos;s wrong among them.
        </P>
        <P>
          The <strong>Calendar</strong>, <strong>Reading</strong> and{" "}
          <strong>Media</strong> pages are each a permission too: without
          one, a page isn&apos;t in the menu, and its address asks a visitor
          to sign in if that could open it. Calendar and Feed cards stay on
          the boards they&apos;re on, for whoever gets those boards. Media
          brings its cards on boards, and the releases on the calendar.
        </P>
        <P>
          Admins see everything, and that can&apos;t be changed. A
          server&apos;s name or address, an error message, a setting and an
          action are for admins alone: they aren&apos;t permissions, so no
          set can give them to anyone else.
        </P>
      </Part>
      <Part title="Signing in with a provider">
        <ol className={STEPS_CLASS}>
          <li>
            In your provider, register CtrlCenter as a client with the
            redirect address the <strong>Sign in with a provider</strong>{" "}
            card shows, on <strong>Admin → Sign-in methods</strong>.
          </li>
          <li>
            On that card, turn on{" "}
            <strong>Offer sign-in through the provider</strong>, fill in the{" "}
            <strong>Issuer</strong> (for Nextcloud, its own address), the{" "}
            <strong>Client ID</strong> and the <strong>Client secret</strong>,
            press <strong>Save</strong>, then{" "}
            <strong>Check the provider</strong>.
          </li>
          <li>
            Each person then connects their account once, from its account
            page (<A href="/account?section=sign-in">My account → Sign-in</A>).
          </li>
        </ol>
        <P>
          <strong>Sign in with a provider</strong>, in{" "}
          <strong>Admin → Sign-in methods</strong>, puts a &ldquo;Sign in
          with &hellip;&rdquo; button on the sign-in page through an OpenID
          Connect provider — Nextcloud&apos;s
          OIDC Identity Provider app, Authentik, Authelia, Pocket ID.
          The button signs
          in to the account connected to that provider account, never to
          one that merely shares its username. A provider account connected
          to nothing is refused, unless you let it make a member account for
          a new name that isn&apos;t taken here. The provider&apos;s
          groups that are on the groups list count for that sign-in.
        </P>
        <P>
          An
          account with its own second factor still enters its code, unless
          the provider says it used one or you tell CtrlCenter the provider
          requires one. &ldquo;Confirm it&apos;s you&rdquo; can go through
          the provider too, with the same exception. It asks the provider to sign in again each
          time, unless you let a sign-in the provider still remembers
          confirm you instead.
        </P>
      </Part>
      <Part title="Signing in through the reverse proxy">
        <ol className={STEPS_CLASS}>
          <li>
            Have the proxy set or remove the user and groups headers
            (<Code>Remote-User</Code> and <Code>Remote-Groups</Code> unless
            changed under <strong>User header</strong> and{" "}
            <strong>Groups header</strong>) on every request it passes on,
            paths it lets through without signing in included.
          </li>
          <li>
            On <strong>Admin → Sign-in methods</strong>, under{" "}
            <strong>Sign in through the reverse proxy</strong>, turn on{" "}
            <strong>Sign in from the proxy&apos;s headers</strong> and add
            the proxy&apos;s own address under{" "}
            <strong>Proxy addresses</strong>.
          </li>
          <li>
            Set its <strong>Sign-out address</strong>, if it has one, and
            press <strong>Save</strong>.
          </li>
        </ol>
        <P>
          <strong>Sign in through the reverse proxy</strong>, on the same
          page, is for a proxy that signs people in itself — Authelia, Authentik,
          oauth2-proxy — and passes who they are in headers. A page load
          then signs in to the account of that name. The headers are
          believed only on a connection from the proxy&apos;s own address,
          which you add there (the card shows the address the page came
          from), so nobody reaching CtrlCenter another way can send them;
          this needs the Docker image. Through the proxy itself, a header
          it passed on untouched could come from anyone. Signing out goes
          to the proxy&apos;s sign-out address when you set one; otherwise
          the headers don&apos;t sign anyone back in until they choose{" "}
          <strong>Continue as &hellip;</strong> on the sign-in page.
        </P>
      </Part>
    </>
  );
}

export function Security() {
  return (
    <>
      <Part title="The Security page">
        <P>
          Admin → Security is about the site rather than about you. It
          opens with a <strong>checklist</strong> of
          what the app can see of your deployment — the second factor,
          where the password comes from, whether sign-ins arrive over
          HTTPS and through the proxy you configured, whether sign-ins
          come with an address, the session secret,
          the stored credentials, dashboard actions, the idle timeout, a
          sign-in provider, TrueNAS or Unraid reached over plain http, whether
          an admin could still sign in with the provider or the proxy down,
          and what signed-out visitors can see (the apps, bookmarks, boards,
          calendars and Media page that are for everyone), with how to keep them for
          members, and whether search engines may list a site that&apos;s
          reached from outside your network —
          each green, amber or red with the fix. Before putting the portal
          on a public port, clear the red rows and have it served over HTTPS:
          that row is amber while everyone signs in from your own network. The
          red ones are also logged when the server starts.
        </P>
        <P>
          An old copy of the config beside it that still holds credentials
          in plain text gets a row, and several share one with a line each:{" "}
          <Code>config.yaml.bak</Code>,
          kept from before the last import, an upgrade that rewrote it, or a
          save that left out what CtrlCenter couldn&apos;t read in it;{" "}
          <Code>config.v2.bak.yaml</Code>, kept from the upgrade to 3.0; or
          one of the dated copies in <Code>config-copies</Code>.
          Encrypting the stored credentials covers <Code>config.yaml</Code>{" "}
          alone, and a copy of the config folder carries the others. The row
          says when the copy was kept and before what, and whether it holds a
          two-factor secret, which wants turning off and on again if anyone
          may have had a copy; its name leads to how to go back to it.{" "}
          <strong>Delete</strong> beside a copy deletes that file, after
          asking, and confirming it&apos;s you if you haven&apos;t lately; a
          copy that can&apos;t be read is listed too. Nothing else deletes
          one, though an import replaces <Code>config.yaml.bak</Code>. Keep
          it if you may go back to the version it came from.
        </P>
      </Part>
      <Part title="Recent activity">
        <P>
          <strong>Recent activity</strong>, in Admin → Security, lists
          sign-ins and failed attempts, sign-outs, sessions ended, password
          and two-factor changes, confirmations, exports with secrets, a
          new address or credentials for an integration, naming which, a
          change to an alert channel, a backup imported, going back to an
          earlier version of the configuration, and dashboard actions
          (one its service didn&apos;t answer in time is marked{" "}
          <em>not confirmed</em>); accounts and groups added, changed or removed, a password reset, a sign-in provider
          changed, connected or disconnected, passkeys added or removed,
          one-time sign-in links made and used, API tokens made, revoked or
          used from a new address, a session used from a new address, a
          stored secret revealed, the encryption key replaced and an old
          config copy deleted. Each says where it came from.
        </P>
        <P>
          Alert channels
          with <em>Security</em> on are told about a sign-in from a new
          address, a lockout, the second factor or password changing, a
          passkey added, an export with secrets, a backup imported, an
          earlier version put back, actions turned on, and a change to where or when these are sent.
        </P>
        <P>
          A sign-in whose address
          CtrlCenter can&apos;t tell (run outside the Docker image with{" "}
          <Code>TRUSTED_PROXY_HOPS</Code> at 0, say) is never called new;
          the checklist says instead that it can&apos;t warn of one, and how
          to fix that. One with no address among others that had one, as
          one that came past the proxy would, stays on the checklist for 30
          days, with its date: Recent activity says whose it was.
        </P>
      </Part>
      <Part title="Stored credentials">
        <P>
          <strong>Stored credentials</strong> — the passwords, keys and
          tokens kept for integrations, alert channels, inbound webhooks,
          API widgets and calendars, each push check&apos;s token, each
          calendar&apos;s address, and each account&apos;s two-factor
          secret — are
          encrypted in <Code>config.yaml</Code>, so a copy of the file on its
          own gives none of them away. The key is <Code>CONFIG_KEY</Code> when
          you set one, otherwise a random key kept in{" "}
          <Code>config.key</Code> beside the config: back the two up
          together. Without the key, codes from an authenticator app stop
          working, and you sign in with a recovery code.{" "}
          <strong>Encrypt now</strong> encrypts any still in
          plaintext (a value typed into the file by hand works, and is
          encrypted at the next save), and <strong>Replace key</strong> saves
          every credential again under a new key. A <Code>{"${NAME}"}</Code>{" "}
          reference stays as it is. An older version of CtrlCenter can&apos;t
          read the encrypted values: before going back to one, export a
          backup with secrets and turn two-factor off.
        </P>
      </Part>
      <Part title="Deployment">
        <P>
          CtrlCenter is meant to run <strong>behind a reverse proxy</strong>{" "}
          (for TLS and a stable address). Login attempts are rate-limited per
          client IP — the one your proxy reports in{" "}
          <Code>X-Forwarded-For</Code>, or the connection&apos;s own address
          when there&apos;s no proxy.
        </P>
        <P>
          Set <Code>TRUSTED_PROXY_HOPS</Code> to how many proxies sit in
          front of the app (default <Code>1</Code>). If you expose CtrlCenter{" "}
          <strong>directly, with no proxy</strong>, set it to <Code>0</Code>{" "}
          so each visitor is limited by their actual connection. Otherwise a
          visitor can spoof <Code>X-Forwarded-For</Code> to forge a fresh IP
          on each request and slip past the per-IP login throttle.
        </P>
        <P>
          <strong>Behind Cloudflare</strong>, the proxy in front is one of
          Cloudflare&apos;s servers, and which one changes from request to
          request. Set <Code>TRUSTED_PROXIES=cloudflare</Code> as well, so
          the app steps past them to the visitor&apos;s own address: the
          sign-in alerts and the login throttle then follow the visitor, not
          Cloudflare. <Code>TRUSTED_PROXY_HOPS</Code> still counts only your
          own proxy, which also covers reaching CtrlCenter on your network
          without Cloudflare. <Code>TRUSTED_PROXIES</Code> takes addresses and
          ranges too (<Code>10.0.0.0/8</Code>), for any other proxy that sits
          in front on some paths and not others. Until it names Cloudflare,
          the Security checklist points it out, and the alerts count
          Cloudflare&apos;s servers as one place.
        </P>
        <P>
          <A href={DOCS_PLACES.reverseProxy} external>
            Behind a reverse proxy
          </A>
          , in the documentation, sets up Nginx Proxy Manager, Caddy, Traefik,
          nginx or Cloudflare step by step. Installing, every environment
          variable and the whole of <Code>config.yaml</Code> are{" "}
          <A href={DOCS} external>
            there
          </A>{" "}
          too.
        </P>
      </Part>
    </>
  );
}

export function Backup() {
  return (
    <>
      <Part title="Export and import">
        <P>
          In <strong>Admin → Backup</strong>, <em>Export</em> downloads your
          whole configuration as a single JSON file, and <em>Import</em>{" "}
          restores it. The admin password is never
          included in the export, and importing a file can&apos;t change or
          clear it. A password changes only on its account&apos;s own page,
          or from a link an admin sends (see{" "}
          <A href="/help/accounts">Accounts and sign-in</A>). Before you
          confirm, it lists the accounts the file would bring back, changes to
          how people sign in and what may read the site or post to it, what
          more people would see or fewer, what&apos;s new in it and for whom,
          and the services it turns actions on for.
          Each import is in <strong>Recent activity</strong>, in Admin → Security,
          with the same.
        </P>
        <P>
          <strong>Treat a backup file as a secret.</strong> A default export
          leaves your credentials out: integration passwords and keys,
          calendar addresses and their credentials, feed addresses, email
          credentials and webhook tokens are blanked, and restoring that file
          onto this instance keeps the ones stored here, but for a service
          the file has at another address: enter its password again. A calendar or feed
          card that&apos;s gone from it comes back without its addresses. Tick <em>Include secrets</em>{" "}
          for a complete copy, each account&apos;s password hash and
          two-factor secret included, which may ask you to confirm it&apos;s
          you first. Its name ends in <em>with-secrets</em>, and importing
          either says which kind it is. Either
          way, an API widget&apos;s address and request body are included as
          written, so keep a token there in a header or a{" "}
          <Code>{"${NAME}"}</Code> reference.
        </P>
        <P>
          Icons, wallpapers and fonts you uploaded are bundled into the
          export and restored on import, so a backup moved to a new instance
          keeps them, beside any that instance has of its own. They make
          the file larger, and a reverse proxy in front of CtrlCenter may
          refuse a large one until its own limit is raised. Restoring one
          takes about five times its size in memory for a moment. Backups made
          before bundling still import fine. Incident
          notes ride along too, with the outages they describe, and each
          account&apos;s own look, favorites and settings, and the apps it
          follows and its quiet hours for its notifications, which an
          import puts back for the accounts the instance has. Its email
          address for them rides only in a backup with secrets, and the
          list of what it was told doesn&apos;t ride at all. So do the services
          you ignored under <strong>Found on your servers</strong>: a
          backup that has them replaces the list, so a restore doesn&apos;t
          bring them all back.
        </P>
      </Part>
      <Part title="Earlier versions">
        <P>
          CtrlCenter keeps the last ten versions of your configuration by
          itself, listed in <strong>Admin → Backup</strong> under{" "}
          <strong>Earlier versions</strong>: how it was before a change in
          the admin, one every five minutes at most while you make changes,
          and before an import, an upgrade, going back to one, or an older
          CtrlCenter starting. Of more than ten, the newest three stay, the
          newest from before each of those four, and how each day began in
          your site&apos;s time zone, as far as ten go.
        </P>
        <P>
          <em>See what changes</em> beside one says what going back to it
          would do, by name: what comes back, what goes away, what goes back
          to how it was, what more people would see than do now, and which
          services get the passwords and keys saved then.{" "}
          <em>Go back to this version</em> does it, after confirming
          it&apos;s you if you haven&apos;t lately. The version you have now
          is kept first, so you can come back to it the same way.
        </P>
        <P>
          What decides who gets in stays as it is now, whatever the version
          says: accounts, passwords, two-factor, groups, permissions, the
          sign-in methods, API tokens, and the addresses of inbound webhooks
          and push checks. One you deleted since comes back with a new push
          address, or its inbound webhook turned off. A service takes actions
          afterwards only if it did then and still does now.
        </P>
        <P>
          Who sees each board, app, bookmark and card is part of a version, so
          that goes back with it. <em>More people would see</em> comes first
          where it would show anyone more than now.
        </P>
        <P>
          What&apos;s on to-do lists, uploaded pictures and fonts, and
          uptime history aren&apos;t part of a version, so they stay as they
          are, and a list or a picture you deleted doesn&apos;t come back.
        </P>
        <P>
          They&apos;re files in <Code>config-copies</Code> beside{" "}
          <Code>config.yaml</Code>, as private as it, with its passwords and
          keys encrypted as they are there. They&apos;re no backup: they go
          with the folder, so keep a copy of that, or an export, somewhere
          else.
        </P>
      </Part>
      <Part title="Bringing in another dashboard">
        <P>
          <strong>Bring in from another dashboard</strong>, on{" "}
          <strong>Admin → Backup</strong>, adds another dashboard&apos;s
          setup to yours: choose its files, or paste one, and{" "}
          <em>Read</em> shows what each holds, with what isn&apos;t here yet
          picked. <em>Add</em> brings in what&apos;s picked. Nothing you have
          is replaced, and something with the name or address of what you
          have is shown as <em>already here</em>, unpicked, but for a check
          an app of yours can take. An app that
          shares only its name with one of yours, at another address, says{" "}
          <em>same name here</em>: tick it to have both. What can&apos;t
          come in is listed with the reason, and icons come by the name the
          file gives them (<Code>mdi-nas</Code>, <Code>sh-plex</Code>) or by
          the app&apos;s, but without a color Homepage gave one.
        </P>
        <ul className={LIST_CLASS}>
          <li>
            <strong>Homepage</strong>: <Code>services.yaml</Code>,{" "}
            <Code>bookmarks.yaml</Code>, <Code>widgets.yaml</Code> and{" "}
            <Code>docker.yaml</Code>.
            Services become apps in their groups, checked where Homepage
            checked them (<Code>siteMonitor</Code> over HTTP,{" "}
            <Code>ping</Code> by ping), at that address when it isn&apos;t
            the app&apos;s own. With more than one group, the
            preview offers{" "}
            <strong>Lay out the home page as Homepage had it</strong>: an
            Applications card for each group, in the file&apos;s order, in
            place of the one that shows every group. Without it, the note
            after <em>Add</em> names the groups no card there shows. Two
            widgets that read one address come in as one integration, which
            says so. Their widgets for AdGuard Home,
            UniFi, TrueNAS, Unraid, Proxmox VE, Home Assistant, Portainer, Plex, Jellyfin, Tautulli, Overseerr or
            Jellyseerr, Sonarr, Radarr, qBittorrent, Gluetun and the lighter
            integrations (Pi-hole, Uptime Kuma, Glances and the rest) become
            integrations, keys and all. Each Docker host in{" "}
            <Code>docker.yaml</Code> with a <Code>host</Code> and{" "}
            <Code>port</Code> becomes a Docker integration; one reached
            through a <Code>socket</Code> on Homepage&apos;s machine stays
            behind, since CtrlCenter&apos;s container can&apos;t reach it, and
            so does one without its port, each with a link to connect it by
            hand. One Homepage reached with TLS certificates comes unpicked:
            CtrlCenter reads Docker without them. A key written as{" "}
            <Code>{"{{HOMEPAGE_VAR_NAME}}"}</Code> comes in as{" "}
            <Code>{"${HOMEPAGE_VAR_NAME}"}</Code>: give CtrlCenter&apos;s
            container the same variable. Homepage&apos;s information widgets
            have no counterpart and stay behind.
          </li>
          <li>
            <strong>Dashy</strong>: <Code>conf.yml</Code>. Each section&apos;s
            items become apps in a group of its name, checked where Dashy
            checked them (<Code>statusCheck</Code>, at its{" "}
            <Code>statusCheckUrl</Code> if it has one), with the codes it
            accepted. A page of a multi-page Dashy is a file of its own.
          </li>
          <li>
            <strong>Homer</strong>: <Code>config.yml</Code>. Items become
            apps and the navbar&apos;s links bookmarks; a Ping card is an
            HTTP check, and a Sonarr, Radarr, Seerr, Plex, Tautulli,
            Portainer, TrueNAS, Proxmox, Home Assistant, qBittorrent or
            AdGuard Home card an integration.
          </li>
          <li>
            <strong>Heimdall</strong>: the <Code>HeimdallExport.json</Code>{" "}
            its Settings export. Tiles become apps, grouped by their first
            tag. Heimdall&apos;s export names no icons, so each is matched by
            its title.
          </li>
          <li>
            <strong>Flame</strong>: it has no export, so choose its database,{" "}
            <Code>db.sqlite</Code> in its <Code>data</Code> folder, or a zip
            of the whole folder to bring the icons you uploaded to it too.
            Apps come in, in Flame&apos;s order, in a group called{" "}
            <em>Apps</em>, with their descriptions as subtitles, and each
            category becomes a group with its bookmarks in it. When the home
            page doesn&apos;t show that group, the preview offers an
            Applications card for it. An address Flame kept without{" "}
            <Code>http://</Code> gets it. Icons are matched by each
            item&apos;s name, and one nothing matches keeps the icon Flame
            had. Everything comes in for members, as every import does,
            unless you tick <strong>Show them to everyone</strong>: then what
            Flame showed to everyone is shown to everyone here too. Flame&apos;s
            settings (weather, search, theme) stay behind.
          </li>
          <li>
            <strong>A browser&apos;s bookmarks</strong>: the HTML file
            Chrome, Firefox, Safari or Edge exports. Each web link comes in
            under the folder it was in, up to 1,000 at a time.
          </li>
          <li>
            <strong>Uptime Kuma</strong>: the JSON its Settings → Backup
            exports. HTTP, keyword, JSON query, port, ping, DNS and push
            monitors become apps checked the same way, with their accepted codes,
            interval, timeout, retries and certificate expiry warning, all
            shown in the preview, which says where one can&apos;t come as it
            was: a redirect Kuma followed counts as up, and an interval under
            a minute is a minute. They come in the group Kuma had them in (or{" "}
            <em>Uptime Kuma</em>), as checks alone, with{" "}
            <strong>On boards</strong> off, so a router&apos;s ping doesn&apos;t
            become a tile; turn it on for any you want on a board. A monitor
            for an app you already have, or one another file brings, by its
            name or its address (a port monitor by its host and port), puts
            its check on that app, and the preview says so. One you have
            that&apos;s checked another way keeps its own unless you tick the
            monitor&apos;s, and the note after adding names the checks left
            behind. A job already here says how often it&apos;s expected when
            that differs. Telegram, Discord, Slack, ntfy, Gotify,
            Pushover, email and webhook notifications become alert channels;
            an ntfy topic&apos;s sign-in rides in its address. A push monitor
            comes in with a new address and no URL: its job goes on calling
            Uptime Kuma until you give it the new one, which the note after
            adding shows, as does the app&apos;s <strong>Monitoring</strong>{" "}
            section. One Kuma expected less than once a week starts
            unticked, as CtrlCenter waits a week at most.
          </li>
        </ul>
        <P>
          Adding integrations or alert channels asks you to confirm
          it&apos;s you if you haven&apos;t lately, as their own pages do.
          What an integration still wants, such as a key the other dashboard
          did without, is said beside it in the preview and listed again
          once it&apos;s in, each with a way to its settings, until you press{" "}
          <strong>Done with these</strong> or close the tab. What the
          preview noted of the rest, such as a check that works a little
          differently here, is said once more after they&apos;re in.
        </P>
      </Part>
    </>
  );
}

export function Upgrading() {
  return (
    <>
      <Part title="Which version is running">
        <P>
          The foot of the admin&apos;s Overview says it: the release, such as
          3.7.0, or for a nightly image its build and the release it follows.
          A bug report asks for it: <strong>Copy</strong> beside it copies
          it, and <strong>Report a bug</strong> opens the bug report form
          with it filled in.
        </P>
        <P>
          The first time a version starts, it keeps the configuration as the
          one before left it, under <strong>Earlier versions</strong> on the{" "}
          <strong>Backup</strong> page. If a newer one ran here before it,
          the Overview and the log say so for two weeks: what the newer one
          added does nothing until you&apos;re back on it.{" "}
          <A href={DOCS_PLACES.goingBack} external>
            Going back to an older version
          </A>{" "}
          has the steps.
        </P>
        <P>
          CtrlCenter is under the MIT license. The packages and fonts it
          ships, each with its own license, are listed in its{" "}
          <A href="/third-party-notices.txt" external>
            third-party notices
          </A>{" "}
          (a long text file, in a new tab); in the
          image they&apos;re followed by Node.js and the Alpine Linux packages
          it&apos;s built on, with where each one&apos;s source is.
        </P>
      </Part>
      <Part title="From 2.x to 3.0">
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
          upgrade is lost.{" "}
          <A href={DOCS_PLACES.upgradeTo3} external>
            The documentation
          </A>{" "}
          has the full table of what moved.
        </P>
      </Part>
    </>
  );
}
