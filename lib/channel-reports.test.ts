import { describe, it, expect } from "vitest";
import {
  PUSHOVER_MESSAGE_MAX,
  TELEGRAM_CAPTION_MAX,
  TELEGRAM_TEXT_MAX,
  discordReport,
  escapeSlack,
  pushPoster,
  pushoverReport,
  slackReport,
  telegramReport,
} from "./channel-reports";
import type { NotificationContext, ReportFact, WebhookNotification, WebhookReport } from "./webhooks";

// #534: the report as each direct chat and push service shows it.

const ctx: NotificationContext = { at: Date.parse("2026-06-30T12:00:00Z"), timeZone: "UTC", timeFormat: "12h", siteTitle: "Home" };

const report = (over: Partial<WebhookReport> = {}): WebhookReport => ({
  service: "radarr",
  app: "Radarr",
  eventType: "Grab",
  event: "Grabbed",
  level: "info",
  headline: "Dune: Part Three",
  subtitle: "2026 · Movie",
  summary: "Dune: Part Three (2026)",
  facts: [
    { label: "Quality", value: "Bluray-2160p" },
    { label: "Release", value: "Dune.Part.Three.2026-GRP", mono: true },
    { label: "TMDB", value: "themoviedb.org/movie/1", href: "https://www.themoviedb.org/movie/1" },
  ],
  messageLabel: "Overview",
  message: "Paul Atreides, now Emperor.",
  image: { url: "https://image.tmdb.org/t/p/original/abc.jpg", alt: "Dune: Part Three poster" },
  link: { label: "Open in Radarr", url: "https://radarr.example/movie/1" },
  ...over,
});
const note = (over: Partial<WebhookReport> = {}): WebhookNotification => ({
  title: "Radarr grabbed: Dune: Part Three (2026)",
  report: report(over),
});

// What a payload could try: formatting, a link, a mention, markup.
const HOSTILE = '*bold* _x_ [a](http://evil) <@&42> @everyone <!channel> <b>tag</b> & "q"';

type Embed = {
  author: { name: string };
  title: string;
  url?: string;
  description?: string;
  color: number;
  thumbnail?: { url: string };
  fields?: { name: string; value: string; inline: boolean }[];
  footer: { text: string };
  timestamp: string;
};
const embedOf = (c: WebhookNotification, k = ctx) => (discordReport(c, k).embeds as Embed[])[0];

describe("pushPoster", () => {
  it("asks TMDB for a phone-sized poster, and leaves any other address as it is", () => {
    expect(pushPoster(note(), ctx)).toBe("https://image.tmdb.org/t/p/w780/abc.jpg");
    const tvdb = "https://artworks.thetvdb.com/banners/posters/1.jpg";
    expect(pushPoster(note({ image: { url: tvdb, alt: "" } }), ctx)).toBe(tvdb);
    const sized = "https://image.tmdb.org/t/p/w600_and_h900_bestv2/abc.jpg";
    expect(pushPoster(note({ image: { url: sized, alt: "" } }), ctx)).toBe(sized);
  });

  it("is none with the Poster switch off, without one, or over plain http", () => {
    expect(pushPoster(note(), { ...ctx, options: { poster: false } })).toBeUndefined();
    expect(pushPoster(note({ image: undefined }), ctx)).toBeUndefined();
    expect(pushPoster(note({ image: { url: "http://image.tmdb.org/p.jpg", alt: "" } }), ctx)).toBeUndefined();
  });
});

describe("discordReport", () => {
  it("builds an embed: the band, the headline linked, the facts as fields, the poster, the level's colour", () => {
    expect(discordReport(note(), ctx)).toEqual({
      embeds: [
        {
          author: { name: "Radarr · Grabbed" },
          title: "Dune: Part Three",
          url: "https://radarr.example/movie/1",
          description: "2026 · Movie\n\n**Overview**\n> Paul Atreides, now Emperor.",
          color: 0x1e40af,
          thumbnail: { url: "https://image.tmdb.org/t/p/w780/abc.jpg" },
          fields: [
            { name: "Quality", value: "Bluray-2160p", inline: true },
            { name: "Release", value: "`Dune.Part.Three.2026-GRP`", inline: true },
            { name: "TMDB", value: "[themoviedb.org/movie/1](https://www.themoviedb.org/movie/1)", inline: true },
          ],
          footer: { text: "CtrlCenter · Home · relayed from Radarr" },
          timestamp: "2026-06-30T12:00:00.000Z",
        },
      ],
      // No mention in it pages anyone (#401).
      allowed_mentions: { parse: [] },
    });
  });

  it("colours by level", () => {
    expect(embedOf(note({ level: "error" })).color).toBe(0xb91c1c);
    expect(embedOf(note({ level: "success" })).color).toBe(0x15803d);
    expect(embedOf(note({ level: "warning" })).color).toBe(0xb45309);
  });

  it("follows the report options", () => {
    const e = embedOf(note(), { ...ctx, options: { poster: false, facts: false, synopsis: false } });
    expect(e.thumbnail).toBeUndefined();
    expect(e.fields).toBeUndefined();
    expect(e.description).toBe("2026 · Movie");
    // A message that isn't an overview always shows.
    const failed = embedOf(note({ messageLabel: "Message", message: "No files found" }), { ...ctx, options: { synopsis: false } });
    expect(failed.description).toContain("> No files found");
  });

  it("prints payload text as written: nothing formats, links or mentions", () => {
    const e = embedOf(note({ headline: HOSTILE, subtitle: HOSTILE, message: HOSTILE, facts: [{ label: HOSTILE, value: HOSTILE }] }));
    for (const s of [e.title, e.description ?? "", e.fields![0].name, e.fields![0].value]) {
      expect(s).toContain("\\*bold\\*");
      expect(s).toContain("\\[a\\](http://evil)");
      expect(s).not.toMatch(/(?<!\\)<@/);
      expect(s).not.toContain("@everyone");
    }
  });

  it("links the headline only to an http(s) address", () => {
    expect(embedOf(note({ link: { label: "Open", url: "javascript:alert(1)" } })).url).toBeUndefined();
    expect(embedOf(note({ link: undefined })).url).toBeUndefined();
  });

  it("gives a value of several lines, or a long one, the whole row", () => {
    const e = embedOf(
      note({
        facts: [
          { label: "Episodes", value: "S01E01\nS01E02" },
          { label: "Custom formats", value: "+1,250 (Remux Tier 01, DV HDR10+, TrueHD Atmos)" },
          { label: "Size", value: "1 GB" },
        ],
      })
    );
    expect(e.fields!.map((f) => f.inline)).toEqual([false, false, true]);
    expect(e.fields![0].value).toBe("S01E01\nS01E02");
  });

  it("stays inside Discord's caps: 25 fields, 1,024 a value, 6,000 in all", () => {
    const many: ReportFact[] = Array.from({ length: 40 }, (_, i) => ({ label: `Fact ${i}`, value: "x".repeat(600) }));
    const e = embedOf(note({ headline: "H".repeat(400), facts: many }));
    expect(Array.from(e.title)).toHaveLength(256);
    expect(e.fields!.length).toBeLessThanOrEqual(25);
    const total =
      e.author.name.length +
      e.title.length +
      (e.description ?? "").length +
      e.footer.text.length +
      e.fields!.reduce((n, f) => n + f.name.length + f.value.length, 0);
    expect(total).toBeLessThanOrEqual(6000);
    // A long list is cut by whole lines, saying how many went.
    const lines = Array.from({ length: 200 }, (_, i) => `S01E${String(i).padStart(3, "0")} "An episode"`).join("\n");
    const value = embedOf(note({ facts: [{ label: "Episodes", value: lines }] })).fields![0].value;
    expect(value.length).toBeLessThanOrEqual(1024);
    expect(value).toMatch(/\n…and \d+ more$/);
  });

  it("renders a notification without a report as a sheet of its own", () => {
    const e = embedOf({ title: "Backup finished", body: "All good", url: "https://x.test/" });
    expect(e).toMatchObject({
      author: { name: "CtrlCenter · Notification" },
      title: "Backup finished",
      url: "https://x.test/",
      description: "**Message**\n> All good",
      footer: { text: "CtrlCenter · Home" },
    });
  });
});

type Block = {
  type: string;
  text?: { type: string; text: string; verbatim?: boolean };
  fields?: { type: string; text: string; verbatim?: boolean }[];
  elements?: { type: string; text: string }[];
  accessory?: { type: string; image_url: string; alt_text: string };
};
const blocksOf = (c: WebhookNotification, k = ctx) => slackReport(c, k).blocks as Block[];

describe("slackReport", () => {
  it("builds blocks: the header, the band, the subtitle beside the poster, the facts, the synopsis, the link, the footer", () => {
    const payload = slackReport(note(), ctx);
    // What a notification and a client without blocks show.
    expect(payload.text).toBe("Radarr grabbed: Dune: Part Three (2026)");
    expect(payload.blocks).toEqual([
      { type: "header", text: { type: "plain_text", text: "Dune: Part Three", emoji: true } },
      { type: "context", elements: [{ type: "plain_text", text: "🔵 Radarr · Grabbed", emoji: true }] },
      {
        type: "section",
        text: { type: "plain_text", text: "2026 · Movie", emoji: true },
        accessory: { type: "image", image_url: "https://image.tmdb.org/t/p/w780/abc.jpg", alt_text: "Dune: Part Three poster" },
      },
      {
        type: "section",
        fields: [
          { type: "mrkdwn", text: "*Quality*\nBluray-2160p", verbatim: true },
          { type: "mrkdwn", text: "*Release*\n`Dune.Part.Three.2026-GRP`", verbatim: true },
          { type: "mrkdwn", text: "*TMDB*\n<https://www.themoviedb.org/movie/1|themoviedb.org/movie/1>", verbatim: true },
        ],
      },
      { type: "section", text: { type: "mrkdwn", text: "*Overview*\n> Paul Atreides, now Emperor.", verbatim: true } },
      { type: "section", text: { type: "mrkdwn", text: "<https://radarr.example/movie/1|Open in Radarr>", verbatim: true } },
      { type: "context", elements: [{ type: "plain_text", text: "CtrlCenter · Home · relayed from Radarr", emoji: true }] },
    ]);
  });

  it("lets no payload text page a channel or run as markup", () => {
    const blocks = blocksOf(note({ headline: HOSTILE, subtitle: HOSTILE, message: HOSTILE, facts: [{ label: HOSTILE, value: HOSTILE }] }));
    const texts = blocks.flatMap((b) => [b.text, ...(b.fields ?? []), ...(b.elements ?? [])]).filter((t) => t !== undefined);
    for (const t of texts) {
      // Slack reads a block's text for mentions unless it says verbatim.
      if (t.type === "mrkdwn") {
        expect((t as { verbatim?: boolean }).verbatim).toBe(true);
        expect(t.text).not.toMatch(/<[@!#]/);
        expect(t.text).not.toContain("<b>");
      }
      // And the @ is broken either way.
      expect(t.text).not.toMatch(/@(everyone|here|channel)/);
    }
  });

  it("keeps a link's address from ending the link early", () => {
    const [, , , , , link] = blocksOf(note({ link: { label: "Open", url: "https://x.test/a|b>c d" } }));
    expect(link.text?.text).toBe("<https://x.test/a%7Cb%3Ec%20d|Open>");
  });

  it("follows the report options, and leaves out a link that isn't http(s)", () => {
    const blocks = blocksOf(note({ link: { label: "Open", url: "javascript:alert(1)" } }), {
      ...ctx,
      options: { poster: false, facts: false, synopsis: false },
    });
    expect(blocks.map((b) => b.type)).toEqual(["header", "context", "section", "context"]);
    expect(blocks[2].accessory).toBeUndefined();
  });

  it("stays inside Slack's caps: 150 a header, ten fields a section, 2,000 a field", () => {
    const many: ReportFact[] = Array.from({ length: 45 }, (_, i) => ({ label: `Fact ${i}`, value: "v" }));
    const long = Array.from({ length: 400 }, (_, i) => `line ${i}`).join("\n");
    const blocks = blocksOf(note({ headline: "H".repeat(400), facts: [{ label: "Episodes", value: long }, ...many] }));
    expect(Array.from(blocks[0].text!.text)).toHaveLength(150);
    const sections = blocks.filter((b) => b.fields);
    expect(sections).toHaveLength(3);
    for (const s of sections) expect(s.fields!.length).toBeLessThanOrEqual(10);
    expect(sections[0].fields![0].text.length).toBeLessThanOrEqual(2000);
    expect(sections[0].fields![0].text).toMatch(/\n…and \d+ more$/);
  });

  it("escapes the three characters Slack reads", () => {
    expect(escapeSlack("a & b <!here> >")).toBe("a &amp; b &lt;!here&gt; &gt;");
  });
});

describe("telegramReport", () => {
  it("writes the report as Telegram's HTML, opening on the app and the event", () => {
    const { text } = telegramReport(note(), ctx);
    expect(text).toBe(
      [
        "🔵 Radarr · Grabbed\n<b>Dune: Part Three</b>\n2026 · Movie",
        '<b>Quality:</b> Bluray-2160p\n<b>Release:</b> <code>Dune.Part.Three.2026-GRP</code>\n<b>TMDB:</b> <a href="https://www.themoviedb.org/movie/1">themoviedb.org/movie/1</a>',
        "<b>Overview</b>\n<blockquote>Paul Atreides, now Emperor.</blockquote>",
        '<a href="https://radarr.example/movie/1">Open in Radarr</a>',
        "<i>CtrlCenter · Home · relayed from Radarr</i>",
      ].join("\n\n")
    );
  });

  it("sends the poster as a photo with the report as its caption", () => {
    const { text, photo } = telegramReport(note(), ctx);
    expect(photo).toEqual({ url: "https://image.tmdb.org/t/p/w780/abc.jpg", caption: text });
    expect(telegramReport(note(), { ...ctx, options: { poster: false } }).photo).toBeUndefined();
  });

  it("escapes what Telegram reads as markup, in text and in a link's address", () => {
    const { text } = telegramReport(
      note({ headline: HOSTILE, facts: [{ label: "Site", value: "a<b", href: 'https://x.test/?q="><b>' }], message: undefined }),
      ctx
    );
    expect(text).toContain("<b>*bold* _x_ [a](http://evil) &lt;@&amp;42&gt; @everyone &lt;!channel&gt; &lt;b&gt;tag&lt;/b&gt; &amp; \"q\"</b>");
    expect(text).toContain('<a href="https://x.test/?q=&quot;&gt;&lt;b&gt;">a&lt;b</a>');
  });

  // What shows once Telegram has read the tags, in UTF-16 units.
  const shown = (html: string) => html.replace(/<[^>]*>/g, "").replace(/&(amp|lt|gt|quot);/g, "&").length;

  it("fits a caption in 1,024 shown characters: the synopsis gives way, then the facts", () => {
    const long = note({ message: "word ".repeat(400) });
    const { text, photo } = telegramReport(long, ctx);
    expect(text).toContain("<blockquote>");
    expect(shown(photo!.caption)).toBeLessThanOrEqual(TELEGRAM_CAPTION_MAX);
    // Shortened, not dropped, while what is left is worth reading.
    expect(photo!.caption).toMatch(/<blockquote>word .*…<\/blockquote>/);
    expect(photo!.caption).toContain("<b>Quality:</b>");
    // No tag is ever cut through.
    expect(photo!.caption.match(/<blockquote>/g)).toHaveLength(photo!.caption.match(/<\/blockquote>/g)!.length);

    const facts: ReportFact[] = Array.from({ length: 60 }, (_, i) => ({ label: `Fact ${i}`, value: "value ".repeat(8).trim() }));
    const crowded = telegramReport(note({ facts, message: undefined }), ctx);
    expect(shown(crowded.photo!.caption)).toBeLessThanOrEqual(TELEGRAM_CAPTION_MAX);
    expect(crowded.photo!.caption).toMatch(/…and \d+ more/);
    expect(shown(crowded.text)).toBeLessThanOrEqual(TELEGRAM_TEXT_MAX);
    expect(crowded.text).toContain("<b>Fact 59:</b>");
  });

  it("counts an emoji as Telegram does, two units", () => {
    const { photo } = telegramReport(note({ message: "🎬".repeat(590) }), ctx);
    expect(shown(photo!.caption)).toBeLessThanOrEqual(TELEGRAM_CAPTION_MAX);
  });
});

describe("pushoverReport", () => {
  it("writes the body under the title: bold and italics only, the link left to its own field", () => {
    expect(pushoverReport(note(), ctx)).toBe(
      [
        "<b>Dune: Part Three</b>\n2026 · Movie",
        '<b>Quality:</b> Bluray-2160p\n<b>Release:</b> Dune.Part.Three.2026-GRP\n<b>TMDB:</b> <a href="https://www.themoviedb.org/movie/1">themoviedb.org/movie/1</a>',
        "<b>Overview</b>\n<i>Paul Atreides, now Emperor.</i>",
        "<i>CtrlCenter · Home · relayed from Radarr</i>",
      ].join("\n\n")
    );
  });

  it("stays within 1,024 characters, tags and all", () => {
    const facts: ReportFact[] = Array.from({ length: 30 }, (_, i) => ({ label: `Fact ${i}`, value: "value ".repeat(8).trim() }));
    const body = pushoverReport(note({ facts, message: "word ".repeat(300) }), ctx);
    expect(Array.from(body).length).toBeLessThanOrEqual(PUSHOVER_MESSAGE_MAX);
    expect(body).toMatch(/…and \d+ more/);
  });

  it("opens an alert on how it stands, its title saying the rest", () => {
    const alert: WebhookNotification = {
      title: "🟠 TrueNAS: pool tank is DEGRADED",
      sheet: {
        app: "TrueNAS",
        event: "Warning",
        level: "warning",
        headline: "Pool tank is DEGRADED",
        summary: "TrueNAS: pool tank is DEGRADED",
        facts: [{ label: "Pool tank", value: "DEGRADED" }],
      },
    };
    expect(pushoverReport(alert, ctx)).toBe("🟠 <b>Warning</b>\n\n<b>Pool tank:</b> DEGRADED\n\n<i>CtrlCenter · Home</i>");
    // Telegram has no title, so its message says all of it.
    expect(telegramReport(alert, ctx).text).toBe(
      "🟠 TrueNAS · Warning\n<b>Pool tank is DEGRADED</b>\n\n<b>Pool tank:</b> DEGRADED\n\n<i>CtrlCenter · Home</i>"
    );
    // A title too long to say it all is said again in the body.
    const long = "TrueNAS: " + "a pool with a very long name is degraded; ".repeat(4).trim();
    const said = pushoverReport({ ...alert, sheet: { ...alert.sheet!, summary: long, facts: [] } }, ctx);
    expect(said).toBe(`🟠 <b>Warning</b>\n${long}\n\n<i>CtrlCenter · Home</i>`);
    // But not where the list under it has every line of it (#1419: with three
    // UPSes on battery it was all there twice).
    const [one, two] = ["3 UPSes are on battery: rack (9% full, about 3 minutes left); office; attic", "rack is nearly empty: 9% full, about 3 minutes left"];
    const listed = { ...alert, sheet: { ...alert.sheet!, summary: `PeaNUT: ${one}; ${two}`, facts: [{ label: "Problems", value: `${one}\n${two}` }] } };
    expect(pushoverReport(listed, ctx)).toBe(`🟠 <b>Warning</b>\n\n<b>Problems:</b>\n${one}\n${two}\n\n<i>CtrlCenter · Home</i>`);
    expect(pushoverReport(listed, { ...ctx, options: { facts: false } })).toContain(`${one}; ${two}`);
    // Nor is what only the title had left out.
    const other = { ...listed, sheet: { ...listed.sheet, facts: [{ label: "Problems", value: "Something else\nand another" }] } };
    expect(pushoverReport(other, ctx)).toContain(`${one}; ${two}`);
  });
});
