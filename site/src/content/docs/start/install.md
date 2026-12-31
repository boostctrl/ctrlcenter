---
title: Install CtrlCenter
description: Run CtrlCenter with Docker Compose, open it, and sign in for the first time.
---

CtrlCenter runs as one Docker container. You need a machine with [Docker](https://docs.docker.com/engine/install/) and Docker Compose, 64-bit Intel/AMD or ARM.

[Unraid](#unraid), [Synology](#synology) and [Proxmox VE](#proxmox-ve) have steps of their own, further down.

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

## Unraid

Unraid has no Docker Compose of its own, so you fill in a form instead. CtrlCenter isn't in the **Apps** tab.

1. Open the **Docker** tab and press **Add Container**. No such tab? Set **Enable Docker** to **Yes** under **Settings → Docker**.

2. Fill in the form, and leave the rest as it is:

   - **Name**: `ctrlcenter`
   - **Repository**: `ghcr.io/boostctrl/ctrlcenter:latest`
   - **Network Type**: **Bridge**

3. Press **Add another Path, Port, Variable, Label or Device** for each of these, then **Add**:

   | Config Type | What to fill in |
   | --- | --- |
   | **Port** | **Container Port** `3000`, **Host Port** `3000` |
   | **Path** | **Container Path** `/config`, **Host Path** `/mnt/user/appdata/ctrlcenter` |
   | **Variable** | **Key** `ADMIN_PASSWORD`, **Value** a long password of your own, without quotes |
   | **Variable** | **Key** `TRUSTED_PROXY_HOPS`, **Value** `0`, or `1` behind a reverse proxy |

   If something else uses port 3000, change the **Host Port** alone.

4. Press **Apply**, and **Done** when it has finished. Back on the **Docker** tab, turn on **Autostart** beside it.

5. Open `http://<your server>:3000/admin` and sign in, as in [step 5 above](#docker-compose).

**The folder's owner.** Leave it alone: CtrlCenter makes the folder its own each time it starts, as user 1001. It doesn't use `PUID` or `PGID`.

**To update**, press **Check for Updates** on the **Docker** tab, then **apply update** beside CtrlCenter. If it says **not available**, turn on **Advanced View** and press **force update**.

Checked on December 28, 2026 against [Unraid's documentation](https://docs.unraid.net/unraid-os/using-unraid-to/run-docker-containers/managing-and-customizing-containers/) and the published code of its web interface, version 7.4.1. We haven't tried it on a running Unraid.

## Synology

You need DSM 7.2 or later, with **Container Manager** from **Package Center**.

1. In **File Station**, open a shared folder, such as `docker`. With **Create → Create folder**, make a folder named `ctrlcenter`, and one named `config` inside it.

2. In **Container Manager**, open **Project** and press **Create**:

   - **Project Name**: `ctrlcenter`
   - **Path**: the `ctrlcenter` folder
   - **Source**: create a `docker-compose.yml` with the editor, and paste the one [at the top of this page](#docker-compose)

3. In what you pasted, put your own values under `environment:`:

   ```yaml
       environment:
         - ADMIN_PASSWORD=pick-a-long-password
         - TRUSTED_PROXY_HOPS=0
   ```

   Use only letters, numbers and dashes in the password, as a `$` or a `#` means something else in this file. Behind a reverse proxy, use `1` in place of `0`.

   If something else uses port 3000, change the first number under `ports:`. Synology lists [the ports DSM uses](https://kb.synology.com/en-global/DSM/tutorial/What_network_ports_are_used_by_Synology_services).

4. Leave the web portal off, press **Done**, and choose to start the project.

5. Open `http://<your NAS>:3000/admin` and sign in, as in [step 5 above](#docker-compose).

**The folder's owner.** Leave it alone: CtrlCenter makes the `config` folder its own each time it starts, as user 1001.

**To update:**

1. In **Image**, select `ghcr.io/boostctrl/ctrlcenter`, press **Action → Update**, and confirm.
2. In **Project**, select `ctrlcenter`. Under **Action**, press **Stop**, then **Build**, then **Start**. Not **Delete**, which deletes the project's data too.
3. Look at the foot of **Admin → Overview**: it should show the new version.

Checked on December 28, 2026 against Synology's help for Container Manager ([Project](https://kb.synology.com/en-global/DSM/help/ContainerManager/docker_project?version=7), [Image](https://kb.synology.com/en-global/DSM/help/ContainerManager/docker_image?version=7)). We haven't tried it on a real Synology. Its help doesn't say how a project takes up a new image, so step 2 of the update is our reading of what each action does.

## Proxmox VE

Give Docker a virtual machine. Proxmox advises against running Docker on the Proxmox VE host itself, and recommends a VM where isolation or live migration matters.

1. Get a Linux installer, such as [Debian's](https://www.debian.org/distrib/), into Proxmox VE: select a storage, open **ISO Images**, and press **Upload** or **Download from URL**.

2. Press **Create VM**. Choose that image under **OS**, go through the rest as it's filled in, then start the VM and install Debian.

3. In the VM's **Options**, turn on **Start at boot**.

4. In the VM, install Docker with [Docker's own steps for Debian](https://docs.docker.com/engine/install/debian/), then follow [Docker Compose](#docker-compose) at the top of this page.

5. Open `http://<your VM>:3000/admin`, at the VM's own address, not Proxmox VE's.

**The config folder** is `ctrlcenter/config` in the VM. CtrlCenter makes it its own each time it starts, so there's no owner to set.

**To update**, run the two commands in [Upgrade CtrlCenter](/start/upgrading/) in the VM's `ctrlcenter` folder.

**In an LXC container instead.** Try the VM first: the notes for Proxmox VE 9.0 list Docker in an LXC container as a known issue. If you'd still rather, make an unprivileged container for CtrlCenter alone, tick **keyctl** and **Nesting** under **Options → Features**, and carry on from step 4. Keep the `config` folder on the container's own disk: in one shared from the host, CtrlCenter may not be able to save.

Proxmox VE 9.1 and later can also run an image without Docker. Proxmox calls that a technology preview, and we haven't tried CtrlCenter that way.

Checked on December 28, 2026 against Proxmox VE's documentation, version 9.3.1 ([FAQ](https://pve.proxmox.com/pve-docs/chapter-pve-faq.html), [virtual machines](https://pve.proxmox.com/pve-docs/chapter-qm.html), [containers](https://pve.proxmox.com/pve-docs/chapter-pct.html)) and its [release notes](https://pve.proxmox.com/wiki/Roadmap). We haven't tried it on a running Proxmox VE.

## Where your data lives

Everything is in the folder mounted at `/config`: your settings in `config.yaml`, uptime history, and uploaded icons. Back up that folder and you've backed up CtrlCenter. [What's in it](/reference/files/).

You don't need to set its permissions. The container takes care of them, then runs as an ordinary user.

## What it needs to reach

CtrlCenter works without the internet, except for:

| For | It reaches |
| --- | --- |
| Icons, the first time each is used | `cdn.jsdelivr.net` |
| Weather | `api.open-meteo.com` |
| A visitor's rough location for the weather, asked by their own browser on a first visit, until you turn off *Guess visitors' location from their IP address* in Admin → General | `ipwho.is` |
| Alerts | the services you send them to |
| Jellyfin's update check, when you connect Jellyfin | `api.github.com` |
| Feeds, calendars and API cards | the addresses you give them |
| Feed pictures, on the Reading page and on a feed card that shows them | the addresses a feed names for them, when they're public or at the feed's own address |

There's no account with us, and no telemetry. [Security](/project/security/) lists what your visitors' browsers connect to.

## Next

- [First steps](/start/first-steps/): the setup, and getting your household in.
- [Put it behind a reverse proxy](/start/reverse-proxy/), for https and a name of its own.
- [Move from another dashboard](/start/moving-in/).
