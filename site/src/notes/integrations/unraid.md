CtrlCenter reads Unraid's own API, which is built into Unraid 7.2 and later. On Unraid 7.0 or 7.1, install the **Unraid Connect** plugin from Community Applications first: it adds the same API, and you don't need to sign in to Unraid Connect to use it.

## A key that reads less

The Viewer role reads everything CtrlCenter shows and changes nothing. You can give a key less instead: read permission on Array, Vars (where the parity check's errors are), Docker, VMs, Notifications and Info. A part it can't read is left out of the page, which says so.

For actions, the key also needs update permission on Docker, or the Admin role. They start, stop and restart containers; the VMs and the array are only ever read.

Over a plain `http://` address the key crosses your network readable, and the Security checklist says so. To encrypt it, turn on Unraid's **Use SSL/TLS** (Settings → Management Access) and use the `https://` address, with **Allow self-signed certificate** on if Unraid made its certificate itself.

## What it shows

- **The array**: whether it's started, its used and free space, and how full each data disk is. The Integrations page's Storage total adds its free space to any TrueNAS's.
- **Each disk**, parity, data and pool devices: its status, temperature (or that it's spun down) and read and write errors.
- **The parity check**: its progress and speed while it runs, and what the last one found. A parity sync, a disk rebuild or a clear shows in its place while it runs.
- **Docker containers**, running, paused and stopped, each with its status and whether an update is waiting. The Integrations page's Containers total counts them. Docker runs only while the array is started.
- **VMs** and their state.
- **Alerts and warnings** Unraid raised that are still unread, the latest ten listed with when each was raised. Archive one in Unraid once it's dealt with, and CtrlCenter lets it go. Its other notifications are counted.
- **The last 24 hours**, or the last hour: its CPU and memory in use and its disks' temperatures. With more than five disks, the five that ran hottest are drawn and a line says what the others stayed between. A hard drive is marked as warm from 45°C and as hot from 55°C, an SSD from 60°C and 70°C. CtrlCenter reads these once a minute, for the first 48 disks Unraid lists, and never wakes one: a disk that's spun down has no temperature.

Its card turns red, and says why, when the array isn't started, a disk is disabled, the wrong one or reports errors, the parity check finds errors, the array is over 90% full, a VM crashed, or there's an unread alert. A server with no array set up yet isn't red.

## What it can't see

A disk that's pulled, or drops off, isn't in Unraid's API's lists, so it isn't on its page, and the disk alert says nothing of it. It reaches you through Unraid's own alert about it ("Disk N in error state"), which the card shows while it's unread, and which is sent when the notification alert is on.

## If it won't connect

- **"No Unraid API at this address."** The Unraid is older than 7.2 and doesn't have the Unraid Connect plugin, or the address isn't the one you open Unraid's web page at.
- **"This address doesn't answer as Unraid's API."** Something answered, but not Unraid's API: check the address, that it's Unraid 7.2 or later (or 7.0 or 7.1 with the Unraid Connect plugin), and that nothing in front of Unraid asks for a sign-in of its own.
- **"Unraid sends this address on to https."** Unraid's **Use SSL/TLS** (Settings → Management Access) sends its http address on to https. Use the `https://` address, and turn on **Allow self-signed certificate** if Unraid made its certificate itself: that setting applies to an https address alone.
- **"Unraid sends this address on to another."** With SSL set to Strict, Unraid sends every address on to its myunraid.net one. Use the address Unraid's own page opens at.
- **"The API key can't read …"** The key is missing a permission. The Viewer role has them all. Test connection names any part the key can't read, and the page says so where that part would be.

## How it was checked

The Unraid integration was built from Unraid's documentation and its published API schema, and is checked against that schema each week: every request CtrlCenter sends, and the sample Unraid its own tests use. It hasn't been checked against a running Unraid, which can't run where CtrlCenter is built.
