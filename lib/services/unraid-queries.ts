// Every GraphQL document the Unraid client (#1133) sends, in one place with
// nothing imported, so scripts/check-unraid-schema.mjs can read them as they
// are and validate each against Unraid's published schema. Only the field
// names these documents ask for come from that schema (GPL-2.0-or-later):
// it isn't copied here, and the check downloads it each time it runs.
//
// Each read is its own request: a field Unraid can't answer (the VMs while
// they're turned off, Docker while it's stopped, a part the key may not
// read) fails its whole document, and one document failing leaves the rest.

// A disk as each of the array's lists gives it. Sizes are in kilobytes:
// `size` in 1024-byte blocks, as the disk reports it, and the file system's
// in thousands of bytes, as the API converts them.
const DISK = "id idx name device type status temp isSpinning rotational numErrors size fsSize fsFree fsUsed fsType";

export const UNRAID_DOCUMENTS = {
  // The array: its state and space, the parity check's progress, and each
  // disk in it, the cache pools' included.
  array: `query UnraidArray {
  array {
    state
    capacity { kilobytes { free used total } }
    parityCheckStatus { status progress date duration speed errors }
    parities { ${DISK} }
    disks { ${DISK} }
    caches { ${DISK} }
  }
}`,
  // What the parity check has found, and what kind of operation it is (a
  // check, a parity sync, a disk rebuild or clear): only Unraid's own
  // variables say.
  parity: `query UnraidParity {
  vars { sbSyncErrs mdResyncAction }
}`,
  docker: `query UnraidDocker {
  docker { containers { id names image state status autoStart isUpdateAvailable } }
}`,
  // The unread notifications, counted by importance, and the latest of
  // them. Unraid applies the limit before an importance filter, so the
  // alerts and warnings are picked from the latest of every kind.
  notifications: `query UnraidNotifications($limit: Int!) {
  notifications {
    overview { unread { info warning alert total } }
    list(filter: { type: UNREAD, offset: 0, limit: $limit }) { id title subject description importance timestamp }
  }
}`,
  vms: `query UnraidVms {
  vms { domains { id name state } }
}`,
  system: `query UnraidSystem {
  info {
    os { hostname uptime }
    versions { core { unraid } }
    cpu { brand cores threads }
  }
  metrics {
    cpu { percentTotal }
    memory { total percentTotal }
  }
}`,
  // How busy it is, for the lines recorded each minute (#1444): the system's
  // own reading above has them too, with more than they need.
  metrics: `query UnraidMetrics {
  metrics {
    cpu { percentTotal }
    memory { percentTotal }
  }
}`,
  startContainer: `mutation UnraidStartContainer($id: PrefixedID!) {
  docker { start(id: $id) { id state status } }
}`,
  stopContainer: `mutation UnraidStopContainer($id: PrefixedID!) {
  docker { stop(id: $id) { id state status } }
}`,
  restartContainer: `mutation UnraidRestartContainer($id: PrefixedID!) {
  docker { restart(id: $id) { id state status } }
}`,
} as const;

export type UnraidDocument = keyof typeof UNRAID_DOCUMENTS;

// How many of the latest unread notifications are read for the alerts and
// warnings among them; the overview counts them all. Generous: Unraid
// limits before it filters by importance, and a server that leaves its
// daily reports unread holds hundreds, an alert behind them. They're small
// files it keeps in memory.
export const UNRAID_NOTICE_LIMIT = 1000;

// The oldest API this client reads: the one Unraid 7.2.0 ships, whose
// release notes name it 4.25.3. Every document is checked against it as
// well as the latest, but for these, which the client falls back from where
// the API is older: a restart is a stop and a start before 4.36.
export const UNRAID_OLDEST_API = "v4.25.3";
export const UNRAID_NEWER_THAN_OLDEST: readonly UnraidDocument[] = ["restartContainer"];
