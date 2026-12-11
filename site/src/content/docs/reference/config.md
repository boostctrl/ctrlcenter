---
title: config.yaml
description: Every section of CtrlCenter's config.yaml, with examples you can copy.
---

Everything you set up in the admin is saved in `config.yaml`, and you can edit either. CtrlCenter picks up a change to the file on the next page load, and keeps your comments when it saves.

You never have to open this file. It's here if you'd rather keep your setup as text. [Where it is](/reference/files/).

:::caution[Before you edit it]
- **A mistake leaves out only what it's in.** An app, bookmark, group, card, board, integration or account with a mistake is left out of the site, and a setting that isn't valid is read as its default. The admin's **Overview** says what was left out and why, and so does the log. Saving in the admin keeps what you wrote as it is, so fixing the line in the file brings it back.
- **Each section is in the file once.** To use an example from this page, add its lines to the section you have. A second `settings:` or `apps:` makes every page an error until you take it out.
:::

## The whole file

```yaml title="config.yaml"
schemaVersion: 3   # written for you

settings:          # the site: its name, checks, alerts, weather, theme
  title: Home
groups: []         # what apps and bookmarks are sorted into
apps: []
bookmarks: []
widgets:           # the cards
  - { id: greeting, type: greeting }
  - { id: apps, type: apps }
boards:            # the dashboards, and which cards are on each
  - id: home
    name: Home
    layout:
      sections:
        - { widget: greeting, span: 24 }
        - { widget: apps, span: 24 }
integrations: []   # connections to your services
themes: []         # changes to the theme gallery
```

Leave out any section and CtrlCenter uses its default. There's also `auth:`, which holds accounts. CtrlCenter writes that one, so [manage accounts in the admin](/guide/accounts/).

## Apps

```yaml title="config.yaml"
apps:
  - id: jellyfin
    name: Jellyfin
    subtitle: Movies and TV
    url: "https://media.example.com"
    icon: jellyfin
    group: media
    tags: [video]
  - id: postgres
    name: Database
    url: "http://192.168.1.10"
    checkType: tcp
    port: 5432
    onBoards: false
    private: true
```

| Setting | What it does |
| --- | --- |
| `id` | Any name that no other app has |
| `name`, `subtitle`, `url` | What the tile says, and what it opens |
| `icon` | A name from [dashboard-icons](https://github.com/homarr-labs/dashboard-icons), or an image's address |
| `group` | A group's `id` |
| `tags` | Words an Applications card can filter by |
| `private` | `true` hides it from people who aren't signed in |
| `audience` | Who sees it when it's private. [See below](#who-sees-what). |
| `onBoards` | `false` checks it without showing a tile |
| `mac`, `wakeAddress` | For [Wake-on-LAN](/guide/apps/#wake-on-lan) |

### How it's checked

These matter only when `statusChecks` is on.

| Setting | What it does |
| --- | --- |
| `monitor` | `false` doesn't check this app |
| `checkType` | `http` (the default), `keyword`, `json`, `tcp`, `dns`, `icmp` (ping), `tls` or `push` |
| `expectStatus` | For `http`: the codes that mean up, such as `"200-299, 401"`. Empty means any answer does. |
| `keyword` | For `keyword`: text the page must contain |
| `jsonQuery` | For `json`: what must be true, such as `$.status == "ok"` |
| `dnsName` | For `dns`: the name to ask the server for, such as `home.lan`; it's up only while the server gives it an address. Empty asks for `example.com`, and any answer counts. |
| `port` | For `tcp`: the port to try. For `dns`: the server's port, if not 53 |
| `certWarnDays` | Warn this many days before its certificate expires |
| `interval` | Minutes between checks, 1 to 60. For a push check, how often its job runs, up to 10080 (a week) |
| `timeout` | Seconds to wait for an answer, 1 to 60 |
| `retries` | Extra tries before it counts as down, 0 to 5 |

A `push` check needs an address that CtrlCenter makes, so set that one up in the admin. [What each check does](/guide/checks/).

## Bookmarks and groups

```yaml title="config.yaml"
groups:
  - { id: media, name: Media, icon: jellyfin, color: violet }
  - { id: shopping, name: Shopping }
bookmarks:
  - id: amazon
    name: Amazon
    url: "https://amazon.com"
    icon: amazon
    group: shopping
```

Groups show in the order listed. `color` is `violet`, `sky`, `emerald`, `amber` or `rose`. Bookmarks take `private` and `audience` too.

## Who sees what

An app, a bookmark or a board can be for everyone, for people who sign in, or for people you choose. Admins see everything.

```yaml title="config.yaml"
apps:
  - id: one
    name: For everyone
    url: "https://one.example.com"
  - id: two
    name: For anyone who signs in
    url: "https://two.example.com"
    private: true
    audience: { members: true }
  - id: three
    name: For Sam and the family group
    url: "https://three.example.com"
    private: true
    audience: { users: [sam], groups: [family] }
  - id: four
    name: For admins
    url: "https://four.example.com"
    private: true
```

:::caution
An app you add **in this file** is for everyone unless it says `private: true`. One you add in the admin starts out for people who sign in.
:::

A board uses `visibility: private` instead of `private: true`.

## Boards

The first board is the home page. Each of the others is at `/b/` and its `id`.

```yaml title="config.yaml"
widgets:
  - { id: greeting, type: greeting }
  - { id: headerCard, type: headerCard }
  - { id: apps, type: apps }
  - { id: todo, type: notes, title: To do, content: "- Renew the certificate" }
boards:
  - id: home
    name: Home
    layout:
      sections:
        - { widget: greeting, span: 16 }
        - { widget: headerCard, span: 8 }
        - { widget: apps, span: 24 }
  - id: lab
    name: Lab
    icon: proxmox
    visibility: private
    audience: { groups: [ops] }
    layout:
      sections:
        - { widget: todo, span: 12, height: 320 }
        - { widget: apps, span: 24, cards: 3 }
```

Cards fill each row from left to right. A row is 24 columns wide.

| On a board | What it does |
| --- | --- |
| `theme` | A theme from the gallery, just for this board |
| `kiosk` | `ambient` makes it a screen to read from across a room when opened [as a kiosk](/guide/boards/#a-board-as-a-kiosk): a large clock, the week as seven days, and the rest of the board in panels that take turns |

| On a card | What it does |
| --- | --- |
| `widget` | The card's `id`, from `widgets` |
| `span` | Its width in columns, 1 to 24 |
| `height` | Its height in pixels, 80 to 800 |
| `cards` | How many tiles fit across it, 1 to 4 |
| `hidden` | `true` keeps it off the page |
| `hideLabel` | `true` hides its heading |
| `space` | Extra space around it, in pixels: `{ top: 20, left: 10 }` |

## Widgets

A widget is a card. You can have several of each type, and the same one can be on several boards.

```yaml title="config.yaml"
widgets:
  - { id: family, type: calendar, url: "https://calendar.example.com/family.ics", homeView: month }
  - { id: news, type: feed, title: News, urls: ["https://example.com/feed.xml"], count: 8 }
  - id: dates
    type: countdown
    items:
      - { label: Domain renewal, date: "2027-03-01" }
  - id: clocks
    type: worldClocks
    items:
      - { label: Berlin, timeZone: Europe/Berlin }
  - { id: media, type: apps, title: Media, filter: { group: media } }
  - { id: jellyfin-tile, type: integration, integration: jellyfin }
  - id: nas
    type: api
    title: NAS
    url: "http://nas.example.com/api/pool"
    headers:
      - { name: Authorization, value: "Bearer ${NAS_TOKEN}" }
    display: gauge
    fields:
      - { label: Used, path: $.used_pct, unit: "%" }
    thresholds: { warn: 80, critical: 95 }   # direction: below, for a number that's bad when low
    alerts: true
```

| `type` | Its own settings |
| --- | --- |
| `greeting`, `clock`, `weather`, `status`, `favorites` | None |
| `headerCard` (clock, weather and status together) | `showClock` |
| `apps` | `title`, and `filter` by `group`, `tag` or `private` (`any`, `hide` or `only`) |
| `bookmarks` | `title`, and `filter` by `group` |
| `calendar` | `url`, `count`, `homeView` (`agenda` or `month`), `hideWhenEmpty`, `username`, `password` |
| `notes` | `title`, `content` |
| `feed` | `title`, `urls`, `count`, `summaries` |
| `countdown` | `title`, `items` with a `label` and a `date` |
| `worldClocks` | `title`, `items` with a `label` and a `timeZone` |
| `systemStats` | `title`, `disks` with a `label` and a `path` |
| `integration` | `integration` (its `id`), `visibility` (`admin` or `public`) |
| `api` | `title`, `url`, `method`, `headers`, `body`, `display` (`stat`, `gauge`, `kv` or `list`), `fields`, `list`, `max`, `refresh`, `thresholds`, `alerts`, `visibility` |

## Integrations

[Each integration's page](/integrations/) has an example to copy. These settings work with all of them:

| Setting | What it does |
| --- | --- |
| `id` | Any name that no other integration has |
| `type` | The service |
| `name` | What you call it. Useful with two of a kind. |
| `enabled` | `false` switches it off |
| `url` | Its address, from CtrlCenter's server |
| `apiKey`, or `username` and `password` | How to sign in |
| `alertOn` | Which problems to alert about |
| `alertAfter` | Minutes to wait first, such as `{ stalled: 45 }` |

And these with some:

| Setting | Works with | What it does |
| --- | --- | --- |
| `allowActions` | Portainer, Docker, Seerr, qBittorrent | Allows actions from the dashboard |
| `allowInsecureTls` | UniFi, Pi-hole | Accepts a self-signed certificate |
| `offlineAllowed` | UniFi | How many devices can be offline before it's a problem |
| `guards` | Gluetun | The `id` of the qBittorrent behind it, or `false` |
| `portsHost` | Docker | The address its containers' ports are reached at |
| `webhook` | Sonarr, Radarr, Seerr | Its own [inbound webhook](/guide/inbound-webhooks/): `enabled`, its `token`, and the `url` a report's "Open in" link leads to. Set it up in the admin, which makes the token. |

## Themes

The gallery people pick a theme from. The built-in ones are in it unless you hide them.

```yaml title="config.yaml"
themes:
  - { key: Tide, builtin: Tide, name: Surf }         # a built-in, renamed
  - { key: Outrun, builtin: Outrun, hidden: true }   # a built-in, hidden
  - key: custom-lab                                  # one of your own
    name: Lab
    design: console
    scene: grid
    dark: { background: "#06070d", foreground: "#f4f4f6", accentFrom: "#22c55e", accentTo: "#22d3ee" }
    light: { background: "#eceef3", foreground: "#181b24", accentFrom: "#15803d", accentTo: "#0e7490" }
```

One of your own needs a `key` no other has, a `name`, and the colors for `dark` and `light`. It can also take `design`, `scene`, `wallpaper`, `status`, `font`, `headingFont` and `tune`, as in [a theme's settings](#theme).

## Settings

### The basics

```yaml title="config.yaml"
settings:
  title: Home
  timezone: America/Chicago
  siteUrl: "https://home.example.com"
  statusChecks: true
  statusInterval: 5
  statusDefaultRange: d1
```

| Setting | What it does |
| --- | --- |
| `title` | The name in the browser tab |
| `favicon` | The icon in the browser tab |
| `timezone` | The site's time zone, such as `Europe/Berlin` |
| `siteUrl` | Where you open CtrlCenter, for links in alerts |
| `statusChecks` | `true` checks your apps |
| `statusInterval` | Minutes between checks, 1 to 60 |
| `statusDefaultRange` | What the status page opens on: `h1`, `d1`, `d30` or `d90` |
| `visitorTheming` | What people can change about the look: `all`, `packs` (pick a theme) or `none` |
| `siteBar` | The bar at the top: `backdrop` (`fade` or `toolbar`) and `searchAlign` (`left`, `center` or `right`) |
| `layout` | For every board: `scale` (70 to 150 percent), `gap` and `topGap` (pixels) |
| `mcp` | `{ enabled: true }` turns on the [MCP endpoint](/reference/api/#from-an-ai-assistant) |

### Weather and search

```yaml title="config.yaml"
settings:
  weather:
    enabled: true
    latitude: 41.8781
    longitude: -87.6298
    place: Chicago
    units: imperial      # or metric
    ipLocation: true     # guess a first-time visitor's place
  search:
    engine: duckduckgo   # or google, bing, brave, custom
    bangs:
      - { key: docs, url: "https://docs.example.com/search?q=%s" }
```

For a `custom` engine, set `customUrl` with `%s` where the search goes. `field: false` hides the search field.

### Alerts

```yaml title="config.yaml"
settings:
  alerts:
    enabled: true
    confirmations: 2     # failed checks in a row before an alert
    channels:
      - id: discord
        type: webhook
        format: discord  # or generic, slack, ntfy
        url: "https://discord.com/api/webhooks/…"
      - id: phone
        type: telegram
        token: "123456:ABC…"
        chatId: "987654"
        onRecovery: false
        apps: [jellyfin, "integration:truenas", "widget:nas"]
        quiet: { enabled: true, start: "23:00", end: "07:00", hold: [warnings, webhooks] }
      - id: mail
        type: email
        smtp:
          host: smtp.example.com
          port: 587
          user: ctrlcenter
          from: ctrlcenter@example.com
          to: you@example.com
```

| `type` | What it needs |
| --- | --- |
| `webhook` | `url`, `format` |
| `email` | `smtp`. Set `secure: true` for port 465. |
| `telegram` | `token`, `chatId` |
| `gotify` | `url`, `token` |
| `pushover` | `token`, `userKey` |
| `apprise` | `url` |

Every channel also takes `onDown`, `onRecovery`, `onWarning`, `onWebhooks` and `onSecurity` (all `true`), `apps` (only these), `quiet`, and `rich: false` for one-line messages.

`members: { enabled: true }`, beside `channels`, gives everyone who signs in [notifications of their own](/guide/alerts/#members-notifications). Its `emailChannel` is the `id` of the email channel they can be sent through.

### Theme

Themes are much easier to build in the admin, which shows you each choice. [More on themes](/guide/themes/).

```yaml title="config.yaml"
settings:
  theme:
    mode: system         # or light, dark
    design: glass
    scene: aurora
    font: jakarta
    accentFrom: "#a78bfa"
    accentTo: "#22d3ee"
    sceneIntensity: 60
    wallpaper: { src: /backgrounds/linen.svg, fit: tile }
```

Or one theme by day and another by night. While it's on, it's used instead of `theme`:

```yaml title="config.yaml"
settings:
  themeSchedule:
    enabled: true
    mode: sun            # or fixed, with dayStart and nightStart
    day: Daybreak
    night: Observatory
```

| In `theme` | What it does |
| --- | --- |
| `mode` | `system`, `light` or `dark` |
| `design` | How cards look: `glass`, `aero`, `flat`, `soft`, `minimal`, `bold`, `cyber`, `clay`, `frost`, `outline`, `paper`, `gradient`, `aura`, `emboss`, `carve`, `stripe`, `sketch` or `console` |
| `scene` | What's behind them: `aurora`, `abyss`, `nebula`, `grid`, `starfield`, `waves`, `rays`, `traces`, `dots`, `horizon`, `orbit`, `peaks`, `rain`, `fireflies`, `blueprint`, `prisms`, `petals`, `comets`, `topography`, `snow`, `embers`, `bokeh`, `beams`, `bubbles`, `glyphs` or `none` |
| `sceneIntensity`, `sceneMotion` | How strong the scene is (0 to 100), and how it moves: `normal`, `calm` or `off` |
| `wallpaper` | A picture: its `src`, then `blur` (0 to 40), `dim` (0 to 100) and `fit` (`cover`, `contain` or `tile`). A value out of range leaves the whole wallpaper out. `src` is a web address, a pattern (`/backgrounds/` and `linen.svg`, `hatch.svg`, `honeycomb.svg`, `grain.svg` or `vignette.svg`), or one you've uploaded (`/api/icons/` and its name in the `uploads` folder). |
| `font`, `headingFont` | `jakarta`, `inter`, `poppins`, `nunito`, `lora`, `jetbrains`, `outfit`, `grotesk`, `manrope`, `rubik`, `playfair` or `quicksand` |
| `accentFrom`, `accentTo` | The accent colors. The same one twice is a solid color. |
| `background`, `foreground` | The page and its text. Set both. |
| `status` | Colors for `up`, `down`, `warning` and `info`. Set all four. |
| `density` | `compact`, `comfortable` or `spacious` |
| `tune` | Changes to the design, as a percentage of its own: `{ radius: 100, border: 100, blur: 100, shadow: 100, fill: 100, glow: 100 }`. Set all six. `radius`, `blur` and `shadow` go up to 200, `border`, `fill` and `glow` to 300. |

Light mode can differ. Add `Light` to the name of any of these but `mode`: `sceneLight`, `backgroundLight`.

In `themeSchedule`, `dayStart` and `nightStart` are times such as `"07:00"`, and `dayMode` and `nightMode` can be `light`, `dark` or `system` (the viewer's own).

### Set up in the admin

These are settings too, but they hold secrets or ids that CtrlCenter makes, so use the admin: `announcement` and `statusAnnouncements` ([announcements](/guide/announcements/)), `webhooks` ([inbound webhooks](/guide/inbound-webhooks/)), and `signIn` ([sign-in methods](/guide/accounts/)).

You may also see `integrationOrder`, `setupComplete`, `setupStep` and `settingsButton`, which CtrlCenter keeps for itself. Leave those as they are.
