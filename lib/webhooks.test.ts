import { describe, it, expect } from "vitest";
import {
  parseArrWebhook,
  parseSeerrWebhook,
  parseWebhook,
  toContent,
  mergeDigest,
  mergeDigests,
  fmtBytes,
  episodeCodes,
  clamp,
  type DigestGroup,
  type WebhookNotification,
  type WebhookReport,
} from "./webhooks";
import { buildNotificationRequest } from "./alerts";
import { buildSubject } from "./webhook-email";

const POSTER = "https://artworks.thetvdb.com/banners/posters/the-bear.jpg";
const series = {
  id: 1,
  title: "The Bear",
  year: 2022,
  type: "standard",
  genres: ["Comedy", "Drama"],
  images: [
    { coverType: "banner", url: "/MediaCover/1/banner.jpg", remoteUrl: "https://artworks.thetvdb.com/b.jpg" },
    { coverType: "poster", url: "/MediaCover/1/poster.jpg", remoteUrl: POSTER },
  ],
};
const episodes = [
  { seasonNumber: 4, episodeNumber: 3, title: "Scrap", airDate: "2025-06-25" },
  { seasonNumber: 4, episodeNumber: 4, title: "Replicants", airDate: "2025-06-25" },
];
const labels = (r?: WebhookReport) => r?.facts.map((f) => f.label);
const fact = (r: WebhookReport | undefined, label: string) => r?.facts.find((f) => f.label === label);

describe("parseArrWebhook (Sonarr/Radarr)", () => {
  it("reports a Sonarr grab: series, episode codes, release facts, poster and link", () => {
    const n = parseArrWebhook("sonarr", {
      eventType: "Grab",
      instanceName: "Sonarr",
      applicationUrl: "https://sonarr.lan",
      series,
      episodes: [episodes[0]],
      release: {
        quality: "WEBDL-1080p",
        qualityVersion: 1,
        releaseGroup: "NTb",
        releaseTitle: "The.Bear.S04E03.1080p.WEB.H264-NTb",
        indexer: "NZBgeek",
        size: 1503238553,
        languages: [{ id: 1, name: "English" }],
      },
      downloadClient: "SABnzbd",
      customFormatInfo: { customFormats: [{ id: 1, name: "WEB Tier 01" }], customFormatScore: 1250 },
    });
    expect(n?.title).toBe("Sonarr grabbed: The Bear S04E03");
    expect(n?.body).toBe("WEBDL-1080p · 1.4 GiB · NTb · NZBgeek");
    expect(n?.url).toBe("https://sonarr.lan");
    expect(n?.report).toMatchObject({
      service: "sonarr",
      app: "Sonarr",
      event: "Grabbed",
      level: "info",
      headline: "The Bear",
      subtitle: "Season 4 · Episode 3 · Aired Jun 25, 2025",
      summary: "The Bear S04E03",
      image: { url: POSTER, alt: "The Bear poster" },
      link: { label: "Open in Sonarr", url: "https://sonarr.lan" },
    });
    expect(labels(n?.report)).toEqual([
      "Episodes",
      "Quality",
      "Size",
      "Release group",
      "Indexer",
      "Download client",
      "Languages",
      "Custom formats",
      "Release",
    ]);
    expect(fact(n?.report, "Episodes")?.value).toBe('S04E03 "Scrap"');
    expect(fact(n?.report, "Custom formats")?.value).toBe("+1,250 (WEB Tier 01)");
    expect(fact(n?.report, "Release")).toMatchObject({ mono: true });
  });

  it("reports an upgrade import: file quality with media info, a collapsed range, the replaced file", () => {
    const n = parseArrWebhook("sonarr", {
      eventType: "Download",
      series,
      episodes,
      episodeFile: {
        quality: "WEBDL-1080p",
        qualityVersion: 1,
        releaseGroup: "NTb",
        sceneName: "The.Bear.S04E03E04.1080p.WEB.H264-NTb",
        size: 1503238553,
        mediaInfo: { width: 1920, height: 1080, videoCodec: "h264", audioCodec: "EAC3", audioChannels: 5.1 },
      },
      isUpgrade: true,
      deletedFiles: [{ quality: "HDTV-720p" }],
      release: { releaseTitle: "The.Bear.S04E03E04.1080p.WEB.H264-NTb", indexer: "NZBgeek" },
      downloadClientType: "SABnzbd",
    });
    expect(n?.title).toBe("Sonarr upgraded: The Bear S04E03-E04");
    expect(n?.report).toMatchObject({
      event: "Upgraded",
      level: "success",
      subtitle: "Season 4 · Episodes 3–4 · Aired Jun 25, 2025",
      chips: ["WEBDL-1080p", "1.4 GiB", "NTb", "NZBgeek", "was HDTV-720p"],
    });
    expect(fact(n?.report, "Episodes")?.value).toBe('S04E03 "Scrap"\nS04E04 "Replicants"');
    expect(fact(n?.report, "Quality")?.value).toBe("WEBDL-1080p · 1920×1080 h264 · EAC3 5.1");
    expect(fact(n?.report, "Replaced")?.value).toBe("HDTV-720p");
    expect(fact(n?.report, "Download client")?.value).toBe("SABnzbd");
  });

  it("shows an air date only when every episode carries the same one", () => {
    const subtitle = (eps: Record<string, unknown>[]) =>
      parseArrWebhook("sonarr", { eventType: "Grab", series, episodes: eps })?.report?.subtitle;
    const dated = { seasonNumber: 4, episodeNumber: 1, airDate: "2025-06-25" };
    // One episode TBA, or a template placeholder left in: no shared date.
    expect(subtitle([dated, { seasonNumber: 4, episodeNumber: 2 }])).toBe("Season 4 · Episodes 1–2");
    expect(subtitle([dated, { seasonNumber: 4, episodeNumber: 2, airDate: "{{AirDate}}" }])).toBe("Season 4 · Episodes 1–2");
    expect(subtitle([dated, { seasonNumber: 4, episodeNumber: 2, airDate: "2025-07-02" }])).toBe("Season 4 · Episodes 1–2");
    expect(subtitle(episodes)).toBe("Season 4 · Episodes 3–4 · Aired Jun 25, 2025");
  });

  it("names a daily series' episodes by their air date, the way Sonarr names the files (#351)", () => {
    const show = { id: 3, title: "The Daily Show", type: "daily" };
    const n = parseArrWebhook("sonarr", {
      eventType: "Download",
      series: show,
      episodes: [
        { id: 301, seasonNumber: 2026, episodeNumber: 271, title: "Day 1", airDate: "2026-10-01" },
        { id: 302, seasonNumber: 2026, episodeNumber: 272, title: "Day 2", airDate: "2026-10-02T23:30:00Z" },
      ],
      episodeFile: { quality: "WEBDL-1080p" },
    });
    expect(fact(n?.report, "Episodes")?.value).toBe('2026-10-01 "Day 1"\n2026-10-02 "Day 2"');
    // One with no date yet keeps its code rather than go unnamed; a standard
    // series keeps its codes whatever the dates.
    const tba = parseArrWebhook("sonarr", {
      eventType: "Grab",
      series: show,
      episodes: [{ id: 303, seasonNumber: 2026, episodeNumber: 273, title: "Day 3", airDate: "TBA" }],
    });
    expect(fact(tba?.report, "Episodes")?.value).toBe('S2026E273 "Day 3"');
    const weekly = parseArrWebhook("sonarr", { eventType: "Grab", series, episodes });
    expect(fact(weekly?.report, "Episodes")?.value).toBe('S04E03 "Scrap"\nS04E04 "Replicants"');
  });

  it("titles a daily series' event by air date too, and its subtitle (#452)", () => {
    const show = { id: 3, title: "The Daily Show", type: "daily" };
    const day = (d: number, airDate = `2026-10-0${d}`) => ({
      id: 300 + d,
      seasonNumber: 2026,
      episodeNumber: 270 + d,
      title: `Day ${d}`,
      airDate,
    });
    const one = parseArrWebhook("sonarr", { eventType: "Download", series: show, episodes: [day(1)], episodeFile: {} });
    expect(one?.title).toBe("Sonarr imported: The Daily Show 2026-10-01");
    expect(one?.report?.summary).toBe("The Daily Show 2026-10-01");
    expect(one?.report?.subtitle).toBe("Aired Oct 1, 2026");
    // Out of order, a range; the subtitle counts them.
    const two = parseArrWebhook("sonarr", { eventType: "Grab", series: show, episodes: [day(3), day(1)] });
    expect(two?.title).toBe("Sonarr grabbed: The Daily Show 2026-10-01 - 2026-10-03");
    expect(two?.report?.subtitle).toBe("2 episodes · Aired Oct 1, 2026 – Oct 3, 2026");
    // A season pack of them names its dates where a series' names its season.
    const file = { quality: "WEBDL-1080p", size: 1024 ** 3 };
    const pack = parseArrWebhook("sonarr", {
      eventType: "Download",
      series: show,
      episodes: [day(1), day(2)],
      episodeFiles: [file, file],
    });
    expect(pack?.title).toBe("Sonarr imported: The Daily Show 2026-10-01 - 2026-10-02 (2 episodes)");
    // One with no date yet keeps them all on their codes.
    const tba = parseArrWebhook("sonarr", { eventType: "Grab", series: show, episodes: [day(1), day(2, "TBA")] });
    expect(tba?.title).toBe("Sonarr grabbed: The Daily Show S2026E271-E272");
    expect(tba?.report?.subtitle).toBe("Season 2026 · Episodes 271–272");
  });

  it("folds a season pack's episodeFiles[] into counts and a summed size", () => {
    const file = { quality: "Bluray-1080p", size: 1024 ** 3 };
    const n = parseArrWebhook("sonarr", {
      eventType: "Download",
      series,
      episodes: [1, 2, 3].map((e) => ({ seasonNumber: 4, episodeNumber: e, title: `Ep ${e}` })),
      episodeFiles: [file, file, file],
      fileCount: 3,
      release: { indexer: "HDBits" },
    });
    expect(n?.title).toBe("Sonarr imported: The Bear S04 (3 episodes)");
    expect(n?.report?.event).toBe("Imported");
    expect(labels(n?.report)).toEqual(["Episodes", "Files", "Quality", "Size", "Indexer"]);
    expect(fact(n?.report, "Files")?.value).toBe("3");
    expect(fact(n?.report, "Size")?.value).toBe("3 GiB");
    expect(fact(n?.report, "Episodes")?.value.split("\n")).toHaveLength(3);
  });

  it("labels a season pack that replaced its files Upgraded, as a single episode's is (#351)", () => {
    const file = { quality: "Bluray-1080p", size: 1024 ** 3 };
    const pack = (over: Record<string, unknown>) =>
      parseArrWebhook("sonarr", {
        eventType: "Download",
        series,
        episodes: [1, 2, 3].map((e) => ({ seasonNumber: 4, episodeNumber: e, title: `Ep ${e}` })),
        episodeFiles: [file, file, file],
        ...over,
      });
    const upgraded = pack({ isUpgrade: true, deletedFiles: [{ quality: "WEBDL-1080p" }] });
    expect(upgraded?.title).toBe("Sonarr upgraded: The Bear S04 (3 episodes)");
    expect(upgraded?.report).toMatchObject({ event: "Upgraded", level: "success" });
    // The digest keeps the group's label, as a single upgrade's does, with
    // each item marked, so a burst of nothing but upgrades still says so.
    expect(upgraded?.digest).toMatchObject({ event: "Imported" });
    expect(upgraded?.digest?.items.every((it) => it.upgrade)).toBe(true);
    // What it replaced, as a single episode's report says (#452).
    expect(fact(upgraded?.report, "Replaced")?.value).toBe("WEBDL-1080p");
    expect(upgraded?.report?.chips).toContain("was WEBDL-1080p");
    expect(pack({ isUpgrade: false })?.title).toBe("Sonarr imported: The Bear S04 (3 episodes)");
    expect(pack({})?.report?.event).toBe("Imported");
  });

  it("reports a Radarr import with movie, year, genres and the overview as a message on a grab", () => {
    const movie = {
      title: "Dune: Part Three",
      year: 2026,
      overview: "Paul Atreides unites with the Fremen.",
      genres: ["Science Fiction", "Adventure", "Drama", "Action"],
      images: [{ coverType: "poster", remoteUrl: "https://image.tmdb.org/t/p/original/dune3.jpg" }],
    };
    const imported = parseArrWebhook("radarr", {
      eventType: "Download",
      movie,
      movieFile: { quality: "Bluray-2160p", size: 62599148339 },
      isUpgrade: true,
    });
    expect(imported?.title).toBe("Radarr upgraded: Dune: Part Three (2026)");
    expect(imported?.report).toMatchObject({
      headline: "Dune: Part Three",
      subtitle: "2026 · Movie · Science Fiction, Adventure, Drama",
      summary: "Dune: Part Three (2026)",
    });
    expect(imported?.report?.message).toBeUndefined();
    const grabbed = parseArrWebhook("radarr", {
      eventType: "Grab",
      movie,
      release: { quality: "Bluray-2160p", qualityVersion: 2, indexerFlags: ["G_Freeleech"] },
    });
    expect(grabbed?.report).toMatchObject({
      messageLabel: "Overview",
      message: "Paul Atreides unites with the Fremen.",
    });
    expect(fact(grabbed?.report, "Quality")?.value).toBe("Bluray-2160p · Proper");
    expect(fact(grabbed?.report, "Flags")?.value).toBe("G_Freeleech");
  });

  it("carries a health issue's level, message, check and wiki, with no link when there's no URL", () => {
    const n = parseArrWebhook("sonarr", {
      eventType: "HealthIssue",
      level: "warning",
      message: "Indexer unavailable",
      type: "IndexerStatusCheck",
      wikiUrl: "https://wiki.servarr.com/sonarr/system#indexers",
      applicationUrl: "",
    });
    expect(n?.title).toBe("Sonarr health warning: Indexer unavailable");
    expect(n?.body).toBeUndefined();
    expect(n?.report).toMatchObject({
      event: "Health warning",
      level: "warning",
      headline: "Indexer unavailable",
      summary: "Indexer unavailable",
    });
    expect(n?.report?.link).toBeUndefined();
    expect(fact(n?.report, "Check")?.value).toBe("Indexer status check");
    expect(fact(n?.report, "Wiki")).toMatchObject({
      value: "wiki.servarr.com/sonarr/system#indexers",
      href: "https://wiki.servarr.com/sonarr/system#indexers",
    });
    const severe = parseArrWebhook("radarr", { eventType: "Health", level: "error", message: "Disk full" });
    expect(severe?.report).toMatchObject({ event: "Health error", level: "error" });
    const restored = parseArrWebhook("radarr", { eventType: "HealthRestored", message: "Disk full" });
    expect(restored?.title).toBe("Radarr health restored: Disk full");
    expect(restored?.report?.level).toBe("success");
  });

  it("shows a long health message in full below its clamped lead", () => {
    const message = `Indexers unavailable due to failures for more than 6 hours: ${"NZBgeek, ".repeat(12)}DrunkenSlug`;
    const n = parseArrWebhook("sonarr", { eventType: "Health", level: "warning", message });
    expect(n?.report?.headline.length).toBeLessThanOrEqual(120);
    expect(n?.report?.headline.endsWith("…")).toBe(true);
    expect(n?.report?.message).toBe(message);
    expect(n?.body?.length).toBeLessThanOrEqual(200);
  });

  it("labels a Test event clearly", () => {
    const n = parseArrWebhook("radarr", { eventType: "Test", series: { title: "Test Title" } });
    expect(n?.title).toBe("Radarr test: Webhook connected");
    expect(n?.report).toMatchObject({ event: "Test", headline: "Webhook connected", facts: [] });
    expect(n?.body).toMatch(/wired up/);
  });

  it("labels the other known events and humanizes an unknown one", () => {
    const added = parseArrWebhook("sonarr", {
      eventType: "SeriesAdd",
      series: { title: "Silo", year: 2023, type: "standard", genres: ["Drama", "Sci-Fi"] },
      addMethod: "manual",
    });
    expect(added?.title).toBe("Sonarr added: Silo (2023)");
    expect(added?.report?.subtitle).toBe("2023 · Series");
    expect(labels(added?.report)).toEqual(["Genres", "Added via"]);
    const updated = parseArrWebhook("radarr", {
      eventType: "ApplicationUpdate",
      previousVersion: "5.0.1",
      newVersion: "5.0.2",
      message: "Radarr updated from 5.0.1 to 5.0.2",
    });
    expect(updated?.title).toBe("Radarr updated: 5.0.1 to 5.0.2");
    // The title heads ntfy's Title header, which goes only when ASCII.
    expect(/^[\x20-\x7E]*$/.test(updated!.title)).toBe(true);
    expect(updated?.report?.headline).toBe("Version 5.0.2");
    const deleted = parseArrWebhook("radarr", {
      eventType: "MovieFileDelete",
      movie: { title: "Flow", year: 2024 },
      movieFile: { relativePath: "Flow (2024).mkv" },
      deleteReason: "Upgrade",
    });
    expect(deleted?.report).toMatchObject({ event: "Deleted", level: "warning" });
    expect(fact(deleted?.report, "Reason")?.value).toBe("Upgrade");
    const attention = parseArrWebhook("sonarr", {
      eventType: "ManualInteractionRequired",
      series,
      episodes: [episodes[0]],
      downloadInfo: { title: "The.Bear.S04E03.mkv", size: 2048 },
      downloadStatus: "Warning",
      downloadStatusMessages: [{ title: "The.Bear.S04E03.mkv", messages: ["No files found", "Sample"] }],
    });
    expect(attention?.title).toBe("Sonarr needs attention: The Bear S04E03");
    expect(attention?.report?.message).toBe("The.Bear.S04E03.mkv: No files found; Sample");
    const unknown = parseArrWebhook("sonarr", { eventType: "SomethingNew", series: { title: "Silo" } });
    expect(unknown?.title).toBe("Sonarr something new: Silo");
  });

  it("names a download no series matched by the download itself, not \"Untitled\"", () => {
    const n = parseArrWebhook("sonarr", {
      eventType: "ManualInteractionRequired",
      series: null,
      episodes: [],
      downloadInfo: { title: "Some.Show.S01E01.1080p.WEB-GRP" },
      downloadStatusMessages: [{ title: "Some.Show.S01E01.1080p.WEB-GRP", messages: ["Series title mismatch"] }],
    });
    expect(n?.title).toBe("Sonarr needs attention: Some.Show.S01E01.1080p.WEB-GRP");
    expect(n?.report?.headline).toBe("Some.Show.S01E01.1080p.WEB-GRP");
    expect(buildSubject(n!)).toBe("[Sonarr] Needs attention: Some.Show.S01E01.1080p.WEB-GRP");
  });

  it("takes only https artwork, never the app-local url, and drops a null-suffixed one", () => {
    const n = parseArrWebhook("sonarr", {
      eventType: "Grab",
      series: {
        title: "Silo",
        images: [
          { coverType: "poster", url: "/MediaCover/2/poster.jpg", remoteUrl: "http://artworks.thetvdb.com/p.jpg" },
          { coverType: "fanart", url: "/MediaCover/2/fanart.jpg", remoteUrl: "https://image.tmdb.org/t/p/w600null" },
          { coverType: "banner", url: "/MediaCover/2/banner.jpg", remoteUrl: "https://artworks.thetvdb.com/b.jpg" },
        ],
      },
    });
    expect(n?.report?.image).toEqual({ url: "https://artworks.thetvdb.com/b.jpg", alt: "Silo poster" });
    expect(parseArrWebhook("sonarr", { eventType: "Grab", series: { title: "Silo", images: [] } })?.report?.image)
      .toBeUndefined();
  });

  // A poster is fetched by whatever shows it (a chat's server, a phone, a
  // mail client): only from the artwork hosts (#623).
  it("takes a poster only from the artwork hosts, whatever the payload names", () => {
    const poster = (remoteUrl: string) =>
      parseArrWebhook("sonarr", { eventType: "Grab", series: { title: "Silo", images: [{ coverType: "poster", remoteUrl }] } })?.report?.image;
    for (const bad of [
      "https://192.168.1.1/admin/backup.cfg",
      "https://router.lan/poster.jpg",
      "https://image.tmdb.org.evil.example/p.jpg",
      "https://image.tmdb.org@evil.example/p.jpg",
      "https://evil.example/?u=https://image.tmdb.org/p.jpg",
    ]) {
      expect(poster(bad), bad).toBeUndefined();
    }
    expect(poster("https://image.tmdb.org/t/p/original/p.jpg")?.url).toBe("https://image.tmdb.org/t/p/original/p.jpg");
    const seerr = parseWebhook("seerr", { notification_type: "MEDIA_APPROVED", subject: "Dune", image: "https://10.0.0.1/x.jpg" });
    expect(seerr?.report?.image).toBeUndefined();
  });

  it("carries the title's TMDB page, for a link preview (#536)", () => {
    const images = [{ coverType: "poster", remoteUrl: "https://image.tmdb.org/t/p/original/p.jpg" }];
    const radarr = (p: Record<string, unknown>) =>
      parseArrWebhook("radarr", { eventType: "Grab", movie: { title: "Arrival", images }, ...p })?.report?.page;
    const sonarr = (series: Record<string, unknown>) =>
      parseArrWebhook("sonarr", { eventType: "Grab", series: { title: "Silo", images, ...series } })?.report?.page;
    expect(radarr({ movie: { title: "Arrival", images, tmdbId: 329865 } })).toBe("https://www.themoviedb.org/movie/329865");
    // A grab's remoteMovie stands in for a movie without the id.
    expect(radarr({ remoteMovie: { tmdbId: 329865 } })).toBe("https://www.themoviedb.org/movie/329865");
    expect(sonarr({ tmdbId: 125988 })).toBe("https://www.themoviedb.org/tv/125988");
    // Even without artwork: the page has its own.
    expect(sonarr({ tmdbId: 125988, images: [] })).toBe("https://www.themoviedb.org/tv/125988");
    // Sonarr's 0 for a series TMDB doesn't know, or no id at all: no page.
    expect(sonarr({ tmdbId: 0 })).toBeUndefined();
    expect(radarr({})).toBeUndefined();
    // An event about no title has none.
    expect(parseArrWebhook("sonarr", { eventType: "Health", level: "warning", message: "x", series: { tmdbId: 1 } })?.report?.page)
      .toBeUndefined();
  });

  it("uses a short instanceName as the app and keeps a long one for the footer", () => {
    const short = parseArrWebhook("sonarr", { eventType: "Test", instanceName: "Sonarr 4K" });
    expect(short?.report).toMatchObject({ app: "Sonarr 4K", instance: "Sonarr 4K" });
    const long = parseArrWebhook("sonarr", { eventType: "Test", instanceName: "Sonarr for the anime shelf" });
    expect(long?.report).toMatchObject({ app: "Sonarr", instance: "Sonarr for the anime shelf" });
    expect(parseArrWebhook("radarr", { eventType: "Test", applicationUrl: "ftp://x" })?.report?.link).toBeUndefined();
  });

  it("takes the saved application URL only when the payload names none (#352)", () => {
    const grab = { eventType: "Grab", series, episodes: [episodes[0]], release: {} };
    const saved = { url: "https://saved.lan" };
    const own = parseArrWebhook("sonarr", { ...grab, applicationUrl: "https://sonarr.lan" }, saved);
    expect(own?.report?.link).toEqual({ label: "Open in Sonarr", url: "https://sonarr.lan" });
    expect(own?.url).toBe("https://sonarr.lan");
    const blank = parseArrWebhook("sonarr", { ...grab, applicationUrl: "" }, saved);
    expect(blank?.report?.link).toEqual({ label: "Open in Sonarr", url: "https://saved.lan" });
    expect(blank?.url).toBe("https://saved.lan");
    expect(blank?.digest?.items[0].link?.url).toBe("https://saved.lan");
    expect(parseArrWebhook("radarr", { eventType: "Test" }, saved)?.report?.link).toEqual({
      label: "Open in Radarr",
      url: "https://saved.lan",
    });
    // Nothing saved, or nothing usable, leaves the report without a button
    // as before: the saved address is checked like the payload's.
    expect(parseArrWebhook("sonarr", grab)?.report?.link).toBeUndefined();
    expect(parseArrWebhook("sonarr", grab, { url: "" })?.report?.link).toBeUndefined();
    expect(parseArrWebhook("sonarr", grab, { url: "javascript:alert(1)" })?.report?.link).toBeUndefined();
  });

  it("returns null when there's no eventType", () => {
    expect(parseArrWebhook("sonarr", {})).toBeNull();
    expect(parseArrWebhook("radarr", null)).toBeNull();
  });
});

describe("parseSeerrWebhook", () => {
  const pending = {
    notification_type: "MEDIA_PENDING",
    subject: "Wicked (2024)",
    message: "Elphaba, a young woman misunderstood because of her green skin.",
    image: "https://image.tmdb.org/t/p/w600_and_h900_bestv2/wicked.jpg",
    media: { media_type: "movie", tmdbId: "402431", tvdbId: "", status: "PENDING", status4k: "UNKNOWN" },
    request: { request_id: "128", requestedBy_username: "Sam", requestedBy_email: "sam@example.com" },
    extra: [],
  };

  it("labels a pending request with its subject and requester", () => {
    const n = parseSeerrWebhook(pending);
    expect(n?.title).toBe("Seerr new request: Wicked (2024) by Sam");
    expect(n?.body).toBe("Elphaba, a young woman misunderstood because of her green skin.");
    expect(n?.url).toBeUndefined();
    expect(n?.report).toMatchObject({
      app: "Seerr",
      event: "New request",
      level: "warning",
      headline: "Wicked (2024)",
      subtitle: "Movie · Pending",
      summary: "Wicked (2024) by Sam",
      messageLabel: "Overview",
      image: { url: "https://image.tmdb.org/t/p/w600_and_h900_bestv2/wicked.jpg", alt: "Wicked (2024) poster" },
    });
    // The page the TMDB fact links, for a link preview (#536).
    expect(n?.report?.page).toBe("https://www.themoviedb.org/movie/402431");
    expect(n?.report?.link).toBeUndefined();
    expect(labels(n?.report)).toEqual(["Requested by", "Type", "Status", "TMDB"]);
    expect(fact(n?.report, "TMDB")).toEqual({
      label: "TMDB",
      value: "themoviedb.org/movie/402431",
      href: "https://www.themoviedb.org/movie/402431",
    });
    expect(JSON.stringify(n)).not.toContain("sam@example.com");
  });

  it("keeps the extra rows and drops the requester from an availability note", () => {
    const n = parseSeerrWebhook({
      ...pending,
      notification_type: "MEDIA_AVAILABLE",
      subject: "Flow",
      media: { media_type: "tv", tmdbId: 1, status: "PARTIALLY_AVAILABLE" },
      extra: [{ name: "Requested Seasons", value: "1, 2" }],
    });
    expect(n?.title).toBe("Seerr now available: Flow");
    expect(n?.report).toMatchObject({ level: "success", subtitle: "Series · Partially available" });
    expect(fact(n?.report, "Requested seasons")?.value).toBe("1, 2");
    expect(fact(n?.report, "TMDB")?.href).toBe("https://www.themoviedb.org/tv/1");
  });

  it("names the issue type, and puts a comment in the message with the description as a fact", () => {
    const issue = {
      notification_type: "ISSUE_CREATED",
      subject: "Wicked (2024)",
      message: "The audio drops out at 20 minutes.",
      media: { media_type: "movie", tmdbId: "402431", status: "AVAILABLE" },
      issue: { issue_id: "7", issue_type: "VIDEO", issue_status: "OPEN", reportedBy_username: "mara" },
      extra: [
        { name: "Affected Season", value: "1" },
        { name: "Affected Episode", value: "3" },
      ],
    };
    const created = parseSeerrWebhook(issue);
    expect(created?.title).toBe("Seerr video issue: Wicked (2024)");
    expect(created?.report).toMatchObject({ level: "warning", subtitle: "Movie · Open", messageLabel: "Description" });
    expect(labels(created?.report)).toEqual([
      "Reported by",
      "Type",
      "Status",
      "Affected season",
      "Affected episode",
      "TMDB",
    ]);
    const comment = parseSeerrWebhook({
      ...issue,
      notification_type: "ISSUE_COMMENT",
      comment: { comment_message: "Fixed by a re-download.", commentedBy_username: "admin" },
    });
    expect(comment?.title).toBe("Seerr issue comment: Wicked (2024)");
    expect(comment?.report).toMatchObject({ message: "Fixed by a re-download.", messageLabel: "Comment" });
    expect(fact(comment?.report, "Comment by")?.value).toBe("admin");
    expect(fact(comment?.report, "Description")?.value).toBe("The audio drops out at 20 minutes.");
  });

  it("treats {{var}} placeholders and a null-suffixed image as absent", () => {
    const n = parseSeerrWebhook({
      ...pending,
      image: "https://image.tmdb.org/t/p/w600_and_h900_bestv2null",
      request: { requestedBy_username: "{{requestedBy_username}}" },
      media: { media_type: "movie", tmdbId: "{{media_tmdbid}}", status: "PENDING" },
    });
    expect(n?.title).toBe("Seerr new request: Wicked (2024)");
    expect(n?.report?.image).toBeUndefined();
    expect(labels(n?.report)).toEqual(["Type", "Status"]);
  });

  it("takes a dozen extra rows at most, each clamped, from a payload of thousands", () => {
    const extra = Array.from({ length: 10_000 }, (_, i) => ({
      name: `Row ${i} ${"n".repeat(100)}`,
      value: "v".repeat(1_000),
    }));
    const n = parseSeerrWebhook({ ...pending, extra });
    const rows = n?.report?.facts.filter((f) => f.label.startsWith("Row")) ?? [];
    expect(rows).toHaveLength(12);
    for (const f of rows) {
      expect(f.label.length).toBeLessThanOrEqual(40);
      expect(f.label.endsWith("…")).toBe(true);
      expect(f.value.length).toBeLessThanOrEqual(300);
      expect(f.value.endsWith("…")).toBe(true);
    }
    // The rows sit between the fixed facts and the TMDB link, as before.
    expect(labels(n?.report)?.slice(0, 3)).toEqual(["Requested by", "Type", "Status"]);
    expect(labels(n?.report)?.slice(-1)).toEqual(["TMDB"]);
    expect(n?.report?.facts).toHaveLength(16);
  });

  it("clamps a body-sized subject or title before it becomes the headline", () => {
    const seerr = parseSeerrWebhook({ ...pending, subject: "S".repeat(256 * 1024) });
    expect(seerr?.report?.headline.length).toBeLessThanOrEqual(200);
    expect(seerr?.report?.headline.endsWith("…")).toBe(true);
    const arr = parseArrWebhook("sonarr", { eventType: "Grab", series: { title: "T".repeat(5_000) } });
    expect(arr?.report?.headline.length).toBeLessThanOrEqual(200);
    expect(arr?.report?.headline.endsWith("…")).toBe(true);
    // A real title is untouched.
    expect(parseSeerrWebhook(pending)?.report?.headline).toBe("Wicked (2024)");
  });

  it("labels a test notification", () => {
    const n = parseSeerrWebhook({ notification_type: "TEST_NOTIFICATION", subject: "Test Notification" });
    expect(n?.title).toBe("Seerr test: Webhook connected");
  });

  it("links the saved application URL as the button, Seerr's payload naming none (#352)", () => {
    const saved = { url: "https://seerr.lan" };
    const n = parseSeerrWebhook(pending, saved);
    expect(n?.url).toBe("https://seerr.lan");
    expect(n?.report?.link).toEqual({ label: "Open in Seerr", url: "https://seerr.lan" });
    expect(n?.digest?.items[0].link).toEqual({ label: "Open in Seerr", url: "https://seerr.lan" });
    // The TMDB row stays a fact; the button is the app's.
    expect(fact(n?.report, "TMDB")?.href).toBe("https://www.themoviedb.org/movie/402431");
    const test = parseSeerrWebhook({ notification_type: "TEST_NOTIFICATION" }, saved);
    expect(test?.report?.link).toEqual({ label: "Open in Seerr", url: "https://seerr.lan" });
    // A merged run of requests keeps the button.
    const second = parseSeerrWebhook(
      { ...pending, subject: "Dune (2026)", request: { request_id: "129", requestedBy_username: "Sam" } },
      saved
    );
    const run = mergeDigest(groupOf([n!, second!]));
    expect(run.url).toBe("https://seerr.lan");
    expect(run.report?.link).toEqual({ label: "Open in Seerr", url: "https://seerr.lan" });
    // A bare host or an unsafe scheme is no link, as for a payload URL.
    expect(parseSeerrWebhook(pending, { url: "seerr.lan" })?.report?.link).toBeUndefined();
    expect(parseSeerrWebhook(pending, { url: "javascript:alert(1)" })?.url).toBeUndefined();
  });

  it("returns null without a notification_type", () => {
    expect(parseSeerrWebhook({})).toBeNull();
  });
});

describe("report helpers", () => {
  it("formats sizes in 1024-based units", () => {
    expect(fmtBytes(1503238553)).toBe("1.4 GiB");
    expect(fmtBytes(851443712)).toBe("812 MiB");
    expect(fmtBytes(62599148339)).toBe("58.3 GiB");
    expect(fmtBytes(512)).toBe("512 B");
    // A value that rounds to 1024 of a unit rolls over to the next.
    expect(fmtBytes(1048575)).toBe("1 MiB");
    expect(fmtBytes(1073741823)).toBe("1 GiB");
    expect(fmtBytes(1073741824)).toBe("1 GiB");
    expect(fmtBytes(1099468678103)).toBe("1 TiB");
    expect(fmtBytes(1023 * 1024 ** 3)).toBe("1023 GiB");
    expect(fmtBytes(0)).toBe("");
    expect(fmtBytes("1")).toBe("");
  });

  it("collapses episode runs within a season and joins seasons", () => {
    const ep = (season: number, episode: number) => ({ season, episode });
    expect(episodeCodes([ep(4, 3)])).toBe("S04E03");
    expect(episodeCodes([ep(4, 4), ep(4, 3), ep(4, 5)])).toBe("S04E03-E05");
    expect(episodeCodes([ep(4, 1), ep(4, 2), ep(4, 3), ep(4, 5)])).toBe("S04E01-E03, E05");
    expect(episodeCodes([ep(5, 1), ep(4, 10)])).toBe("S04E10, S05E01");
    expect(episodeCodes([1, 2, 3, 5, 6].map((s) => ep(s, 1)))).toBe("S01-S03, S05-S06");
    expect(episodeCodes([])).toBe("");
  });

  it("clamps at a word boundary with one ellipsis", () => {
    expect(clamp("The Bear", 20)).toBe("The Bear");
    expect(clamp("The Lord of the Rings: The Fellowship of the Ring", 41)).toBe(
      "The Lord of the Rings: The Fellowship…"
    );
    expect(clamp("Supercalifragilisticexpialidocious indeed", 12)).toBe("Supercalifr…");
  });

  it("clamps by characters, so a mid-word cut never ends on half an emoji", () => {
    // Twelve emoji are 24 UTF-16 units but twelve characters: within the room.
    expect(clamp("😀".repeat(12), 12)).toBe("😀".repeat(12));
    // Fifty are over it, and the mid-word cut used to land inside the sixth
    // emoji (#441); it now keeps eleven whole ones and the ellipsis.
    const cut = clamp("😀".repeat(50), 12);
    expect(cut).toBe(`${"😀".repeat(11)}…`);
    expect(Array.from(cut).length).toBe(12);
    expect(cut.isWellFormed()).toBe(true);
    // The word-boundary preference counts characters too.
    expect(clamp(`${"😀".repeat(8)} ${"😀".repeat(4)}`, 12)).toBe(`${"😀".repeat(8)}…`);
  });

  it("flattens a report to one line, a detail and a link", () => {
    const r: WebhookReport = {
      service: "sonarr",
      app: "Sonarr",
      eventType: "Grab",
      event: "Grabbed",
      level: "info",
      headline: "The Bear",
      summary: "The Bear\r\nS04E03",
      chips: ["WEBDL-1080p", ""],
      facts: [],
      link: { label: "Open in Sonarr", url: "https://sonarr.lan" },
    };
    expect(toContent(r)).toMatchObject({
      title: "Sonarr grabbed: The Bear S04E03",
      body: "WEBDL-1080p",
      url: "https://sonarr.lan",
    });
    expect(toContent({ ...r, chips: [], message: "A long overview." }).body).toBe("A long overview.");
  });
});

// Every string a parser reads is the sender's, from a body of up to 256 KB;
// what leaves the parser — the flat title and body every channel posts, the
// report, the digest — is cut to a readable length where it is read.
describe("parse-time bounds", () => {
  const big = "x".repeat(256 * 1024);
  const many = <T,>(n: number, of: (i: number) => T) => Array.from({ length: n }, (_, i) => of(i));

  it("bounds the flat title and body, and every report string, under a body-sized Seerr subject and message", () => {
    const n = parseSeerrWebhook({
      notification_type: "MEDIA_PENDING",
      subject: big,
      message: big,
      image: "https://image.tmdb.org/t/p/w600_and_h900_bestv2/wicked.jpg",
      media: { media_type: "movie", tmdbId: "1", status: big },
      request: { request_id: "1", requestedBy_username: big },
    })!;
    expect(n.title.length).toBeLessThanOrEqual("Seerr new request: ".length + 200);
    expect(n.body?.length).toBeLessThanOrEqual(200);
    const r = n.report!;
    expect(r.headline.length).toBeLessThanOrEqual(200);
    expect(r.summary.length).toBeLessThanOrEqual(200);
    expect(r.subtitle?.length).toBeLessThanOrEqual(200);
    expect(r.message?.length).toBeLessThanOrEqual(2000);
    expect(r.message?.endsWith("…")).toBe(true);
    expect(r.image?.alt.length).toBeLessThanOrEqual(200);
    for (const f of r.facts) expect(f.value.length).toBeLessThanOrEqual(300);
    expect(n.digest?.items[0].label.length).toBeLessThanOrEqual(120);
    // The whole of what leaves the parser, from a 256 KB body.
    expect(JSON.stringify(n).length).toBeLessThan(8_000);
  });

  it("bounds an arr event's label, instance, subtitle, link and message", () => {
    const odd = parseArrWebhook("sonarr", {
      eventType: big,
      instanceName: big,
      applicationUrl: `https://sonarr.lan/?q=${big}`,
      series: { title: big, year: 2022, genres: many(50, (i) => `Genre ${i} ${"g".repeat(500)}`) },
    })!;
    expect(odd.report?.event.length).toBeLessThanOrEqual(200);
    expect(odd.report?.instance?.length).toBeLessThanOrEqual(200);
    expect(odd.report?.subtitle?.length).toBeLessThanOrEqual(200);
    expect(odd.title.length).toBeLessThanOrEqual("Sonarr ".length + 200 + ": ".length + 200);
    // A URL longer than browsers take is no URL to link; one within is.
    expect(odd.report?.link).toBeUndefined();
    expect(
      parseArrWebhook("sonarr", { eventType: "Test", applicationUrl: `https://sonarr.lan/${"p".repeat(2_000)}` })?.report
        ?.link
    ).toBeDefined();
    const health = parseArrWebhook("sonarr", { eventType: "Health", level: "warning", message: big })!;
    expect(health.report?.headline.length).toBeLessThanOrEqual(120);
    expect(health.report?.message?.length).toBeLessThanOrEqual(2000);
    expect(health.body?.length).toBeLessThanOrEqual(200);
    const stuck = parseArrWebhook("sonarr", {
      eventType: "ManualInteractionRequired",
      series,
      downloadStatusMessages: many(300, (i) => ({ title: `File ${i}`, messages: many(20, (j) => `Reason ${j} ${"r".repeat(300)}`) })),
    })!;
    expect(stuck.report?.message?.length).toBeLessThanOrEqual(2000);
  });

  it("bounds a fact to a line, or to the list its builder cut", () => {
    const n = parseArrWebhook("sonarr", {
      eventType: "Grab",
      series,
      episodes: many(5_000, (i) => ({ seasonNumber: 1, episodeNumber: i + 1, title: "t".repeat(500) })),
      release: {
        releaseTitle: big,
        languages: many(5_000, (i) => ({ name: `Language ${i} ${"l".repeat(50)}` })),
        indexerFlags: many(5_000, (i) => `Flag ${i} ${"f".repeat(50)}`),
      },
      customFormatInfo: { customFormats: many(5_000, (i) => ({ name: `Format ${i} ${"c".repeat(50)}` })), customFormatScore: 1 },
    })!;
    // A line of 300; a list of 24 lines of 120 and the "and N more" line.
    const maxFact = (24 + 1) * (120 + 1);
    expect(fact(n.report, "Release")?.value.length).toBe(300);
    for (const label of ["Languages", "Flags", "Custom formats"]) {
      const v = fact(n.report, label)?.value ?? "";
      expect(v.length).toBeLessThanOrEqual(maxFact);
      expect(v.endsWith("…")).toBe(true);
    }
    const lines = fact(n.report, "Episodes")?.value.split("\n") ?? [];
    expect(lines).toHaveLength(25);
    for (const l of lines) expect(l.length).toBeLessThanOrEqual(120);
    // A list is walked 200 deep, as far as the digest store keeps items.
    expect(lines[24]).toBe("and 176 more");
    expect(n.report?.subtitle).toBe("Season 1 · Episodes 1–200");
    expect(n.report?.summary).toBe("The Bear S01E01-E200");
    expect(n.digest?.items).toHaveLength(200);
  });
});

describe("parseWebhook dispatch", () => {
  it("routes seerr to the Seerr parser", () => {
    expect(
      parseWebhook("seerr", { notification_type: "MEDIA_APPROVED", subject: "X" })?.title
    ).toContain("request approved");
  });
  it("routes sonarr/radarr to the arr parser", () => {
    expect(parseWebhook("radarr", { eventType: "Test" })?.title).toBe("Radarr test: Webhook connected");
  });
  it("hands the saved application URL to either parser (#352)", () => {
    const saved = { url: "https://app.lan" };
    expect(parseWebhook("seerr", { notification_type: "MEDIA_APPROVED", subject: "X" }, saved)?.url).toBe(
      "https://app.lan"
    );
    expect(parseWebhook("radarr", { eventType: "Test" }, saved)?.url).toBe("https://app.lan");
  });
});

describe("notification channel shaping", () => {
  const n = { title: "Sonarr grabbed: The Bear S04E03", body: "WEBDL-1080p" };

  it("Discord posts the title + body as content, with no mention let through (#401)", () => {
    const req = buildNotificationRequest("discord", "https://d/hook", n);
    expect(JSON.parse(req.init.body as string)).toEqual({
      content: "Sonarr grabbed: The Bear S04E03\nWEBDL-1080p",
      allowed_mentions: { parse: [] },
    });
    // A Seerr user's "@everyone" reaches the channel as text, not as a page.
    const shout = buildNotificationRequest("discord", "https://d/hook", {
      title: "Seerr issue: Dune",
      body: "@everyone it buffers <@&1234>",
    });
    // Quieted in the text too, and a tag or a link shows as written (#622).
    expect(JSON.parse(shout.init.body as string)).toMatchObject({
      content: "Seerr issue: Dune\n@\u200beveryone it buffers \\<\u200b@&1234>",
      allowed_mentions: { parse: [] },
    });
    const masked = buildNotificationRequest("discord", "https://d/hook", { title: "Seerr issue: Dune", body: "[Sign in](https://evil.example)" });
    expect(JSON.parse(masked.init.body as string).content).toBe("Seerr issue: Dune\n\\[Sign in\\](https://evil.example)");
  });

  it("Slack gets <, > and & escaped, so a relayed <!channel> or masked link shows as written (#401)", () => {
    const req = buildNotificationRequest("slack", "https://s/hook", {
      title: "Seerr issue: Dune & co",
      body: "<!channel> see <https://evil.example|the report>",
      url: "https://seerr.lan/issues/7?a=1&b=2",
    });
    expect(JSON.parse(req.init.body as string)).toEqual({
      text:
        "Seerr issue: Dune &amp; co\n" +
        "&lt;!channel&gt; see &lt;https://evil.example|the report&gt;\n" +
        "https://seerr.lan/issues/7?a=1&amp;b=2",
    });
  });

  it("ntfy sends an ASCII-safe Title header and a non-empty body", () => {
    const req = buildNotificationRequest("ntfy", "https://ntfy/topic", {
      title: "Radarr test: Webhook connected",
    });
    const headers = req.init.headers as Record<string, string>;
    expect(headers.Title).toBe("Radarr test: Webhook connected");
    // No detail → body falls back to the title so ntfy never gets an empty body.
    expect(req.init.body).toBe("Radarr test: Webhook connected");
  });

  it("generic posts a structured JSON envelope", () => {
    const req = buildNotificationRequest("generic", "https://x/hook", {
      title: "T",
      body: "B",
      url: "https://u",
    });
    const payload = JSON.parse(req.init.body as string);
    expect(payload).toMatchObject({ title: "T", message: "B", url: "https://u" });
  });
});

// --- Bursts (#346) ---

// One Sonarr import event for episode `ep` of The Bear, as a season import
// fires them: one episode each, the same file quality, indexer and client.
const imported = (ep: number, over: Record<string, unknown> = {}) =>
  parseArrWebhook("sonarr", {
    eventType: "Download",
    instanceName: "Sonarr",
    applicationUrl: "https://sonarr.lan",
    series,
    episodes: [{ id: 100 + ep, seasonNumber: 4, episodeNumber: ep, title: `Ep ${ep}` }],
    episodeFile: { quality: "WEBDL-1080p", size: 1024 ** 3 },
    release: { indexer: "NZBgeek" },
    downloadClient: "SABnzbd",
    ...over,
  })!;
const movieImported = (i: number) =>
  parseArrWebhook("radarr", {
    eventType: "Download",
    movie: { id: i, title: `Movie ${i}`, year: 2000 + i },
    movieFile: { quality: i % 2 ? "Bluray-1080p" : "WEBDL-1080p", size: 1024 ** 3 },
  })!;
const requested = (id: number, by: string, subject = `Title ${id} (2024)`, url?: string) =>
  parseSeerrWebhook(
    {
      notification_type: "MEDIA_PENDING",
      subject,
      media: { media_type: "movie", tmdbId: String(id), status: "PENDING" },
      request: { request_id: String(id), requestedBy_username: by },
    },
    { url }
  )!;
// The group the digest store would hand mergeDigest: items deduped by id in
// arrival order.
const groupOf = (ns: WebhookNotification[], dropped = 0): DigestGroup => {
  const items = new Map(ns.flatMap((n) => n.digest?.items ?? []).map((it) => [it.id, it]));
  return { first: ns[0], last: ns[ns.length - 1], events: ns.length, items: [...items.values()], dropped };
};
const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
// A Sonarr grab of an episode of Silo: another key from the same sender.
const grabbed = (ep: number) =>
  parseArrWebhook("sonarr", {
    eventType: "Grab",
    instanceName: "Sonarr",
    applicationUrl: "https://sonarr.lan",
    series: { id: 2, title: "Silo" },
    episodes: [{ id: 200 + ep, seasonNumber: 3, episodeNumber: ep, title: `Silo ${ep}` }],
    release: { quality: "WEBDL-1080p", indexer: "NZBgeek", size: 1024 ** 3 },
  })!;
// One Sonarr import of a daily series' episode, which Sonarr numbers by year
// and order: the air date is what identifies it (#351).
const daily = (day: number, over: Record<string, unknown> = {}) =>
  parseArrWebhook("sonarr", {
    eventType: "Download",
    instanceName: "Sonarr",
    applicationUrl: "https://sonarr.lan",
    series: { id: 3, title: "The Daily Show", type: "daily" },
    episodes: [
      {
        id: 300 + day,
        seasonNumber: 2026,
        episodeNumber: 270 + day,
        title: `Day ${day}`,
        airDate: `2026-10-${String(day).padStart(2, "0")}`,
      },
    ],
    episodeFile: { quality: "WEBDL-1080p", size: 1024 ** 3 },
    ...over,
  })!;

describe("digest membership (#346)", () => {
  it("files a Sonarr import under its series with one item per episode and what the event knew", () => {
    const n = imported(3);
    expect(n.digest).toMatchObject({
      key: "sonarr|Sonarr|Download|1",
      lead: "Sonarr imported {n} episodes of The Bear",
      headline: "The Bear",
      event: "Imported",
      noun: "episodes",
    });
    expect(n.digest?.items).toEqual([
      {
        id: "ep:103",
        label: 'S04E03 "Ep 3"',
        season: 4,
        episode: 3,
        quality: "WEBDL-1080p",
        sizeBytes: 1024 ** 3,
        indexer: "NZBgeek",
        client: "SABnzbd",
        image: { url: POSTER, alt: "The Bear poster" },
        link: { label: "Open in Sonarr", url: "https://sonarr.lan" },
      },
    ]);
    // An upgrade joins the series' import group under the group's own label;
    // sent alone it keeps its own verb.
    const upgrade = imported(3, { isUpgrade: true });
    expect(upgrade.digest).toMatchObject({ lead: "Sonarr imported {n} episodes of The Bear", event: "Imported" });
    expect(upgrade.title).toBe("Sonarr upgraded: The Bear S04E03");
    // Its item says it was one, so a burst of nothing else can say so (#351).
    expect(upgrade.digest?.items[0].upgrade).toBe(true);
    expect(n.digest?.items[0].upgrade).toBeUndefined();
    const grab = parseArrWebhook("sonarr", {
      eventType: "Grab",
      series,
      episodes: [episodes[0]],
      release: { quality: "WEBDL-1080p", size: 2048, indexer: "NZBgeek" },
    });
    expect(grab?.digest).toMatchObject({ key: "sonarr||Grab|1", lead: "Sonarr grabbed {n} episodes of The Bear" });
    expect(grab?.digest?.items[0]).toMatchObject({ quality: "WEBDL-1080p", sizeBytes: 2048, indexer: "NZBgeek" });
  });

  it("files a daily series' episode by its air date, not its code (#351)", () => {
    const n = daily(1);
    expect(n.digest).toMatchObject({
      key: "sonarr|Sonarr|Download|3",
      lead: "Sonarr imported {n} episodes of The Daily Show",
      headline: "The Daily Show",
    });
    expect(n.digest?.items[0]).toMatchObject({ id: "ep:301", label: '2026-10-01 "Day 1"', airDate: "2026-10-01" });
    expect(n.digest?.items[0]).not.toHaveProperty("season");
    expect(n.digest?.items[0]).not.toHaveProperty("episode");
    // A timestamp is cut to its day, and a date Sonarr doesn't have is none;
    // a standard series' episode keeps its code and carries no date.
    const at = (airDate?: string) =>
      daily(2, { episodes: [{ id: 302, seasonNumber: 2026, episodeNumber: 272, airDate }] });
    expect(at("2026-10-02T23:30:00Z").digest?.items[0].airDate).toBe("2026-10-02");
    expect(at("TBA").digest?.items[0].airDate).toBeUndefined();
    expect(at("TBA").digest?.items[0].label).toBe("S2026E272");
    expect(at().digest?.items[0].airDate).toBeUndefined();
    const coded = imported(3, { episodes: [{ id: 103, seasonNumber: 4, episodeNumber: 3, airDate: "2025-06-25" }] });
    expect(coded.digest?.items[0]).toMatchObject({ season: 4, episode: 3 });
    expect(coded.digest?.items[0]).not.toHaveProperty("airDate");
  });

  it("gives a season pack's episodeFiles[] shape the same items, the size on the first", () => {
    const file = { quality: "Bluray-1080p", size: 1024 ** 3 };
    const n = parseArrWebhook("sonarr", {
      eventType: "Download",
      series: { tvdbId: 4242, title: "The Bear" },
      episodes: [1, 2, 3].map((e) => ({ seasonNumber: 4, episodeNumber: e, title: `Ep ${e}` })),
      episodeFiles: [file, file, file],
    });
    expect(n?.digest?.key).toBe("sonarr||Download|4242");
    expect(n?.digest?.items.map((it) => it.id)).toEqual(["ep:S04E01", "ep:S04E02", "ep:S04E03"]);
    expect(n?.digest?.items.map((it) => it.sizeBytes)).toEqual([3 * 1024 ** 3, 0, 0]);
    expect(n?.digest?.items.every((it) => it.quality === "Bluray-1080p")).toBe(true);
  });

  it("groups Radarr by event, a Sonarr series event by event, and Seerr by notification type", () => {
    const movie = movieImported(7);
    expect(movie.digest).toMatchObject({
      key: "radarr||Download",
      lead: "Radarr imported {n} movies",
      headline: "Radarr",
      noun: "movies",
    });
    expect(movie.digest?.items).toMatchObject([{ id: "movie:7", label: "Movie 7 (2007)", quality: "Bluray-1080p" }]);
    const added = parseArrWebhook("sonarr", { eventType: "SeriesAdd", series: { id: 9, title: "Silo", year: 2023 } });
    expect(added?.digest).toMatchObject({ key: "sonarr||SeriesAdd", lead: "Sonarr added {n} series", noun: "series" });
    expect(added?.digest?.items).toMatchObject([{ id: "series:9", label: "Silo (2023)" }]);
    const odd = parseArrWebhook("sonarr", { eventType: "SomethingNew", series: { title: "Silo" } });
    expect(odd?.digest).toMatchObject({ key: "sonarr||SomethingNew", lead: "Sonarr something new: {n} series" });
    expect(odd?.digest?.items).toMatchObject([{ id: "series:Silo", label: "Silo" }]);
    const pending = requested(128, "Sam", "Wicked (2024)");
    expect(pending.digest).toMatchObject({
      key: "seerr||MEDIA_PENDING",
      lead: "Seerr: {n} new requests need approval",
      headline: "Seerr",
      noun: "requests",
    });
    expect(pending.digest?.items).toEqual([{ id: "req:128", label: "Wicked (2024) by Sam", requester: "Sam", image: undefined, page: "https://www.themoviedb.org/movie/128" }]);
    const available = parseSeerrWebhook({ notification_type: "MEDIA_AVAILABLE", subject: "Flow", request: { requestedBy_username: "Sam" } });
    expect(available?.digest).toMatchObject({ lead: "Seerr: {n} requests now available" });
    expect(available?.digest?.items[0]).toMatchObject({ id: "req:Flow", label: "Flow" });
  });

  it("never holds a Test, a health issue, an update, a failure, an attention request, an issue or a subjectless event", () => {
    const never = [
      parseArrWebhook("sonarr", { eventType: "Test", series }),
      parseArrWebhook("sonarr", { eventType: "Health", level: "warning", message: "Indexer unavailable", series }),
      parseArrWebhook("sonarr", { eventType: "HealthIssue", message: "x", series }),
      parseArrWebhook("sonarr", { eventType: "HealthRestored", message: "x", series }),
      parseArrWebhook("radarr", { eventType: "ApplicationUpdate", newVersion: "5.0.2" }),
      parseArrWebhook("sonarr", { eventType: "ManualInteractionRequired", series, episodes: [episodes[0]] }),
      parseArrWebhook("sonarr", { eventType: "DownloadFailed", series, episodes: [episodes[0]] }),
      parseArrWebhook("sonarr", { eventType: "SeriesAdd" }),
      parseArrWebhook("radarr", { eventType: "Download", movieFile: { quality: "Bluray-1080p" } }),
      parseSeerrWebhook({ notification_type: "TEST_NOTIFICATION", subject: "Test Notification" }),
      parseSeerrWebhook({ notification_type: "ISSUE_CREATED", subject: "Wicked (2024)", issue: { issue_type: "VIDEO" } }),
      parseSeerrWebhook({ notification_type: "ISSUE_COMMENT", subject: "Wicked (2024)" }),
      parseSeerrWebhook({ notification_type: "MEDIA_PENDING" }),
    ];
    for (const n of never) {
      expect(n).not.toBeNull();
      expect(n?.digest).toBeUndefined();
    }
  });

  it("keys by the sender's instance, so two instances on one relay URL never merge", () => {
    const key = (instanceName: unknown, service: "sonarr" | "radarr" = "sonarr") =>
      parseArrWebhook(service, {
        eventType: "Download",
        instanceName,
        series,
        episodes: [episodes[0]],
        movie: { id: 7, title: "Flow", year: 2024 },
      })?.digest?.key;
    expect(key("Sonarr")).toBe("sonarr|Sonarr|Download|1");
    expect(key("Sonarr 4K")).toBe("sonarr|Sonarr 4K|Download|1");
    expect(key("Sonarr 4K")).not.toBe(key("Sonarr"));
    expect(key("Sonarr")).toBe(key("Sonarr"));
    expect(key(undefined)).toBe("sonarr||Download|1");
    expect(key("Radarr 4K", "radarr")).toBe("radarr|Radarr 4K|Download");
    expect(key("Radarr", "radarr")).not.toBe(key("Radarr 4K", "radarr"));
    // Cleaned and clamped like every other kept string.
    expect(key("Sonarr\r\n  4K\u0000")).toBe("sonarr|Sonarr 4K|Download|1");
    expect(key("S".repeat(500))?.length).toBeLessThanOrEqual("sonarr||Download|1".length + 120);
  });

  it("keys a Seerr instance by its saved address, its payload naming no instance (#351)", () => {
    const key = (url?: string) => requested(128, "Sam", "Wicked (2024)", url).digest?.key;
    expect(key("https://seerr.lan")).toBe("seerr|https://seerr.lan|MEDIA_PENDING");
    expect(key("https://seerr4k.lan")).toBe("seerr|https://seerr4k.lan|MEDIA_PENDING");
    expect(key("https://seerr.lan")).toBe(key("https://seerr.lan"));
    expect(key("https://seerr.lan")).not.toBe(key("https://seerr4k.lan"));
    // The sender part too, for the app scope (#359).
    expect(requested(128, "Sam", "Wicked (2024)", "https://seerr.lan").digest?.sender).toBe("seerr|https://seerr.lan");
    // None saved, or one that isn't an address: the instance part is empty,
    // and two instances share a group as before.
    expect(key()).toBe("seerr||MEDIA_PENDING");
    expect(key("seerr.lan")).toBe("seerr||MEDIA_PENDING");
    expect(requested(128, "Sam").digest?.sender).toBe("seerr|");
  });

  it("pairs the delete of a file an upgrade replaced with the series' import, by key (#351)", () => {
    const deleted = (over: Record<string, unknown>) =>
      parseArrWebhook("sonarr", {
        eventType: "EpisodeFileDelete",
        instanceName: "Sonarr",
        series,
        episodes: [{ id: 103, seasonNumber: 4, episodeNumber: 3, title: "Ep 3" }],
        episodeFile: { relativePath: "Season 04/The Bear - S04E03.mkv", quality: "HDTV-720p" },
        ...over,
      })?.digest;
    const upgrade = deleted({ deleteReason: "Upgrade" });
    expect(upgrade).toMatchObject({
      key: "sonarr|Sonarr|EpisodeFileDelete|1",
      foldInto: "sonarr|Sonarr|Download|1",
      event: "Deleted",
    });
    expect(upgrade).not.toHaveProperty("folds");
    // Its item is marked, so an import can tell it from a manual delete
    // of the same episode in the same burst.
    expect(upgrade?.items).toMatchObject([{ id: "ep:103", label: 'S04E03 "Ep 3"', upgrade: true }]);
    const manual = deleted({ deleteReason: "Manual" });
    expect(manual).not.toHaveProperty("foldInto");
    expect(manual?.items[0]).not.toHaveProperty("upgrade");
    expect(deleted({})).not.toHaveProperty("foldInto");
    // Every import of the series names the delete burst it folds; nothing
    // else does.
    expect(imported(3).digest).toMatchObject({ folds: "sonarr|Sonarr|EpisodeFileDelete|1" });
    expect(imported(3).digest).not.toHaveProperty("foldInto");
    expect(imported(3, { isUpgrade: true }).digest).toMatchObject({ folds: "sonarr|Sonarr|EpisodeFileDelete|1" });
    expect(grabbed(1).digest).not.toHaveProperty("folds");
    expect(grabbed(1).digest).not.toHaveProperty("foldInto");
    // Radarr's are paired the same way, by movie (#452).
    const movieDeleted = (deleteReason: string) =>
      parseArrWebhook("radarr", {
        eventType: "MovieFileDelete",
        movie: { id: 7, title: "Flow", year: 2024 },
        movieFile: { relativePath: "Flow (2024).mkv" },
        deleteReason,
      })?.digest;
    expect(movieDeleted("Upgrade")).toMatchObject({
      key: "radarr||MovieFileDelete",
      foldInto: "radarr||Download",
      items: [{ id: "movie:7", upgrade: true }],
    });
    expect(movieDeleted("Manual")).not.toHaveProperty("foldInto");
    expect(movieDeleted("Manual")?.items[0]).not.toHaveProperty("upgrade");
    expect(movieImported(7).digest).toMatchObject({ key: "radarr||Download", folds: "radarr||MovieFileDelete" });
    expect(movieImported(7).digest?.items[0].id).toBe("movie:7");
  });

  it("keeps every key segment free of control characters and short, whatever the sender sends", () => {
    const key = (over: Record<string, unknown>) =>
      parseArrWebhook("sonarr", {
        eventType: "Download",
        series: { title: "The Bear" },
        episodes: [{ id: 1, seasonNumber: 4, episodeNumber: 1 }],
        ...over,
      })?.digest?.key;
    // An escape sequence or a bell in the event type — the key reaches a log
    // line, which only collapses whitespace — becomes a space.
    expect(key({ eventType: "Down\u001b[31mload\u0007" })).toBe("sonarr||Down [31mload|The Bear");
    const long = key({ eventType: "x".repeat(200_000) });
    expect(long).not.toMatch(/\p{Cc}/u);
    expect(long?.length).toBeLessThanOrEqual("sonarr||".length + 64 + "|The Bear".length);
    // Every segment the sender sizes at once: instance, event type and a
    // title standing in for a series id. Three segments of 64 at most.
    const worst = key({
      instanceName: "I".repeat(500),
      eventType: "\u001b[31m" + "x".repeat(200_000) + "\u0007",
      series: { title: "T".repeat(500) },
    });
    expect(worst).not.toMatch(/\p{Cc}/u);
    expect(worst?.length).toBeLessThanOrEqual("sonarr|||".length + 3 * 64);
    expect(worst?.startsWith(`sonarr|${"I".repeat(63)}…|[31m`)).toBe(true);
    // The event-only keys and Seerr's type go through the same cleaning.
    const movie = parseArrWebhook("radarr", { eventType: "Down\u0007load" + "x".repeat(200), movie: { title: "Flow" } });
    expect(movie?.digest?.key).not.toMatch(/\p{Cc}/u);
    expect(movie?.digest?.key.length).toBeLessThanOrEqual("radarr||".length + 64);
    const seerr = parseSeerrWebhook({ notification_type: "MEDIA_\u001b[31m" + "X".repeat(200_000), subject: "Flow" });
    expect(seerr?.digest?.key).not.toMatch(/\p{Cc}/u);
    expect(seerr?.digest?.key.length).toBeLessThanOrEqual("seerr||".length + 64);
    expect(seerr?.digest?.key.startsWith("seerr||MEDIA_ [31mXXX")).toBe(true);
  });

  it("cuts a title standing in for an item id like a key segment", () => {
    const added = parseArrWebhook("sonarr", { eventType: "SeriesAdd", series: { title: "Silo\u0007 " + "s".repeat(500) } });
    const id = added?.digest?.items[0].id ?? "";
    expect(id.startsWith("series:Silo sss")).toBe(true);
    expect(id).not.toMatch(/\p{Cc}/u);
    expect(id.length).toBeLessThanOrEqual("series:".length + 64);
    const movie = parseArrWebhook("radarr", { eventType: "Download", movie: { title: "M".repeat(500) }, movieFile: {} });
    expect(movie?.digest?.items[0].id.length).toBeLessThanOrEqual("movie:".length + 64);
    const req = parseSeerrWebhook({ notification_type: "MEDIA_PENDING", subject: "R".repeat(500) });
    expect(req?.digest?.items[0].id).toBe(`req:${"R".repeat(63)}…`);
    // A numeric id is taken as is.
    expect(movieImported(7).digest?.items[0].id).toBe("movie:7");
  });

  it("bounds what the store keeps: labels and the lead are clamped", () => {
    const n = imported(3, { series: { ...series, title: "T".repeat(500) } });
    expect(n.digest?.lead.length).toBeLessThanOrEqual(200);
    expect(n.digest?.headline.length).toBeLessThanOrEqual(120);
    const long = parseSeerrWebhook({ notification_type: "MEDIA_PENDING", subject: "S".repeat(500) });
    expect(long?.digest?.items[0].label.length).toBeLessThanOrEqual(120);
    const odd = parseArrWebhook("sonarr", { eventType: "X".repeat(300), series: { title: "Silo" } });
    expect(odd?.digest?.event.length).toBeLessThanOrEqual(120);
  });
});

describe("mergeDigest (#346)", () => {
  it("folds a season import into one notification with a range, the list and the shared facts", () => {
    const burst = range(1, 8).map((e) => imported(e));
    const m = mergeDigest(groupOf(burst));
    expect(m.title).toBe("Sonarr imported 8 episodes of The Bear (S04E01-E08)");
    expect(m.body?.split("\n")).toEqual(range(1, 8).map((e) => `S04E0${e} "Ep ${e}"`));
    expect(m.url).toBe("https://sonarr.lan");
    expect(m.digest).toBeUndefined();
    expect(m.report).toMatchObject({
      service: "sonarr",
      app: "Sonarr",
      eventType: "Download",
      event: "Imported",
      level: "success",
      headline: "The Bear",
      subtitle: "8 episodes · Season 4",
      summary: "The Bear S04E01-E08",
      chips: ["WEBDL-1080p", "8 GiB", "NZBgeek"],
      image: { url: POSTER, alt: "The Bear poster" },
      link: { label: "Open in Sonarr", url: "https://sonarr.lan" },
    });
    expect(labels(m.report)).toEqual(["Episodes", "Quality", "Size", "Indexer", "Download client"]);
    expect(fact(m.report, "Episodes")?.value.split("\n")).toHaveLength(8);
    expect(fact(m.report, "Size")?.value).toBe("8 GiB");
    expect(fact(m.report, "Download client")?.value).toBe("SABnzbd");
    expect(m.report?.message).toBeUndefined();
    // The ntfy Title header takes latin-1 only: the merged title is ASCII.
    expect(/^[\x20-\x7E]*$/.test(m.title)).toBe(true);
  });

  it("compacts gaps, restarts the prefix per season, collapses many seasons, and sorts arrivals", () => {
    const gaps = mergeDigest(groupOf([1, 2, 3, 5, 7, 8].map((e) => imported(e))));
    expect(gaps.title).toBe("Sonarr imported 6 episodes of The Bear (S04E01-E03, E05, E07-E08)");
    const ep = (season: number, episode: number) =>
      imported(episode, { episodes: [{ id: season * 100 + episode, seasonNumber: season, episodeNumber: episode }] });
    const two = mergeDigest(groupOf([...range(1, 10).map((e) => ep(1, e)), ...range(1, 4).map((e) => ep(2, e))]));
    expect(two.title).toBe("Sonarr imported 14 episodes of The Bear (S01E01-E10, S02E01-E04)");
    expect(two.report?.subtitle).toBe("14 episodes · Seasons 1–2");
    const many = mergeDigest(groupOf(range(1, 5).map((s) => ep(s, 1))));
    expect(many.title).toBe("Sonarr imported 5 episodes of The Bear (S01-S05)");
    const shuffled = mergeDigest(groupOf([imported(4), imported(2), imported(3)]));
    expect(shuffled.title).toBe("Sonarr imported 3 episodes of The Bear (S04E02-E04)");
    expect(shuffled.body?.split("\n")[0]).toBe('S04E02 "Ep 2"');
  });

  it("ranges a daily series over its air dates: sorted, one date when shared, none when one is missing (#351)", () => {
    const week = [3, 1, 2, 5, 4].map((d) => daily(d));
    const m = mergeDigest(groupOf(week));
    expect(m.title).toBe("Sonarr imported 5 episodes of The Daily Show (2026-10-01 - 2026-10-05)");
    expect(m.body?.split("\n")[0]).toBe('2026-10-01 "Day 1"');
    expect(m.report).toMatchObject({
      event: "Imported",
      headline: "The Daily Show",
      subtitle: "5 episodes · Aired 2026-10-01 – 2026-10-05",
      summary: "The Daily Show 2026-10-01 – 2026-10-05",
    });
    expect(fact(m.report, "Episodes")?.value.split("\n")[0]).toBe('2026-10-01 "Day 1"');
    // The ntfy Title header takes latin-1 only: the merged title is ASCII.
    expect(/^[\x20-\x7E]*$/.test(m.title)).toBe(true);
    // Two episodes that aired one day: the date alone.
    const twin = daily(1, { episodes: [{ id: 399, seasonNumber: 2026, episodeNumber: 299, airDate: "2026-10-01" }] });
    const sameDay = mergeDigest(groupOf([daily(1), twin]));
    expect(sameDay.title).toBe("Sonarr imported 2 episodes of The Daily Show (2026-10-01)");
    expect(sameDay.report).toMatchObject({ subtitle: "2 episodes · Aired 2026-10-01", summary: "The Daily Show 2026-10-01" });
    // An episode with no date yet leaves the burst without a range, never
    // with a range of codes that mean nothing.
    const tba = daily(2, { episodes: [{ id: 302, seasonNumber: 2026, episodeNumber: 272 }] });
    const undated = mergeDigest(groupOf([daily(1), tba]));
    expect(undated.title).toBe("Sonarr imported 2 episodes of The Daily Show");
    expect(undated.report).toMatchObject({ subtitle: "2 episodes", summary: "2 episodes" });
    // A mixed digest's line for the burst carries the dates the same way.
    const mixed = mergeDigests([groupOf(week), groupOf([grabbed(1), grabbed(2)])]);
    expect(mixed.body?.split("\n")[0]).toBe("Sonarr imported 5 episodes of The Daily Show (2026-10-01 - 2026-10-05)");
    expect(mixed.report?.facts[0].value.split("\n")[0]).toBe("The Daily Show 2026-10-01 – 2026-10-05");
  });

  it("shows a quality, indexer or size only when the items agree, or every one had a size", () => {
    const mixed = mergeDigest(
      groupOf([imported(1), imported(2, { episodeFile: { quality: "Bluray-1080p", size: 1024 ** 3 } })])
    );
    expect(labels(mixed.report)).toEqual(["Episodes", "Size", "Indexer", "Download client"]);
    const sizeless = mergeDigest(groupOf([imported(1), imported(2, { episodeFile: { quality: "WEBDL-1080p" } })]));
    expect(labels(sizeless.report)).toEqual(["Episodes", "Quality", "Indexer", "Download client"]);
    expect(sizeless.report?.chips).toEqual(["WEBDL-1080p", "NZBgeek"]);
  });

  it("lists up to eight items in the body and 24 in the report, then says how many more", () => {
    const m = mergeDigest(groupOf(range(1, 12).map(movieImported)));
    expect(m.title).toBe("Radarr imported 12 movies");
    expect(m.body?.split("\n")).toHaveLength(9);
    expect(m.body?.endsWith("\nand 4 more")).toBe(true);
    expect(m.report).toMatchObject({ headline: "Radarr", subtitle: "12 movies", summary: "12 movies" });
    expect(labels(m.report)).toEqual(["Movies", "Size"]);
    expect(fact(m.report, "Movies")?.value.split("\n")).toHaveLength(12);
    expect(fact(m.report, "Movies")?.value.split("\n")[0]).toBe("Movie 1 (2001)");
    const big = mergeDigest(groupOf(range(1, 30).map((e) => imported(e))));
    const lines = fact(big.report, "Episodes")?.value.split("\n") ?? [];
    expect(lines).toHaveLength(25);
    expect(lines[24]).toBe("and 6 more");
    // Items the store dropped past its cap still count.
    const capped = mergeDigest(groupOf(range(1, 8).map((e) => imported(e)), 92));
    expect(capped.title).toBe("Sonarr imported 100 episodes of The Bear (S04E01-E08)");
    expect(capped.body?.endsWith("\nand 92 more")).toBe(true);
  });

  it("merges a run of requests, naming the requester per item and as a fact only when it's one person", () => {
    const m = mergeDigest(groupOf([requested(1, "Sam"), requested(2, "Mara"), requested(3, "Sam")]));
    expect(m.title).toBe("Seerr: 3 new requests need approval");
    expect(m.body).toBe("Title 1 (2024) by Sam\nTitle 2 (2024) by Mara\nTitle 3 (2024) by Sam");
    expect(m.url).toBeUndefined();
    expect(m.report).toMatchObject({ app: "Seerr", event: "New request", level: "warning", headline: "Seerr", subtitle: "3 requests" });
    expect(labels(m.report)).toEqual(["Requests"]);
    const one = mergeDigest(groupOf([requested(1, "Sam"), requested(2, "Sam")]));
    expect(fact(one.report, "Requested by")?.value).toBe("Sam");
  });

  it("labels a burst mixing imports and upgrades by the group, not by whichever event opened it", () => {
    const fresh = range(1, 2).map((e) => imported(e));
    const upgraded = range(3, 8).map((e) => imported(e, { isUpgrade: true, deletedFiles: [{ quality: "HDTV-720p" }] }));
    const m = mergeDigest(groupOf([...fresh, ...upgraded]));
    expect(m.title).toBe("Sonarr imported 8 episodes of The Bear (S04E01-E08)");
    expect(m.report).toMatchObject({ event: "Imported", level: "success" });
    const reversed = mergeDigest(groupOf([...upgraded, ...fresh]));
    expect(reversed.title).toBe("Sonarr imported 8 episodes of The Bear (S04E01-E08)");
    expect(reversed.report).toMatchObject({ event: "Imported", level: "success" });
    // A lone upgrade keeps its own verb.
    expect(mergeDigest(groupOf([upgraded[0]])).title).toBe("Sonarr upgraded: The Bear S04E03");
  });

  it("labels a burst of nothing but upgrades Upgraded, and one past the kept cap Imported (#351)", () => {
    const upgraded = range(3, 8).map((e) => imported(e, { isUpgrade: true, deletedFiles: [{ quality: "HDTV-720p" }] }));
    const m = mergeDigest(groupOf(upgraded));
    expect(m.title).toBe("Sonarr upgraded 6 episodes of The Bear (S04E03-E08)");
    expect(m.report).toMatchObject({ event: "Upgraded", level: "success", summary: "The Bear S04E03-E08" });
    // An upgrade of an episode imported in the same window replaces its
    // item, so the burst is all upgrades however it opened.
    const reimported = mergeDigest(groupOf([imported(3), ...upgraded]));
    expect(reimported.title).toBe("Sonarr upgraded 6 episodes of The Bear (S04E03-E08)");
    expect(reimported.report?.event).toBe("Upgraded");
    // Past the kept cap the rest are unknown, and "imported" is true of an
    // upgrade too.
    expect(mergeDigest(groupOf(upgraded, 94)).title).toBe("Sonarr imported 100 episodes of The Bear (S04E03-E08)");
    // Radarr the same; a mixed digest's labels and chips follow the burst's.
    const movies = [1, 2].map(
      (i) =>
        parseArrWebhook("radarr", {
          eventType: "Download",
          isUpgrade: true,
          movie: { id: i, title: `Movie ${i}` },
          movieFile: { quality: "Bluray-1080p" },
        })!
    );
    expect(mergeDigest(groupOf(movies)).title).toBe("Radarr upgraded 2 movies");
    const mixed = mergeDigests([groupOf(upgraded), groupOf([grabbed(1), grabbed(2)])]);
    expect(mixed.report?.chips).toEqual(["Upgraded", "Grabbed"]);
    expect(labels(mixed.report)).toEqual(["Upgraded", "Grabbed"]);
  });

  it("sends a group of one event unchanged, and the latest event when every one was about one item", () => {
    const only = imported(3);
    expect(mergeDigest(groupOf([only]))).toBe(only);
    // A resend, or an upgrade of the episode just imported: the later event
    // supersedes the first, which would describe a file already replaced.
    const twice = [imported(3), imported(3, { isUpgrade: true, episodeFile: { quality: "Bluray-1080p" } })];
    expect(mergeDigest(groupOf(twice))).toBe(twice[1]);
    expect(mergeDigest({ ...groupOf(twice), last: undefined })).toBe(twice[0]);
    const pack = parseArrWebhook("sonarr", {
      eventType: "Download",
      series,
      episodes: [1, 2, 3].map((e) => ({ seasonNumber: 4, episodeNumber: e })),
      episodeFiles: [{ size: 1 }, { size: 1 }, { size: 1 }],
    })!;
    expect(mergeDigest(groupOf([pack]))).toBe(pack);
  });
});

describe("mergeDigests (#359)", () => {
  it("is mergeDigest's own for a single burst", () => {
    const burst = range(1, 3).map((e) => imported(e));
    expect(mergeDigests([groupOf(burst)])).toEqual(mergeDigest(groupOf(burst)));
    expect(mergeDigests([groupOf([burst[0]])])).toBe(burst[0]);
  });

  it("folds one app's bursts into a count of updates, one line and one fact per burst", () => {
    const m = mergeDigests([groupOf(range(1, 8).map((e) => imported(e))), groupOf([grabbed(1), grabbed(2)])]);
    expect(m.title).toBe("Sonarr: 2 updates");
    expect(m.body).toBe("Sonarr imported 8 episodes of The Bear (S04E01-E08)\nSonarr grabbed 2 episodes of Silo (S03E01-E02)");
    expect(m.url).toBe("https://sonarr.lan");
    expect(m.digest).toBeUndefined();
    expect(m.report).toMatchObject({
      service: "sonarr",
      app: "Sonarr",
      instance: "Sonarr",
      eventType: "Digest",
      event: "Digest",
      level: "success",
      headline: "Sonarr",
      subtitle: "2 updates · 10 events",
      summary: "2 updates",
      chips: ["Imported", "Grabbed"],
      image: { url: POSTER, alt: "The Bear poster" },
      link: { label: "Open in Sonarr", url: "https://sonarr.lan" },
    });
    expect(labels(m.report)).toEqual(["Imported", "Grabbed"]);
    expect(fact(m.report, "Imported")?.value.split("\n")).toHaveLength(9);
    expect(fact(m.report, "Imported")?.value.split("\n")[0]).toBe("The Bear S04E01-E08");
    expect(fact(m.report, "Grabbed")?.value).toBe('Silo S03E01-E02\nS03E01 "Silo 1"\nS03E02 "Silo 2"');
    expect(buildSubject(m)).toBe("[Sonarr] Digest: 2 updates");
    expect(/^[\x20-\x7E]*$/.test(m.title)).toBe(true);
  });

  it("names every app when several share the digest, carries the worst level, and never a message", () => {
    const m = mergeDigests([
      groupOf(range(1, 2).map((e) => imported(e))),
      groupOf([movieImported(1)]),
      groupOf([requested(1, "Sam")]),
    ]);
    expect(m.title).toBe("Sonarr, Radarr and Seerr: 3 updates");
    expect(m.body).toBe(
      "Sonarr imported 2 episodes of The Bear (S04E01-E02)\nRadarr imported: Movie 1 (2001)\nSeerr new request: Title 1 (2024) by Sam"
    );
    expect(m.report).toMatchObject({
      app: "Media",
      instance: "Sonarr, Radarr and Seerr",
      level: "warning",
      headline: "Sonarr, Radarr and Seerr",
      subtitle: "3 updates · 4 events",
      summary: "3 updates from Sonarr, Radarr and Seerr",
      chips: ["Imported", "New request"],
    });
    expect(labels(m.report)).toEqual(["Sonarr · Imported", "Radarr · Imported", "Seerr · New request"]);
    // A single event's row carries its chips, not its overview.
    const single = parseArrWebhook("radarr", {
      eventType: "Grab",
      movie: { id: 9, title: "Dune", year: 2026, overview: "Spoilers here." },
      release: { quality: "Bluray-2160p", indexer: "HDBits", size: 50 * 1024 ** 3 },
    })!;
    const mixed = mergeDigests([groupOf([imported(1)]), groupOf([single])]);
    expect(fact(mixed.report, "Radarr · Grabbed")?.value).toBe("Dune (2026)\nBluray-2160p · 50 GiB · HDBits");
    expect(JSON.stringify(mixed)).not.toContain("Spoilers");
    expect(buildSubject(m)).toBe("[Media] Digest: 3 updates from Sonarr, Radarr and Seerr");
    expect(buildSubject(m).length).toBeLessThanOrEqual(78);
  });
});
