// Nextcloud: its serverinfo app's API (shipped and on by default), which
// answers an admin, signed in with basic auth: an app password made for
// CtrlCenter rather than the admin's own. Its file count is the one
// serverinfo keeps, which Nextcloud's background jobs bring up to date, so
// it moves once a day or so. Free space is its data folder's disk's.
import { defineLite } from "./schema";

export const nextcloud = defineLite({
  id: "nextcloud",
  label: "Nextcloud",
  tagline: "Files and sharing",
  icon: "nextcloud",
  group: "Storage & Containers",
  intro: "How many people used it today, its files and shares, and the free space on its disk.",
  placeholder: "http://192.168.1.10:8080",
  credentials: "userPass",
  usernameLabel: "Admin username",
  // Its admin's sign-in is needed, though a basic one may otherwise be
  // left blank.
  keyOptional: false,
  signInHint:
    "An admin's username, and an app password made for CtrlCenter: in Nextcloud, your avatar → Personal settings → Security → Devices & sessions → Create new app password. Only an admin can read these numbers.",
  images: ["nextcloud"],
  webPorts: [80, 443],
  liveMs: 300_000,
  auth: { type: "basic" },
  requests: {
    info: { path: "/ocs/v2.php/apps/serverinfo/api/v1/info?format=json" },
  },
  probe: { from: "info", expect: "$.ocs.data.nextcloud.system.version", version: "$.ocs.data.nextcloud.system.version" },
  fields: [
    { label: "Active today", from: "info", path: "$.ocs.data.activeUsers.last24hours" },
    { label: "Files", from: "info", path: "$.ocs.data.nextcloud.storage.num_files", format: "compact" },
    // Not a negative "unknown" or "unlimited" (an object store's).
    { label: "Free space", from: "info", path: "$.ocs.data.nextcloud.system.freespace", where: ">= 0", format: "bytes" },
    { label: "Shares", from: "info", path: "$.ocs.data.nextcloud.shares.num_shares", format: "compact" },
  ],
  health: [{ from: "info", path: "$.ocs.data.nextcloud.system.freespace", where: ">= 0", test: "< 1073741824", says: "Its disk has under 1 GiB free", well: "Its disk has over 1 GiB free" }],
});
