---
title: Troubleshooting
description: Fixes for signing in, an empty dashboard, checks that say down, integrations that won't connect, and alerts that don't arrive.
---

To see what CtrlCenter is doing, read its log:

```bash
docker logs --tail 100 ctrlcenter
```

Something CtrlCenter reads that doesn't answer, such as a service that's off, or that answers with an error, is in the log when it starts and once an hour while it lasts, not at every try:

| The line | What it means |
| --- | --- |
| `service fetch error host=nas.lan:8989 reason=Connection refused` | It stopped answering, or fails for another reason than before. Where it answers with an error, `integration=sonarr` says whose, and the reason is the one its page gives, such as `HTTP 502` |
| `service still failing host=nas.lan:8989 reason=Connection refused failures=118 for=3h` | It's still failing, three hours on: 118 times since its last line |
| `service answers again host=nas.lan:8989 after=3h 12m` | It's back, after that long. With its address changed, the host is the new one |

The first word says what was read: a `service` is an integration or an API card, and a `feed`, a `calendar`, the `weather` and its `forecast` are said the same way.

So are your alerts' channels: `alert channel failed`, or `mail server failed` when it can't be reached. While that lasts, `waiting=12` says how many alerts are waiting for it, and `works again` that it's over. What became of each alert is in its channel's **Recent deliveries**, under **Admin → Alerts**.

For more detail, and a line for every try, add `LOG_LEVEL=debug` to the `environment:` list in your Compose file (putting it in `.env` alone does nothing), then run `docker compose up -d`.

## Every page says "CtrlCenter couldn't load" or "Internal Server Error"

CtrlCenter can't read `config.yaml`, usually after an edit by hand. Until it can, a page says so and the admin's pages don't open, and the admin's API answers 503. The log says which line: `config.yaml isn't valid YAML: …, at line 12`. The usual mistakes are a section that's there twice, such as a second `settings:`, and a line indented wrongly. Fix it and reload the page. You don't need to restart.

If you can't find it, go back to how the file was before: its earlier versions are in `config-copies/`, in the same folder. [How to go back to one](/reference/files/#go-back-to-an-old-copy).

## Signing in

### The password from .env doesn't work

- **You've set one in CtrlCenter since.** Once you do, the one in `.env` no longer works.
- **It has a `$` in it.** Docker changes those, unless the password is in single quotes: `ADMIN_PASSWORD='my$password'`. Then run `docker compose up -d`.

### "Too many attempts"

After five wrong passwords, CtrlCenter makes you wait five minutes, then longer each time, up to an hour. Wait it out, or restart the container.

### I forgot my password

If another admin can sign in, they can send you a link: **Admin → Accounts & groups**, your account, **Sign-in**, **Send reset link**.

If you're the only admin, clear the stored password so the one in `.env` works again:

1. Stop CtrlCenter: `docker compose down` (or stop it in Portainer, TrueNAS or whatever runs it).
2. In the folder mounted at `/config`, make a copy: `sudo cp config/config.yaml config/config.yaml.copy`
3. Open `config.yaml` there, with `sudo`, and find `auth:`.
4. Set `passwordHash` and `passwordSalt` to `""`, in both places: right under `auth:`, and in the account with `id: admin` under `users:`.
5. Start it again: `docker compose up -d`
6. Sign in as **admin** with the password in `.env` (or the stack's environment variables), then set a new one.

### I lost my authenticator

Use one of the recovery codes you saved. (If you're still signed in somewhere and have the app but not the codes, turn two-factor off and on again under **My account → Sign-in** for new ones.) Without one, another admin can turn it off from your account's **Sign-in** section.

If you're the only admin, follow the steps above, but in step 4 set `enabled: false` under `totp:` in both places instead.

### "CtrlCenter can't read your two-factor secret"

`config.yaml` was put back without the `config.key` it was saved with, or `CONFIG_KEY` has changed. Put the old key back and restart.

If it's gone, sign in with a recovery code, then turn two-factor off and on again under **My account → Sign-in**. You'll need a second recovery code to turn it off. If you've run out, or an admin requires two-factor of you, do what you would for [a lost authenticator](#i-lost-my-authenticator).

### Signing in brings me back to the sign-in page

Your browser isn't keeping the sign-in. This happens when your proxy says the page is https and you opened it over http. Open the https address, or check that your proxy sends the right `X-Forwarded-Proto`.

### There's no passkey option

Browsers offer passkeys only over https, at a name. They don't work over plain http or at an address like `192.168.1.10`. [Set up a reverse proxy](/start/reverse-proxy/).

## The dashboard

### An app or setting I added to config.yaml isn't there

It has a mistake in it, such as a misspelled key or a value out of range, so CtrlCenter left it out: an app or card isn't shown, and a setting is read as its default. Under **Needs attention**, the admin's **Overview** names each one and what's wrong with it, and the log says the same (`config.yaml has an entry CtrlCenter can't read`). A setting whose name CtrlCenter doesn't know does nothing, and the Overview names it too, with the setting it was probably meant to be if the name is close to one. For a misspelled `visibility` or `private` it also says who can see the board, app, bookmark or card as it is. Fix it in the file and reload. Saving in the admin meanwhile keeps it in the file as you wrote it.

### It's empty when I'm signed out

New apps are only for people who sign in. In **Admin → Apps**, press **Select**, tick the apps, and set **Who sees them** to **Everyone**.

### An icon is missing

CtrlCenter fetches each icon once from `cdn.jsdelivr.net` and keeps it, so it needs the internet the first time. Your browser never asks there, so it's the server that has to reach it. jsDelivr sometimes turns down a less-used icon for a while: CtrlCenter asks again a second later, and if it's still turned down, shows the app's first letter and asks again when the page is reloaded a few minutes later. Otherwise, **Upload image** in the icon picker.

### The weather is for the wrong place

Set the site's place in **Admin → General**. Each person can also set their own under **My account**.

## Status checks

### Every app is down at once

CtrlCenter probably can't find your apps by name, or reaches them through the internet when it goes down.

Many home labs give a name two addresses: one outside, and one at home from AdGuard Home or Pi-hole. The container has to ask your home DNS server to get the second. Set it in `docker-compose.yml`:

```yaml title="docker-compose.yml"
    dns:
      - 192.168.1.53   # your AdGuard Home or Pi-hole
```

Run `docker compose up -d`, then see which address it gets:

```bash
docker exec ctrlcenter node -e "require('dns').lookup('app.example.com',{all:true},(e,a)=>console.log(e||a))"
```

### One app is down, but it works for me

The reason is on the app's status page, and in **Admin → Monitors**:

| It says | What to do |
| --- | --- |
| **Name not found**, **DNS server didn't answer** | The container can't look the name up. See [above](#every-app-is-down-at-once). |
| **Connection refused** | Nothing answers on that port. If the app runs on the same machine, don't use `localhost`: inside the container, that's CtrlCenter itself. |
| **Timed out** | A firewall may be in the way, or the app is slow. Give it longer under **Advanced check settings**. |
| **Certificate not trusted** | It's self-signed. Check it over http, or use a TCP or TLS check. |
| **Certificate expired** | Renew the app's certificate. |
| **Port not allowed for web requests** | Web requests refuse some ports, such as a camera's 554. Use a TCP check, or move the app to another port. |
| **Keyword not found**, **The JSON query didn't match** | The app answered, but not with what the check looks for. Open the address in a browser: a sign-in page or an error page has the right code but not the word. Check the keyword's spelling, or the query against what the endpoint returns. |
| **The answer isn't JSON**, **The page is too large to search** | The address isn't the JSON endpoint, or the page is over 2 MiB: point the check at the endpoint or a smaller page. |
| **The JSON query isn't valid** | The check has no query it can read. In **Admin → Apps**, open the app, go to **Monitoring**, and fix its **JSON query**, such as `$.status == "ok"`. |
| **A code such as 401 or 403** | The app wants a sign-in. In **Admin → Apps**, open it, go to **Monitoring**, and set **Counts as up when** to **2xx & 3xx + sign-in**. |
| **No ping yet**, **Ping overdue** (a push check) | The job hasn't called its push URL within its interval. Check the job ran, and that it can reach CtrlCenter at that address; if it runs less often, say so under **How often its job runs**. |
| **Its job said it failed** (a push check) | The job called its push URL with `?status=down`. Look at the job's own log. The check is up again at its next call without it. |

### A ping check is down

The reason is on the app's status page, and in **Admin → Monitors**.

**Ping isn't allowed here**, on every ping check: the container may not ping. Docker allows it by default, through the `net.ipv4.ping_group_range` setting; an older Docker, or another runtime, may not. Allow it in `docker-compose.yml`, then run `docker compose up -d`:

```yaml title="docker-compose.yml"
    sysctls:
      net.ipv4.ping_group_range: "0 2147483647"
```

Adding `NET_RAW` to `cap_add` doesn't help: CtrlCenter runs as an ordinary user, which doesn't get the container's capabilities.

| It says | What to do |
| --- | --- |
| **No ping command here** | CtrlCenter runs somewhere without `ping`. Its image has one; anywhere else, install your system's (`iputils-ping` on Debian or Ubuntu), or use a TCP check. |
| **Name not found** | The container can't look the name up. See [above](#every-app-is-down-at-once). |
| **No reply in 5s** | The host is off, or set not to answer pings, as many firewalls and Windows are. A TCP check on a port it serves tells which. |

## Integrations

### It can't connect

CtrlCenter's server makes the connection, not your browser. So:

- **Don't use `localhost`.** Use the machine's address (`http://192.168.1.10:8096`) or, on the same Docker network, the container's name (`http://jellyfin:8096`).
- **Use the service's own address**, not one that goes through your proxy's sign-in page.
- **Check the port**, and whether it's `http` or `https`.

### It says the key is wrong

[Each integration's page](/integrations/) says which key it needs and where to find it.

### TrueNAS worked once, then stopped

TrueNAS 25.04 and later cancel a key that signs in to their WebSocket API over plain http: through a proxy that talks plain http to TrueNAS, or from another tool given the same key. Make a new key, and use the `https://` address, all the way to TrueNAS.

### The action buttons aren't there

They're off until you turn on **Allow actions from the dashboard** in the integration's settings. Then each admin sees them only with [two-factor sign-in](/guide/your-account/#two-factor-authentication) on their own account, or after signing in with a passkey.

## Alerts

### Nothing arrives

1. In **Admin → Alerts**, check that **Alerts** is on, and so is the channel.
2. Open the channel and press **Send test**.
3. Look under **Recent deliveries**. It lists what was sent, what wasn't, and why.

An alert goes out after two failed checks in a row, so a short blip doesn't send one. **Confirmations before down**, in **Admin → Alerts**, sets how many.

### Alerts about sign-ins from strange addresses

If you use Cloudflare, those are probably its servers. [Tell CtrlCenter about them](/start/reverse-proxy/#cloudflare).

## Still stuck?

Open a bug report: **Report a bug**, at the foot of **Admin → Overview**, opens the form with the version you run filled in. From elsewhere, [open the form here](https://github.com/boostctrl/ctrlcenter/issues/new?template=bug.yml) and give the version (**Copy** beside it on the Overview). Say what you did and what happened. Remove any keys and addresses from what you paste.
