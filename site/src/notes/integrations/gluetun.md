## Give CtrlCenter a key

Gluetun 3.40 and later answer only to a key you've set up. Add a role to `/gluetun/auth/config.toml` in Gluetun's container:

```toml title="config.toml"
[[roles]]
name = "ctrlcenter"
routes = ["GET /v1/vpn/status", "GET /v1/publicip/ip", "GET /v1/portforward"]
auth = "apikey"
apikey = "a-long-random-key"
```

Restart Gluetun, then use that key in CtrlCenter. [Gluetun's own instructions](https://github.com/qdm12/gluetun-wiki/blob/HEAD/setup/advanced/control-server.md).

## Guarding qBittorrent

With qBittorrent connected too, CtrlCenter warns you when torrents move while the VPN is down, or from an address that isn't the VPN's. The second needs qBittorrent 5.1 or later. [More about the guard](/guide/integrations/#gluetun-the-vpn-guard).

## The forwarded port

If your VPN forwards a port, others reach qBittorrent through it only when qBittorrent listens on that same port. Gluetun's card and page in CtrlCenter say when it doesn't, and so does qBittorrent's page. Set the port in qBittorrent's options, under *Connection*, or have Gluetun set it each time the port changes, with [the command in its own instructions](https://github.com/qdm12/gluetun-wiki/blob/HEAD/setup/advanced/vpn-port-forwarding.md#qbittorrent-example).
