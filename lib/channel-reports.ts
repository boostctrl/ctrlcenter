// A report as each direct chat and push service shows it natively (#534):
// a Discord embed, Slack blocks, and the HTML Telegram and Pushover take.
// ntfy and Gotify read the Markdown an Apprise channel gets
// (lib/webhook-markdown.ts). Built from the same sheet and options as the
// email (lib/webhook-email.ts), so no two channels disagree about an event.
//
// Pure and client-safe. Every payload-derived string is escaped for the
// format it lands in, so a title or a comment can print but never format,
// link or page anyone; only an http(s) URL becomes a link, and only an
// https poster an image.

import { BAND, isHttp, sheetOf, type Sheet } from "./webhook-email";
import {
  LEVEL_EMOJI,
  alertOpening,
  escapeMarkdown,
  factValue,
  fitReport,
  footerOf,
  madeHere,
  posterOf,
  quietMentions,
  synopsisOf,
} from "./webhook-markdown";
import { type NotificationContext, type ReportFact, type ReportOptions, type WebhookNotification } from "./webhooks";

const chars = (s: string) => Array.from(s).length;

// `s` cut to `max` characters, as the chat services count them.
function clip(s: string, max: number): string {
  const all = Array.from(s);
  return all.length > max ? `${all.slice(0, Math.max(max - 1, 0)).join("")}…` : s;
}

// A fact's value, a line each, kept under `max` characters by whole lines:
// a line is never cut through a link, and the count of what went says so,
// as `onCut` hears.
function clipLines(lines: string[], max: number, onCut?: () => void): string {
  const whole = lines.join("\n");
  if (chars(whole) <= max) return whole;
  onCut?.();
  for (let kept = lines.length - 1; kept >= 1; kept--) {
    const cut = [...lines.slice(0, kept), `…and ${lines.length - kept} more`].join("\n");
    if (chars(cut) <= max) return cut;
  }
  return clip(lines[0] ?? "", max);
}

const valueLines = (f: ReportFact) => f.value.split("\n").filter((l) => l.trim() !== "");

const shownFacts = (r: Sheet, o: ReportOptions) => (o.facts === false ? [] : r.facts.filter((f) => valueLines(f).length));

// The band of the email, for a service that shows no title of its own.
const bandOf = (r: Sheet) => `${r.app} · ${r.event}`;

// A poster sized for a phone: TMDB serves its originals, several megabytes
// at times, under a path that names the width, so the one a push service
// fetches (or CtrlCenter does, for Pushover) is the 780-pixel one.
export function pushPoster(c: WebhookNotification, ctx: NotificationContext): string | undefined {
  return posterOf(c, ctx)?.replace(/^(https:\/\/image\.tmdb\.org\/t\/p\/)original\//i, "$1w780/");
}

// --- Discord ---

// Discord's caps for an embed, and for all its text together.
const DISCORD = { title: 256, description: 4096, fields: 25, name: 256, value: 1024, footer: 2048, author: 256, total: 6000 };

// A value this short sits beside its neighbours; a longer one, or one of
// several lines, takes the row.
const INLINE_MAX = 28;

// A Discord embed: the app and event over the headline, which links back
// into the app; the subtitle and the synopsis; the facts as fields; the
// poster as the thumbnail, and the level as the colour down its side.
// Mentions page no one, as in the one-line message (#401): nothing in an
// embed can, and allowed_mentions says so again.
export function discordReport(c: WebhookNotification, ctx: NotificationContext): Record<string, unknown> {
  const r = sheetOf(c);
  const o: ReportOptions = ctx.options ?? {};
  const poster = pushPoster(c, ctx);
  const message = synopsisOf(r, o);
  const quoted = message
    ? [`**${escapeMarkdown(r.messageLabel ?? "Message")}**`, ...message.split("\n").map((l) => `> ${escapeMarkdown(l.trim())}`)].join("\n")
    : "";
  const description = clip([r.subtitle ? escapeMarkdown(r.subtitle) : "", quoted].filter(Boolean).join("\n\n"), DISCORD.description);
  const author = clip(bandOf(r), DISCORD.author);
  const title = clip(escapeMarkdown(r.headline), DISCORD.title);
  const footer = clip(footerOf(c, ctx), DISCORD.footer);
  const facts = shownFacts(r, o);
  let fields = facts
    .slice(0, DISCORD.fields)
    .map((f) => {
      const lines = valueLines(f);
      return {
        name: clip(escapeMarkdown(f.label), DISCORD.name),
        value: clipLines(lines.map((l) => factValue(f, l)), DISCORD.value, ctx.onCut),
        inline: lines.length === 1 && chars(lines[0]) <= INLINE_MAX,
      };
    });
  // Everything an embed says counts toward one cap; the facts give way from
  // the end, as they do everywhere.
  const fixed = chars(author) + chars(title) + chars(description) + chars(footer);
  const total = () => fixed + fields.reduce((n, f) => n + chars(f.name) + chars(f.value), 0);
  while (fields.length && total() > DISCORD.total) fields = fields.slice(0, -1);
  if (fields.length < facts.length) ctx.onCut?.();
  return {
    embeds: [
      {
        author: { name: author },
        title,
        ...(isHttp(r.link?.url) ? { url: r.link.url } : {}),
        ...(description ? { description } : {}),
        color: parseInt(BAND[r.level].slice(1), 16),
        ...(poster ? { thumbnail: { url: poster } } : {}),
        ...(fields.length ? { fields } : {}),
        footer: { text: footer },
        timestamp: new Date(ctx.at).toISOString(),
      },
    ],
    allowed_mentions: { parse: [] },
  };
}

// --- Slack ---

// Slack's caps: a header's text, a section's, a field's, the fields of one
// section, and an image's alt text.
const SLACK = { header: 150, text: 3000, field: 2000, fields: 10, alt: 2000 };
// Sections of facts: thirty is more than any event carries.
const SLACK_FACT_SECTIONS = 3;

// Slack's three reserved characters: <…> is a link or a command
// ("<!channel>" pages everyone) and & an entity, so payload text is escaped
// to show as written.
export function escapeSlack(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

// Payload text inside a block. A block's text is read for mentions unless
// it says `verbatim` — a plain "@here" in one pages the channel, where the
// same words in a message's top-level text page no one — so every block
// here says it, and the @ is broken as well (quietMentions), should a
// client read one anyway.
const slackText = (s: string) => escapeSlack(quietMentions(s));

// A link in Slack's own form; the characters that would end it are encoded.
const slackLink = (text: string, url: string) =>
  `<${url.replace(/[|<>\s]/g, (ch) => encodeURIComponent(ch))}|${slackText(text)}>`;

function slackValue(f: ReportFact, line: string): string {
  if (isHttp(f.href)) return slackLink(line, f.href);
  // Code prints as written; a name with a backtick in it can't be code.
  return f.mono && !line.includes("`") ? `\`${slackText(line)}\`` : slackText(line);
}

// Slack blocks: the headline as the header, the app and event under it, the
// subtitle beside the poster, the facts two to a row, the synopsis as a
// quote, the link back into the app and the footer. `text` is what a
// notification and a client without blocks show: the one-line summary.
export function slackReport(c: WebhookNotification, ctx: NotificationContext): Record<string, unknown> {
  const r = sheetOf(c);
  const o: ReportOptions = ctx.options ?? {};
  const poster = pushPoster(c, ctx);
  // Plain text is never read as markup; it takes no `verbatim`.
  const plain = (text: string) => ({ type: "plain_text", text: quietMentions(text), emoji: true });
  const mrkdwn = (text: string) => ({ type: "mrkdwn", text, verbatim: true });
  const blocks: Record<string, unknown>[] = [
    { type: "header", text: plain(clip(r.headline, SLACK.header)) },
    { type: "context", elements: [plain(clip(`${LEVEL_EMOJI[r.level]} ${bandOf(r)}`, SLACK.text))] },
  ];
  if (r.subtitle || poster) {
    blocks.push({
      type: "section",
      text: plain(clip(r.subtitle || r.summary, SLACK.text)),
      ...(poster ? { accessory: { type: "image", image_url: poster, alt_text: clip(r.image?.alt || "Poster", SLACK.alt) } } : {}),
    });
  }
  const facts = shownFacts(r, o);
  if (facts.length > SLACK.fields * SLACK_FACT_SECTIONS) ctx.onCut?.();
  const fields = facts
    .slice(0, SLACK.fields * SLACK_FACT_SECTIONS)
    .map((f) => {
      const label = `*${slackText(clip(f.label, 200))}*`;
      return mrkdwn(`${label}\n${clipLines(valueLines(f).map((l) => slackValue(f, l)), SLACK.field - chars(label) - 1, ctx.onCut)}`);
    });
  for (let i = 0; i < fields.length; i += SLACK.fields) {
    blocks.push({ type: "section", fields: fields.slice(i, i + SLACK.fields) });
  }
  const message = synopsisOf(r, o);
  if (message) {
    blocks.push({
      type: "section",
      text: mrkdwn(
        [`*${slackText(r.messageLabel ?? "Message")}*`, ...message.split("\n").map((l) => `> ${slackText(l.trim())}`)].join("\n")
      ),
    });
  }
  if (r.link && isHttp(r.link.url)) blocks.push({ type: "section", text: mrkdwn(slackLink(r.link.label, r.link.url)) });
  blocks.push({ type: "context", elements: [plain(clip(footerOf(c, ctx), SLACK.text))] });
  return { text: escapeSlack(c.title), blocks };
}

// --- HTML: Telegram and Pushover ---

// The text between tags: the three characters either service reads as
// markup. An attribute's value quotes its quotes too.
const text = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const attr = (s: string) => text(s).replace(/"/g, "&quot;");

type Html = {
  // Whether the service shows a title of its own above the body. Without
  // one, the body opens on the app and the event.
  titled: boolean;
  // The tags beyond <b>, <i> and <a> the service takes.
  code: boolean;
  quote: boolean;
  // Whether the link back into the app goes in the body: Pushover has a
  // field for it.
  link: boolean;
  max: number;
  // How the service counts toward `max`.
  measure: (s: string) => number;
};

function htmlValue(f: ReportFact, line: string, h: Html): string {
  if (isHttp(f.href)) return `<a href="${attr(f.href)}">${text(line)}</a>`;
  return f.mono && h.code ? `<code>${text(line)}</code>` : text(line);
}

function htmlFact(f: ReportFact, h: Html): string[] {
  const label = `<b>${text(f.label)}:</b>`;
  const values = valueLines(f).map((l) => htmlValue(f, l, h));
  return values.length === 1 ? [`${label} ${values[0]}`] : [label, ...values];
}

// The report as the small HTML both services take, shedding what
// fitReport sheds to stay under the service's cap.
function reportHtml(c: WebhookNotification, ctx: NotificationContext, h: Html): string {
  const r = sheetOf(c);
  const o: ReportOptions = ctx.options ?? {};
  // An alert under its own title opens on how it stands, as its Markdown
  // does; anything else on what it is about, under the app and the event
  // where no title says them.
  const opening = h.titled && madeHere(c) ? alertOpening(c, ctx) : null;
  const head = (
    opening
      ? [`${LEVEL_EMOJI[r.level]} <b>${text(opening.status)}</b>`, ...(opening.said ? [text(opening.said)] : [])]
      : [
          ...(h.titled ? [] : [`${LEVEL_EMOJI[r.level]} ${text(bandOf(r))}`]),
          `<b>${text(r.headline)}</b>`,
          ...(r.subtitle ? [text(r.subtitle)] : []),
        ]
  ).join("\n");
  const link = h.link && r.link && isHttp(r.link.url) ? `<a href="${attr(r.link.url)}">${text(r.link.label)}</a>` : "";
  const footer = `<i>${text(footerOf(c, ctx))}</i>`;
  const label = `<b>${text(r.messageLabel ?? "Message")}</b>`;
  return fitReport(
    { facts: shownFacts(r, o).flatMap((f) => htmlFact(f, h)), message: synopsisOf(r, o) },
    (facts, message) =>
      [
        head,
        facts.join("\n"),
        message ? `${label}\n${h.quote ? `<blockquote>${text(message)}</blockquote>` : `<i>${text(message)}</i>`}` : "",
        link,
        footer,
      ]
        .filter(Boolean)
        .join("\n\n"),
    h.max,
    h.measure,
    ctx.onCut
  );
}

// Telegram counts a message after its tags are read: what shows, in UTF-16
// units, an entity as the one character it stands for.
const shown = (html: string) => html.replace(/<[^>]*>/g, "").replace(/&(amp|lt|gt|quot);/g, "&").length;

// Telegram's caps: a message's text, and a photo's caption.
export const TELEGRAM_TEXT_MAX = 4096;
export const TELEGRAM_CAPTION_MAX = 1024;

// What a Telegram channel sends: the report as HTML for sendMessage and,
// when there is a poster, the photo with the report fitted to a caption.
export function telegramReport(
  c: WebhookNotification,
  ctx: NotificationContext
): { text: string; photo?: { url: string; caption: string } } {
  const h: Html = { titled: false, code: true, quote: true, link: true, max: TELEGRAM_TEXT_MAX, measure: shown };
  const poster = pushPoster(c, ctx);
  return {
    text: reportHtml(c, ctx, h),
    ...(poster ? { photo: { url: poster, caption: reportHtml(c, ctx, { ...h, max: TELEGRAM_CAPTION_MAX }) } } : {}),
  };
}

// Pushover's caps: a message, its tags counted with it, and the image sent
// along, which it refuses whole past 5,242,880 bytes.
export const PUSHOVER_MESSAGE_MAX = 1024;
export const PUSHOVER_ATTACHMENT_MAX = 5 * 1024 * 1024;

// A Pushover message's body, under the title the request carries: bold and
// italics only, the link in the request's own field.
export function pushoverReport(c: WebhookNotification, ctx: NotificationContext): string {
  return reportHtml(c, ctx, { titled: true, code: false, quote: false, link: false, max: PUSHOVER_MESSAGE_MAX, measure: chars });
}
