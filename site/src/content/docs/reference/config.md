---
title: config.yaml
description: Every section of CtrlCenter's config.yaml, with examples you can copy.
---

Everything you set up in the admin is saved in `config.yaml`, and you can edit either. CtrlCenter picks up a change to the file on the next page load, and keeps your comments when it saves.

You never have to open this file. It's here if you'd rather keep your setup as text. [Where it is](/reference/files/).

:::caution[Before you edit it]
- **A mistake leaves out only what it's in.** An app, bookmark, group, card, board, integration or account with a mistake is left out of the site, and a setting that isn't valid is read as its default. The admin's **Overview** says what was left out and why, and so does the log. Saving in the admin keeps what you wrote as it is, so fixing the line in the file brings it back.
- **A name this version doesn't know does nothing.** It may be a newer version's, or misspelled. The Overview and the log name it, and ask "did you mean …?" when it's close to a name that exists. Saving in the admin keeps it in the file. A backup you export leaves it out.
- **An app's id is its own, and a board names cards by theirs.** The Overview and the log say when two apps have the same id, or a board names a card that isn't there, and where in the file. Nothing is changed for you.
- **Each section is in the file once.** To use an example from this page, add its lines to the section you have. A second `settings:` or `apps:` makes every page an error until you take it out.
:::

## Help from your editor

Put this line at the top of the file, and an editor that reads YAML schemas suggests each key as you type, says what it does in this page's words, and marks what CtrlCenter wouldn't read. In VS Code, that takes the YAML extension by Red Hat.

```yaml title="config.yaml"
# yaml-language-server: $schema=https://boostctrl.github.io/ctrlcenter/config.schema.json
schemaVersion: 3
```

CtrlCenter keeps the line when it saves. [The schema](/config.schema.json) is the latest release's, so on an older version it also suggests keys yours doesn't have yet.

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
fonts: []          # the fonts you uploaded
```

Leave out any section and CtrlCenter uses its default. There's also `auth:`, which holds accounts. CtrlCenter writes that one, so [manage accounts in the admin](/guide/accounts/). Its `permissions` say [what people see](#what-they-see-on-it).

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
| `name`, `subtitle`, `url` | What the tile says, and what it opens. Only a `push` check can go without a `url`, and then it has no tile. |
| `icon` | A name from [Dashboard Icons](https://github.com/homarr-labs/dashboard-icons) (`plex`), one from [selfh.st/icons](https://selfh.st/icons/) after `sh-` (`sh-plex`), one from [Material Design Icons](https://pictogrammers.com/library/mdi/) after `mdi-` (`mdi-printer`), or an image's address |
| `group` | A group's `id` |
| `tags` | Words an Applications card can filter by |
| `private` | `true` hides it from people who aren't signed in, and so does anything but `true` or `false` |
| `audience` | Who sees it when it's private. [See below](#who-sees-what). |
| `onBoards` | `false` checks it without showing a tile |
| `integration`, `figures`, `figuresFor` | The figures its card shows. [See below](#figures-on-its-card). |
| `mac`, `wakeAddress` | For [Wake-on-LAN](/guide/apps/#wake-on-lan) |

### Figures on its card

An app's card can show a row of figures from the [integration](#integrations) that reads the same service.

```yaml title="config.yaml"
apps:
  - id: movies
    name: Movies
    url: "https://movies.example.com"
    integration: radarr
    figures: [upcoming, imported, response]
    figuresFor: members
```

| Setting | What it does |
| --- | --- |
| `integration` | The `id` of an integration. Disconnecting it takes these settings off the app. |
| `figures` | Up to four, in the order they show. Leave it out for the kind's first three. |
| `figuresFor` | `admin` (the default), `members` or `public`. What each of them is shown also depends on [their permissions](#what-they-see-on-it). |

`response` is how long the app's own check took. It works with every kind, or with no `integration` at all, and visitors never get it. The rest depend on the kind: [its integration's page](/integrations/) lists them, under *On an app's card*.

The card's dot is amber while the integration has something to fix or worth a look, for those its figures are for, and an admin's card has a *Details* link to it, where anyone else's says why in a few words. Red is still an app whose own check fails, which the status page, uptime and alerts go by.

### How it's checked

These matter only when `statusChecks` is on.

| Setting | What it does |
| --- | --- |
| `monitor` | `false` doesn't check this app |
| `checkType` | `http` (the default), `keyword`, `json`, `tcp`, `dns`, `icmp` (ping), `tls` or `push` |
| `checkUrl` | Where the check asks, such as `http://192.168.1.20:2283`, when that isn't the app's `url`. Only admins see it. |
| `expectStatus` | For `http`: the codes that mean up, such as `"200-299, 401"`. Empty means any answer does. |
| `keyword` | For `keyword`: text the page must contain |
| `jsonQuery` | For `json`: what must be true, such as `$.status == "ok"` |
| `dnsName` | For `dns`: the name to ask the server for, such as `home.lan`; it's up only while the server gives it an address. Empty asks for `example.com`, and any answer counts. |
| `port` | For `tcp`: the port to try. For `dns`: the server's port, if not 53 |
| `certWarnDays` | Warn this many days before its certificate expires |
| `interval` | Minutes between checks, 1 to 60. For a push check, how often its job runs, up to 10080 (a week) |
| `timeout` | Seconds to wait for an answer, 1 to 60 |
| `retries` | Quick extra tries within each check, 0 to 5: a check fails once they all have. `confirmations`, under [Alerts](#alerts), counts whole checks, so `retries: 2` and `confirmations: 2` take six failed tries before an alert. |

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

### What they see on it

Who gets a board, an app or a tile is its own setting. What they see on it, and which pages they can open, comes from a set of permissions: one for everyone, one for members (anyone signed in), and one for a group of accounts if you give it one.

```yaml title="config.yaml"
auth:
  permissions:
    everyone: [counts, calendarPage, readingPage]
    members: [mediaPage, playing, health]
    groups:
      friends: [playing]     # a set of its own, added to what members have
      kids: everyone         # or everyone, or members: nothing added
```

| Permission | What it gives | Who has it unless you change it |
| --- | --- | --- |
| `counts` | A service's counts and states, on an integration tile or a card of Home Assistant's sensors they get, and an app's card with [figures](#figures-on-its-card) for them | Everyone |
| `calendarPage` | The calendar page | Everyone |
| `readingPage` | The reading page | Everyone |
| `mediaPage` | [The Media page](#the-media-page), its cards, and what's coming on the calendar | Members |
| `playing` | What's playing on Plex, Jellyfin, Emby, Tautulli, Audiobookshelf or Navidrome: the titles, never who's watching or listening | Members |
| `health` | How many problems a service such as Sonarr reports, and amber on a tile with something worth a look. A few, such as Proxmox, have what's wrong among their `counts` | Members |

Members have what everyone has too, and someone in several groups gets what any of them gives. An empty list, `[]`, gives nothing; a set you leave out is as the table says. Admins see everything, and no set can give anyone else a server's name or address, an error message, a setting or an action. A name CtrlCenter doesn't know gives nothing, and the admin's Overview says so.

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
        - { widget: jobs, span: 12, area: later }
        - { widget: dates, span: 12, area: later }
      areas:
        - { id: later, title: For later, collapsed: true }
      phone:
        - { widget: apps }
        - { widget: todo, hidden: true }
```

Cards fill each row from left to right. A row is 24 columns wide.

| On a board | What it does |
| --- | --- |
| `theme` | A theme from the gallery, just for this board |
| `layout.sections` | Its cards, in order |
| `layout.areas` | Optional: its [sections](/guide/boards/#sections), each with an `id`, a `title` and, to start closed, `collapsed: true`. A card is in one when its row's `area` is that `id`. A section with no card isn't kept |
| `layout.phone` | Optional: the order on a screen under 1024 pixels wide, where cards are in one column, or two on a tablet held upright. Each row is a card's `widget`, with `hidden: true` to leave it out there. Cards it doesn't list come after. Without it, a phone follows `sections`. A kiosk always does |
| `kiosk` | `ambient` makes it a screen to read from across a room when opened [as a kiosk](/guide/boards/#a-board-as-a-kiosk): a large clock, the week as seven days, and the rest of the board in panels that take turns |

| On a card | What it does |
| --- | --- |
| `widget` | The card's `id`, from `widgets` |
| `span` | Its width in columns, 1 to 24 |
| `height` | Its height in pixels, 80 to 800 |
| `cards` | How many tiles fit across it, 1 to 4 |
| `hidden` | `true` keeps it off the page |
| `hideLabel` | `true` hides its heading |
| `area` | The `id` of the section it's in, from the board's `areas` |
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
  - id: house
    type: sensors
    title: Around the house
    integration: homeassistant
    entities:
      - { id: lock.front_door }
      - { id: sensor.living_room_temperature, name: Living room }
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
| `greeting`, `favorites` | None |
| `clock` | `seconds` (whether it counts them; on unless you say) |
| `headerCard` (clock, weather and status together) | `showClock`, `seconds` |
| `weather` | `show` (`now`, `hours` or `days`: what it has with the weather now; a wide card has both hours and days), `hours` (`6` or `12`), `days` (`3`, `5` or `7`, with today) |
| `sky` (sunrise and sunset, the moon and public holidays) | `title`, `parts` (any of `sun`, `moon` and `holidays`; all of them unless you say). The place is `settings.weather`'s and the country [`settings.calendarPage`](#the-calendar-page)'s. |
| `status` | `title`, `view` (`summary`, one line, or `list`, each app with its uptime), `range` (the list's uptime over `d1`, `d7` or `d30`), and `filter` by `group` and `tag`, or by `apps`, a list of their ids that stands in place of both |
| `attention` (what's down or worth a look, across the apps and the integrations, and for an admin the alert channels) | `title`, `visibility` (`admin`, unless you say `members` or `public`) |
| `apps` | `title`, and `filter` by `group`, `tag` or `private` (`any`, `hide` or `only`) |
| `bookmarks` | `title`, and `filter` by `group` |
| `calendar` | `url`, `name` (the card's heading, and what the calendar page calls it), `count` (how many the list has; a wide card is the next seven days), `homeView` (`agenda` or `month`), `sources` (what it shows beside its events: any of `holidays`, `notices`, `countdowns`, `episodes` and `movies`; the first two unless you say), `hideWhenEmpty`, `username`, `password` |
| `notes` | `title`, `content` |
| `todo` (a to-do list, filled in on the board) | `title`. What's on it is kept beside the file, in [`todo/`](/reference/files/#whats-in-it). |
| `feed` | `title`, `urls`, `count`, `summaries`, `pictures`, `reading` (on the Reading page: `shown`, `noPictures` or `hidden`) |
| `countdown` | `title`, `items` with a `label` and a `date` |
| `worldClocks` | `title`, `items` with a `label` and a `timeZone`, `seconds` |
| `systemStats` | `title`, `parts` (any of `cpu`, `load`, `temperature`, `memory`, `disks`, `network` and `uptime`; `cpu`, `memory` and `disks` unless you say), `disks` with a `label` and a `path`. The temperature is in the viewer's own units |
| `embed` (another page in a frame) | `title`, `url`, `allow` (what the page may do: any of `scripts`, `storage`, which is its cookies too, `forms` and `popups`, which is opening new tabs; nothing unless you say). An `http(s)` address by name or IPv4, without a password in it. Its height is the row's on the board. |
| `mediaAdded`, `mediaEpisodes`, `mediaFilms` ([the Media page's](#the-media-page) rows as cards) | None |
| `integration` | `integration` (its `id`), `visibility` (`admin`, `members` or `public`), `view` (`glance`, its tile, or [`list`](#an-integrations-list)) |
| `sensors` (what entities of a Home Assistant say) | `title`, `integration` (its `id`), `entities` (up to 12, in order: each an `id`, such as `lock.front_door`, and a `name` of your own if you like), `visibility` (`admin`, unless you say `members` or `public`: whoever sees the card sees every state on it, a lock's too). A temperature is in the viewer's own units |
| `api` | `title`, `url`, `method`, `headers`, `body`, `display` (`stat`, `gauge`, `kv` or `list`), `fields` (each a `label`, a `path` and a `unit`, or a `format` in the unit's place), `list` (its `path`, and each item's `label`, `value` and `format`), `max`, `refresh`, `thresholds`, `alerts`, `visibility` (`admin`, unless you say `members` or `public`) |

A `title` can be 60 characters on `sky`, `status`, `attention`, `todo`, `sensors`, `apps`, `bookmarks`, `embed` and `api`, and so can a sensor's `name`: a longer one is left out, and the log says so. A calendar's `name` is cut at 40.

A `format` on an `api` card's value is `bytes`, `rate` (bytes a second), `percent`, `duration` (seconds), `date` or `since` (how long ago a date was). Leave it out and the value shows as it comes, as does one that isn't of that kind. `thresholds` and `max` go by the number as it comes, and a `date` or `since` has none.

A `path` on an `api` card starts at the whole response, `$`, and follows its names: `$.pool.used_pct`, or `$["disk usage"]` where a name has a space in it. `$.due_products.length` counts a list. `$.due_products[0].name` takes a value from the first item in one, counting from 0. In a `list`, an item's `label` and `value` start from the item, so `$.tags.length` counts the tags of each.

```yaml title="config.yaml"
widgets:
  - id: pantry
    type: api
    title: Pantry
    url: "http://pantry.example.com/api/stock"
    display: kv
    fields:
      - { label: Due soon, path: $.due_products.length }
      - { label: First, path: "$.due_products[0].name" }   # in quotes, for its brackets
```

### An integration's list

With `view: list`, an `integration` card at least 8 columns wide (a third of the board) is a list under a heading. A narrower one is its tile, and the list on a phone; another kind of integration's is its tile.

```yaml title="config.yaml"
widgets:
  - { id: playing, type: integration, integration: jellyfin, visibility: members, view: list }
```

| Integration | Its list | Who gets it |
| --- | --- | --- |
| Plex, Jellyfin, Emby, Tautulli, Audiobookshelf, Navidrome | What's playing, up to 5. On Plex, Jellyfin and Tautulli an admin also sees who's watching, on what and how far they are. | Whoever has [`playing`](#what-they-see-on-it) |
| Sonarr, Radarr | The next 5 in the coming two weeks, without the films that are here already | Admins, and members who may see it on the calendar: those with [`mediaPage`](#what-they-see-on-it), while this one feeds [the Media page](#the-media-page) |
| Proxmox VE | Its nodes, then the guests using the most CPU, up to 8 in all | Admins |
| Unraid | The array, parity, and up to 8 disks, those with a problem, hot or nearly full first | Admins |
| Docker, Portainer | Up to 8 containers that are stopped, paused or unhealthy, or that keep restarting, or a line saying all are running | Admins |

Anyone else the card is for gets the tile.

### Who sees a card

Any widget can have a `visibility`, on every board it's on: `public` (everyone who can open the board), `members` (anyone signed in) or `admin`.

```yaml title="config.yaml"
widgets:
  - { id: chores, type: notes, title: Chores, content: "- Take the bins out", visibility: members }
```

Leave it out and a card is `public`, but for `integration`, `sensors`, `attention` and `api`, which are `admin`. A word CtrlCenter doesn't know is `admin` too.

It only takes people away. A card never shows anyone what [their permissions](#what-they-see-on-it), an app's own setting or the board's wouldn't. Nobody else is sent what's on it, or told that it's there: a calendar's events and a feed's stories aren't on their calendar and reading pages either, and a board with no card for them isn't in their menu. The apps and bookmarks on a card go by [their own setting](#who-sees-what), so search still finds them.

### A card's look

Any widget can have a `look` of its own, on every board it's on. Leave a part out and it's as the theme has it.

```yaml title="config.yaml"
widgets:
  - id: clock
    type: clock
    look: { fill: none, border: none, accent: sky }
  - { id: media, type: apps, title: Media, look: { title: large } }
```

| Part of `look` | Choices | What it does |
| --- | --- | --- |
| `fill` | `solid`, `glass`, `none` | The card's background. With `none`, what's in it stands on the page. |
| `border` | `none` | Takes the card's border away |
| `accent` | `violet`, `sky`, `emerald`, `amber`, `rose` | The color of its heading (a clock's time, a weather card's temperature), its meters, and anything the theme draws in its accent |
| `title` | `small`, `large` | The size of its heading. To hide it on one board, use that board's `hideLabel`. |

A grid of cards, such as `apps`, wears it on each card. The `greeting` has no card, so it takes only an `accent`.

## Integrations

[Each integration's page](/integrations/) has an example to copy. These settings work with all of them:

| Setting | What it does |
| --- | --- |
| `id` | Any name that no other integration has |
| `type` | The service |
| `name` | What you call it. Useful with two of a kind. |
| `enabled` | `false` switches it off |
| `url` | Its address, from CtrlCenter's server |
| `openUrl` | Where its *Open* leads in a browser, such as `https://sonarr.example.com`. Left out, it's the matching app's address, or else `url`. |
| `apiKey`, or `username` and `password` | How to sign in |
| `alertOn` | Which problems to alert about |
| `alertAfter` | Minutes a problem lasts before its alert, such as `{ stalled: 45 }`, or `{ health: 5 }` for a [lighter integration](/guide/integrations/#lighter-integrations) |
| `alertOver` | How many there can be before an alert about a count, such as Seerr's requests waiting: `{ waiting: 10 }` |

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

One of your own needs a `key` no other has, a `name`, and the colors for `dark` and `light`. It can also take `design`, `scene`, `wallpaper`, `status`, `font`, `headingFont`, `typography`, `density`, `icons` and `tune`, as in [a theme's settings](#theme), and `fontLight`, `headingFontLight` and `typographyLight` for its light look. A theme without a `font`, a `headingFont`, a `density` or `icons` is worn in the site's own. The type settings go together: a theme with no `typography` is worn in the site's own, and one with it has standard whatever it leaves out, so `typography: {}` is a theme in standard type on a site that isn't. `icons` work the same way. The site's own are the ones under `settings.theme`, or under its `ownType` while its default theme's are in their place.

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
  statusStyle:
    boards: border
    page: pill
```

| Setting | What it does |
| --- | --- |
| `title` | The name in the browser tab |
| `favicon` | The icon in the browser tab |
| `timezone` | The site's time zone, such as `Europe/Berlin` |
| `timeFormat` | How times are written: `12h` (9:00 PM, unless you say) or `24h` (21:00). Each person can choose their own in Preferences |
| `weekStart` | The day the calendar's weeks start on: `sunday` (unless you say) or `monday`. Each person can choose their own in Preferences |
| `openApps` | Where apps, bookmarks and searches of the web open: `new-tab` (unless you say) or `same-tab`. Each person can choose their own in Preferences |
| `siteUrl` | Where you open CtrlCenter, for links in alerts |
| `hideFromSearchEngines` | `true` asks search engines not to list the site or follow its links. A new install has it on |
| `statusChecks` | `true` checks your apps |
| `statusInterval` | Minutes between checks, 1 to 60 |
| `statusDefaultRange` | What the status page opens on: `h1`, `d1`, `d7`, `d30` or `d90` |
| `statusStyle` | How it shows that an app is up or down. `boards`: `dot` (unless you say), `border`, `ring`, `pill`, `bar` or `glow`. `page`, for the Status page: `dot` (unless you say), `pill` or `bar` |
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

### The calendar page

The [calendar page](/guide/pages/) shows the calendars on your boards, your countdowns and your announcements, with each date's weather, sun and moon. This adds public holidays to it.

```yaml title="config.yaml"
settings:
  calendarPage:
    holidays: us           # or au, ca, ie, nz, uk, za
```

`holidays` is the country whose public holidays are on the page: `au` (Australia), `ca` (Canada), `ie` (Ireland), `nz` (New Zealand), `uk` (United Kingdom), `us` (United States) or `za` (South Africa). Leave it out for none. They're a country's national days off, worked out on your server with no request.

What Sonarr and Radarr have coming is on the calendar too, once [the Media page](#the-media-page) is on: for the people who can open that page, from the Sonarrs and Radarrs in `media.integrations`. There each is its title and its time, with an episode's number and name or how a film comes out, and its details say no more: no poster, and nothing that names a server.

### The Media page

```yaml title="config.yaml"
settings:
  media:
    enabled: true
    who: members         # or everyone, visitors who aren't signed in too
    integrations: [plex, jellyfin, sonarr, radarr]
    leaveOut:            # libraries that don't feed it
      - { integration: plex, library: "5", name: Home videos }
```

The page at `/media` shows the household what was added lately on Plex and Jellyfin, this week's episodes from Sonarr and the films coming from Radarr, with their posters. It's off until `enabled` is `true`. `who` is who else sees it: `members` (everyone signed in, the default) or `everyone`; an admin always does. While it's for `members`, someone who isn't signed in and opens `/media` is asked to sign in, and comes back to it. Once `auth.permissions` has a set for `everyone`, [`mediaPage`](#what-they-see-on-it) in it decides instead, and CtrlCenter keeps `who` in step. `integrations` lists the [integrations](#integrations) that feed it, by `id`: only a Plex, Jellyfin, Sonarr or Radarr counts, while it's switched on and has an address. With none of them, the menu doesn't offer the page, and nobody but an admin can open it.

`leaveOut` lists the Plex and Jellyfin libraries that don't feed it: the `integration` each is on, and `library`, the server's own id for it, which stays the same when the library is renamed. `name` is only for whoever reads the file. Choose them on **Admin → General**, which fills in the ids. A library made later feeds the page until it's left out too.

It only reads: there's nothing to press, and it shows no file paths and no server's name or address. Its posters come through CtrlCenter, which fetches each one from the integration that listed it, so the browser never reaches the media server. While it's off, or for members and nobody's signed in, the page and its posters answer as if they weren't there.

Each of its rows can be a widget on a board too: `mediaAdded` (added lately), `mediaEpisodes` (this week's episodes) and `mediaFilms` (the films coming). They go by the settings above, not the board's: whoever can't open the page gets the board without them, and so does everyone but an admin while the page is off or nothing feeds that row.

### Alerts

```yaml title="config.yaml"
settings:
  alerts:
    enabled: true
    confirmations: 2     # failed checks in a row before an alert, each with all its retries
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
| `design` | How cards look: `glass`, `aero`, `frost`, `gradient`, `flat`, `leaf`, `stripe`, `bold`, `cyber`, `console`, `minimal`, `outline`, `frame`, `corners`, `sketch`, `soft`, `clay`, `emboss`, `carve`, `aura`, `bevel`, `metal`, `paper`, `stack`, `press` or `poster` |
| `scene` | What's behind them: `aurora`, `abyss`, `nebula`, `grid`, `starfield`, `waves`, `rays`, `traces`, `dots`, `horizon`, `orbit`, `peaks`, `rain`, `fireflies`, `blueprint`, `prisms`, `petals`, `comets`, `topography`, `snow`, `embers`, `bokeh`, `beams`, `bubbles`, `glyphs`, `vellum`, `wash`, `graph`, `noise` or `none` |
| `sceneIntensity`, `sceneMotion` | How strong the scene is (0 to 100), and how it moves: `normal`, `calm` or `off` |
| `wallpaper` | A picture: its `src`, then `blur` (0 to 40), `dim` (0 to 100) and `fit` (`cover`, `contain` or `tile`). A value out of range leaves the whole wallpaper out. `src` is an `https://` address, a pattern (`/backgrounds/` and `linen.svg`, `hatch.svg`, `honeycomb.svg`, `grain.svg` or `vignette.svg`), or one you've uploaded (`/api/icons/` and its name in the `uploads` folder). |
| `font`, `headingFont` | The typeface of the text, and of the headings when they have one of their own: one of [the fonts](#fonts) below |
| `accentFrom`, `accentTo` | The accent colors. The same one twice is a solid color. |
| `background`, `foreground` | The page and its text. Set both. |
| `status` | Colors for `up`, `down`, `warning` and `info`. Set all four. |
| `density` | `compact`, `comfortable` or `spacious`. A default theme with its own puts that here while it's the default |
| `typography` | How the type is set, [below](#type-settings): `{ textSize: large, headingWeight: bold, headingSpacing: wide, headingCase: smallcaps, numberFont: jetbrains }`. Leave out what you don't change. |
| `icons` | How the icons of apps, bookmarks and integrations are drawn, in dark and light: `{ color: mono, shape: circle, size: large }`. `color` is `original`, `mono` or `accent`; `shape`, what's behind every one, is `none`, `circle`, `rounded` or `squircle`; `size` is `small`, `standard` or `large`. What you leave out is as CtrlCenter draws it: without a `shape`, a gray tile on an app's card and nothing beside a bookmark. |
| `tune` | Changes to the design, as a percentage of its own: `{ radius: 100, border: 100, blur: 100, shadow: 100, fill: 100, glow: 100 }`. Set all six. `radius`, `blur` and `shadow` go up to 200, `border`, `fill` and `glow` to 300. |
| `ownType` | Written by CtrlCenter, not by hand: the site's own `font`, `headingFont`, `typography` and `density`, light mode's too, and its `icons`, while a theme's are in their place above. They come back when another theme is chosen. It's absent when the site wears its own. |

Light mode can differ. Add `Light` to the name of any of these but `mode` and `icons`: `sceneLight`, `backgroundLight`.

In `themeSchedule`, `dayStart` and `nightStart` are times such as `"07:00"`, and `dayMode` and `nightMode` can be `light`, `dark` or `system` (the viewer's own).

#### Fonts

`font` and `headingFont` each take one of these. Without a `headingFont`, the headings are in the text's font.

| Kind | Fonts |
| --- | --- |
| Sans | `atkinson` (Atkinson Hyperlegible Next), `dmsans` (DM Sans), `figtree` (Figtree), `plex` (IBM Plex Sans), `inter` (Inter), `lexend` (Lexend), `manrope` (Manrope), `outfit` (Outfit), `jakarta` (Plus Jakarta Sans), `poppins` (Poppins), `publicsans` (Public Sans), `rubik` (Rubik), `sourcesans` (Source Sans 3), `grotesk` (Space Grotesk), `worksans` (Work Sans) |
| Serif | `crimson` (Crimson Pro), `garamond` (EB Garamond), `fraunces` (Fraunces), `lora` (Lora), `merriweather` (Merriweather), `playfair` (Playfair Display), `sourceserif` (Source Serif 4) |
| Rounded | `comfortaa` (Comfortaa), `fredoka` (Fredoka), `nunito` (Nunito), `quicksand` (Quicksand) |
| Mono | `firacode` (Fira Code), `plexmono` (IBM Plex Mono), `jetbrains` (JetBrains Mono), `sourcecode` (Source Code Pro), `spacemono` (Space Mono) |
| Display | `bebas` (Bebas Neue), `dmserif` (DM Serif Display), `orbitron` (Orbitron), `oswald` (Oswald), `righteous` (Righteous) |

A display font is made for headings: Bebas Neue has capitals only, and it, DM Serif Display and Righteous have one weight. The fonts have the letters of Western and Central European languages and of Turkish, but for two that have the Western ones alone, Fredoka and Orbitron. Righteous lacks the Romanian Ș and Ț, and Orbitron lacks Ø, Ð and Þ. Others, such as Cyrillic or Greek, and the ones a font lacks, come from a font on the device. A font this release doesn't have, such as one from a newer release's file, is read as `jakarta` in `font`, and as not set in `fontLight` or `headingFont`.

The fonts you upload, on **Admin → Site look**, are listed under `fonts:`, and each can be chosen by its `id` wherever a font is:

```yaml title="config.yaml"
fonts:
  - { id: upload1a2b3c4d, name: Our font, weight: 300, weightMax: 700 }
```

CtrlCenter writes these with the upload, and `name` is the one part to change by hand. The `id` is also the name of its file, `uploads/upload1a2b3c4d.woff2`. `weight` is the weight the font is drawn in, or with `weightMax` the lightest and the heaviest of a variable font. A font that's chosen but isn't there any more shows as `jakarta` in the text, and as the text's font in headings and numbers.

#### Type settings

`typography` sets the type beyond its fonts. Each part is optional, and one left out is as the app is drawn.

```yaml title="config.yaml"
settings:
  theme:
    typography:
      textSize: large
      headingCase: smallcaps
      numberFont: jetbrains
```

| In `typography` | What it does |
| --- | --- |
| `textSize` | `small`, `standard` or `large`: the size of the text alone. Paddings and icons keep theirs, and a kiosk's ambient view sizes its text by the screen. Someone who chose a text size of their own, under My account, sees theirs in its place. |
| `headingWeight` | `light`, `regular`, `standard` or `bold`, for titles, section names and labels. `standard` leaves each at the weight it's drawn in. |
| `headingSpacing` | Their letter spacing: `tight`, `standard` or `wide` |
| `headingCase` | Section labels such as FAVORITES: `uppercase`, `normal` (as written) or `smallcaps` |
| `numberFont` | One of [the fonts](#fonts) for the clock, stats, uptimes and counts, with figures of one width where the font has them. Without it they're in the text's font, as a tile's dial and big figure always are. |

`typographyLight` is light mode's, as a whole: without it light mode has the same as dark, and `typographyLight: {}` sets light mode standard while dark isn't. A part this release doesn't know is read as not set.

### Set up in the admin

These are settings too, but they hold secrets or ids that CtrlCenter makes, so use the admin: `announcement` and `statusAnnouncements` ([announcements](/guide/announcements/)), `webhooks` ([inbound webhooks](/guide/inbound-webhooks/)), and `signIn` ([sign-in methods](/guide/accounts/)).

You may also see `integrationOrder`, `setupComplete`, `setupStep` and `settingsButton`, which CtrlCenter keeps for itself. Leave those as they are.
