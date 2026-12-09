## If it won't connect

- **It worked once, then stopped.** The key reached TrueNAS over plain http, and TrueNAS cancelled it. Reset the key in TrueNAS and use the `https://` address.
- **TrueNAS is behind a reverse proxy.** The proxy has to reach TrueNAS over https and let CtrlCenter's own address through any access list. It should pass WebSockets on too: without them CtrlCenter falls back to TrueNAS's older REST API, which TrueNAS is phasing out.
