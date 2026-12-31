## Set up the socket proxy

CtrlCenter doesn't touch Docker's socket itself. A small proxy on the Docker host stands in between and allows only what you choose. Run this on that host:

```yaml title="docker-compose.yml"
services:
  socket-proxy:
    image: lscr.io/linuxserver/socket-proxy:latest
    environment:
      - CONTAINERS=1       # lets CtrlCenter see the containers
      # - ALLOW_START=1    # for actions, these three as well
      # - ALLOW_STOP=1
      # - ALLOW_RESTARTS=1
    volumes:
      - /var/run/docker.sock:/var/run/docker.sock:ro
    read_only: true
    tmpfs:
      - /run
    ports:
      - "2375:2375"
    restart: unless-stopped
```

:::danger
The proxy has no password, so only let CtrlCenter reach port 2375. Never set `POST=1`: anyone who reaches the proxy could then take over the host.
:::

If CtrlCenter is on the same Docker network, leave out `ports:` and connect to `http://socket-proxy:2375`.

## What each container takes

Its page shows each running container's CPU and memory, a moment after the list, and can sort by either. In any order, the three that take the most stand out, from half a CPU up. 100% is all of one CPU, as `docker stats` counts it, so a container that uses several goes past it. A line over the list says how many CPUs the host has, and how much memory, unless each container is held to a limit of its own. Memory leaves out the files Linux keeps there while there's room.

With more than 20 containers running, each refresh reads the ten busiest and those on your screen. The rest are read when you sort by CPU or memory, filter the list or show all of it.

`CONTAINERS=1` is all the proxy needs for these. One that passes on the list but not a container's `stats` leaves the list without them, and it says so. A host that doesn't count memory, as a Raspberry Pi may not, shows CPU alone.

## A container that keeps restarting

One that Docker starts again each time it stops, over and over, is listed first and in red, as one failing its health check is, and its card, Admin's Overview and its alert say so. One that you restart, or that an update does, isn't called that. It takes a minute or two to notice, up to ten for one that runs a few minutes each time. It's read from the list of containers, so the proxy needs nothing more for it.
