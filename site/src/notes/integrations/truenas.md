## If it won't connect

- **It worked once, then stopped.** The key reached TrueNAS over plain http, and TrueNAS cancelled it. Make a new one and use the `https://` address.
- **TrueNAS is behind a reverse proxy.** The proxy has to pass WebSockets on, reach TrueNAS over https, and let CtrlCenter's own address through any access list.
