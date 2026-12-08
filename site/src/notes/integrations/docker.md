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
