## What it shows

- **Pools**: whether each is healthy and how full it is, and its last scrub.
- **Apps**: which are running, and which have an update waiting.
- **Alerts** TrueNAS raised that nobody dismissed.
- **The system and its disks**: the version, the load, and each disk with its pool and temperature.
- **The last 24 hours**, or the last hour: the load, the memory its services and ZFS's cache take, and the disks' temperatures. With more than five disks, the five that ran hottest are drawn and a line says what the others stayed between. A hard drive is marked as warm from 45°C and as hot from 55°C, an SSD from 60°C and 70°C. CtrlCenter reads these once a minute, for the first 48 disks TrueNAS lists.

CtrlCenter asks a TrueNAS before 25.10 to leave a sleeping disk asleep, so that disk has no temperature until something else wakes it. TrueNAS 25.10 and later takes no such request: it reads its disks itself, once every five minutes at the most. TrueNAS before 25.04 has no chart of its memory.

## If it won't connect

- **It worked once, then stopped.** TrueNAS 25.04 and later cancel a key that signs in to their WebSocket API over plain http: through a proxy that talks plain http to TrueNAS, or from another tool given the same key. Reset the key in TrueNAS and use the `https://` address, all the way to TrueNAS.
- **TrueNAS is behind a reverse proxy.** The proxy has to reach TrueNAS over https and let CtrlCenter's own address through any access list. It should pass WebSockets on too: without them CtrlCenter falls back to TrueNAS's older REST API, which TrueNAS is phasing out.
