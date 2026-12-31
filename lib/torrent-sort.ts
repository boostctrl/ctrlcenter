// The order qBittorrent's page lists its torrents in, as last picked in this
// browser (#1475). In a cookie and not the browser's storage, so the page
// comes from the server in that order: it stood in the standard one until its
// script had run. Pure, for the page and the browser both.

// "Status" is what the page opens with, so an errored or stalled one is at
// the top, not 10th of 13 (#1398). "Activity" keeps the server's order, those
// moving data first.
export const TORRENT_SORTS = ["status", "activity", "name", "progress"] as const;
export type TorrentSort = (typeof TORRENT_SORTS)[number];

export const TORRENT_SORT_COOKIE = "ctrlcenter_torrent_sort";

export const torrentSortFrom = (value: string | undefined): TorrentSort => TORRENT_SORTS.find((s) => s === value) ?? "status";

// What `document.cookie` is set to, and what it says. Sent with the pages it's
// for alone.
export const torrentSortCookie = (sort: TorrentSort, secure: boolean): string =>
  `${TORRENT_SORT_COOKIE}=${sort}; Path=/admin/integrations; Max-Age=${365 * 24 * 60 * 60}; SameSite=Lax${secure ? "; Secure" : ""}`;
export const torrentSortIn = (cookies: string): string | undefined =>
  cookies
    .split("; ")
    .find((c) => c.startsWith(`${TORRENT_SORT_COOKIE}=`))
    ?.slice(TORRENT_SORT_COOKIE.length + 1);
