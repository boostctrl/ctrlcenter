import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startFakeServices, FAKE_KEY, FAKE_USER, FAKE_PASSWORD } from "../../scripts/fake-services.mjs";
import { TORRENT_HASH_PATTERN, deleteTorrent, getQbittorrentDetail, pauseTorrent, resumeTorrent } from "./qbittorrent";
import { approveRequest, declineRequest, getSeerrDetail } from "./seerr";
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
});

describe("the sample Sonarr and Radarr", () => {
  it("link each movie in Radarr's history to its page", async () => {
    const radarr = await getArrDetail("radarr", { url: `${server.base}/radarr`, apiKey: FAKE_KEY });
    expect(radarr.recent.length).toBeGreaterThan(0);
    for (const r of radarr.recent) expect(r.href, r.title).toMatch(/\/radarr\/movie\/\d+$/);
  });

  it("count as many missing in the list as in the library", async () => {
    for (const kind of ["sonarr", "radarr"] as const) {
      const d = await getArrDetail(kind, { url: `${server.base}/${kind}`, apiKey: FAKE_KEY });
      expect(d.library?.parts.find((p) => p.label === "Missing")?.value, kind).toBe(d.missingTotal);
    }
  });
});
