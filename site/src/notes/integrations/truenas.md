## What it shows

- **Pools**: whether each is healthy and how full it is, and its last scrub.
- **Apps**: which are running, and which have an update waiting.
- **Alerts** TrueNAS raised that nobody dismissed.
- **The system and its disks**: the version, the load, and each disk with its pool and temperature.
- **The last 24 hours**, or the last hour: the load, the memory its services and ZFS's cache take, and the disks' temperatures. With more than five disks, the five that ran hottest are drawn and a line says what the others stayed between. CtrlCenter reads these once a minute, for the first 48 disks TrueNAS lists.

A disk that's asleep is left asleep, so it has no temperature until something else wakes it. TrueNAS before 25.04 has no chart of its memory.

## If it won't connect

- **It worked once, then stopped.** TrueNAS 25.04 and later cancel a key that signs in to their WebSocket API over plain http: through a proxy that talks plain http to TrueNAS, or from another tool given the same key. Reset the key in TrueNAS and use the `https://` address, all the way to TrueNAS.
- **TrueNAS is behind a reverse proxy.** The proxy has to reach TrueNAS over https and let CtrlCenter's own address through any access list. It should pass WebSockets on too: without them CtrlCenter falls back to TrueNAS's older REST API, which TrueNAS is phasing out.
