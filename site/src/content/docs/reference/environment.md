---
title: Environment variables
description: Every environment variable CtrlCenter reads, and how to keep your own keys out of config.yaml.
---

Set these in the container's environment: in `.env` and `docker-compose.yml`, or your stack's settings. Run `docker compose up -d` after changing one.

Only `ADMIN_PASSWORD` is required.

## Signing in

| Variable | What it does |
| --- | --- |
| `ADMIN_PASSWORD` | The first password for the **admin** account. It stops working once you set one in CtrlCenter. Put it in single quotes. |
| `SESSION_SECRET` | Signs people's sessions. If you set it, use something random, such as `openssl rand -base64 32`. CtrlCenter makes one on first start if you don't. |
| `CTRLCENTER_OIDC_CLIENT_SECRET` | Your sign-in provider's client secret. It wins over the one in `config.yaml`. |

## Behind a proxy

| Variable | What it does |
| --- | --- |
| `TRUSTED_PROXY_HOPS` | How many of your own proxies are in front. Set `0` if there are none, or visitors can dodge the limit on sign-in attempts. Default: `1`. |
| `TRUSTED_PROXIES` | Other proxies to see past: addresses, ranges such as `10.0.0.0/8`, or `cloudflare`, separated by commas. |
| `HSTS` | Set `1` to have browsers always use https for CtrlCenter's name and every name under it, if your proxy doesn't already say so. It's sent only on requests that arrive over https, which behind a proxy means one that sends `X-Forwarded-Proto: https`. |

[Behind a reverse proxy](/start/reverse-proxy/) explains which to use.

## Stored keys and passwords

| Variable | What it does |
| --- | --- |
| `CONFIG_KEY` | Encrypts the keys, passwords, push checks' tokens, calendars' addresses and two-factor secrets in `config.yaml`. Set it to keep it out of the config folder. CtrlCenter makes one on first start if you don't. If you set it on an install that already has `config.key`, keep that file until you've saved something in the admin: what's stored is encrypted with it until then. |
| `CONFIG_KEY_PREVIOUS` | The old key, while you change to a new one. Remove it after your next save. |
| `CTRLCENTER_SMTP_PASS` | The password for email alerts. |
| `CTRLCENTER_CALDAV_PASS` | The password for the calendar widget whose id is `calendar`, used when that calendar has a `username`. |

## Everything else

| Variable | What it does |
| --- | --- |
| `CONFIG_PATH` | Where the config file is. Everything else CtrlCenter stores goes beside it. Default: `/config/config.yaml`. |
| `CTRLCENTER_WEATHER_API` | Where the server gets the weather. Point it at your own [Open-Meteo](https://open-meteo.com/en/docs) if you run one. Default: `https://api.open-meteo.com`. |
| `CTRLCENTER_HOST_PROC` | Where the [System stats card](/guide/boards/#system-stats-card) looks for the host's `/proc`. Default: `/host/proc`. |
| `CTRLCENTER_ICON_CACHE_MAX_BYTES` | How much space saved icons may take. Default: `67108864` (64 MiB). |
| `PORT` | The port CtrlCenter listens on inside the container. The healthcheck follows it. Default: `3000`. |
| `LOG_LEVEL` | How much goes in the log: `debug`, `info`, `warn` or `error`. Default: `info`. |

## Your own variables

Any key, password or address in an integration can come from a variable you name yourself. Write `${NAME}` in its place, in the admin or in `config.yaml`:

```yaml title="config.yaml"
integrations:
  - id: jellyfin
    type: jellyfin
    url: "http://192.168.1.10:8096"
    apiKey: "${JELLYFIN_KEY}"
```

Then give the container that variable:

```yaml title="docker-compose.yml"
    environment:
      - JELLYFIN_KEY=${JELLYFIN_KEY}
```

```bash title=".env"
JELLYFIN_KEY=0123456789abcdef
```

*Test connection*, the service's card and its page name a variable that isn't set. For an address that isn't saved yet no variable is read, so save it first, then test it.

An API widget's address and headers can use them too. `ADMIN_PASSWORD`, `SESSION_SECRET`, `CONFIG_KEY` and `CONFIG_KEY_PREVIOUS` can't be used this way.

## Names from before 3.0

These still work for the integration whose id is the service's name, such as `sonarr`:

`CTRLCENTER_QBITTORRENT_PASS`, `CTRLCENTER_SONARR_KEY`, `CTRLCENTER_RADARR_KEY`, `CTRLCENTER_ADGUARD_PASS`, `CTRLCENTER_TAUTULLI_KEY`, `CTRLCENTER_SEERR_KEY`, `CTRLCENTER_PORTAINER_KEY`, `CTRLCENTER_TRUENAS_KEY`, `CTRLCENTER_UNIFI_PASS`
