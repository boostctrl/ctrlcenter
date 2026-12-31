# Security Policy

## Supported versions

CtrlCenter ships as a rolling release. Only the latest published version (see
the [releases page](https://github.com/boostctrl/ctrlcenter/releases)) receives
security fixes. Please make sure you can reproduce an issue on the latest
release before reporting it.

## Reporting a vulnerability

**Please report security issues as GitHub issues:**
[**open a security issue**](https://github.com/boostctrl/ctrlcenter/issues/new?template=security.yml),
whose form labels it `security`. Keeping reports in the open tracker keeps
triage, discussion, and the fix in one visible place.

Helpful details to include:

- affected version and how CtrlCenter is deployed (reverse proxy, direct, etc.),
- a description of the impact and the steps to reproduce,
- any proof-of-concept or logs.

If you believe a finding is too sensitive to post publicly (for example, it's
trivially exploitable against typical deployments), you may instead use
GitHub's private reporting:
[Security → Report a vulnerability](https://github.com/boostctrl/ctrlcenter/security/advisories/new).

We aim to acknowledge a report within a few days and will keep you posted as we
work on a fix. Once a fix ships we're glad to credit you in the release notes,
unless you'd prefer to stay anonymous.

## Deployment expectations

CtrlCenter is designed to run **behind a reverse proxy** that terminates TLS and
is the public entry point. A couple of settings matter for a safe deployment:

- Set a strong `ADMIN_PASSWORD` (or configure a password in the admin portal;
  one set there must be at least 12 characters).
- Give other people their own accounts (Admin → Accounts & groups) rather than the
  admin password. A *member* sees only what is shared with them, reaches no
  admin page or API, and can change only its own password, second factor
  and sessions; the audit log and the Security alerts name the account
  behind every sign-in and change. Wrong passwords are counted per account
  as well as per address. The founding `admin` can't be disabled, demoted
  or removed, so an admin always remains.
- Terminate TLS at the proxy. Over HTTPS the session cookie carries the
  `__Host-` prefix, and `HSTS=1` has the app add `Strict-Transport-Security`
  if the proxy doesn't.
- Set `TRUSTED_PROXY_HOPS` to match your proxy chain — in particular, set it to
  `0` if you expose CtrlCenter directly with no proxy, so a client can't spoof
  `X-Forwarded-For` to bypass the per-IP login throttle. With `0`, the Docker
  image throttles each client by its real connection address. An IPv6 client
  counts by its /64 block, and wrong two-factor codes are counted across all
  addresses.
- Behind Cloudflare, also set `TRUSTED_PROXIES=cloudflare`. The app then
  steps past Cloudflare's servers (its published ranges, bundled with the
  app) to the visitor's own address, for the login throttle, the audit log
  and the "new address" alerts. Only a request that came through one of them
  is read that way: a client that reaches your proxy around Cloudflare is
  still counted by its own address. If your origin can be reached around
  Cloudflare, restrict it to Cloudflare's ranges, or use Authenticated Origin
  Pulls, as Cloudflare advises. Anyone else's Cloudflare traffic, a Worker
  for instance, also comes from those ranges.
- Consider turning on **two-factor authentication** (My account → Sign-in),
  especially if the portal is reachable beyond a network you fully trust.
- Point an alert channel at somewhere you'll see it and leave its
  **Security** events on: a sign-in from a new address, a lockout, the second
  factor or password changing, new recovery codes, a new passkey, an export
  with secrets, a one-time sign-in link made or used, and dashboard actions
  turned on are sent there, and Admin → Security keeps the recent activity.
- An **invite or reset link** (Admin → Accounts & groups) lets whoever opens
  it choose that account's password, once, within 72 hours. Send it over a
  channel you trust. Its token is part of the address, so it can appear in
  your reverse proxy's access log until it is used or runs out; the app
  keeps only a hash of it. A link never stands in for a second factor: an
  account with an authenticator or a passkey still signs in with it
  afterwards. Take a link back from the account's row if it went to the
  wrong place.

See [the documentation](https://boostctrl.github.io/ctrlcenter/) for the full configuration reference. Findings that
require an already-compromised host, or a configuration the docs explicitly warn
against, may be considered out of scope.

## Running with integrations enabled

The admin's Integrations page can connect to [other self-hosted
services](https://boostctrl.github.io/ctrlcenter/integrations/). Those
connections hold credentials and reach into your internal network, so a few
practices matter. Integration data and the routes that fetch it are admin-only,
with exceptions an admin has to choose. An integration's tile on a board set to
**Everyone** shows visitors counts and states, with no names, titles, hosts or
errors. One set to **Members** reaches anyone signed in, but not a visitor.
Anyone signed in sees a tile set to either the same, except that a Plex,
Jellyfin or Tautulli tile also names what's playing, though never who's
watching or the server, and other tiles count what's wrong, or say it in the
integration's own fixed words, without naming anything; an admin sees every
tile in full. That's what each has to begin with: under **Permissions** on
**Admin → Accounts & groups**, an admin can give visitors, members or a group
more or less of it, but nothing that names a server, a person or an error. The
**Media page**, once turned on, shows the titles and
posters of what Plex, Jellyfin, Sonarr and Radarr have to members or to
everyone, and the calendar page their releases to the same people. These steps
keep the surrounding deployment safe.

- **Keep secrets in the environment, not the config file.** Every integration
  credential can be [an environment
  variable](https://boostctrl.github.io/ctrlcenter/reference/environment/#your-own-variables):
  write `${NAME}` in its field instead of the value. That keeps the secret out
  of the file, out of backups, and out of the config volume.
  An env-held credential is only ever sent to the URL saved for that service:
  **Test connection** against a different URL uses just what's typed in the
  form, and changing the saved one — or an API widget's request, a
  calendar's address or an email channel's mail server — asks you to
  confirm it's you. `${ADMIN_PASSWORD}`, `${SESSION_SECRET}`, `${CONFIG_KEY}`
  and `${CONFIG_KEY_PREVIOUS}` never expand.
  A service that redirects to another host gets an error, not the
  credential: only a redirect on the same host (or an upgrade to https)
  is followed.
- **Assume each service key is all-powerful.** Sonarr, Radarr, qBittorrent, and
  most others expose a single unscoped API key or a full-control account, which
  CtrlCenter cannot narrow. Treat every configured credential as full access to
  that service, and give the integration the least privilege the service itself
  allows (a read-only or limited role where one exists, e.g. UniFi or Portainer).
- **Write actions are opt-in, off by default, and need two-factor
  authentication.** qBittorrent, Seerr, Portainer and Docker can act from the
  Integrations page (pause/resume/delete torrents, approve/deny requests,
  start/stop/restart containers, and a read-only log tail), but only after
  you turn on "Allow
  actions from the dashboard" for that integration — which itself needs
  two-factor authentication on — until then it stays read-only. Every action
  passes five gates (the admin-only proxy prefix, a route session re-check,
  the integration being configured, the opt-in flag, and the second factor
  being on), is confirmed before anything destructive, and is logged on the
  server. Turning two-factor authentication off turns actions off with it. Leave the opt-in off for any integration you only
  want to observe, and remember that an action-enabled key needs write access to
  its service, not just read.
- **Firewall the container to just the services it monitors.** CtrlCenter
  fetches the base URLs an admin configures, and the admin-only "Test
  connection" button will attempt a connection to any `host:port` an admin
  enters. Restrict the container's egress to the specific service addresses it
  needs rather than the whole LAN/VLAN, so a mistaken or malicious URL can't be
  turned into a way to probe the rest of your network.
- **A feed's pictures.** The reading page, and a feed card set to show them,
  has a story's picture when its feed carries one, and a story opened in the
  app has those in its text. The server fetches each from the address the feed
  names and passes it on, so a visitor's browser never contacts it. A feed is
  someone else's text, so the server fetches a picture only from a public
  address on a standard port (checked as it connects, after each redirect
  too), or from the feed's own address: its scheme, host and port, not
  the rest of that machine. Even there, a feed over plain http by a name
  that isn't a LAN name (`nas.lan`, `localhost`) is held to public
  addresses, so whoever runs that name can't point it at your network
  between the feed and its picture; over https the certificate holds the
  name to its own server. It passes on only a PNG, JPEG, GIF, WebP or AVIF
  of at most 3 MB, fetched within six seconds. A picture is fetched only
  for someone who can see its feed: one on a private board is never
  fetched for a visitor.
- **Where a feed or a calendar redirects.** The server fetches a feed's or
  a calendar's address as the admin gave it, and follows a redirect on
  that same host. When the address is on your network (a private address,
  a LAN name, or a name whose server it reaches at a private address), it
  follows any redirect, as that's your network sending it around itself. When it's
  on the internet, a redirect to another host is held as a picture is: a
  public address on a standard port, checked as it connects. Either way,
  at most five redirects, and a calendar's sign-in is never sent past its
  own address.
- **What visitors' browsers connect to besides this server.** With the
  weather widget on, a visitor's browser fetches forecasts from Open-Meteo
  (`api.open-meteo.com`; the server's own weather requests can go to a
  self-hosted instance through `CTRLCENTER_WEATHER_API`), and on their first
  visit asks `ipwho.is` for a rough location from their IP address, so the
  weather starts out local; **Admin → General → Weather** has a switch to
  turn that lookup off, and a visitor who sets a location themselves is never
  looked up again. *Use my location* asks `api.bigdatacloud.net` for a place
  name, and the city search asks Open-Meteo's geocoder. Icons, and the
  icon picker's list of them, come from this server, which fetches them from
  `cdn.jsdelivr.net` and keeps them. The content-security policy
  (`lib/csp.ts`) allows exactly these hosts and no others, but for the pages
  an admin embeds, below.
- **What an embedded page can do.** An embed card shows another page in a
  frame, and only an admin can add one. The frame is on a page of
  CtrlCenter's own (`/api/embed/…`), served to whoever can see the card, whose
  policy names that one address and nothing else, never a wildcard; no other
  page's policy names it. The frame is sandboxed: the page
  can't run scripts, read or keep cookies or storage, send forms or open tabs
  until the admin ticks each, though the browser may still send that address
  the cookies it has for it. It can never move the dashboard elsewhere, open
  dialogs over it or save files. It gets no camera, microphone or location,
  and isn't told which board it's on. A page at the dashboard's own address
  never gets its storage, as with scripts it could act as whoever is looking.
  The page is still someone else's, loaded by each person's browser, which
  tells it their address: embed only pages you trust, and tick only what they
  need. Everyone who sees the card can read the page's address, so leave
  secrets out of it. The server asks the page once a minute at most, while
  someone has the board open, for whether it lets itself be framed; where it
  gets no answer, the browser asks that address too.
- **Exposing the portal to the internet.** A VPN or tunnel (Tailscale,
  WireGuard, Cloudflare Tunnel) is still the smallest attack surface, but a
  public port is a supported deployment: open **Admin → Security** and
  clear every red row of the checklist first — two-factor authentication on,
  a password set in the portal, HTTPS, `TRUSTED_PROXY_HOPS` matching your
  proxy, a persisted session secret — and keep a Security alert channel
  pointed somewhere you'll see it. With those in place a stolen admin session
  ends when you sign it out (or on its own after the idle timeout), and
  can't change the password, turn the second factor off, reach the stored
  credentials (the admin's forms show placeholders; reading one back, like
  exporting them, takes a confirmation), change where an integration's
  credentials are sent, silence or redirect the Security notifications, lengthen the
  idle timeout, restore a backup, go back to an earlier version of the
  configuration or run a destructive action without confirming it's you: with
  a passkey, through the provider you signed in with, or with a code from the
  authenticator; the password does on an account with no authenticator. Ten
  wrong codes in a day end the session. One code is enough for any of these,
  an export with secrets included (only a new password takes the current one
  too), so never give one to anybody who asks for it. An export with secrets
  and a new passkey are announced on your Security channels, and so are a
  sign-in from an address not seen in a month and a session used from an
  address other than the one it signed in from. The remaining exposure is what
  a session can read in its window: the Integrations page and the integrations'
  addresses. Keep secrets in environment variables where you can, and give
  each integration the least privilege its service allows (both above).
- **Exports leave secrets out unless you ask.** `Export` writes a backup
  without integration credentials, calendar and email credentials, feed
  addresses or webhook tokens; restoring it onto the same instance keeps the
  ones stored there.
  Ticking **Include secrets** writes them in plaintext (after confirming it's
  you), and with them each account's password hash and two-factor secret,
  so a full backup can be restored elsewhere — store that file, and
  `config.yaml` itself, as you would any secret.
- **Keep `config.yaml` private, and `config.key` more so.** The passwords,
  keys and tokens in `config.yaml`, calendar addresses and each account's
  two-factor secret are encrypted with `config.key` beside it, or with
  `CONFIG_KEY`. The file still holds password hashes and the addresses of
  feeds and API cards, and a copy of the whole folder has the key too. The
  last ten versions of the file, in `config-copies/` beside it, hold what it
  held (the password hash of an account removed since included), encrypted the
  same way and readable by CtrlCenter's own user alone; replacing the
  encryption key encrypts them again too.
- **Keep credential managers out of the dashboard.** Don't point CtrlCenter at a
  secrets or password manager (e.g. Vaultwarden/Bitwarden); aggregating that
  behind one admin session is exactly the concentration of risk to avoid, and
  there is no integration for it by design.
