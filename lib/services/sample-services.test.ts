import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startFakeServices, FAKE_KEY, FAKE_USER, FAKE_PASSWORD } from "../../scripts/fake-services.mjs";
import { TORRENT_HASH_PATTERN, deleteTorrent, getQbittorrentDetail, pauseTorrent, recheckTorrent, resumeTorrent } from "./qbittorrent";
import { approveRequest, approveRequestTo, declineRequest, getSeerrChoices, getSeerrDetail } from "./seerr";
import { getArrDetail } from "./arr";

// The sample services (scripts/fake-services.mjs) that the smoke run, the
// README screenshots and the persona audits (#692) drive the app against,
// read and acted on by the app's own clients. The first audit couldn't judge
// the integrations' actions: Pause answered "Bad request" and Approve
// "HTTP 404", Radarr's history named no movie to link, and the *arr pages
// showed two different "missing" counts.
let server: { base: string; close: () => Promise<void> };
beforeAll(async () => {
  server = await startFakeServices();
});
afterAll(() => server.close());

describe("the sample qBittorrent", () => {
  const cfg = () => ({ url: `${server.base}/qbittorrent`, username: FAKE_USER, password: FAKE_PASSWORD });

  it("keys its torrents by real info-hashes, which an action accepts", async () => {
    const { torrents } = await getQbittorrentDetail(cfg());
    expect(torrents.length).toBeGreaterThan(0);
    for (const t of torrents) expect(t.hash, t.name).toMatch(TORRENT_HASH_PATTERN);
  });

  it("stops, starts and removes a torrent", async () => {
    const before = await getQbittorrentDetail(cfg());
    const t = before.torrents.find((x) => x.state === "downloading")!;
    await pauseTorrent(cfg(), t.hash);
    expect((await getQbittorrentDetail(cfg())).torrents.find((x) => x.hash === t.hash)?.state).toBe("paused");
    await resumeTorrent(cfg(), t.hash);
    expect((await getQbittorrentDetail(cfg())).torrents.find((x) => x.hash === t.hash)?.state).toBe("downloading");
    await deleteTorrent(cfg(), t.hash, false);
    expect((await getQbittorrentDetail(cfg())).torrents.some((x) => x.hash === t.hash)).toBe(false);
  });

  // #869: neither a recheck nor a torrent whose files are missing could be
  // tried against it.
  it("holds a torrent whose files are missing, and rechecks it", async () => {
    const missing = (await getQbittorrentDetail(cfg())).torrents.find((x) => x.missingFiles)!;
    expect(missing.state).toBe("error");
    await recheckTorrent(cfg(), missing.hash);
    expect((await getQbittorrentDetail(cfg())).torrents.find((x) => x.hash === missing.hash)?.state).toBe("checking");
  });
});

describe("the sample Seerr", () => {
  const cfg = () => ({ url: `${server.base}/seerr`, apiKey: FAKE_KEY });

  it("approves and declines a waiting request, which then waits no more", async () => {
    const { waiting, pending } = await getSeerrDetail(cfg());
    expect(waiting.length).toBe(pending);
    const [first, second] = waiting;
    await approveRequest(cfg(), first.id);
    await declineRequest(cfg(), second.id);
    const after = await getSeerrDetail(cfg());
    expect(after.waiting.map((r) => r.id)).not.toContain(first.id);
    expect(after.waiting.map((r) => r.id)).not.toContain(second.id);
    expect(after.pending).toBe(pending - 2);
  });

  // #868: its Processing count stayed at 2 while the list said 3, and 5
  // once two were approved.
  it("counts as many processing as its list says", async () => {
    const processing = (d: { requests: { status: string }[] }) => d.requests.filter((r) => r.status === "processing").length;
    const before = await getSeerrDetail(cfg());
    expect(before.processing).toBe(processing(before));
    if (before.waiting[0]) await approveRequest(cfg(), before.waiting[0].id);
    const after = await getSeerrDetail(cfg());
    expect(after.processing).toBe(processing(after));
  });
});

// Before the other tests' approvals, which leave nothing waiting: a server
// of its own.
describe("the sample Seerr's servers (#985)", () => {
  it("say where each request goes, and take another", async () => {
    const own = await startFakeServices();
    try {
      const cfg = { url: `${own.base}/seerr`, apiKey: FAKE_KEY };
      const read = () => getSeerrDetail(cfg, { servers: true });
      const before = await read();
      expect(before.waiting.map((r) => [r.is4k ?? false, r.server])).toEqual([[false, "Radarr"], [false, "Sonarr"], [true, "Radarr 4K"]]);
      expect(before.requests.filter((r) => r.status === "processing" || r.status === "available").every((r) => r.server)).toBe(true);
      const film = before.waiting[0];
      const { servers, profiles } = await getSeerrChoices(cfg, film.id, 1);
      expect(servers.map((s) => s.name)).toEqual(["Radarr", "Radarr for the children"]);
      await approveRequestTo(cfg, film.id, { server: 1, profile: profiles![0].id });
      expect((await read()).requests.find((r) => r.id === film.id)).toMatchObject({ status: "processing", server: "Radarr for the children", profile: profiles![0].name });
      await expect(approveRequest(cfg, film.id)).rejects.toThrow("it's already approved, and it went to Radarr for the children");
    } finally {
      await own.close();
    }
  });
});

describe("the sample Sonarr and Radarr", () => {
  it("link each movie in Radarr's history to its page", async () => {
    const radarr = await getArrDetail("radarr", { url: `${server.base}/radarr`, apiKey: FAKE_KEY });
    expect(radarr.recent.length).toBeGreaterThan(0);
    for (const r of radarr.recent) expect(r.href, r.title).toMatch(/\/radarr\/movie\/\d+$/);
  });

  // #918: only Sonarr's "Import pending" could be seen; Radarr had nothing
  // stuck.
  it("have a stuck download each, Radarr's one that failed", async () => {
    const radarr = await getArrDetail("radarr", { url: `${server.base}/radarr`, apiKey: FAKE_KEY });
    expect(radarr.queue.find((q) => q.status === "failed")).toMatchObject({ title: "Past Lives", state: "Download failed", message: "qBittorrent is reporting an error" });
    const sonarr = await getArrDetail("sonarr", { url: `${server.base}/sonarr`, apiKey: FAKE_KEY });
    expect(sonarr.queue.find((q) => q.status === "warning")?.state).toBe("Import pending");
  });

  it("count as many missing in the list as in the library", async () => {
    for (const kind of ["sonarr", "radarr"] as const) {
      const d = await getArrDetail(kind, { url: `${server.base}/${kind}`, apiKey: FAKE_KEY });
      expect(d.library?.parts.find((p) => p.label === "Missing")?.value, kind).toBe(d.missingTotal);
    }
  });
});
