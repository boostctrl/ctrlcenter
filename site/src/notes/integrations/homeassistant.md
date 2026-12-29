CtrlCenter reads Home Assistant's REST API, and its WebSocket API for what REST doesn't have: the Repairs page, the notifications it shows, whether each integration set up, and how many decimals each figure is shown with. It only reads: it never turns anything on or off, runs an automation or calls a service.

## The token

Make a long-lived access token on your Home Assistant profile (bottom left), on its **Security** tab: **Create token**, name it CtrlCenter, and copy it, as Home Assistant shows it once. A user that isn't an administrator is enough: it reads everything CtrlCenter shows. Add one under **Settings → People** if you'd rather not use your own.

Use the address you open Home Assistant at, without a page's path after it: `http://192.168.1.10:8123`, not `http://192.168.1.10:8123/lovelace/0`.

## What it shows

- **Repairs**: the issues on Home Assistant's Repairs page, in its own words, the most severe first. One you've ignored there is left out.
- **Notifications** it shows, newest first: the ones your automations raise, and its own, such as a failed sign-in.
- **Integrations** that failed to set up, or keep retrying, with why where Home Assistant says, and any that couldn't be unloaded: those are still running until Home Assistant restarts.
- **Automations** off or unavailable, by name. One whose configuration has an error is unavailable, and raises a repair.
- **Entities**: how many, by domain, and the ones unavailable or unknown, by name. A button, a scene or an event reads unknown until it's used, so those aren't listed.
- **Updates** waiting, from Home Assistant itself to a sensor's firmware, and **batteries** below 20%.

Its card turns red, and says why, when Home Assistant raises a repair at error or critical, an integration fails to set up, or it's started in recovery mode because its configuration didn't load. A repair at warning, a notification, an integration that keeps retrying or couldn't be unloaded, safe mode, and repairs, notifications or integrations it couldn't read are worth a look. Entities unavailable, batteries low and updates waiting are shown and counted, but don't colour the card: most homes have a few of each all the time. Turn on the alert for an entity that stays unavailable to hear of one.

A visitor's tile counts the entities and what needs fixing, and names nothing. It doesn't say what's on, which would say whether anyone's home.

## Its sensors on a board

A **Home Assistant sensors** card shows what up to 12 entities you pick say now, in Home Assistant's own words: a temperature, a door, a lock, who's home. Add it on **Admin → Boards & widgets**, search for the entities in its settings, and put them in order under names of your own if you like. It's read with the rest, every half a minute while a board with it is open, and nothing on it can be pressed.

Anyone signed in who can open a board with it sees every state on it, a lock's too, unless its **Who sees it** says **Admins only** or **Everyone**. The page gets each entity's name and what it says: never the entities you didn't pick, the address or the token.

While Home Assistant starts or stops, or runs in recovery mode (its configuration didn't load) or safe mode, its page and card say so, and nothing it says then is taken as it stands: its alerts wait, none of them clears, and its history pauses until it's running as itself again.

Each alert says what it is ("Repair (critical): …", "Notification: …", "Shed hub (Try tools) didn't set up: …"), the worst first where several arrive together. Repairs and notifications are sent at the first reading that sees them. Each is over once it has stayed gone five minutes, or fifteen just after Home Assistant has started, when its integrations raise their repairs again as they set up. A reading that fails now and then (slow, an error page, or a hiccup on CtrlCenter's side of the network) changes nothing, but a connection its server refused or dropped, as while it restarts, or more than five minutes without a reading, is taken as a start: the time then counts from when it's read again. The clear says only what it can know: "no longer on Home Assistant's Repairs page", an entity "no longer in Home Assistant", "available again" or, with no value yet, "no longer unavailable, but hasn't reported a value yet". Home Assistant keeps no notification across a restart, so one that's gone is said to be no longer shown: dismissed, or dropped by a restart. An entity already unavailable when you turn its switch on waits the whole time you set from then.

## If it won't connect

- **"Invalid token."** Home Assistant turned the token down: make a new long-lived one, as above. Each refusal is a failed sign-in to Home Assistant, which shows a "Login attempt failed" notification, and with `login_attempts_threshold` set bans the address it came from, perhaps your reverse proxy's. So CtrlCenter sends a refused token once, and stops asking until you save a new token or address, press **Test connection**, or restart CtrlCenter.
- **"No Home Assistant API at this address"**, or **"This address has a page's path after it."** Use the address Home Assistant opens at, with its port (8123 unless you changed it) and nothing after it.
- **"This address doesn't answer as Home Assistant's API."** Something answered, but not Home Assistant: a sign-in page of a proxy in front of it, say. Let CtrlCenter past it, or use Home Assistant's own address.
- **"Home Assistant refused the request (400)."** CtrlCenter reaches it through a reverse proxy Home Assistant doesn't trust. Add the proxy's address to `trusted_proxies`, with `use_x_forwarded_for: true`, under `http:` in Home Assistant's `configuration.yaml`, and restart it.
- **"Home Assistant turned CtrlCenter away (403)."** It may have banned CtrlCenter's address after failed sign-ins: take that address out of `ip_bans.yaml` in its config folder, and restart it.
- **"TLS handshake failed."** Home Assistant serves plain http unless it's been given a certificate: try its `http://` address.
- **"Its WebSocket API didn't answer."** A reverse proxy in front of Home Assistant isn't passing WebSocket connections on. Home Assistant's own pages need them too, so its proxy guide shows how; the repairs, notifications and integrations are read there. The rest of the page still shows, and the card is worth a look until they're read.

## How it was checked

Home Assistant runs from its own image, so each week CtrlCenter starts the latest one, onboards it, gives it a few things to say (the demo integration's entities and updates, a low battery, an unavailable sensor, a door that's open, an automation that can't set up and a notification) and reads it as it would yours. What a card of sensors says of each state is held to Home Assistant's own words for it.
