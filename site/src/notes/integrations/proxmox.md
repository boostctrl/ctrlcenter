CtrlCenter reads Proxmox VE's own API, with an API token, and only ever reads it: it starts and stops nothing. Any node's address reads the whole cluster.

## The token

1. In Proxmox VE, open **Datacenter → Permissions → API Tokens**, press **Add**, choose a user (`root@pam`, or one of its own) and a name, and leave **Privilege Separation** ticked. Copy the **Token ID** and the **Secret**: the secret is shown once.
2. Under **Datacenter → Permissions**, press **Add → API Token Permission**: path `/`, the token, role **PVEAuditor**, with **Propagate** ticked.
3. A user other than `root@pam` needs **PVEAuditor** on `/` as well (**Add → User Permission**): a token with separated privileges may do only what both it and its user may.

PVEAuditor reads everything the page shows and changes nothing. A token given less is read for what it may see. Proxmox VE leaves out of its lists what a token can't see, rather than refusing it, so CtrlCenter asks what the token may read before it says there's none. What it can't read isn't watched, and no alert about it can be sent: the card and the page are worth a look, in amber, and say what to give the token, as Test connection does. Each part needs:

- **The cluster's status** (quorum, and which nodes corosync sees online): Sys.Audit on `/`.
- **The nodes' tasks** (backups, failed tasks): Sys.Audit on `/nodes`.
- **The VMs and containers**: VM.Audit on `/vms`.
- **The storages**: Datastore.Audit on `/storage`.

The secret's field also takes the whole token as Proxmox VE writes it, `root@pam!ctrlcenter=…`, with the Token ID left blank.

## What it shows

- **The cluster**: its name, whether it's quorate, and the nodes online. A node on its own says so.
- **Each node**: online or not, its CPU and memory in use, its uptime and its Proxmox VE version.
- **The VMs and LXC containers**: running or stopped, their CPU and memory, and whether the HA manager looks after them. Templates aren't counted. A large cluster's page lists the first 200: those in the HA manager's error state, then the running, by name.
- **Each storage**: how full it is. A shared storage is listed once, however many nodes use it; a node's own under its node.
- **Backups**: each backup task that ended in the last day, the failed first.
- **Failed tasks**: the tasks that ended in an error in the last two weeks, such as a VM that wouldn't start, backups older than a day among them. They're for information, and turn nothing red: what failed may have been done since.

Its card turns red, and says why, when the cluster loses quorum, a node is offline, a guest is in the HA manager's error state, a storage is over 90% full, or a backup task failed in the last day. A guest that's stopped isn't a problem: it's often meant to be. A backup that finished with warnings isn't a failure; its page says so.

A backup task that failed stays red for a day after it failed, whatever runs after it, and its alert is sent once. Proxmox VE doesn't say which backup job a task ran for, so CtrlCenter doesn't guess whether a later one that succeeded was the same job. A node that ran more backups in two days than CtrlCenter reads of one (500) isn't read whole: a failure seen among those read is red, as "at least" that many, and with none seen the card is amber, worth a look, rather than saying they're all well.

A day with no backup at all turns nothing red either, as many back up weekly, or with something else. Turn on **A day passes with no backup**, under Alerts, to be told of it: its card and the Overview then say so too, in amber, with when the last one ended.

Its storage isn't in the Integrations page's Storage total: a storage Proxmox VE uses is often a TrueNAS or Unraid share counted there already, and two of its own, such as `local` and `local-zfs`, can sit on one disk.

## If it won't connect

- **"Invalid token."** Proxmox VE didn't take it: check the Token ID and the secret, and that the token hasn't expired.
- **"Certificate not trusted."** Proxmox VE makes its own certificate. Turn on **Allow self-signed certificate**, or give Proxmox VE a certificate CtrlCenter trusts.
- **"Proxmox VE answers on https, at port 8006."** The address is http: use `https://` with port 8006.
- **"The token can't read …"** It's missing a privilege: give it, and its user unless that's `root@pam`, the PVEAuditor role on `/`.

## How it was checked

The Proxmox VE integration was built from Proxmox VE's documentation and its published API schema, and is checked against that schema each week: every path, parameter and property CtrlCenter reads, in the latest Proxmox VE and in 8.0, and the sample Proxmox VE its own tests use. It hasn't been checked against a running Proxmox VE, which can't run where CtrlCenter is built.
