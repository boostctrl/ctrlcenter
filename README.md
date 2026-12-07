# ctrlcenter

A self-hosted start page and service dashboard: a searchable home for the apps
and bookmarks you run, with optional status checks and alerts, weather, an
agenda, notes, countdowns, world clocks, system stats, an RSS feed, and a
theming system. Configured with a single YAML file (or the built-in admin UI)
and shipped as one container.

Built with Next.js 16, React 19, and Tailwind v4.

![The home dashboard: a greeting, the clock and status card, search, app groups with live status dots, a notes card, countdowns and world clocks](docs/screenshots/dashboard.png)

---

## Features

- **Apps & bookmarks.** A grid of the services you run — each a card with an
  icon, name, and subtitle, one click from launch — with group-sorted
  bookmarks in the same view. To find things quickly:
  - **Search** — press `/` to focus, filter apps *and* bookmarks as you
    type, `Enter` opens the top match, `Esc` clears.
  - **Bang shortcuts** — start a query with `!` to jump straight out: built-ins
    (`!gh`, `!yt`, `!w`, `!npm`, `!maps`, `!so`, …), your own custom bangs, and an
    auto-bang for every app (so `!plex` opens Plex). An unrecognized bang just
    falls back to a web search.
  - **Favorites** — pin your most-used apps to a row at the top. Per visitor,
    stored in their browser, no account needed.
  - **Rich icons** — a [dashboard-icons](https://github.com/homarr-labs/dashboard-icons)
    slug, any direct image URL, or your own upload (PNG/JPEG/WebP/GIF/SVG/ICO);
    light/dark variants auto-pick the legible one for the active surface.
  - **Groups and tags** — sort apps and bookmarks into groups, tag apps,
    and give each group its own card: an Applications widget shows one group
    or tag, a Bookmarks widget one group or all of them.
  - **Drag-to-reorder** apps, bookmarks and groups from the admin UI
    (keyboard- and touch-friendly, not just mouse drag).
  - **Private items** — set an app's or a bookmark's **Visibility** to
    Members, or to admins only, and it disappears for signed-out visitors (from
    the dashboard, search, and the status page alike) while staying monitored
    and alerted on. Members is every account that signs in, and it's where a
    new app or bookmark starts, so nothing new is public by accident. A private
    board, app or bookmark can instead be shared with named accounts and groups
    (its `audience`), so a member who signs in sees it too.
  - **Accounts** — Admin → Accounts & groups adds admins (who run the
    portal) and members (who sign in to see what is shared with them), by a
    one-time invite link they choose their own password from; each has its
    own password, optional two-factor, passkeys and sessions, kept at
    `/account`.

- **Uptime, status & alerts.** Optional reachability checks put an online/offline
  dot on each app and power a dedicated **/status** page with per-service **uptime
  %** and a **90-day daily timeline** (Statuspage / UptimeRobot style), recorded by
  a background poller independent of page views. Every service card clicks
  through to its **detail page**: a finer-grained uptime graph, **response-time
  analytics** (average and max latency per range), and an **outage log** with
  exact start and end times — where a signed-in admin can attach **incident
  notes** ("planned maintenance", "ISP fault") that visitors see beside the
  entry. **Status announcements** post maintenance windows and notices on the
  status page itself, with optional scheduling, and can hold an app's alerts as
  a **maintenance window**. The status page has an **Atom feed** of outages
  and announcements (`/status/feed.xml`), and each app a shields-style **SVG
  badge** (`/api/status/badge/<id>.svg`). Each service picks a **check
  method** — HTTP (choose which status codes count as up, so a `404` reads as
  **down**), **TCP port**, **keyword** in the response body, a **DNS**
  server answering, **ICMP ping**, a **JSON query** on the response, a
  **push** heartbeat the service sends itself (a backup job, a cron task),
  or a **TLS certificate**'s expiry — so non-web services can be monitored
  too. **Alerts** fire when a
  service goes down, recovers or starts to warn (a certificate near expiry),
  to as many channels as you like: a **webhook**
  (generic JSON, Discord, Slack, or ntfy), **email** over SMTP (works with
  SMTP2GO, Gmail, Fastmail, any relay), **Telegram**, **Gotify**, **Pushover**,
  or an **Apprise** API server. An **API widget** can alert too, when its
  number crosses its warn or critical threshold, and so can your
  **integrations**: a TrueNAS pool that isn't healthy, a Sonarr or Radarr
  health check failing, a Portainer or Docker container stopping, a UniFi device going
  offline, a qBittorrent download stalled or errored, a Gluetun VPN tunnel down or
  qBittorrent reaching the internet around it.
  Each channel picks its
  events and what it hears about, and can keep **quiet hours**: a nightly
  window that holds back what you choose and sends one summary when it ends.
  Flap-dampening confirmations keep a single blip quiet. **Inbound
  webhooks** let **Sonarr, Radarr and Seerr** push their own events — a
  grab, an import, a request awaiting approval, a health issue — out through
  the same channels. Every channel gets a short report with the poster, the
  key facts and a link back into the app, in its service's own formatting: an
  email, a Discord embed, Slack blocks, a Telegram photo with a caption,
  Pushover with the poster attached, Markdown on ntfy, Gotify and Apprise
  (or, for Nextcloud Talk, a TMDB link whose preview shows the poster).
  Alerts arrive laid out the same way. A channel can send one line instead,
  a generic webhook keeps its plain JSON, and a burst (a season's episodes,
  a busy minute across apps) goes out as one notification.
  Turn on **members' notifications** and everyone who signs in gets a
  **bell** of their own: they follow the apps they can see, and are told
  when one goes down or comes back, and of maintenance and announcements,
  in a feed of their own, and by email too if you pick an email channel for
  it and they confirm their address, with quiet hours of their own. Off
  until you turn it on.

- **Theming.** A builder with a live preview, built on independent axes you
  combine and save:
  - **Designs** (18) — the card surface: `glass`, `aero`, `flat`, `soft`,
    `minimal`, `bold`, `cyber`, `clay`, `frost`, `outline`, `paper`, `gradient`,
    `aura`, `emboss`, `carve`, `stripe`, `sketch`, `console` — each with a
    **Tune** tab of sliders over it (corner radius, border, blur, shadow, fill,
    glow).
  - **Scenes** (25, or none) — an animated backdrop: `aurora`, `abyss`,
    `nebula`, `grid`, `starfield`, `waves`, `rays`, `traces`, `dots`,
    `horizon`, `orbit`, `peaks`, `rain`, `fireflies`, `blueprint`, `prisms`,
    `petals`, `comets`, `topography`, `snow`, `embers`, `bokeh`, `beams`,
    `bubbles`, `glyphs`, with intensity and motion controls (and a
    Reduce-motion switch that stills them all). A **wallpaper** can sit behind
    the scene, blurred and dimmed: one of five bundled patterns (linen, hatch,
    honeycomb, grain, vignette), a web address, or an upload.
  - **Colors & type** — a palette plus an accent gradient, or your own colors,
    including the status colors (up, down, warning, info); or pick one accent
    and let the builder derive a whole palette with contrast guaranteed. A body
    font and a heading font from 12 faces (`jakarta`, `inter`, `poppins`,
    `nunito`, `lora`, `jetbrains`, `outfit`, `grotesk`, `manrope`, `rubik`,
    `playfair`, `quicksand`), and a density step.

  Each look carries its own light and dark variant. One-tap **Themes** bundle
  it all; the admin curates that gallery (edit the built-ins, add their own,
  hide and reorder), sets a site-wide default, can schedule a day and a night
  theme by sunrise and sunset or fixed times, pin a theme on a board, and
  decides how much visitors may change: everything, the gallery only, or
  nothing. Visitors save their own themes, share one as a short code or link,
  and every built-in look clears WCAG AA contrast in both modes.

- **Weather.** A header widget with the current conditions, plus a full
  **/weather** page: a hero with feels-like, an hourly forecast, a 7-day outlook
  with temperature range bars, a sunrise/sunset arc, and tiles for wind
  (speed + direction), chance of precipitation, humidity, UV, pressure, and
  cloud cover. Powered by [Open-Meteo](https://open-meteo.com) — no API key.

- **Agenda.** An **Upcoming** card pulls the next few events from any published
  iCal (`.ics`) URL — a Google Calendar secret address, Fastmail, Nextcloud, and
  the like (private CalDAV/WebDAV with credentials too). Recurring events
  (daily/weekly/monthly, with exceptions) are expanded, and times render in each
  visitor's own time zone.

- **More home widgets.** A **Notes** card (a safe markdown subset), a
  **Countdown** card ("in N days" to labeled dates), **World clocks** (live
  times and dates for the zones you follow), **System stats** (CPU, memory, and
  disk fill — container-aware, with an opt-in host mode), and an **RSS/Atom
  feed** card, and **API widgets** that show a stat, gauge, rows or a list
  picked out of any JSON endpoint — each optional and placed from the layout
  editor. Plus a
  site-wide **announcement banner** for notices or maintenance windows, with a
  tone and an optional visitor dismiss.

- **Personal settings, signed in or not.** **My account** (`/account`) holds
  each account's own look, time zone, weather location and units, favorites
  and what it hides from its dashboard, kept with the account on every device
  it signs in on, beside its profile, sign-in, sessions and, for an admin,
  API tokens. A
  visitor gets the same look, preferences and favorites there as
  **Settings**, stored in their own browser, never on the server.

- **A drag-and-drop home page.** Every widget lives on a 24-column grid. Signed-in
  admins get an **Edit layout** mode on the home page: reorder by dragging, resize
  a card's width and height by dragging its edges, add per-side spacing, choose
  how many cards per row the apps/bookmarks/favorites grids show, scale the whole
  UI, and show or hide anything in place. The editor previews the same packed
  layout the live page renders, and steppers back every drag for keyboard and
  touch.

- **Admin portal.** A password-gated UI to manage apps, bookmarks, and settings
  without touching YAML, one sidebar with a page per subject. It opens on an
  **Overview** of what needs you, worst first (an app down, an integration
  that can't be reached, alerts that aren't getting through, a security
  checklist row), each with a link to where
  it is fixed; the sidebar carries the same counts on every page, and **Jump
  to a setting** (press `/`) finds a page or a setting by name. Every list is
  edited in place — apps, bookmarks, boards and widgets, integrations, themes,
  alert channels, announcements and accounts: a row opens into an editor
  right under it, and changes save as you make them. Also: an icon picker
  with uploads, favicon, search engine and custom bangs, a **Checks** page for
  how status checks run, an **Alerts** page for the channels and what each
  hears, weather, the agenda, the announcement banner, and a Backup page with
  **Export/Import** of the whole config (uploaded icons included).

- **Private Integrations page.** Connect **qBittorrent, Sonarr, Radarr, AdGuard
  Home, Nginx Proxy Manager, Plex, Tautulli, Jellyfin, Seerr, Portainer, Docker,
  TrueNAS, UniFi and Gluetun** — as many of
  each as you run, say a 4K Sonarr beside an HD one — each with a
  test-connection button, and the signed-in-only **/admin/integrations** page
  shows them at a glance: a command deck with a status ring (one arc per
  service), the totals across them and each problem linked to the page
  explaining it, then a card per service, whose **Configure** opens its
  settings right under it. Each service has its own page as well — what's
  coming up and what was recently imported for Sonarr and Radarr, requests
  waiting for approval for Seerr, the streams, libraries, recent additions and
  the update waiting for Plex, who's streaming for Tautulli, the streams,
  libraries, recent additions and failed tasks for Jellyfin, every torrent
  for qBittorrent, environments and containers for Portainer, the containers on
  a host read through a Docker socket proxy for Docker, pools, alerts
  and apps for TrueNAS, the most-blocked domains for AdGuard Home, and clients
  and devices for UniFi, with charts of the last hour and day from readings CtrlCenter
  takes once a minute. The deck's **Streams** total opens everything playing on
  Plex, Tautulli and Jellyfin together, each stream marked Direct Play, Direct
  Stream or Transcode and, when it isn't playing direct, why: video, audio,
  subtitles, container or bandwidth. **Gluetun** stands guard over the qBittorrent behind
  it: its card and page say whether the VPN tunnel is up and where it comes
  out, and turn red when torrents move while the tunnel is down or from an
  address that isn't the VPN's. Lighter integrations give a tile with up to
  four numbers, Test connection, their problems on the status ring and in
  alerts, and a link to the service, without a page of their own:
  <!-- lite-integrations -->**Pi-hole, Uptime Kuma, Speedtest Tracker,
  Glances, Beszel, Scrutiny, Immich, Audiobookshelf, Lidarr, Readarr,
  Prowlarr, Transmission and Deluge**<!-- /lite-integrations -->. Read-only by default;
  for **qBittorrent, Seerr, Portainer and Docker** you can opt in per integration
  ("Allow actions from the dashboard") to act from the page — pause/resume/delete
  torrents, approve/deny requests, and start/stop/restart containers with a
  read-only log tail. Actions stay **off until you turn them on**, need
  two-factor authentication to be on, are admin-only, ask before anything
  destructive, and are logged on the server. Strictly
  admin-only throughout — the page, its API, and the stored credentials are all
  behind the admin session, any credential can be a `${ENV_VAR}` reference
  instead of a value in the config file, and nothing integration-related ever
  renders on the public
  dashboard.

- **Self-hosted & simple.** A single YAML config, a prebuilt multi-arch Docker
  image, an installable PWA manifest, `/api/health` for orchestrators, and an
  in-app **help center** at `/help`: a page per topic, searchable, with the
  admin guide shown to admins and a Help link from every admin page to the
  topic about it. Every page outside the dashboard opens with the same slim
  navigation strip, and the menu in the corner holds the same places on every
  page, so weather, status, calendar, help, and settings stay one click apart.

## Screenshots

| | |
| --- | --- |
| **Theme builder** — one-tap themes, then colors, design, scene and font tabs with a live preview. ![The theme builder's Themes tab](docs/screenshots/theme-builder.png) | **Scene tab** — the scene in use with its intensity and motion, the scenes by family, and a wallpaper behind them. ![The theme builder's Scene tab](docs/screenshots/scene-tab.png) |
| **Layout editor** — drag, resize and arrange every card on the page itself. ![The home page in edit mode](docs/screenshots/layout-editor.png) | **Status page** — uptime, response times and a 90-day timeline per service. ![The status page](docs/screenshots/status.png) |
| **Weather** — current conditions, hourly and 7-day forecasts, sun and detail tiles. ![The weather page in light mode](docs/screenshots/weather.png) | **Admin: Themes** — the gallery visitors pick from, a tile per theme that opens its editor under its row. ![The admin Themes page, with one theme's editor open under its row](docs/screenshots/admin-themes.png) |
| **Integrations** — a command deck with a status ring and the totals across your services, then a tile for each. ![The Integrations page: a status ring reading 10 of 10 online beside totals for downloads, streams, DNS, network, VPN, storage, containers, requests and library, two TrueNAS alerts, then a tile per service](docs/screenshots/monitor.png) | **An integration's page** — Sonarr's next episode, its week, health checks, the calendar and recent activity. ![Sonarr's own page under Integrations](docs/screenshots/monitor-sonarr.png) |
| **Admin: Apps** — the list grouped as the dashboard is, with a row opened into its editor in place. ![The admin Apps page: apps by group, one row open into its editor with Details, Visibility and Monitoring tabs](docs/screenshots/admin-apps.png) | **Admin: Alerts** — a channel's quiet hours: what waits overnight, sent as one summary when the window ends. ![The admin Alerts page: the channel list with the Phone channel open on its Quiet hours tab](docs/screenshots/admin-alerts.png) |
| **Admin: Inbound webhooks** — Sonarr, Radarr and Seerr events relayed out, grouped into one notification, previewed as the email before it arrives. ![The Inbound webhooks page: the grouping options, a row per service with its address, and the report options with their preview](docs/screenshots/inbound-webhooks.png) | **Admin: Overview** — what needs you across the site, worst first, each with a link to where it is fixed, and the same counts in the sidebar. ![The admin Overview: tiles for apps, integrations, people and security, then a list of what needs attention with a link beside each](docs/screenshots/admin-overview.png) |

Taken from the production build in the default theme, with the sample
configuration in [`scripts/screenshots.yaml`](scripts/screenshots.yaml) and
the sample integration data below. `npm run build && npm run screenshots`
retakes them all (see [Development](#development)).

## AI disclaimer

ctrlcenter is built primarily with AI coding tools. I have some scripting and
light coding experience, but I'm not a professional developer. I try to follow
reasonable security practices (see [SECURITY.md](SECURITY.md) for the policy and
deployment guidance) and changes are tested before release, but the project is
built this way — please weigh that when deciding whether to deploy it. **Run it
at your own risk**, and review the code yourself first.

## Quick start (Docker Compose)

1. Set an admin password:
   ```bash
   cp .env.example .env
   # edit .env: set ADMIN_PASSWORD
   ```
   It's a starting password: once you're in, set your own under **My
   account → Sign-in**. If the app will be reached directly, without a
   reverse proxy in front (as at `http://localhost:3000`), also set
   `TRUSTED_PROXY_HOPS=0` in `.env`, so the login throttle sees each
   visitor's own address. Behind a proxy, leave it at 1.
2. Pull and run the published image:
   ```bash
   docker compose pull
   docker compose up -d
   ```
   The bundled [docker-compose.yml](docker-compose.yml) uses
   `ghcr.io/boostctrl/ctrlcenter:latest`. To build from source instead, comment
   out `image:`, uncomment `build: .`, and run `docker compose up -d --build`.
3. Open **http://localhost:3000** for the dashboard and **/admin** to manage it
   (sign in as `admin` with `ADMIN_PASSWORD`). A new install starts with a short guided
   setup — location and time zone, your first apps, status checks and a
   theme — that ends on the dashboard it made. Skip any step; it's all in
   the admin later. Moving from Homepage, Dashy, Homer, Heimdall or Uptime
   Kuma? The apps step opens the importer, which brings their setup in.

Your data lives in `./config/config.yaml`, bind-mounted into the container and
created automatically on first run (see [`config/config.example.yaml`](config/config.example.yaml)
for a sample). The container fixes ownership of that directory on startup and
runs as a non-root user, so it works regardless of who owns the host folder — no
manual `chown`. `config.yaml` and its backups hold your password hash and
service keys, so they're readable by that user alone (mode `600`): use `sudo`
to read or copy them on the host.

**Image tags.** `latest` is the newest release, out each week; `3.6.0` or
`3.6` pins one. `nightly` is built from the `develop` branch each night it
changes, for trying what's coming before its release: it can break, and a
config it moves to a newer version won't open in an older release, so copy
`config/` first and don't run it where you depend on it.

## Upgrading to 3.0

3.0 changes how `config.yaml` is organized. There's nothing to do by hand:
on its first start, 3.0 reads your 2.x file and saves it in the new shape,
keeping your comments — except those on the settings that move (below),
which stay in the backup.

- **A backup first.** The 2.x file is copied beside the config as
  `config.v2.bak.yaml`. It's never overwritten, so it stays your way back
  however many times you restart or import. If one from an earlier upgrade is
  already there (a release candidate you tried and rolled back from, say) and
  holds something else, it's left as it is and this upgrade's copy is dated
  instead: `config.v2.bak.YYYY-MM-DD.yaml`.
- **A note in the log** says what was converted and names the backup, and
  **/admin** shows a one-time banner with the same summary until you dismiss
  it.

What moved where:

| 2.x | 3.0 |
| --- | --- |
| `settings.layout.sections` (the home page arrangement) | the first board in `boards:` — the home page. Scale and spacing stay in `settings.layout`. |
| Each widget's content in `settings.notes`, `.countdown`, `.worldClocks`, `.systemStats`, `.calendar`, `.feeds` | one entry per widget in `widgets:`, each with an `id`. You can now have more than one of any kind. Past 8 feed cards, or 64 widgets in all, the rest are kept and named in the log and the banner; no more can be added until the list is back within the limit. |
| A bookmark's `category` | `groups:`, which bookmarks (and now apps) name with `group:`. A name longer than 60 characters is shortened; past 100 categories, the rest are named in the log and the banner. |
| `settings.integrations.<service>` | `integrations:`, a list, so you can connect two of a kind. Ones you'd never set up are dropped. |
| `settings.alerts.webhookUrl`, `.type`, `.email` (the single alert webhook and email from before 2.13) | the first entries of `settings.alerts.channels`, sending as they did |

Your `CTRLCENTER_*` environment variables keep working for the services and
the calendar they were set for. New ones can be referenced as `${NAME}` in any
integration field.

**Rolling back.** 2.x can't read a 3.0 config: 2.13 stops with an error naming
the newer config version, rather than silently dropping what it doesn't
understand. To go back,
stop the container, restore the backup over the live file
(`sudo cp config/config.v2.bak.yaml config/config.yaml`, or the dated copy if
the log and the banner named one), and run the `:2.13` image. Anything you
changed after upgrading is lost.

## Configuration

Edit through **/admin** (recommended) or by hand — changes are picked up on the
next page load, no rebuild. The main sections:

```yaml
schemaVersion: 3            # written for you; older files migrate on first start
settings:
  title: ctrlcenter         # browser tab title
  timezone: America/Chicago # IANA timezone, used for the date + greeting
  siteUrl: https://home.example.com  # where you open it; what an alert about a
                            # widget links to (blank: no link)
  theme:                    # site-wide default (each person can override it in My account)
    mode: system            # system | light | dark
    design: glass           # glass aero flat soft minimal bold cyber clay frost outline paper gradient aura emboss carve stripe sketch console
    scene: aurora           # aurora abyss nebula grid starfield waves rays traces dots horizon orbit peaks rain fireflies blueprint prisms petals comets topography snow embers bokeh beams bubbles glyphs none
    font: jakarta           # jakarta inter poppins nunito lora jetbrains outfit grotesk manrope rubik playfair quicksand
    accentFrom: '#a78bfa'   # accent gradient start (#rrggbb)
    accentTo: '#22d3ee'     # accent gradient end (same as start = solid)
    # Optional fixed default colors (override light/dark mode). Set in pairs:
    # background: '#06070d'       # dark surface / ink
    # foreground: '#f4f4f6'
    # backgroundLight: '#eceef3'  # light surface / ink
    # foregroundLight: '#181b24'
    # Optional, each also with a *Light twin for light mode (best set in the
    # theme builder, then "set as site theme", or in Admin → Site look):
    # designLight / sceneLight / fontLight   # a different look for light mode
    # tune: { radius: 100, border: 100, blur: 100, shadow: 100, fill: 100, glow: 100 }  # percent of the design's own
    # sceneIntensity: 100         # 0–100; sceneMotion: normal | calm | off
    # headingFont: lora           # titles in their own face; density: compact | comfortable | spacious
    # status: { up: '#22c55e', down: '#ef4444', warning: '#f59e0b', info: '#38bdf8' }
    # wallpaper: { src: "https://…/photo.jpg", blur: 8, dim: 40, fit: cover }  # fit: cover | contain | tile
    #   or a bundled pattern: { src: /backgrounds/linen.svg, fit: tile }   # linen hatch honeycomb grain vignette
  visitorTheming: all       # what visitors may change: all | packs (the gallery
                            # and light/dark only) | none (kiosks); admins always may
  themeSchedule:            # a day and a night theme by time of day
    enabled: false
    mode: sun               # sun (sunrise/sunset at the weather location) | fixed
    day: Daybreak           # gallery theme names; "" = the theme above
    night: Observatory
    dayStart: "07:00"       # for fixed mode, in the site's time zone
    nightStart: "19:00"
    # dayMode: light        # an appearance mode per phase; nightMode: dark
  statusChecks: false       # ping app URLs, show online/offline dots + /status
  statusInterval: 5         # minutes between background uptime checks (1–60)
  statusDefaultRange: d1    # range /status opens on: h1 | d1 | d30 | d90 (= 1h/24h/30d/90d)
  search:
    engine: duckduckgo      # duckduckgo | google | bing | brave | custom
    customUrl: ""           # used when engine: custom; must contain %s
    # bangs:                # optional custom !shortcuts (built-ins always work)
    #   - key: docs
    #     url: "https://docs.example.com/search?q=%s"
  weather:
    enabled: true
    latitude: 38.9072
    longitude: -77.0369
    place: "Washington, District of Columbia, US"  # shown with the weather; set by the city search, empty for none
    units: imperial         # imperial | metric
    ipLocation: true        # first visit: the browser asks ipwho.is for a rough location from its IP
  alerts:                   # notify when a service goes down / recovers, an API
                            # widget with alerts: true crosses its thresholds, or
                            # an integration's alertOn condition is met
    enabled: false
    confirmations: 2        # consecutive failed checks (or readings past a
                            # widget's threshold, or with an integration's
                            # problem) before alerting (flap dampening)
    channels:               # any number; each type reads only its own fields
      - id: discord
        type: webhook       # webhook | email | telegram | gotify | pushover | apprise
        format: discord     # webhook payload: generic | discord | slack | ntfy
        url: ""
      - id: phone
        type: telegram
        token: ""           # from @BotFather
        chatId: ""
        onRecovery: false   # also onDown, onWarning, onWebhooks (inbound events); all default true
        apps: [plex, "widget:nas", "integration:truenas"]  # only these apps (by id),
                            # widget:<id>s and integration:<id>s; leave out for all
      - id: mail
        type: email
        smtp:
          host: mail.smtp2go.com
          port: 587         # 587/STARTTLS, or 465 with secure: true
          from: ctrlcenter@example.com
          to: you@example.com
          # user: ""        # SMTP username
          # pass: ""        # or set the CTRLCENTER_SMTP_PASS env var instead
    # Before 2.13 there was one webhook (type, webhookUrl) and one email
    # section; upgrading to 3.0 turns them into the first entries here.
  settingsButton: true      # the floating corner navigation menu
  # Further sections mirror the admin UI one-to-one and are easiest to edit
  # there: favicon, announcement (the site-wide banner), statusAnnouncements,
  # and webhooks (inbound service events: enabled, digestSeconds and
  # digestScope — event | app | all, what a burst holds together — the email
  # report's poster / facts / synopsis switches and subjectPrefix, and a
  # sonarr / radarr / seerr block each with enabled, token and url — the
  # app's own address, where the report's "Open in …" button leads).
  layout:                   # shared by every board:
    scale: 100              # UI scale, percent
    gap: 32                 # space between cards (px)
    topGap: 64              # space above the first row (px)

themes:                     # the theme gallery visitors pick from, in this order
                            # (Admin → Themes). Empty = the built-ins as shipped.
  - { key: Tide, builtin: Tide, name: Surf }        # a built-in, renamed
  - { key: Outrun, builtin: Outrun, hidden: true }  # a built-in hidden from visitors
  - key: custom-1a2b3c4d    # a theme of your own: name and both colorsets at
    name: Lab               # least; design, scene (and designLight/sceneLight),
    design: console         # tune, font, headingFont, status/statusLight and
    scene: grid             # wallpaper/wallpaperLight as under theme: above
    dark: { background: '#06070d', foreground: '#f4f4f6', accentFrom: '#22c55e', accentTo: '#22d3ee' }
    light: { background: '#eceef3', foreground: '#181b24', accentFrom: '#15803d', accentTo: '#0e7490' }
  # Built-ins left out stay as shipped, after the ones listed.

boards:                     # the dashboards; the first is the home page, the
                            # others live at /b/<id>. Best edited visually: sign
                            # in and pick "Edit layout" from the corner menu
  - id: home
    name: Home
    visibility: public      # public | private (admins, plus the audience
                            # below); anything else counts as private
    kiosk: ambient          # optional: opened as a kiosk (/?kiosk), a large
                            # clock, the weather, a status ring, this week,
                            # what's coming up and its favorites, from the
                            # widgets it shows; left out, as laid out
    layout:
      sections:             # order = position; widgets flow row by row
        - { widget: greeting, span: 16 }    # `widget` names an instance below
        - { widget: headerCard, span: 8 }
        - { widget: clock, span: 8, hidden: true }    # split clock/weather/status
        - { widget: weather, span: 8, hidden: true }  #   widgets — show them as an
        - { widget: status, span: 8, hidden: true }   #   alternative to headerCard
        - { widget: search, span: 24 }
        - { widget: family, span: 12 }
        - { widget: work, span: 12 }
        - { widget: favorites, span: 24 }
        - { widget: apps, span: 24 }
        - { widget: bookmarks, span: 24 }
  - id: infra
    name: Infra
    visibility: private
    audience:               # optional: who else may open a private board
      users: [sam]          #   (an app or bookmark takes the same key);
      groups: [family]      #   members: true is every signed-in account
    icon: proxmox           # optional, beside its name in the menus: a slug,
                            # an image URL or an uploaded icon, like an app's
    theme: Lab              # optional: a gallery theme pinned on this board
    layout:
      sections:
        - { widget: todo, span: 12 }
        - { widget: apps, span: 24 }        # a widget can sit on several boards

widgets:                    # every widget, with its content; any type can
                            # appear any number of times (one of each if left out)
  - { id: greeting, type: greeting }
  - { id: headerCard, type: headerCard, showClock: true }
  - { id: family, type: calendar, url: "https://…/family.ics" }
  - { id: work, type: calendar, url: "https://…/work.ics", homeView: month }
  - { id: todo, type: notes, title: To do, content: "- renew certs" }
  - { id: media-apps, type: apps, title: Media, filter: { group: media } }
  - { id: private-apps, type: apps, title: Private, filter: { private: only } }
  - { id: bookmarks, type: bookmarks }  # filter: { group: … } for one group
  - { id: nas, type: api, title: NAS, url: "http://nas.lan/api/pool",
      headers: [{ name: Authorization, value: "Bearer ${NAS_TOKEN}" }],
      display: gauge, fields: [{ label: Used, path: $.used_pct, unit: "%" }],
      thresholds: { warn: 80, critical: 95 },
      alerts: true }        # alert when it crosses them; visibility: public to share
  # …and the other types: clock, weather, status, search, feed, countdown,
  # worldClocks, systemStats, favorites, integration. A widget without a
  # row on a board waits, hidden, in that board's layout editor tray.

integrations:               # the private Integrations page's connections, any
                            # number of each type (best edited in Admin → Integrations)
  - { id: sonarr, type: sonarr, url: "http://sonarr:8989", apiKey: "${SONARR_KEY}" }
  - { id: sonarr-4k, type: sonarr, name: Sonarr 4K, url: "http://sonarr4k:8989",
      apiKey: "${SONARR_4K_KEY}" }   # ${NAME}: read from the environment
  - { id: portainer, type: portainer, url: "https://portainer:9443",
      apiKey: "${PORTAINER_TOKEN}", allowActions: true }
  - { id: compose-box, type: docker, url: "http://socket-proxy:2375",  # no key: see
      portsHost: 192.168.1.20 }    # "A Docker host without Portainer" below
  - { id: truenas, type: truenas, url: "https://truenas.lan",  # https: TrueNAS 25.04
      apiKey: "${TRUENAS_KEY}",    # and later revoke a key sent over plain http
      username: truenas_admin,     # the key's user: how TrueNAS signs a key in
      alertOn: [pool, alert, app] }  # alert when a pool isn't healthy, TrueNAS
                                     # raises an alert, or an app stops
  # alertOn by type: truenas pool | alert | app; sonarr and radarr health;
  # portainer and docker container; unifi device; qbittorrent stalled | errored;
  # gluetun tunnel | leak; a lighter integration's health (pihole, beszel,
  # uptimekuma, …: those that report problems)
  - { id: unifi, type: unifi, url: "https://192.168.1.1",
      username: ctrlcenter, password: "${UNIFI_PASS}",
      alertOn: [device],
      offlineAllowed: 2 }            # two devices may be offline (Wi-Fi cameras
                                     # that come and go) before it's trouble
  - { id: qbittorrent, type: qbittorrent, url: "http://qbittorrent:8080",
      username: admin, password: "${QBIT_PASS}",
      alertOn: [stalled],            # alert when a download gets no data...
      alertAfter: { stalled: 45 } }  # ...for 45 minutes (30 when left out)
  - { id: gluetun, type: gluetun, url: "http://gluetun:8000",  # its control server
      apiKey: "${GLUETUN_KEY}",      # an apikey role in Gluetun's auth config
      guards: qbittorrent,           # the qBittorrent behind it: left out, the
                                     # first one; false for none
      alertOn: [tunnel, leak] }      # the tunnel is down; qBittorrent moves
                                     # data from an address that isn't the VPN's

groups:                     # what apps and bookmarks are sorted into, in order
  - { id: media, name: Media, icon: jellyfin, color: violet }  # icon and color
  - { id: shopping, name: Shopping }  # optional; color: violet | sky | emerald
                                      # | amber | rose

apps:
  - id: <uuid>
    name: Cloud Drive
    subtitle: Nextcloud
    url: "https://cloud.example.com"
    icon: nextcloud          # slug, full image URL, or uploaded icon
    group: media             # optional: a group id
    tags: [files, backup]    # optional: an apps widget can show one tag
    checkType: http          # http | tcp | keyword | dns | icmp
    expectStatus: ""         # http: codes/ranges that count as up, e.g. "200-299, 401"
                             # (blank = any reachable host is up)
    # port: 5432             # tcp: port to connect to (else the URL's port, or 443/80)
    # keyword: "Welcome"     # keyword: text that must appear in the response body
    private: true            # signed-out visitors don't see it (left out: false)
    audience: { members: true }  # ...and every signed-in account does. A new
                                 # app added in the admin, found, set up or
                                 # imported starts like this

bookmarks:
  - id: <uuid>
    group: shopping          # the group it's listed under
    name: Amazon
    url: "https://amazon.com"
    icon: amazon
```

### Accounts

Admin → Accounts & groups adds accounts beside the founding `admin`. An
**admin** runs the portal; a **member** signs in to see the public boards,
apps and bookmarks plus the private ones shared with them (each private item's
*audience*, above). **Add account** makes a one-time **invite link** to pass
on: the person opens it and chooses their own password. It works once, for 72
hours. (A first password to hand over is still there for those who prefer
it, and **Send reset link** does the same for a forgotten password.) Every
account, admins included, has its own display name, password, optional
two-factor, passkeys and sessions, on **My account** (`/account`); an admin can remove a
lost passkey or turn off a lost authenticator from the account's row. The
accounts live under `auth.users` in `config.yaml`, written by the app; a
link that hasn't been used yet is kept, as a hash, in `invites.json` beside
it:

```yaml
auth:
  users:
    - id: admin            # the sign-in name; the founding admin is always `admin`
      role: admin
    - id: sam
      name: Sam            # shown on Accounts & groups and in the audit log
      role: member         # admin | member
      groups: [family]     # a board or item can be shared with a whole group
      enabled: true
      passwordHash: …      # set from Admin → Accounts & groups or /account,
                           # never by hand
      passwordSalt: …
  groups: [family, ops]    # the groups list, kept from Admin → Accounts &
                           # groups → Groups
```

Groups are kept as a list on the same page, so a group can exist before
anyone is in it. Renaming or merging one there rewrites every account and
every audience that names it; removing one leaves what was shared with that
group alone visible to admins only.

#### Signing in through a provider

Admin → Sign-in methods → **Sign in with a provider** adds a "Sign in
with …" button beside the password form, through any OpenID Connect provider.
It signs in to the account **connected** to that provider account, by the
provider's own stable id for the person (issuer and subject), never by
username: some providers let people choose their username. Each account
connects once, from its account page (**Connect …**, after confirming it's
you). The provider's groups that are on the groups list count for that
sign-in. A provider account connected to nothing here is refused, unless
**Make an account for a new name** is on: then it gets a new member account,
connected as it's made, as long as that name isn't an account here already.
Passwords keep working, and an admin can disconnect an account in
Admin → Accounts & groups.

With **Nextcloud** (the *OIDC Identity Provider* app):

1. Install *OIDC Identity Provider* from Nextcloud's app store.
2. In **Administration settings → OIDC**, add a client: the redirect URI is
   the one the CtrlCenter card shows (`https://<ctrlcenter>/api/auth/oidc/callback`).
   Limit the client to a Nextcloud group to choose who may sign in. For
   **Signing out here also signs out of the provider**, add CtrlCenter's own
   address (`https://<ctrlcenter>/`) as the client's post-logout redirect URI.
3. In CtrlCenter, the issuer is your Nextcloud address; paste the client ID
   and secret, and **Check the provider**.
4. Each person signs in with their password once, opens their account page
   and chooses **Connect Nextcloud**. From then on the Nextcloud button signs
   them in.

Nextcloud doesn't say whether its sign-in used a second factor, so an
account with CtrlCenter two-factor enters its code after Nextcloud too. If
Nextcloud enforces two-factor for everyone, turn on **The provider requires
two-factor authentication** instead. The client secret can come from
`CTRLCENTER_OIDC_CLIENT_SECRET` rather than the config.

**Confirm it's you** through the provider asks it to sign in again every
time, password and code included. To let a Nextcloud sign-in the browser
still holds confirm you instead, turn off **Confirming it's you asks the
provider to sign in again**. A stolen session used from another browser
still has to sign in at the provider; someone at a browser signed in to
both no longer does. Connecting an account always asks.

#### Passkeys

Each account can add **passkeys** on its account page (**Your account** in
the corner menu and the admin's sidebar) and then
sign in with a fingerprint, face or device PIN instead of its password and
code; the sign-in form offers them, and supporting browsers suggest one in the
username field. A passkey asks for user verification, so it counts as
two-factor on its own (an account an admin requires two-factor of can use one
for that). Each is tied to the address it was added at, and the password
stays as the way back in.

Browsers only offer passkeys to a site on **HTTPS** at a **domain name**: not
over plain http (`localhost` aside), and never at an IP address such as
`192.168.1.10`. Behind a reverse proxy, the proxy must pass on
`X-Forwarded-Proto` and `X-Forwarded-Host` so CtrlCenter knows the address the
browser sees. The account page says which of these is in the way.

#### API tokens

An admin can make **personal API tokens** on their account page, for a
script, Home Assistant or an assistant to read CtrlCenter as that account:

```bash
curl -H "Authorization: Bearer cct_…" https://ctrlcenter.example.com/api/status
```

A token sees what its account sees, and only on the status APIs
(`/api/status`, `/api/status/history`), the Integrations page's data
(`/api/monitor`, `/api/monitor/<id>`, its `/history`) and the app and
bookmark lists.
A token can also be given **Read and act**, which adds the dashboard
actions (`POST /api/monitor/action`) under the same opt-ins as the page. A
token never reaches settings, accounts, tokens or backups. It is shown once
when made; only its hash is kept (`api-tokens.json` beside the config). Each
can expire, and every account's are listed in Admin → API tokens for an admin
to revoke. Members don't make tokens since 3.6.0; one a member made before
keeps working, and they can still see and revoke it on their account page.
A first use from a new address is recorded, and announced on the
channels with Security on.

#### Signing in through the reverse proxy (forward-auth)

For a proxy that signs people in itself (Authelia, Authentik, oauth2-proxy)
and passes who they are in headers, Admin → Sign-in methods → **Sign in through
the reverse proxy** signs each page load in to the account the user header names
(`Remote-User`), with the groups header's (`Remote-Groups`) names that are on
the groups list. The headers are believed only on a connection from one of
the **proxy addresses** you list (IP addresses or CIDR ranges; the card shows
the address the page came from), so a client that reaches CtrlCenter around
the proxy can't send them. That check needs the Docker image's entry, which
sees the real connecting address. Set a **sign-out address** (Authelia's
`/logout`, say) to sign out of the proxy too; without one, signing out holds
the headers off until **Continue as …** on the sign-in page.

**The proxy must set or remove these headers on every request it passes to
CtrlCenter, including paths it lets through without signing in** (an
Authelia `bypass` rule for `/api/hooks`, say). CtrlCenter believes them from
the proxy's address, so a proxy that forwards a client's own `Remote-User` on
such a path lets anyone sign in under any name. Some proxies copy the headers
from the auth server only when it sends them and pass the client's own
otherwise: check yours, or have it clear them first. On nginx, set them with
`proxy_set_header` in every location that reaches CtrlCenter; an empty value
removes the header.

`ADMIN_PASSWORD` stands in for the `admin` account only, and only while it
has no password of its own. A backup carries the accounts: with secrets,
whole; without, the roster alone, each to be given a password after a
restore. A restore never changes or removes an account the instance already
has.

### Status checks and split-horizon DNS

A status check looks up its app's name afresh each time, through the
CtrlCenter container's DNS server, and connects to the same address as the
dashboard link. Many homelabs answer those names twice: a public record
(often a Cloudflare-proxied wildcard) and a local rewrite in AdGuard Home or
Pi-hole that points them at the reverse proxy on the LAN. Docker gives the
container the host's DNS servers, so when those aren't your AdGuard Home or
Pi-hole, the container never sees the local rewrites. Every check then goes
out through the internet and the public proxy, and a WAN outage marks every
app down, and alerts on it, while the apps themselves are fine.

Point the container at your local DNS server, in `docker-compose.yml`:

```yaml
    dns:
      - 192.168.1.53   # your AdGuard Home or Pi-hole
```

To see which address a name gets inside the container:

```bash
docker exec ctrlcenter node -e "require('dns').lookup('app.example.com',{all:true},(e,a)=>console.log(e||a))"
```

### A Docker host without Portainer

A host whose stacks run with plain `docker compose`, Dockge or Komodo can
still be on the Integrations page, and its services found for the Apps page,
through a Docker socket proxy on that host. CtrlCenter reads the containers
through it and needs nothing else:

```yaml
services:
  socket-proxy:
    image: lscr.io/linuxserver/socket-proxy:latest
    environment:
      - CONTAINERS=1       # read the containers: all the Docker integration needs
      # - ALLOW_START=1    # and, for actions from its page, these three
      # - ALLOW_STOP=1
      # - ALLOW_RESTARTS=1
    volumes:
      - /var/run/docker.sock:/var/run/docker.sock:ro
    read_only: true
    tmpfs:
      - /run
    ports:
      - "2375:2375"        # only where CtrlCenter can reach it
    restart: unless-stopped
```

Then connect **Docker** in Admin → Integrations at `http://<host>:2375`, or by
the proxy's name when CtrlCenter shares a Docker network with it. The proxy
has no key: whoever reaches it can do what it allows, so don't publish its
port beyond the machines that need it. Never set `POST=1`: with
`CONTAINERS=1` it allows creating a container, and so a privileged one, root
on the host, for anyone who reaches the proxy. LinuxServer's proxy honours
`ALLOW_START`, `ALLOW_STOP` and `ALLOW_RESTARTS` with `POST=0`; when it
refuses an action, the integration's page says which of them to set.

A container found at a published port is offered at the integration's
**Address of its published ports** (`portsHost`), such as the host's IP; left
blank, the proxy's own address, unless that's a container's name.

### Icons

Set `icon` to a slug from the
[dashboard-icons](https://github.com/homarr-labs/dashboard-icons) set
(e.g. `plex`, `nextcloud`, `youtube`) and it resolves automatically — icons with
light/dark variants pick the legible one for the active surface. Not in the set?
Paste a direct image URL (anything starting with `http(s)://` is used as-is). The
admin shows a live preview as you type.

Need a logo the CDN doesn't carry? In the admin icon picker, click **Upload
image** to add your own (PNG, JPEG, WebP, GIF, SVG, or ICO). Uploaded icons are
stored beside `config.yaml` (in an `uploads/` dir, so they persist on the same
volume) and served by the app; they show up under **Your icons** in the picker
for reuse. You can also paste a direct image URL or a `data:` URI.

## Environment variables

| Variable | Required | Description |
| --- | --- | --- |
| `ADMIN_PASSWORD` | yes | Bootstrap password for the `admin` account at `/admin`. After you set one on **Your account → Sign-in**, login uses that. **Special characters:** quote the value in `.env` and double any literal `$` as `$$` (docker compose interpolates `$`), or a complex password can be mangled before the app sees it. |
| `SESSION_SECRET` | no | Secret used to sign session cookies. If unset, a random one is generated on first start and kept in the config volume (`session-secret`); only if that volume isn't writable does it fall back to deriving one from `ADMIN_PASSWORD`. Set it yourself to manage the secret explicitly (e.g. `openssl rand -base64 32`). |
| `CONFIG_PATH` | no | Path to the config file (default `./config/config.yaml`; the container sets `/config/config.yaml`). The uptime history (`status-history.db`, a SQLite database), the admin session list (`sessions.json`), the one-time invite and reset links not yet used (`invites.json`, hashes only), the security log (`security-events.jsonl`), the inbound webhooks still waiting to go out as one (`webhook-digest.json`), the Integrations page's last day of readings for its charts (`monitor-history.json`), the alerts still open, so a restart doesn't announce them again (`alert-state.json`), and uploaded custom icons (`uploads/`) are written beside it. |
| `CONFIG_KEY` | no | Key for the stored credentials in `config.yaml` (integration passwords and API keys, alert channel tokens and webhook addresses, inbound webhook tokens, API widget header values, the SMTP and calendar passwords), which are encrypted at rest. If unset, a random key is generated on first start and kept beside the config (`config.key`); back it up with `config.yaml`. Set it to keep the key out of the volume (e.g. `openssl rand -base64 32`). To change it, set the new one and move the old one to `CONFIG_KEY_PREVIOUS` until the next save. |
| `CTRLCENTER_OIDC_CLIENT_SECRET` | no | The sign-in provider's client secret (Admin → Sign-in methods → Sign in with a provider), kept out of `config.yaml`; it wins over the stored one. |
| `CONFIG_KEY_PREVIOUS` | no | The `CONFIG_KEY` before the current one, accepted for reading while credentials move to the new key. |
| `CTRLCENTER_SMTP_PASS` | no | Overrides the email-alert SMTP password, so the secret can stay out of `config.yaml`. |
| `CTRLCENTER_CALDAV_PASS` | no | Overrides the private-calendar (CalDAV/WebDAV) password of the calendar widget with id `calendar` (the one a 2.x config migrates to), so that secret can stay out of `config.yaml` too. Other calendar widgets use only their own stored credentials. |
| *any name* | no | Referenced as `${NAME}` from an integration — any of its fields (URL, username, password, API key) — or from an API widget's address and header values, instead of holding the value, e.g. `apiKey: "${SONARR_4K_KEY}"`. Read on the server at use time; never shown in the admin or sent to a browser. `ADMIN_PASSWORD` and `SESSION_SECRET` can't be referenced. |
| `CTRLCENTER_QBITTORRENT_PASS`, `CTRLCENTER_SONARR_KEY`, `CTRLCENTER_RADARR_KEY`, `CTRLCENTER_ADGUARD_PASS`, `CTRLCENTER_TAUTULLI_KEY`, `CTRLCENTER_SEERR_KEY`, `CTRLCENTER_PORTAINER_KEY`, `CTRLCENTER_TRUENAS_KEY`, `CTRLCENTER_UNIFI_PASS` | no | The pre-3.0 per-service names. Each still overrides the password or key of the integration whose id is the service's name (the one a 2.x config migrates to, e.g. `sonarr`); further integrations of the type use `${…}` references instead. |
| `CTRLCENTER_WEATHER_API` | no | Base URL the *server* uses for weather requests (default `https://api.open-meteo.com`). Point it at a [self-hosted Open-Meteo](https://open-meteo.com/en/docs#self-hosting) instance to keep weather traffic on your own network; it must speak the same `/v1/forecast` API. A visitor who sets their own location still fetches from the public API client-side. |
| `CTRLCENTER_HOST_PROC` | no | Where the System stats widget looks for a host-mode `/proc` mount (default `/host/proc`). In a container the widget normally reports the *container's* cgroup-scoped CPU/memory; to show the host machine instead, bind-mount the host's `/proc` read-only — `-v /proc:/host/proc:ro` (compose: `- /proc:/host/proc:ro`) — and the widget switches to host mode automatically, no privileges needed. Disks are separate: a path must be mounted into the container to be measured. |
| `CTRLCENTER_ICON_CACHE_MAX_BYTES` | no | Cap, in bytes, on the on-disk cache of icons fetched from the icon CDN (stored beside your config). Default `67108864` (64 MB) — far more than any real dashboard uses. When the cap is exceeded, the least-recently-served icons are evicted (and simply re-fetched next time they're needed). Lower it on a very small data volume. |
| `LOG_LEVEL` | no | Server log verbosity: `debug`, `info` (default), `warn`, or `error`. Diagnostics — a timed-out weather/feed/calendar fetch, a rejected alert — are logged to the container's stdout/stderr. |
| `HSTS` | no | Set `1` to send `Strict-Transport-Security: max-age=31536000; includeSubDomains` on responses that arrived over HTTPS, for a reverse proxy that doesn't add the header itself. Never sent on plain HTTP. |
| `TRUSTED_PROXY_HOPS` | no | Number of trusted reverse proxies in front of the app, used to find the real client IP in `X-Forwarded-For` for login throttling. Default `1` (the app sits behind one reverse proxy). **Set `0` if the app is exposed directly** — the Docker image then throttles each client by its actual connection address; otherwise a client can spoof `X-Forwarded-For` to forge a fresh source IP per request and slip past the per-IP login throttle. A global attempt cap still applies as a backstop, but the per-IP limit is your first line of defense. (Run outside the image — `next start` — the app can't see connection addresses, so with `0` every client shares one limit.) |
| `TRUSTED_PROXIES` | no | Proxies that sit in front of the ones `TRUSTED_PROXY_HOPS` counts on some paths but not others, separated by commas: addresses, CIDR ranges, and `cloudflare` for Cloudflare's servers (its published ranges, bundled with the app). The address the hop count lands on is stepped past while it is one of these, to the one it reported. **Behind Cloudflare, set `cloudflare`**: otherwise the app takes Cloudflare's servers for the visitors, so each new one reads as a new address in the security alerts, and the login throttle counts them instead of the people behind them. Keep `TRUSTED_PROXY_HOPS` at the count of your own proxies, which also covers reaching the app on your network without Cloudflare. Default: none. |

## Development

Requires **Node.js 24+** (the version CI and the Docker image use).

```bash
npm install
npm run dev          # http://localhost:3000
```

The app reads/writes `config/config.yaml` relative to the project root in dev
(override with `CONFIG_PATH`). Put `ADMIN_PASSWORD` in `.env.local` to use the
admin UI locally.

```bash
npm run lint
npm run typecheck    # tsc --noEmit — next build compiles without checking types
npm test             # Vitest unit tests; npm run test:watch to watch
npm run build
```

Tests cover the config read/write + merge logic, schema validation, auth and
login throttling, and the pure helpers behind theming, weather, status, search
bangs, alerting, and the iCal/recurrence parser. After the build, `npm run
smoke` renders the key pages in Playwright Chromium and audits them with
axe-core, and `npm run smoke:webkit` repeats the sized-card keyboard checks in
Playwright WebKit (Safari's engine, `npx playwright-core install webkit`),
where a scrollable card is only reachable by Tab because the app makes it so;
CI runs both. The Chromium run splits into shards that run side by side, one
per four cores up to four (`SMOKE_SHARDS=1` runs it in one).

To see the Integrations page and every integration's own page with data,
without the services themselves, run `node scripts/fake-services.mjs`: it
serves invented sample data on port 4010 the way each service's API would, and
prints the integrations to add. The smoke run uses the same data for its
Integrations screenshots.

To see pages of the build as people meet them, `npm run look -- /admin/apps
/status` (after `npm run build`) serves it with the same sample data and
screenshots each page into `look/`, at a phone's and a desktop's width, in
light and dark, signed in as the admin (`--as member` or `--as visitor` for
the others).

`npm run screenshots` (after `npm run build`) retakes the screenshots above
into `docs/screenshots/`, or only those named (`npm run screenshots --
dashboard status`). It serves the build with the sample configuration in
`scripts/screenshots.yaml` and the sample services, and needs the internet:
the sample apps point at the projects' own sites, and the weather comes from
Open-Meteo.

Work lands on `develop`; `main` only advances by fast-forward when a release
is cut with `scripts/release.sh X.Y.Z`, whose `v*` tag push builds the image
and publishes the GitHub release. To contribute, start with
[CONTRIBUTING.md](CONTRIBUTING.md); the full workflow conventions — branching,
changelog, issue hygiene — live in [CLAUDE.md](CLAUDE.md).

### How it fits together

- [`lib/config/`](lib/config/) reads/writes `config.yaml`, validated by
  [`lib/schema.ts`](lib/schema.ts) (zod).
- [`lib/auth.ts`](lib/auth.ts) + [`proxy.ts`](proxy.ts) gate `/admin` with a
  signed-cookie session, enforced by the Next.js middleware (which also sets a
  per-request CSP nonce).
- `components/scenes/` are the animated backdrops; the theme builder lives in
  [`components/ThemeBuilder.tsx`](components/ThemeBuilder.tsx) and persists
  per-visitor prefs via [`components/PrefsProvider.tsx`](components/PrefsProvider.tsx).
  [`lib/theme-paint.ts`](lib/theme-paint.ts) is the one theme resolver: the
  no-flash inline script in the root layout is its source run in the browser,
  and the hydrated paint uses the same instance, so the two can't drift.
- [`instrumentation.ts`](instrumentation.ts) starts the background uptime poller
  ([`lib/status-poller.ts`](lib/status-poller.ts) → [`lib/status-history/`](lib/status-history/)),
  which also drives down/recovery [`alerts`](lib/alerts.ts).
- [`lib/calendar-fetch.ts`](lib/calendar-fetch.ts) fetches the iCal agenda
  feed (server-side, cached); [`lib/calendar.ts`](lib/calendar.ts) parses it
  (with recurrence expansion) and holds the client-safe display helpers;
  [`lib/search.ts`](lib/search.ts) resolves search bangs.
- [`lib/admin-nav.ts`](lib/admin-nav.ts) is the one list of the admin's pages:
  the sidebar, the page headings and the redirects from the addresses the
  old tabbed portal used are built from it. Each page is a route under
  `app/admin/(portal)/`, whose layout holds what the pages share
  (`components/admin/AdminContext.tsx`). The Overview's judgement of what
  needs attention is [`lib/admin-overview.ts`](lib/admin-overview.ts), and
  what an admin's search finds of the admin (the site bar's, or "Jump to a
  setting" with the site bar's field off) is [`lib/admin-search.ts`](lib/admin-search.ts).
- `app/api/` holds the admin CRUD/reorder routes plus `status`,
  `status/history` (the list, each service's detail with its outage log, and
  the admin's incident notes), and `health`.

## License

[MIT](LICENSE) © boostctrl
