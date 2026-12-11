---
title: Install CtrlCenter
description: Run CtrlCenter with Docker Compose, open it, and sign in for the first time.
---

CtrlCenter runs as one Docker container. You need a machine with [Docker](https://docs.docker.com/engine/install/) and Docker Compose, 64-bit Intel/AMD or ARM.

## Docker Compose

1. Make a folder for it:

   ```bash
   mkdir ctrlcenter && cd ctrlcenter
   ```

2. Save this as `docker-compose.yml` in that folder:

   ```yaml title="docker-compose.yml"
   services:
     ctrlcenter:
       image: ghcr.io/boostctrl/ctrlcenter:latest
       container_name: ctrlcenter
       restart: unless-stopped
       ports:
         - "3000:3000"
       volumes:
         - ./config:/config
       environment:
         - ADMIN_PASSWORD=${ADMIN_PASSWORD:?Set ADMIN_PASSWORD in .env}
         - TRUSTED_PROXY_HOPS=${TRUSTED_PROXY_HOPS:-1}
       security_opt:
         - no-new-privileges:true
   ```

   If something else uses port 3000, such as AdGuard Home, change the first number: `"3080:3000"`. Then use that port in step 5.

3. Save this as `.env` beside it, with a password of your own:

   ```bash title=".env"
   ADMIN_PASSWORD='pick-a-long-password'
   TRUSTED_PROXY_HOPS=0
   ```

   `0` is for opening CtrlCenter directly. If you'll put it behind a reverse proxy, use `1`.

   :::tip
   Keep the single quotes, or Docker changes a password with a `$` in it.
   :::

4. Start it:

   ```bash
   docker compose up -d
   ```

5. Open `http://<your server>:3000/admin` and sign in as **admin** with that password.

   That password is only a starting point: set your own under **My account → Sign-in**, and the one in `.env` stops working.

A short setup starts by itself. [First steps](/start/first-steps/) covers it, and what to do after.

## Portainer, Dockge, Komodo or TrueNAS

Paste the same Compose file as a new stack (on TrueNAS, a custom app installed from YAML), with two changes:

- Replace `./config` with a full path on that machine, such as `/mnt/tank/apps/ctrlcenter`.
- Set `ADMIN_PASSWORD` and `TRUSTED_PROXY_HOPS` in the stack's environment variables. If there's nowhere to set them, write the values in the file in place of `${…}`, with any `$` in the password written twice.

## Where your data lives

Everything is in the folder mounted at `/config`: your settings in `config.yaml`, uptime history, and uploaded icons. Back up that folder and you've backed up CtrlCenter. [What's in it](/reference/files/).

You don't need to set its permissions. The container takes care of them, then runs as an ordinary user.

## What it needs to reach

CtrlCenter works without the internet, except for:

| For | It reaches |
| --- | --- |
| Icons, the first time each is used | `cdn.jsdelivr.net` |
| Weather | `api.open-meteo.com` |
| Alerts | the services you send them to |
| Jellyfin's update check, when you connect Jellyfin | `api.github.com` |
| Feeds, calendars and API cards | the addresses you give them |

There's no account with us, and no telemetry. [Security](/project/security/) lists what your visitors' browsers connect to.

## Next

- [First steps](/start/first-steps/): the setup, and getting your household in.
- [Put it behind a reverse proxy](/start/reverse-proxy/), for https and a name of its own.
- [Move from another dashboard](/start/moving-in/).
