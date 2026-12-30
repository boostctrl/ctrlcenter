---
title: Behind a reverse proxy
description: Put CtrlCenter behind Nginx Proxy Manager, Caddy, Traefik, nginx or Cloudflare, with https.
---

A reverse proxy gives CtrlCenter a name and https. You'll need https for [passkeys](/guide/your-account/#passkeys), and should have it before opening CtrlCenter to the internet.

## Tell CtrlCenter about the proxy

Set how many proxies of your own sit in front of it, in `.env`:

```bash title=".env"
TRUSTED_PROXY_HOPS=1
```

Then run `docker compose up -d` to apply it. CtrlCenter uses this to tell visitors apart when it limits sign-in attempts. Too low or too high, and it counts the wrong address.

Then close the way round the proxy. While port 3000 is open to your network, anyone who reaches it directly can claim to be any address and get past the limit on sign-in attempts. In the Compose file, take out the `ports:` lines when the proxy reaches CtrlCenter over a shared Docker network, or change them to `"127.0.0.1:3000:3000"` when the proxy runs on the same machine outside Docker.

- **No proxy:** `TRUSTED_PROXY_HOPS=0`
- **One proxy:** `TRUSTED_PROXY_HOPS=1`
- **Cloudflare, then your proxy:** `TRUSTED_PROXY_HOPS=1`, and [one more setting](#cloudflare)

## Set up the proxy

Each example sends `home.example.com` to CtrlCenter at `ctrlcenter:3000`, except nginx's, which runs on the machine itself and uses `127.0.0.1:3000`. That name works when the proxy runs in Docker on the same machine and shares a network with CtrlCenter. If it doesn't, use your server's address instead, such as `192.168.1.10:3000`.

To share the proxy's network, add it to CtrlCenter's Compose file, then run `docker compose up -d`. `docker network ls` lists the names.

```yaml title="docker-compose.yml"
services:
  ctrlcenter:
    # …
    networks:
      - proxy

networks:
  proxy:
    external: true
    name: npm_default   # your proxy's network
```

### Nginx Proxy Manager

Add a **Proxy Host**:

- **Domain Names:** `home.example.com`
- **Scheme:** `http`
- **Forward Hostname / IP:** `ctrlcenter`, or your server's address
- **Forward Port:** `3000`
- On the **SSL** tab, request a certificate and turn on **Force SSL**.

### Caddy

```text title="Caddyfile"
home.example.com {
    reverse_proxy ctrlcenter:3000
}
```

### Traefik

Add these labels to CtrlCenter in `docker-compose.yml`. `letsencrypt` and `websecure` are the names of your own certificate resolver and entry point.

```yaml title="docker-compose.yml"
    labels:
      - traefik.enable=true
      - traefik.http.routers.ctrlcenter.rule=Host(`home.example.com`)
      - traefik.http.routers.ctrlcenter.entrypoints=websecure
      - traefik.http.routers.ctrlcenter.tls.certresolver=letsencrypt
      - traefik.http.services.ctrlcenter.loadbalancer.server.port=3000
```

### nginx

```nginx title="ctrlcenter.conf"
server {
    listen 80;
    server_name home.example.com;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl;
    server_name home.example.com;

    ssl_certificate     /etc/ssl/home.example.com.pem;
    ssl_certificate_key /etc/ssl/home.example.com.key;

    # Room for a backup, which carries your wallpapers, icons and fonts.
    client_max_body_size 100m;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Host $host;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    }
}
```

### Cloudflare

Keep your own proxy set up as above, and add this to `.env`:

```bash title=".env"
TRUSTED_PROXIES=cloudflare
```

The Compose file has to pass it on, so add it there too:

```yaml title="docker-compose.yml"
    environment:
      - TRUSTED_PROXIES=${TRUSTED_PROXIES:-}
```

Without it, every Cloudflare server looks like a new visitor, and you'll get sign-in alerts about strange addresses.

## Before you open it to the internet

Open **Admin → Security** and clear every red row of its checklist. A VPN such as Tailscale or WireGuard is still the safer way in. [More on security](/project/security/).

Search engines can list what they can reach. **Ask search engines not to list this site**, under **Site** in **Admin → General**, asks them not to. It's on already if you installed 3.10 or later new.

## Signing in through the proxy

If your proxy already signs people in (Authelia, Authentik, oauth2-proxy), CtrlCenter can use that. See [Single sign-on](/start/single-sign-on/#through-your-reverse-proxy).

## Checks that go out through the internet

If your names point one way at home and another outside, CtrlCenter's checks may be taking the long way round. See [Every app is down at once](/start/troubleshooting/#every-app-is-down-at-once).
