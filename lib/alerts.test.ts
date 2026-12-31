import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { alertStateSaved, resetAlertState } from "./alert-state";
import {
  dispatchAlerts,
  WARNING_REMIND_MS,
  evaluateTransitions,
  buildAlertRequest,
  buildNotificationRequest,
  buildEmailMessage,
  renderSubject,
  sendTestAlert,
  sendSampleNotification,
  buildServiceRequest,
  buildAppriseRequest,
  alertNotification,
  buildReportRequest,
  fetchPoster,
  sendToChannel,
  plainAlert,
  plainNotification,
  processAlerts,
  seedState,
  sendNotification,
  sendNotificationNow,
  emailMember,
  memberChannel,
  evaluateWarnings,
  forgetUnchecked,
  describeAlert,
  anyChannelReady,
  retryDeliveries,
  pendingDeliveries,
  outageSpan,
  type AppAlertState,
  type AlertEvent,
} from "./alerts";
import { log } from "./log";
import { deliveryLogs } from "./delivery-log";
import { sendsReports } from "./alert-channels";
import { pendingHeld, resetWebhookDigest, webhookDigestSpooled } from "./webhook-digest";
import { alertChannelSchema, alertsSchema, settingsSchema } from "./schema";
import { parseArrWebhook } from "./webhooks";
import { appriseNotification } from "./webhook-markdown";

// Stub nodemailer's transport so the email path is exercised without SMTP.
// sendMail is reconfigured per test (resolve = delivered, reject = failure).
const { sendMailMock } = vi.hoisted(() => ({ sendMailMock: vi.fn() }));
vi.mock("nodemailer", () => ({
  default: { createTransport: () => ({ sendMail: sendMailMock }) },
}));

const opts = (confirmations = 1, notifyOnRecovery = true) => ({
  confirmations,
  notifyOnRecovery,
});

describe("evaluateTransitions", () => {
  // #666: a check that got no answer says why on its down alert.
  it("carries the check's reason on the down alert", () => {
    const state = new Map<string, AppAlertState>([["a", { confirmed: "up", downStreak: 0 }]]);
    expect(evaluateTransitions(state, [{ id: "a", up: false, reason: "Name not found" }], opts()).events).toEqual([
      { id: "a", type: "down", reason: "Name not found" },
    ]);
  });

  it("does not fire while an app stays up", () => {
    const { events, next } = evaluateTransitions(
      new Map(),
      [{ id: "a", up: true }],
      opts()
    );
    expect(events).toEqual([]);
    expect(next.get("a")).toEqual({ confirmed: "up", downStreak: 0 });
  });

  it("fires a down alert once a confirmed-up app goes down", () => {
    const state = new Map<string, AppAlertState>([
      ["a", { confirmed: "up", downStreak: 0 }],
    ]);
    const first = evaluateTransitions(state, [{ id: "a", up: false }], opts());
    expect(first.events).toEqual([{ id: "a", type: "down" }]);
    // Staying down doesn't re-alert.
    const second = evaluateTransitions(first.next, [{ id: "a", up: false }], opts());
    expect(second.events).toEqual([]);
  });

  it("requires `confirmations` consecutive failures before alerting", () => {
    const state = new Map<string, AppAlertState>([
      ["a", { confirmed: "up", downStreak: 0 }],
    ]);
    const first = evaluateTransitions(state, [{ id: "a", up: false }], opts(2));
    expect(first.events).toEqual([]); // one failure, threshold 2
    expect(first.next.get("a")).toEqual({ confirmed: "up", downStreak: 1 });
    const second = evaluateTransitions(first.next, [{ id: "a", up: false }], opts(2));
    expect(second.events).toEqual([{ id: "a", type: "down" }]);
  });

  it("a single up resets the streak so flaps don't trip the threshold", () => {
    const state = new Map<string, AppAlertState>([
      ["a", { confirmed: "up", downStreak: 0 }],
    ]);
    const a = evaluateTransitions(state, [{ id: "a", up: false }], opts(2));
    const b = evaluateTransitions(a.next, [{ id: "a", up: true }], opts(2));
    const c = evaluateTransitions(b.next, [{ id: "a", up: false }], opts(2));
    expect(a.events).toEqual([]);
    expect(b.events).toEqual([]); // recovery only fires from a *confirmed* down
    expect(c.events).toEqual([]); // streak was reset, so still below threshold
  });

  it("fires a recovery when a confirmed-down app comes back up", () => {
    const state = new Map<string, AppAlertState>([
      ["a", { confirmed: "down", downStreak: 3 }],
    ]);
    const { events, next } = evaluateTransitions(
      state,
      [{ id: "a", up: true }],
      opts()
    );
    expect(events).toEqual([{ id: "a", type: "up" }]);
    expect(next.get("a")).toEqual({ confirmed: "up", downStreak: 0 });
  });

  it("suppresses recovery alerts when notifyOnRecovery is off, but clears the down state", () => {
    const state = new Map<string, AppAlertState>([
      ["a", { confirmed: "down", downStreak: 3 }],
    ]);
    const up = evaluateTransitions(state, [{ id: "a", up: true }], opts(1, false));
    expect(up.events).toEqual([]);
    expect(up.next.get("a")).toEqual({ confirmed: "up", downStreak: 0 });
    // A later down still alerts because the state was cleared to up.
    const down = evaluateTransitions(up.next, [{ id: "a", up: false }], opts(1, false));
    expect(down.events).toEqual([{ id: "a", type: "down" }]);
  });

  it("does not re-alert an app seeded as already-down", () => {
    const seeded = new Map<string, AppAlertState>([
      ["a", { confirmed: "down", downStreak: 0 }],
    ]);
    const { events } = evaluateTransitions(seeded, [{ id: "a", up: false }], opts());
    expect(events).toEqual([]);
  });
});

describe("evaluateWarnings", () => {
  const warn = (id: string, warning?: string, up = true) => ({ id, up, warning });

  it("alerts when an up app starts warning, then stays quiet", () => {
    const first = evaluateWarnings(new Map(), [warn("a", "Certificate expires in 6 days")], 0);
    expect(first.events).toEqual([{ id: "a", type: "warning", detail: "Certificate expires in 6 days" }]);
    const again = evaluateWarnings(first.next, [warn("a", "Certificate expires in 6 days")], 60_000);
    expect(again.events).toEqual([]);
  });

  it("reminds once the reminder interval has passed", () => {
    const { next } = evaluateWarnings(new Map(), [warn("a", "x")], 0, 1000);
    expect(evaluateWarnings(next, [warn("a", "y")], 999, 1000).events).toEqual([]);
    expect(evaluateWarnings(next, [warn("a", "y")], 1000, 1000).events).toEqual([
      { id: "a", type: "warning", detail: "y" },
    ]);
  });

  it("notes when the warning clears", () => {
    const { next } = evaluateWarnings(new Map(), [warn("a", "x")], 0);
    const after = evaluateWarnings(next, [warn("a")], 1);
    expect(after.events).toEqual([{ id: "a", type: "cleared" }]);
    expect(after.next.size).toBe(0);
  });

  it("doesn't re-announce a warning after a failed check", () => {
    const { next } = evaluateWarnings(new Map(), [warn("a", "x")], 0);
    const blip = evaluateWarnings(next, [warn("a", undefined, false)], 1);
    expect(blip.events).toEqual([]);
    expect(evaluateWarnings(blip.next, [warn("a", "x")], 2).events).toEqual([]);
  });

  it("sends no cleared note when the app comes back from a failure without its warning", () => {
    const { next } = evaluateWarnings(new Map(), [warn("a", "x")], 0);
    const down = evaluateWarnings(next, [warn("a", undefined, false)], 1);
    const back = evaluateWarnings(down.next, [warn("a")], 2);
    expect(back.events).toEqual([]);
    expect(back.next.size).toBe(0);
  });

  it("ignores apps that never warned", () => {
    expect(evaluateWarnings(new Map(), [warn("a"), warn("b", undefined, false)], 0).events).toEqual([]);
  });
});

// A fixed clock and site for the reports.
const ctx0 = { at: Date.parse("2026-06-30T12:00:00Z"), timeZone: "UTC", timeFormat: "12h" as const, siteTitle: "Home" };

describe("describeAlert", () => {
  const app = { kind: "app" as const, id: "plex", name: "Plex", url: "" };
  it("words each event", () => {
    expect(describeAlert({ id: "a", type: "down" }, app).title).toBe("Plex is down");
    expect(describeAlert({ id: "a", type: "up" }, app).title).toBe("Plex recovered");
    expect(describeAlert({ id: "a", type: "warning", detail: "Certificate expires in 3 days" }, app)).toMatchObject({
      title: "Plex: Certificate expires in 3 days",
      emoji: "🟠",
      status: "warning",
    });
    expect(describeAlert({ id: "a", type: "cleared" }, app).title).toBe("Plex: warning cleared");
  });

  // #666: why its check got no answer, inside the sentence.
  it("says why a down app's check got no answer", () => {
    expect(describeAlert({ id: "a", type: "down", reason: "Name not found" }, app).title).toBe("Plex is down: name not found");
    // #1071: a keyword or JSON check's miss, in the same words.
    expect(describeAlert({ id: "a", type: "down", reason: "The JSON query didn't match" }, app).title).toBe(
      "Plex is down: the JSON query didn't match"
    );
    expect(describeAlert({ id: "a", type: "down", reason: "TLS handshake failed" }, app).title).toBe("Plex is down: TLS handshake failed");
    expect(describeAlert({ id: "a", type: "down", reason: "DNS server didn't answer" }, app).title).toBe("Plex is down: DNS server didn't answer");
    // #974: the words stay plain here. An app on a port fetch refuses is often a
    // camera on 554, which cannot move: the advice belongs to a channel's own
    // address, in its delivery detail, and the Help points a check at a TCP one.
    expect(describeAlert({ id: "a", type: "down", reason: "Port not allowed for web requests" }, app).title).toBe(
      "Plex is down: port not allowed for web requests"
    );
    // #875: a channel's test says it's one, in every format.
    const test = { id: "test", type: "down" as const, test: true };
    expect(describeAlert(test, app)).toEqual({ title: "Plex: nothing is down", emoji: "🔔", status: "down", label: "Test" });
    expect(buildEmailMessage(test, { ...app, url: "" }, 0).subject).toBe("Plex: nothing is down");
    // #873: a push check's, which read only "Quick job is down".
    expect(describeAlert({ id: "a", type: "down", reason: "Ping overdue" }, app).title).toBe("Plex is down: ping overdue");
  });

  // #566: a recovery says how long the outage lasted, as an estimate.
  it("says how long a recovered app was down", () => {
    const after = (downtime: number) => describeAlert({ id: "a", type: "up", downtime }, app).title;
    expect(after(240)).toBe("Plex recovered after about 4 min");
    expect(after(5)).toBe("Plex recovered after about 1 min");
    expect(after(3600)).toBe("Plex recovered after about 1 hr");
    expect(after(2 * 3600 + 5 * 60)).toBe("Plex recovered after about 2 hr 5 min");
    expect(after(24 * 3600)).toBe("Plex recovered after about 1 day");
    expect(after(3 * 24 * 3600 + 4 * 3600 + 120)).toBe("Plex recovered after about 3 days 4 hr");
    // A recovery with its own detail (a widget's, #539) keeps its words.
    expect(describeAlert({ id: "a", type: "up", detail: "Pool used: 60 %", downtime: 240 }, app).title).toBe("Plex: Pool used: 60 %");
    // The email's subject is the template's, as before; the body says it.
    const mail = buildEmailMessage({ id: "a", type: "up", downtime: 240 }, app, ctx0.at);
    expect(mail.subject).toBe("Plex is up");
    expect(mail.text).toContain("Plex recovered after about 4 min");
    // The generic webhook gains the seconds as their own field.
    const body = (e: Parameters<typeof buildAlertRequest>[2]) =>
      JSON.parse(buildAlertRequest("generic", "https://hook.test", e, app, ctx0.at).init.body as string);
    expect(body({ id: "a", type: "up", downtime: 240 })).toMatchObject({ status: "up", downtime: 240, message: "🟢 Plex recovered after about 4 min" });
    expect(body({ id: "a", type: "up" })).not.toHaveProperty("downtime");
    expect(body({ id: "a", type: "down" })).not.toHaveProperty("downtime");
  });

  it("carries a warning into each format", () => {
    const e = { id: "a", type: "warning" as const, detail: "Certificate expires in 3 days" };
    const ntfy = buildAlertRequest("ntfy", "https://n.test", e, app, 0);
    expect((ntfy.init.headers as Record<string, string>).Tags).toBe("warning");
    const generic = JSON.parse(buildAlertRequest("generic", "https://g.test", e, app, 0).init.body as string);
    expect(generic).toMatchObject({ status: "warning", detail: "Certificate expires in 3 days" });
    expect(buildEmailMessage(e, app, 0).subject).toBe("Plex: Certificate expires in 3 days");
    expect(buildEmailMessage(e, app, 0, "{service} is {status}").subject).toBe("Plex is warning");
    const apprise = buildAppriseRequest("http://a.test", appriseNotification(alertNotification(e, app), ctx0));
    expect(JSON.parse(apprise.init.body as string).type).toBe("warning");
  });

  // A widget's events each say where its number stands (#539).
  it("titles any event that carries a detail with it, and calls a widget's down critical", () => {
    const pool = { kind: "widget" as const, id: "pool", name: "Pool used on Infra", url: "" };
    const down = { id: "pool", type: "down" as const, detail: "92 % (critical ≥ 90)" };
    expect(describeAlert(down, pool)).toMatchObject({
      title: "Pool used on Infra: 92 % (critical ≥ 90)",
      emoji: "🔴",
      label: "Critical",
    });
    expect(describeAlert({ id: "pool", type: "up", detail: "75 %, back under 90" }, pool).title).toBe(
      "Pool used on Infra: 75 %, back under 90"
    );
    expect(describeAlert({ id: "pool", type: "cleared", detail: "75 %, back under 80" }, pool).title).toBe(
      "Pool used on Infra: 75 %, back under 80"
    );
    expect(describeAlert({ id: "a", type: "down" }, app).label).toBe("Service down");
    expect(buildEmailMessage(down, pool, 0).subject).toBe("Pool used on Infra: 92 % (critical ≥ 90)");
    expect(buildEmailMessage(down, pool, 0, "{service} is {status}").subject).toBe("Pool used on Infra is down");
  });
});

describe("buildAlertRequest", () => {
  const app = { kind: "app" as const, id: "jellyfin", name: "Jellyfin", url: "https://jelly.example.com" };
  const down: AlertEvent = { id: "a", type: "down" };
  const up: AlertEvent = { id: "a", type: "up" };
  const at = Date.parse("2026-06-30T12:00:00Z");

  it("generic posts a JSON envelope with the status and service", () => {
    const req = buildAlertRequest("generic", "https://hook", down, app, at);
    expect(req.url).toBe("https://hook");
    expect(req.init.method).toBe("POST");
    const body = JSON.parse(req.init.body as string);
    expect(body).toMatchObject({
      service: "Jellyfin",
      url: app.url,
      status: "down",
      at: "2026-06-30T12:00:00.000Z",
    });
    expect(body.message).toContain("Jellyfin is down");
  });

  // People's own handlers read the generic envelope, so it only gains
  // fields: what the alert is about, by an id a rename leaves alone (#559).
  it("generic keeps every field it had and adds the subject's kind and id", () => {
    const body = JSON.parse(buildAlertRequest("generic", "https://hook", down, app, at).init.body as string);
    expect(body).toEqual({
      service: "Jellyfin",
      url: app.url,
      status: "down",
      message: "🔴 Jellyfin is down",
      at: "2026-06-30T12:00:00.000Z",
      kind: "app",
      id: "jellyfin",
    });
    const widget = { kind: "widget" as const, id: "w1", name: "Disk use on Home", url: "" };
    expect(JSON.parse(buildAlertRequest("generic", "https://hook", down, widget, at).init.body as string)).toMatchObject({
      service: "Disk use on Home",
      kind: "widget",
      id: "w1",
    });
  });

  it("discord uses a content field", () => {
    const req = buildAlertRequest("discord", "https://discord", down, app, at);
    const body = JSON.parse(req.init.body as string);
    expect(body.content).toContain("Jellyfin is down");
    expect(body.content).toContain(app.url);
  });

  it("slack uses a text field", () => {
    const req = buildAlertRequest("slack", "https://slack", up, app, at);
    const body = JSON.parse(req.init.body as string);
    expect(body.text).toContain("Jellyfin recovered");
  });

  it("ntfy posts the message in the body with title/priority headers", () => {
    const req = buildAlertRequest("ntfy", "https://ntfy.sh/topic", down, app, at);
    const headers = req.init.headers as Record<string, string>;
    expect(headers.Title).toBe("Jellyfin is down");
    expect(headers.Priority).toBe("high");
    expect(req.init.body).toContain("Jellyfin is down");
    expect(req.init.body).toContain(app.url);
  });

  // A header takes Latin-1 only; ntfy reads the RFC 2047 form (#561).
  it("ntfy sends a title beyond ASCII encoded, so it isn't left out, and keeps it in the body", () => {
    const unicode = { ...app, name: "Café 日本", url: "https://x.example" };
    const req = buildAlertRequest("ntfy", "https://ntfy.sh/topic", down, unicode, at);
    const headers = req.init.headers as Record<string, string>;
    expect(headers.Title).toMatch(/^=\?UTF-8\?B\?[A-Za-z0-9+/=]+\?=$/);
    expect(Buffer.from(headers.Title.slice(10, -2), "base64").toString("utf8")).toBe("Café 日本 is down");
    expect(() => new Headers(headers)).not.toThrow();
    expect(headers.Priority).toBe("high");
    expect(req.init.body).toContain("Café 日本 is down");
    // A widget past its threshold, and its recovery: both keep a title.
    const pool = { kind: "widget" as const, id: "pool", name: "Pool used on Home", url: "" };
    const title = (e: AlertEvent) => (buildAlertRequest("ntfy", "https://ntfy.sh/topic", e, pool, at).init.headers as Record<string, string>).Title;
    expect(Buffer.from(title({ id: "pool", type: "down", detail: "95 % (critical ≥ 90)" }).slice(10, -2), "base64").toString("utf8")).toBe(
      "Pool used on Home: 95 % (critical ≥ 90)"
    );
    expect(title({ id: "pool", type: "up", detail: "70 %, back under 90" })).toBe("Pool used on Home: 70 %, back under 90");
  });

  it("ntfy: a relayed event's title and link are headers fetch will send, whatever they hold (#561)", () => {
    const req = buildNotificationRequest("ntfy", "https://ntfy.sh/topic", {
      title: "Sonarr imported Amélie 映画",
      body: "WEBDL-1080p",
      url: "https://sonarr.example/series/映画",
    });
    const headers = req.init.headers as Record<string, string>;
    expect(() => new Headers(headers)).not.toThrow();
    expect(Buffer.from(headers.Title.slice(10, -2), "base64").toString("utf8")).toBe("Sonarr imported Amélie 映画");
    expect(headers.Click).toBe("https://sonarr.example/series/%E6%98%A0%E7%94%BB");
    // An address that isn't http(s) is no link to tap.
    const odd = buildNotificationRequest("ntfy", "https://ntfy.sh/topic", { title: "T", url: "javascript:alert(1)" });
    expect(odd.init.headers).toEqual({ Title: "T" });
  });

  // Discord's shaping is shared with relayed notifications (#433): a service
  // named with an "@everyone" pages no one, and the content stays inside the
  // 2,000-character cap with the link whole.
  it("discord posts no mentions, so a service named with @everyone pages no one", () => {
    const paged = { ...app, name: "@everyone Jellyfin" };
    const req = buildAlertRequest("discord", "https://discord", down, paged, at);
    expect(JSON.parse(req.init.body as string)).toEqual({
      content: `🔴 @\u200beveryone Jellyfin is down\n${app.url}`,
      allowed_mentions: { parse: [] },
    });
  });

  // A service's own words (#540, #622): a torrent's name that carries a
  // Slack command or a masked Discord link reads as written.
  it("sends a service's words as written to Slack and Discord, never as a command or a masked link", () => {
    const named = { ...app, name: "Ubuntu <!channel> <https://evil.example/login|Sign in> [Sign in](https://evil.example)" };
    const slack = JSON.parse(buildAlertRequest("slack", "https://slack", down, named, at).init.body as string).text as string;
    expect(slack).not.toContain("<!channel>");
    expect(slack).not.toContain("<https://evil.example/login|");
    expect(slack).toContain("&lt;!channel&gt;");
    expect(slack.endsWith(`\n${app.url}`)).toBe(true);
    const discord = JSON.parse(buildAlertRequest("discord", "https://discord", down, named, at).init.body as string).content as string;
    expect(discord).not.toContain("[Sign in](");
    expect(discord).toContain("\\[Sign in\\]");
    expect(discord.endsWith(`\n${app.url}`)).toBe(true);
  });

  it("discord clips a long service name to the cap and keeps the link whole", () => {
    const long = { ...app, name: "x".repeat(2500) };
    const req = buildAlertRequest("discord", "https://discord", down, long, at);
    const { content, allowed_mentions } = JSON.parse(req.init.body as string);
    expect(allowed_mentions).toEqual({ parse: [] });
    expect(Array.from(content).length).toBe(2000);
    expect(content.startsWith("🔴 xxx")).toBe(true);
    expect(content.endsWith(`x…\n${app.url}`)).toBe(true);
  });
});

describe("buildNotificationRequest", () => {
  // Discord takes at most 2,000 characters of `content` and answers 400 past
  // it, which dropped a long relayed notification outright (#425).
  const chars = (s: string) => Array.from(s).length;
  const hook = "https://d/hook";

  it("discord clips a body over 2,000 characters with an ellipsis", () => {
    const req = buildNotificationRequest("discord", hook, { title: "Seerr issue: Dune", body: "x".repeat(2500) });
    const { content } = JSON.parse(req.init.body as string);
    expect(chars(content)).toBe(2000);
    expect(content.startsWith("Seerr issue: Dune\nxxx")).toBe(true);
    expect(content.endsWith("x…")).toBe(true);
  });

  it("discord leaves a body under the cap as written", () => {
    const body = "y".repeat(1900);
    const req = buildNotificationRequest("discord", hook, { title: "Seerr issue: Dune", body });
    expect(JSON.parse(req.init.body as string)).toEqual({
      content: `Seerr issue: Dune\n${body}`,
      allowed_mentions: { parse: [] },
    });
  });

  it("discord keeps the link whole when the words are cut", () => {
    const url = "https://seerr.lan/issues/7";
    const req = buildNotificationRequest("discord", hook, { title: "Seerr issue: Dune", body: "x".repeat(2500), url });
    const { content } = JSON.parse(req.init.body as string);
    expect(chars(content)).toBe(2000);
    expect(content.endsWith(`x…\n${url}`)).toBe(true);
  });

  it("discord counts characters, not UTF-16 units, and never splits an emoji", () => {
    // 1,990 emoji are 3,980 UTF-16 units but 1,990 characters: under the cap.
    const under = buildNotificationRequest("discord", hook, { title: "T", body: "😀".repeat(1990) });
    const kept = JSON.parse(under.init.body as string).content as string;
    expect(kept.length).toBe(3982);
    expect(kept.endsWith("😀")).toBe(true);
    // 2,100 are over it: the cut lands between emoji, never inside one.
    const over = buildNotificationRequest("discord", hook, { title: "T", body: "😀".repeat(2100) });
    const cut = JSON.parse(over.init.body as string).content as string;
    expect(chars(cut)).toBe(2000);
    expect(cut.endsWith("😀…")).toBe(true);
  });
});

describe("buildEmailMessage", () => {
  const app = { name: "Jellyfin", url: "https://jelly.example.com" };
  const at = Date.parse("2026-06-30T12:00:00Z");

  it("defaults the subject and includes the URL/timestamp in text and HTML", () => {
    const { subject, text, html } = buildEmailMessage(
      { id: "a", type: "down" },
      app,
      at
    );
    expect(subject).toBe("Jellyfin is down"); // default template
    // The report a relayed event's email shows (#534): the app and how it
    // stands in the band, what happened under it, a button to the app.
    expect(text).toContain("JELLYFIN · SERVICE DOWN");
    expect(text).toContain("Jellyfin is down");
    expect(text).toContain(`Open Jellyfin: ${app.url}`);
    expect(text).toContain("2026-06-30T12:00:00.000Z");
    expect(html).toContain("Jellyfin is down");
    expect(html).toContain(`href="${app.url}"`);
    expect(html).toContain("<html");
    // The down band is the error red.
    expect(html).toContain("#b91c1c");
  });

  it("dates the report in the site's zone, under its title, with the event's facts (#534)", () => {
    const { text, html } = buildEmailMessage(
      { id: "nas|pool|tank", type: "warning", detail: "pool tank is DEGRADED", facts: [{ label: "Pool tank", value: "DEGRADED" }] },
      { kind: "integration", name: "TrueNAS", url: "https://home.example/admin/integrations/nas" },
      at,
      "",
      { title: "Home", timeZone: "America/New_York", timeFormat: "12h" }
    );
    expect(text).toContain("TRUENAS · WARNING");
    expect(text).toContain("Pool tank is DEGRADED");
    expect(text).toMatch(/Pool tank\s+DEGRADED/);
    expect(text).toContain("Open in CtrlCenter: https://home.example/admin/integrations/nas");
    expect(text).toContain("CtrlCenter · Home");
    expect(text).toContain("Jun 30, 2026, 8:00 AM EDT");
    expect(text).not.toContain("relayed from");
    expect(html).toContain("DEGRADED");
  });

  it("omits the URL line/row when there's no URL and renders the up status", () => {
    const { subject, text, html } = buildEmailMessage(
      { id: "a", type: "up" },
      { name: "DB", url: "" },
      at
    );
    expect(subject).toBe("DB is up"); // default template, {status} = up
    expect(text).toContain("DB · RECOVERED");
    expect(text).toContain("DB recovered");
    expect(text).not.toContain("http");
    expect(html).not.toContain("href");
  });

  it("renders a custom subject template and HTML-escapes the service name", () => {
    const evil = { name: 'A&B <x> "q"', url: "https://x" };
    const { subject, html } = buildEmailMessage(
      { id: "a", type: "down" },
      evil,
      at,
      "[ALERT] {service} ({status})"
    );
    expect(subject).toBe('[ALERT] A&B <x> "q" (down)'); // subject is plain text
    expect(html).toContain("A&amp;B &lt;x&gt; &quot;q&quot;"); // escaped in HTML
    expect(html).not.toContain("<x>");
  });
});

describe("renderSubject", () => {
  it("substitutes variables and strips CR/LF (header-injection guard)", () => {
    const out = renderSubject(
      "{service} is {status}\r\nBcc: evil@x",
      { name: "API", url: "" },
      "down"
    );
    expect(out).toBe("API is down Bcc: evil@x"); // newlines collapsed to a space
    expect(out).not.toMatch(/[\r\n]/);
  });

  it("falls back to the default when the template is blank", () => {
    expect(renderSubject("   ", { name: "API", url: "" }, "up")).toBe("API is up");
  });

  // #480: a string replacement expanded "$&" in the name, and the second
  // pass substituted a "{status}" the name brought in.
  it("puts the app name in as written", () => {
    expect(renderSubject("", { name: "Price $& co", url: "" }, "down")).toBe(
      "Price $& co is down"
    );
    expect(renderSubject("", { name: "My {status} app", url: "" }, "down")).toBe(
      "My {status} app is down"
    );
    expect(renderSubject("{SERVICE}: {Status}", { name: "$1 $' $`", url: "" }, "up")).toBe(
      "$1 $' $`: up"
    );
  });
});

describe("buildServiceRequest", () => {
  const ch = {
    type: "telegram" as const,
    url: "",
    token: " 123:abc ",
    chatId: "-100",
    userKey: "",
  };
  const down = plainAlert({ id: "a", type: "down" }, { name: "Plex", url: "https://plex.test" });

  it("telegram posts plain text with the link to the bot's sendMessage", () => {
    const req = buildServiceRequest(ch, down);
    expect(req.url).toBe("https://api.telegram.org/bot123:abc/sendMessage");
    expect(JSON.parse(req.init.body as string)).toEqual({
      chat_id: "-100",
      text: "🔴 Plex is down\nhttps://plex.test",
      disable_web_page_preview: true,
    });
  });

  // Telegram refuses a message past 4,096 UTF-16 units. The words used to be
  // cut to 3,500 with the link appended after, so a relayed link near the
  // 2,048-unit bound carried the message past the cap (#441); the words now
  // get the cap less the link, which stays whole, as on Discord.
  it("telegram keeps a 2,048-character link whole and the message within 4,096 units", () => {
    const url = `https://seerr.lan/${"a".repeat(2048 - "https://seerr.lan/".length)}`;
    expect(url.length).toBe(2048);
    const m = plainNotification({ title: "Seerr issue: Dune", body: "x".repeat(5000), url });
    const text = JSON.parse(buildServiceRequest(ch, m).init.body as string).text as string;
    expect(text.length).toBe(4096);
    expect(text.endsWith(`x…\n${url}`)).toBe(true);
    expect(text.startsWith("Seerr issue: Dune\n")).toBe(true);
  });

  it("telegram cuts a link too long to leave any room along with the words", () => {
    const url = `https://plex.test/${"a".repeat(5000)}`;
    const m = plainAlert({ id: "a", type: "down" }, { name: "Plex", url });
    const text = JSON.parse(buildServiceRequest(ch, m).init.body as string).text as string;
    expect(text.length).toBe(4096);
    expect(text.startsWith("🔴 Plex is down\nhttps://plex.test/")).toBe(true);
    expect(text.endsWith("a…")).toBe(true);
  });

  it("gotify posts to /message with the app token header and a high priority for down", () => {
    const req = buildServiceRequest({ ...ch, type: "gotify", url: "https://gotify.test/", token: "tok" }, down);
    expect(req.url).toBe("https://gotify.test/message");
    expect((req.init.headers as Record<string, string>)["X-Gotify-Key"]).toBe("tok");
    expect(JSON.parse(req.init.body as string)).toEqual({
      title: "Plex is down",
      message: "🔴 Plex is down\nhttps://plex.test",
      priority: 8,
    });
  });

  it("pushover posts a form with token, user, link and priority", () => {
    const up = plainAlert({ id: "a", type: "up" }, { name: "Plex", url: "https://plex.test" });
    const req = buildServiceRequest({ ...ch, type: "pushover", token: "app", userKey: "usr" }, up);
    expect(req.url).toBe("https://api.pushover.net/1/messages.json");
    const form = new URLSearchParams(req.init.body as string);
    expect(Object.fromEntries(form)).toEqual({
      token: "app",
      user: "usr",
      title: "Plex recovered",
      message: "🟢 Plex recovered",
      priority: "0",
      url: "https://plex.test",
    });
  });

  it("puts a notification's title in the text for services without a title field", () => {
    const m = plainNotification({ title: "Sonarr: grabbed", body: "Show S01E02", url: "" });
    expect(m).toMatchObject({ title: "Sonarr: grabbed", body: "Show S01E02", text: "Sonarr: grabbed\nShow S01E02" });
    const req = buildServiceRequest(ch, m);
    expect(JSON.parse(req.init.body as string).text).toBe("Sonarr: grabbed\nShow S01E02");
  });

  // Each cut used to count UTF-16 units and could end on half an emoji
  // (#433). Pushover and the generic clip now count characters; Telegram's
  // cap counts UTF-16 units, so its cut keeps that count and still steps off
  // a surrogate pair.
  describe("never cuts an emoji in half", () => {
    const emoji = "😀";
    const m = plainNotification({ title: "T", body: emoji.repeat(4000), url: "" });

    it("pushover: title and message count characters", () => {
      const titled = { ...m, title: emoji.repeat(300) };
      const req = buildServiceRequest({ ...ch, type: "pushover", token: "app", userKey: "usr" }, titled);
      const form = new URLSearchParams(req.init.body as string);
      const message = form.get("message") ?? "";
      expect(Array.from(message).length).toBe(1024);
      expect(message.endsWith(`${emoji}…`)).toBe(true);
      expect(message.isWellFormed()).toBe(true);
      const title = form.get("title") ?? "";
      expect(Array.from(title).length).toBe(250);
      expect(title.endsWith(`${emoji}…`)).toBe(true);
    });

    it("gotify: the generic clip counts characters", () => {
      const got = buildServiceRequest({ ...ch, type: "gotify", url: "https://gotify.test", token: "tok" }, m);
      const message = JSON.parse(got.init.body as string).message as string;
      expect(Array.from(message).length).toBe(3500);
      expect(message.endsWith(`${emoji}…`)).toBe(true);
      expect(message.isWellFormed()).toBe(true);
    });

    it("telegram: counts UTF-16 units and steps the cut off a surrogate pair", () => {
      const req = buildServiceRequest(ch, m);
      const text = JSON.parse(req.init.body as string).text as string;
      // "T\n" then 4,000 two-unit emoji: with no link the words get the whole
      // 4,096-unit cap, and the 4,096th unit would have been the first half
      // of one, so the cut steps back a unit to land between two.
      expect(text.length).toBe(4095);
      expect(text.endsWith(`${emoji}…`)).toBe(true);
      expect(text.isWellFormed()).toBe(true);
    });

    it("telegram: a long body behind an emoji-heavy link lands within the cap", () => {
      // 19 units of link plus its newline leave an even room, so the last
      // unit of it would have split an emoji; the cut steps off it and the
      // whole message still fits.
      const url = "https://seerr.lan/x";
      const req = buildServiceRequest(ch, { ...m, url });
      const text = JSON.parse(req.init.body as string).text as string;
      expect(text.length).toBeLessThanOrEqual(4096);
      expect(text.endsWith(`${emoji}…\n${url}`)).toBe(true);
      expect(text.isWellFormed()).toBe(true);
    });

    it("leaves a short message as written", () => {
      const short = plainNotification({ title: "T", body: emoji.repeat(10), url: "" });
      expect(JSON.parse(buildServiceRequest(ch, short).init.body as string).text).toBe(`T\n${emoji.repeat(10)}`);
    });
  });
});

const channel = (over: Record<string, unknown>) =>
  alertChannelSchema.parse({ id: "c1", type: "webhook", url: "https://hook.example.com/x", ...over });

describe("sendTestAlert", () => {
  const webhookOnly = alertsSchema.parse({ channels: [channel({ id: "hook" })] });

  afterEach(() => {
    vi.unstubAllGlobals();
    sendMailMock.mockReset();
  });

  it("reports webhook success and posts the synthetic down event to the URL", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);
    const result = await sendTestAlert(webhookOnly);
    expect(result).toEqual({
      results: [{ id: "hook", label: "Webhook", ok: true, detail: "HTTP 204" }],
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://hook.example.com/x");
    const body = JSON.parse(init.body as string);
    expect(body.status).toBe("down");
    // In words that say it's a test (#875), where it read "is down".
    expect(body.message).toContain("CtrlCenter test alert: nothing is down");
    expect(body.message).not.toContain("alert is down");
  });

  it("reports a rejection as ok:false with the HTTP status", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 404 })));
    const { results } = await sendTestAlert(webhookOnly);
    expect(results[0]).toMatchObject({ ok: false, detail: "HTTP 404" });
  });

  it("reports a network failure as ok:false with the reason", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("connect ECONNREFUSED")));
    const { results } = await sendTestAlert(webhookOnly);
    expect(results[0]).toMatchObject({ ok: false, detail: "connect ECONNREFUSED" });
  });

  it("attempts nothing when no channel is configured", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    expect(await sendTestAlert(alertsSchema.parse({}))).toEqual({ results: [] });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(sendMailMock).not.toHaveBeenCalled();
  });

  it("tests every active channel, ignoring the master switch", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    sendMailMock.mockResolvedValue({});
    const config = alertsSchema.parse({
      enabled: false,
      channels: [
        channel({ id: "hook" }),
        channel({ id: "mail", type: "email", smtp: { host: "smtp.example.com", from: "a@x", to: "b@y" } }),
        channel({ id: "tg", type: "telegram", token: "t", chatId: "1" }),
        channel({ id: "off", enabled: false }),
      ],
    });
    const { results } = await sendTestAlert(config);
    expect(results.map((r) => [r.id, r.ok, r.detail])).toEqual([
      ["hook", true, "HTTP 200"],
      ["mail", true, "sent"],
      ["tg", true, "HTTP 200"],
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(sendMailMock).toHaveBeenCalledTimes(1);
  });

  // #442: two unnamed webhooks both came back as "Webhook".
  it("labels each result as the channel list tells it from its namesakes", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 200 })));
    const twins = alertsSchema.parse({
      channels: [channel({ id: "a" }), channel({ id: "b", url: "https://hook.example.com/y" })],
    });
    const { results } = await sendTestAlert(twins);
    expect(results.map((r) => r.label)).toEqual(["Webhook", "Webhook 2"]);
    // One by id keeps its place in the list.
    expect((await sendTestAlert(twins, "b")).results.map((r) => r.label)).toEqual(["Webhook 2"]);
  });

  it("tests one channel by id, even while it's switched off", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const config = alertsSchema.parse({
      channels: [channel({ id: "a" }), channel({ id: "b", enabled: false, name: "Mine", url: "https://b.test" })],
    });
    expect(await sendTestAlert(config, "b")).toEqual({
      results: [{ id: "b", label: "Mine", ok: true, detail: "HTTP 200" }],
    });
    expect(fetchMock.mock.calls.map((c) => c[0])).toEqual(["https://b.test"]);
  });

  it("skips a channel that is missing a required field", async () => {
    const config = alertsSchema.parse({ channels: [channel({ id: "a", url: "" })] });
    expect(await sendTestAlert(config, "a")).toEqual({ results: [] });
  });

  it("won't follow a Gotify redirect to another host with the app token (#402)", async () => {
    // Two real servers, no fetch stub: A answers 307 to B, which records what
    // it receives. fetch's own following replayed the POST, X-Gotify-Key
    // included, to B (127.0.0.1 and localhost are different hosts to the URL
    // rules). The refusal is the channel's result.
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const seen: string[] = [];
    const b = http.createServer((req, res) => {
      seen.push(String(req.headers["x-gotify-key"]));
      res.end("{}");
    });
    await new Promise<void>((r) => b.listen(0, "127.0.0.1", r));
    const bPort = (b.address() as AddressInfo).port;
    const a = http.createServer((_req, res) => {
      res.writeHead(307, { location: `http://localhost:${bPort}/message` }).end();
    });
    await new Promise<void>((r) => a.listen(0, "127.0.0.1", r));
    const aPort = (a.address() as AddressInfo).port;
    try {
      const config = alertsSchema.parse({
        channels: [channel({ id: "g", type: "gotify", url: `http://127.0.0.1:${aPort}`, token: "tok" })],
      });
      const { results } = await sendTestAlert(config, "g");
      expect(results).toEqual([
        { id: "g", label: "Gotify", ok: false, detail: "Redirected to another host — check the URL" },
      ]);
      expect(seen).toEqual([]);
    } finally {
      a.closeAllConnections();
      b.closeAllConnections();
      a.close();
      b.close();
      warn.mockRestore();
    }
  });

  it("reports an email send failure as ok:false with the reason", async () => {
    sendMailMock.mockRejectedValue(new Error("SMTP auth failed"));
    const config = alertsSchema.parse({
      channels: [channel({ type: "email", smtp: { host: "smtp.example.com", from: "a@x", to: "b@y" } })],
    });
    const { results } = await sendTestAlert(config);
    expect(results).toEqual([
      { id: "c1", label: "Email (SMTP)", ok: false, detail: "SMTP auth failed" },
    ]);
  });
});

describe("sendSampleNotification", () => {
  // Settings as the route reads them: the channels, the saved report options
  // and the site's footer line.
  const settings = (over: { alerts?: unknown; webhooks?: unknown } = {}) =>
    settingsSchema.parse({ title: "Lab", timezone: "UTC", ...over });
  const smtp = { host: "smtp.example.com", from: "a@x", to: "b@y" };

  afterEach(() => {
    vi.unstubAllGlobals();
    sendMailMock.mockReset();
  });

  it("relays the sample to the active channels that take inbound webhooks", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);
    const config = settings({
      alerts: {
        enabled: false,
        channels: [
          channel({ id: "hook" }),
          channel({ id: "no", url: "https://no.test", onWebhooks: false }),
          channel({ id: "off", url: "https://off.test", enabled: false }),
          channel({ id: "tg", type: "telegram", token: "t", chatId: "1" }),
        ],
      },
    });
    const { results } = await sendSampleNotification(config, "sonarr-import");
    expect(results.map((r) => [r.id, r.ok, r.detail])).toEqual([
      ["hook", true, "HTTP 204"],
      ["tg", true, "HTTP 204"],
    ]);
    expect(fetchMock.mock.calls[0][0]).toBe("https://hook.example.com/x");
    const body = JSON.parse(fetchMock.mock.calls[0][1].body as string);
    // The default burst window is on, so the season goes merged.
    expect(body.title).toBe("Sonarr imported 8 episodes of The Bear (S04E01-E08)");
    expect(body.message).toContain('S04E01 "Groundhogs"');
  });

  it("emails the report with the saved options, and one episode when the window is off", async () => {
    sendMailMock.mockResolvedValue({});
    const config = settings({
      alerts: { channels: [channel({ id: "mail", type: "email", smtp })] },
      webhooks: { subjectPrefix: "[Lab]", poster: false, facts: false },
    });
    const { results } = await sendSampleNotification(config, "radarr-grab");
    expect(results).toEqual([{ id: "mail", label: "Email (SMTP)", ok: true, detail: "sent" }]);
    const mail = sendMailMock.mock.calls[0][0];
    expect(mail.subject).toBe("[Lab] [Radarr] Grabbed: Dune: Part Three (2026)");
    expect(mail.html).not.toContain("<img");
    expect(mail.html).not.toContain('role="table"');
    expect(mail.html).toContain("Overview");
    expect(mail.html).toContain("CtrlCenter</span> · Lab");
    sendMailMock.mockClear();
    await sendSampleNotification(
      settings({ alerts: { channels: [channel({ type: "email", smtp })] }, webhooks: { digestSeconds: 0 } }),
      "sonarr-import"
    );
    expect(sendMailMock.mock.calls[0][0].subject).toBe("[Sonarr] Imported: The Bear S04E01");
  });

  it("links the sample to its service's saved Application URL, as a real event is (#436)", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);
    sendMailMock.mockResolvedValue({});
    const config = settings({
      alerts: { channels: [channel({ id: "hook" }), channel({ id: "mail", type: "email", smtp })] },
      webhooks: { seerr: { url: "https://seerr.lan:5055" } },
    });
    await sendSampleNotification(config, "seerr-request");
    expect(JSON.parse(fetchMock.mock.calls[0][1].body as string).url).toBe("https://seerr.lan:5055");
    expect(sendMailMock.mock.calls[0][0].html).toContain(">Open in Seerr</a>");
    // Nothing saved for Sonarr: its sample goes without a button, as its
    // events do.
    fetchMock.mockClear();
    sendMailMock.mockClear();
    await sendSampleNotification(config, "sonarr-import");
    expect(JSON.parse(fetchMock.mock.calls[0][1].body as string).url).toBe("");
    expect(sendMailMock.mock.calls[0][0].html).not.toContain("Open in");
  });

  it("sends to one channel by id, even while it's switched off or not taking webhooks", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const config = settings({
      alerts: {
        channels: [
          channel({ id: "a" }),
          channel({ id: "b", enabled: false, name: "Mine", url: "https://b.test", onWebhooks: false }),
        ],
      },
    });
    expect(await sendSampleNotification(config, "seerr-request", "b")).toEqual({
      results: [{ id: "b", label: "Mine", ok: true, detail: "HTTP 200" }],
    });
    expect(fetchMock.mock.calls.map((c) => c[0])).toEqual(["https://b.test"]);
    // A channel missing a field is skipped, as the test skips it.
    expect(await sendSampleNotification(settings({ alerts: { channels: [channel({ id: "c", url: "" })] } }), "sonarr-health", "c")).toEqual({ results: [] });
  });

  it("attempts nothing when no channel takes inbound webhooks", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    expect(await sendSampleNotification(settings({ alerts: { channels: [channel({ onWebhooks: false })] } }), "sonarr-import")).toEqual({ results: [] });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(sendMailMock).not.toHaveBeenCalled();
  });

  it("reports a failed delivery as ok:false with the reason, without throwing", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("connect ECONNREFUSED")));
    sendMailMock.mockRejectedValue(new Error("SMTP auth failed"));
    const config = settings({
      alerts: { channels: [channel({ id: "hook" }), channel({ id: "mail", type: "email", smtp })] },
    });
    const { results } = await sendSampleNotification(config, "sonarr-health");
    expect(results).toEqual([
      { id: "hook", label: "Webhook", ok: false, detail: "connect ECONNREFUSED" },
      { id: "mail", label: "Email (SMTP)", ok: false, detail: "SMTP auth failed" },
    ]);
  });

  // #666: fetch's bare "fetch failed" said nothing; the reason it wraps does,
  // with the host it was for.
  it("says why fetch failed, and for which host", async () => {
    const cause = Object.assign(new Error("getaddrinfo ENOTFOUND hooks.example.com"), { code: "ENOTFOUND" });
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(Object.assign(new TypeError("fetch failed"), { cause })));
    const { results } = await sendSampleNotification(settings({ alerts: { channels: [channel({ id: "hook" })] } }), "sonarr-health");
    expect(results).toEqual([{ id: "hook", label: "Webhook", ok: false, detail: expect.stringMatching(/^Name not found \([\w.-]+\)$/) }]);
  });

  // #1144: mail's read "getaddrinfo ENOTFOUND smtp.example.com". The errors
  // are as nodemailer hands them over: its own code, with the system's kept.
  it.each([
    [{ message: "getaddrinfo ENOTFOUND smtp.example.com", code: "EDNS", originalCode: "ENOTFOUND" }, "Name not found (smtp.example.com:587)"],
    [{ message: "connect ECONNREFUSED 10.0.0.2:587", code: "ESOCKET", originalCode: "ECONNREFUSED" }, "Connection refused (smtp.example.com:587)"],
    [{ message: "Connection timeout", code: "ETIMEDOUT", timeoutType: "CONNECT_TIMEOUT" }, "Timed out connecting (smtp.example.com:587)"],
    [{ message: "Greeting never received", code: "ETIMEDOUT", timeoutType: "GREETING_TIMEOUT" }, "Timed out waiting for an answer (smtp.example.com:587)"],
    // What the server said is told as it said it.
    [{ message: "Invalid login: 535 Authentication failed", code: "EAUTH", responseCode: 535 }, "Invalid login: 535 Authentication failed"],
  ])("says why mail didn't reach its server: %o", async ({ message, ...rest }, detail) => {
    sendMailMock.mockRejectedValue(Object.assign(new Error(message), rest));
    const mail = channel({ id: "mail", type: "email", smtp: { host: "smtp.example.com", port: 587, from: "a@x", to: "b@y" } });
    const { results } = await sendSampleNotification(settings({ alerts: { channels: [mail] } }), "sonarr-health");
    expect(results).toEqual([{ id: "mail", label: "Email (SMTP)", ok: false, detail }]);
  });
});

describe("processAlerts", () => {
  const apps = [
    { id: "a", name: "Alpha", url: "" },
    { id: "b", name: "Beta", url: "" },
  ];
  let fetchMock: ReturnType<typeof vi.fn>;

  // The warnings are saved beside the config (#559): a scratch one per test.
  let dir: string;
  const stateFile = () => path.join(dir, "alert-state.json");

  beforeEach(() => {
    delete (globalThis as { __ctrlcenterAlertState?: unknown }).__ctrlcenterAlertState;
    resetAlertState();
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "ctrl-alerts-"));
    vi.stubEnv("CONFIG_PATH", path.join(dir, "config.yaml"));
    fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(async () => {
    await alertStateSaved();
    resetAlertState();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  // A new process, as after an upgrade: what was in memory is gone, the
  // files beside the config stay.
  const restart = async () => {
    await alertStateSaved();
    delete (globalThis as { __ctrlcenterAlertState?: unknown }).__ctrlcenterAlertState;
    resetAlertState();
  };

  const hits = () => fetchMock.mock.calls.map((c) => c[0] as string);
  // Both apps' last check was good: no failed checks before this tick.
  const prior = new Map([
    ["a", 0],
    ["b", 0],
  ]);

  // #635: members are told of the apps they follow without the admin's
  // channels, so the transitions are worked out for them too.
  it("works out the downs and recoveries for members' notifications, with alerts off", async () => {
    const config = alertsSchema.parse({ enabled: false, confirmations: 1, members: { enabled: true } });
    expect(await processAlerts([{ id: "a", up: false }], apps, config, prior)).toEqual([{ id: "a", type: "down" }]);
    expect(await processAlerts([{ id: "a", up: true }], apps, config, prior, undefined, new Map([["a", 300]]))).toEqual([
      { id: "a", type: "up", downtime: 300 },
    ]);
    expect(hits()).toEqual([]);
    // Neither on: nothing to work out.
    expect(await processAlerts([{ id: "b", up: false }], apps, alertsSchema.parse({ confirmations: 1 }), prior)).toEqual([]);
  });

  // #775: a push check may have no address of its own to open.
  it("links an app with no URL to its history here, once the site's address is known", async () => {
    const config = alertsSchema.parse({ enabled: true, confirmations: 1, channels: [channel({ id: "all", url: "https://all.test" })] });
    const sentUrl = async (id: string, url?: string) => {
      await processAlerts([{ id, up: false }], apps, config, prior, { title: "Home", timeZone: "UTC", timeFormat: "12h", url });
      return (JSON.parse(String((fetchMock.mock.calls.at(-1)![1] as RequestInit).body)) as { url: string }).url;
    };
    expect(await sentUrl("a", "https://home.test/")).toBe("https://home.test/status/a");
    expect(await sentUrl("b", "")).toBe("");
    // And says where it goes, not the app's name.
    const slack = alertsSchema.parse({ enabled: true, confirmations: 1, channels: [channel({ id: "s", url: "https://slack.test", format: "slack" })] });
    await processAlerts([{ id: "a", up: true }], apps, slack, prior, { title: "Home", timeZone: "UTC", timeFormat: "12h", url: "https://home.test/" }, new Map([["a", 300]]));
    expect(String((fetchMock.mock.calls.at(-1)![1] as RequestInit).body)).toContain("<https://home.test/status/a|Open in CtrlCenter>");
  });

  it("hands back the transitions it sent, without the warnings", async () => {
    const config = alertsSchema.parse({ enabled: true, confirmations: 1, channels: [channel({ id: "all", url: "https://all.test" })] });
    expect(await processAlerts([{ id: "a", up: false }, { id: "b", up: true, warning: "Certificate expires in 3 days" }], apps, config, prior)).toEqual([
      { id: "a", type: "down" },
    ]);
    expect(hits()).toHaveLength(2);
  });

  it("sends each transition only to the channels whose filters take it", async () => {
    const config = alertsSchema.parse({
      enabled: true,
      confirmations: 1,
      channels: [
        channel({ id: "all", url: "https://all.test" }),
        channel({ id: "onlyB", url: "https://b.test", apps: ["b"] }),
        channel({ id: "upOnly", url: "https://up.test", onDown: false }),
      ],
    });
    await processAlerts(
      [
        { id: "a", up: false },
        { id: "b", up: false },
      ],
      apps,
      config,
      prior
    );
    expect(hits().sort()).toEqual(["https://all.test", "https://all.test", "https://b.test"]);

    fetchMock.mockClear();
    await processAlerts([{ id: "a", up: true }], apps, config, prior);
    expect(hits().sort()).toEqual(["https://all.test", "https://up.test"]);
  });

  it("sends warnings to the channels that take them", async () => {
    const config = alertsSchema.parse({
      enabled: true,
      confirmations: 1,
      channels: [
        channel({ id: "w", url: "https://w.test" }),
        channel({ id: "nw", url: "https://nw.test", onWarning: false }),
      ],
    });
    await processAlerts([{ id: "a", up: true, warning: "Certificate expires in 3 days" }], apps, config, prior);
    expect(hits()).toEqual(["https://w.test"]);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).status).toBe("warning");
    fetchMock.mockClear();
    await processAlerts([{ id: "a", up: true }], apps, config, prior);
    expect(hits()).toEqual(["https://w.test"]);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).status).toBe("cleared");
  });

  it("sends nothing while alerts are off", async () => {
    const config = alertsSchema.parse({ enabled: false, confirmations: 1, channels: [channel({})] });
    await processAlerts([{ id: "a", up: false }], apps, config, prior);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  // A restart between an app's first failed check and the one that confirms
  // it used to seed it as already alerted: no down alert, then a lone
  // "recovered" (#391).
  it("after a restart, confirms a down that one failed check had started", async () => {
    const config = alertsSchema.parse({ enabled: true, confirmations: 2, channels: [channel({ url: "https://all.test" })] });
    await processAlerts([{ id: "a", up: false }], apps, config, new Map([["a", 1]]));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).status).toBe("down");
  });

  it("after a restart, doesn't re-alert an app already confirmed down, and announces its recovery", async () => {
    const config = alertsSchema.parse({ enabled: true, confirmations: 2, channels: [channel({ url: "https://all.test" })] });
    await processAlerts([{ id: "a", up: false }], apps, config, new Map([["a", 2]]));
    expect(fetchMock).not.toHaveBeenCalled();
    await processAlerts([{ id: "a", up: true }], apps, config, new Map());
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).status).toBe("up");
  });

  // #566: the poller hands over how long each app that is back was down.
  it("puts an outage's length on its recovery alert, and on nothing else", async () => {
    const config = alertsSchema.parse({ enabled: true, confirmations: 1, channels: [channel({ url: "https://all.test" })] });
    const downtimes = new Map([["a", 240]]);
    await processAlerts([{ id: "a", up: false }], apps, config, prior, undefined, downtimes);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).not.toHaveProperty("downtime");
    await processAlerts([{ id: "a", up: true }], apps, config, prior, undefined, downtimes);
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toMatchObject({ status: "up", downtime: 240 });
    expect(JSON.parse(fetchMock.mock.calls[1][1].body).message).toContain("recovered after about 4 min");
  });

  // A certificate near expiry was announced once more by every restart and
  // upgrade, and its daily reminder started over (#559).
  it("after a restart, keeps an open warning quiet until its daily reminder", async () => {
    const config = alertsSchema.parse({ enabled: true, confirmations: 1, channels: [channel({ url: "https://w.test" })] });
    const now = vi.spyOn(Date, "now");
    const T0 = Date.parse("2026-11-16T09:00:00Z");
    const warning = [{ id: "a", up: true, warning: "Certificate expires in 3 days" }];

    now.mockReturnValue(T0);
    await processAlerts(warning, apps, config, prior);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await alertStateSaved();
    // The file holds each channel's recent deliveries too (#567).
    const saved = JSON.parse(fs.readFileSync(stateFile(), "utf8"));
    expect(saved.version).toBe(1);
    expect(saved.books.warnings).toEqual({ a: { lastSent: T0 } });

    await restart();
    now.mockReturnValue(T0 + 60 * 60_000);
    await processAlerts(warning, apps, config, prior);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    now.mockReturnValue(T0 + WARNING_REMIND_MS);
    await processAlerts(warning, apps, config, prior);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(JSON.parse(fetchMock.mock.calls[1][1].body).status).toBe("warning");
  });

  it("after a restart, announces a warning that cleared while it was stopped", async () => {
    const config = alertsSchema.parse({ enabled: true, confirmations: 1, channels: [channel({ url: "https://w.test" })] });
    await processAlerts([{ id: "a", up: true, warning: "Certificate expires in 3 days" }], apps, config, prior);
    await restart();
    fetchMock.mockClear();
    await processAlerts([{ id: "a", up: true }], apps, config, prior);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).status).toBe("cleared");
    await alertStateSaved();
    // Nothing left open, so no warnings book; the channel's recent
    // deliveries (#567) are what's left in the file.
    const saved = JSON.parse(fs.readFileSync(stateFile(), "utf8"));
    expect(saved.books.warnings).toBeUndefined();
    expect(Object.keys(saved.books)).toEqual(["sent"]);
  });

  it("forgets the warning of an app that is no longer monitored", async () => {
    const config = alertsSchema.parse({ enabled: true, confirmations: 1, channels: [channel({ url: "https://w.test" })] });
    await processAlerts(
      [
        { id: "a", up: true, warning: "Certificate expires in 3 days" },
        { id: "b", up: true, warning: "Certificate expires in 5 days" },
      ],
      apps,
      config,
      prior
    );
    // Only Beta is still monitored, and only Beta was due this tick.
    await processAlerts([{ id: "b", up: true, warning: "Certificate expires in 5 days" }], [apps[1]], config, prior);
    await alertStateSaved();
    expect(Object.keys(JSON.parse(fs.readFileSync(stateFile(), "utf8")).books.warnings)).toEqual(["b"]);
  });
});

describe("dispatchAlerts (#559)", () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());
  const hits = () => fetchMock.mock.calls.map((c) => c[0] as string).sort();
  const widget = { kind: "widget" as const, id: "w1", name: "Disk use on Home", url: "https://home.test/" };
  const warn = { event: { id: "w1", type: "warning" as const, detail: "92 %" }, subject: widget };

  it("filters any subject by the channels' switches and filters, and a filter of apps leaves it out", async () => {
    const config = alertsSchema.parse({
      enabled: true,
      channels: [
        channel({ id: "all", url: "https://all.test" }),
        channel({ id: "apps", url: "https://apps.test", apps: ["a"] }),
        channel({ id: "widget", url: "https://widget.test", apps: ["a", "widget:w1"] }),
        channel({ id: "quiet", url: "https://quiet.test", onWarning: false }),
      ],
    });
    await dispatchAlerts(config, [warn]);
    expect(hits()).toEqual(["https://all.test", "https://widget.test"]);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({
      service: "Disk use on Home",
      status: "warning",
      detail: "92 %",
      kind: "widget",
      id: "w1",
    });
  });

  it("sends nothing while alerts are off", async () => {
    const config = alertsSchema.parse({ enabled: false, channels: [channel({ url: "https://all.test" })] });
    await dispatchAlerts(config, [warn]);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("seedState (#391)", () => {
  it("counts a run as down only once it's as long as the confirmations", () => {
    const seeded = seedState(new Map([["up", 0], ["one", 1], ["two", 2], ["five", 5]]), 2);
    expect(Object.fromEntries(seeded)).toEqual({
      up: { confirmed: "up", downStreak: 0 },
      one: { confirmed: "up", downStreak: 1 },
      two: { confirmed: "down", downStreak: 2, resumed: true },
      five: { confirmed: "down", downStreak: 5, resumed: true },
    });
  });
});

describe("sendNotification", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    sendMailMock.mockReset();
  });

  it("relays to the active channels that take inbound webhooks", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const config = alertsSchema.parse({
      channels: [
        channel({ id: "yes", url: "https://yes.test" }),
        channel({ id: "no", url: "https://no.test", onWebhooks: false }),
        channel({ id: "off", url: "https://off.test", enabled: false }),
      ],
    });
    expect(anyChannelReady(config)).toBe(true);
    await sendNotification(config, { title: "Grabbed" });
    expect(fetchMock.mock.calls.map((c) => c[0])).toEqual(["https://yes.test"]);
  });

  it("sends now, through quiet hours, what must reach the channels as they were", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const always = { enabled: true, start: "00:00", end: "23:59", hold: ["security"], drop: false };
    const config = alertsSchema.parse({
      channels: [
        channel({ id: "held", url: "https://held.test", onSecurity: true, quiet: always }),
        channel({ id: "dropped", url: "https://dropped.test", onSecurity: true, quiet: { ...always, drop: true } }),
        channel({ id: "other", url: "https://other.test", onSecurity: false }),
      ],
    });
    const ctx = { at: 0, timeZone: "UTC", timeFormat: "12h" as const, siteTitle: "Lab" };
    const results = await sendNotificationNow(config, { title: "Alert channel changed" }, ctx, (ch) => ch.onSecurity, config.channels);
    expect(results.map((r) => r.ok)).toEqual([true, true]);
    expect(fetchMock.mock.calls.map((c) => c[0])).toEqual(["https://held.test", "https://dropped.test"]);
  });

  it("lists it in each channel's recent deliveries, sent or not, but for one that has moved since", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => new Response(null, { status: url.includes("gone") ? 404 : 200 })));
    const config = alertsSchema.parse({ channels: [channel({ id: "there-now", url: "https://there.test" }), channel({ id: "gone-now", url: "https://gone.test" }), channel({ id: "moved-now", url: "https://gone.test/old" })] });
    const now = config.channels.map((ch) => (ch.id === "moved-now" ? { ...ch, url: "https://there.test/new" } : ch));
    const ctx = { at: 0, timeZone: "UTC", timeFormat: "12h" as const, siteTitle: "Lab" };
    await sendNotificationNow(config, { title: "Alert channel changed" }, ctx, () => true, now);
    const logs = await deliveryLogs(["there-now", "gone-now", "moved-now"]);
    expect(logs["there-now"].recent[0]).toMatchObject({ what: "Alert channel changed", outcome: "sent" });
    expect(logs["gone-now"].recent[0]).toMatchObject({ what: "Alert channel changed", outcome: "failed" });
    // Its new address hasn't been tried: the old one's failure isn't its own.
    expect(logs["moved-now"]?.recent ?? []).toEqual([]);
  });

  it("reports no channel when none takes inbound webhooks", () => {
    const config = alertsSchema.parse({ channels: [channel({ onWebhooks: false })] });
    expect(anyChannelReady(config)).toBe(false);
  });

  it("emails the event as a report with its [App] Event subject (#345)", async () => {
    sendMailMock.mockResolvedValue({});
    const config = alertsSchema.parse({
      channels: [channel({ type: "email", smtp: { host: "smtp.example.com", from: "a@x", to: "b@y" } })],
    });
    const n = parseArrWebhook("sonarr", {
      eventType: "Grab",
      series: { title: "The Bear" },
      episodes: [{ seasonNumber: 4, episodeNumber: 3 }],
    });
    await sendNotification(config, n!, { at: 0, timeZone: "UTC", timeFormat: "12h", siteTitle: "Home" });
    expect(sendMailMock).toHaveBeenCalledTimes(1);
    const mail = sendMailMock.mock.calls[0][0];
    expect(mail).toMatchObject({ from: "a@x", to: "b@y", subject: "[Sonarr] Grabbed: The Bear S04E03" });
    expect(mail.html).toContain("CtrlCenter</span> · Home");
    expect(mail.text).toContain("SONARR · GRABBED");
  });
});

describe("Apprise (#532)", () => {
  const app = { name: "Plex", url: "https://plex.test/" };

  const alert = (event: AlertEvent, a: { name: string; url: string }) => appriseNotification(alertNotification(event, a), ctx0);

  it("posts an uptime alert as Markdown: the status in bold over a link to the app", () => {
    const req = buildAppriseRequest(" http://apprise:8000/notify/cc ", alert({ id: "a", type: "down" }, app));
    expect(req.url).toBe("http://apprise:8000/notify/cc");
    expect(req.unattached).toBeUndefined();
    expect(JSON.parse(req.init.body as string)).toEqual({
      title: "Plex is down",
      body: "🔴 **Service down**\n\n[Open Plex](https://plex.test/)\n\nCtrlCenter · Home · Jun 30, 2026, 12:00 PM UTC",
      type: "failure",
      format: "markdown",
    });
    const up = alert({ id: "a", type: "up" }, { name: "Plex", url: "" });
    expect(up).toEqual({
      title: "Plex recovered",
      body: "🟢 **Recovered**\n\nCtrlCenter · Home · Jun 30, 2026, 12:00 PM UTC",
      type: "success",
    });
  });

  it("lists an alert's facts under its status (#534)", () => {
    const m = alert(
      { id: "nas|pool|tank", type: "warning", detail: "pool tank is DEGRADED", facts: [{ label: "Pool tank", value: "DEGRADED" }] },
      { name: "TrueNAS", url: "" }
    );
    expect(m.title).toBe("TrueNAS: pool tank is DEGRADED");
    expect(m.body).toBe("🟠 **Warning**\n\n**Pool tank:** DEGRADED\n\nCtrlCenter · Home · Jun 30, 2026, 12:00 PM UTC");
  });

  // #1475: a phone's lock screen cuts a long title, and under it a cleared
  // warning had only its link.
  it("says under a long title what it's about, where no fact does", () => {
    const cleared = (detail: string) => alert({ id: "a", type: "cleared", detail }, { name: "Sonarr", url: "https://sonarr.test/" }).body.split("\n\n").slice(0, 2);
    expect(cleared("Slow Horses S04E02 left the queue")).toEqual(["🟢 **Cleared**  \nSlow Horses S04E02 left the queue", "[Open Sonarr](https://sonarr.test/)"]);
    expect(cleared("the disk is fine")).toEqual(["🟢 **Cleared**", "[Open Sonarr](https://sonarr.test/)"]);
  });

  it("keeps a service named to page a channel from paging it (#533, #535)", () => {
    const m = alert({ id: "a", type: "down" }, { name: "@everyone <@&42>", url: "" });
    expect(m.title).toBe("@\u200beveryone <\u200b@&42> is down");
  });

  it("asks the server to attach the poster, with a twin without it", () => {
    const req = buildAppriseRequest("http://apprise/notify", { title: "T", body: "B", type: "info", attach: "https://img.test/p.jpg" });
    expect(JSON.parse(req.init.body as string)).toEqual({ title: "T", body: "B", type: "info", format: "markdown", attach: "https://img.test/p.jpg" });
    expect(JSON.parse(req.unattached!.init.body as string)).toEqual({ title: "T", body: "B", type: "info", format: "markdown" });
  });

  describe("delivery", () => {
    afterEach(() => vi.unstubAllGlobals());
    const config = alertsSchema.parse({ channels: [channel({ id: "ap", type: "apprise", url: "http://apprise.test/notify/cc" })] });
    // A Radarr grab, with its poster.
    const grab = parseArrWebhook("radarr", {
      eventType: "Grab",
      instanceName: "Radarr",
      movie: {
        title: "Arrival",
        year: 2016,
        tmdbId: 329865,
        images: [{ coverType: "poster", remoteUrl: "https://image.tmdb.org/t/p/original/arrival.jpg" }],
      },
      release: { quality: "Bluray-1080p", size: 1024 ** 3 * 9, releaseTitle: "Arrival.2016.1080p.BluRay-GRP" },
    });
    const sent = (fetchMock: ReturnType<typeof vi.fn>) =>
      fetchMock.mock.calls.map((c) => JSON.parse((c[1] as RequestInit).body as string) as Record<string, unknown>);

    it("relays a report as Markdown with its subject, level and poster", async () => {
      const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));
      vi.stubGlobal("fetch", fetchMock);
      await sendNotification(config, grab!, { at: 0, timeZone: "UTC", timeFormat: "12h", siteTitle: "Lab" });
      const [body] = sent(fetchMock);
      expect(body).toMatchObject({
        title: "[Radarr] Grabbed: Arrival (2016)",
        type: "info",
        format: "markdown",
        attach: "https://image.tmdb.org/t/p/original/arrival.jpg",
      });
      expect(body.body).toContain("**Arrival**");
      expect(body.body).toContain("`Arrival.2016.1080p.BluRay-GRP`");
    });

    it("sends again without the poster when the server refuses it, and never after a partial send", async () => {
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(new Response("Bad Attachment", { status: 400 }))
        .mockResolvedValueOnce(new Response(null, { status: 200 }));
      vi.stubGlobal("fetch", fetchMock);
      await sendNotification(config, grab!);
      expect(sent(fetchMock).map((b) => b.attach)).toEqual(["https://image.tmdb.org/t/p/original/arrival.jpg", undefined]);

      // 424: some service already took it — sending again would repeat it.
      const partial = vi.fn().mockResolvedValue(new Response(null, { status: 424 }));
      vi.stubGlobal("fetch", partial);
      await sendNotification(config, grab!);
      expect(partial).toHaveBeenCalledTimes(1);
    });

    it("ends the report with the TMDB page on a channel that asks for it (#536)", async () => {
      const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));
      vi.stubGlobal("fetch", fetchMock);
      const linked = alertsSchema.parse({
        channels: [channel({ id: "ap", type: "apprise", url: "http://apprise.test/notify/cc", tmdbLink: true })],
      });
      await sendNotification(linked, grab!, { at: 0, timeZone: "UTC", timeFormat: "12h", siteTitle: "Lab" });
      await sendNotification(config, grab!, { at: 0, timeZone: "UTC", timeFormat: "12h", siteTitle: "Lab" });
      const [on, off] = sent(fetchMock).map((b) => b.body as string);
      expect(on).toContain("\n\nhttps://www.themoviedb.org/movie/329865\n\nCtrlCenter · Lab");
      expect(off).not.toContain("themoviedb");
      // Off unless asked for.
      expect(config.channels[0].tmdbLink).toBe(false);
    });

    it("leaves the poster off when the email report does", async () => {
      const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));
      vi.stubGlobal("fetch", fetchMock);
      await sendNotification(config, grab!, { at: 0, timeZone: "UTC", timeFormat: "12h", siteTitle: "Lab", options: { poster: false } });
      expect(sent(fetchMock)[0]).not.toHaveProperty("attach");
    });
  });
});

// #534: the report on the direct chat and push channels.
describe("Reports on the direct channels (#534)", () => {
  afterEach(() => vi.unstubAllGlobals());

  const grab = parseArrWebhook("radarr", {
    eventType: "Grab",
    instanceName: "Radarr",
    applicationUrl: "https://radarr.example",
    movie: {
      id: 7,
      title: "Arrival",
      year: 2016,
      tmdbId: 329865,
      overview: "A linguist is recruited to talk with visitors.",
      images: [{ coverType: "poster", remoteUrl: "https://image.tmdb.org/t/p/original/arrival.jpg" }],
    },
    release: { quality: "Bluray-1080p", size: 1024 ** 3 * 9, releaseTitle: "Arrival.2016.1080p.BluRay-GRP" },
  })!;
  const poster = "https://image.tmdb.org/t/p/w780/arrival.jpg";
  const ch = (over: Record<string, unknown>) => channel(over);
  const json = (req: { init: RequestInit }) => JSON.parse(req.init.body as string) as Record<string, unknown>;
  const down = alertNotification({ id: "a", type: "down" }, { kind: "app", name: "Plex", url: "https://plex.test/" });

  it("says which channels send reports", () => {
    expect(sendsReports(ch({ format: "generic" }))).toBe(false);
    for (const format of ["discord", "slack", "ntfy"]) expect(sendsReports(ch({ format }))).toBe(true);
    for (const type of ["telegram", "gotify", "pushover", "apprise", "email"]) expect(sendsReports(ch({ type }))).toBe(true);
    // The channel's own switch sends one line again; email and Apprise have none.
    for (const type of ["telegram", "gotify", "pushover"]) expect(sendsReports(ch({ type, rich: false }))).toBe(false);
    expect(sendsReports(ch({ format: "discord", rich: false }))).toBe(false);
    expect(sendsReports(ch({ type: "apprise", rich: false }))).toBe(true);
    // On unless turned off, for a channel saved before the switch was there.
    expect(ch({ type: "telegram" }).rich).toBe(true);
  });

  it("Discord: an embed, to the webhook as it is", () => {
    const req = buildReportRequest(ch({ format: "discord", url: " https://discord.test/hook " }), grab, ctx0);
    expect(req.url).toBe("https://discord.test/hook");
    const body = json(req);
    expect(body.allowed_mentions).toEqual({ parse: [] });
    expect(body).not.toHaveProperty("content");
    expect((body.embeds as Record<string, unknown>[])[0]).toMatchObject({
      author: { name: "Radarr · Grabbed" },
      title: "Arrival",
      thumbnail: { url: poster },
    });
  });

  it("Slack: blocks over the one line a notification shows", () => {
    const body = json(buildReportRequest(ch({ format: "slack" }), grab, ctx0));
    expect(body.text).toBe(grab.title);
    expect((body.blocks as { type: string }[])[0].type).toBe("header");
  });

  it("ntfy: Markdown, with the poster attached and the link on a tap", () => {
    const req = buildReportRequest(ch({ format: "ntfy", url: "https://ntfy.test/topic" }), grab, ctx0);
    expect(req.init.headers).toEqual({
      Title: "[Radarr] Grabbed: Arrival (2016)",
      Markdown: "yes",
      Priority: "default",
      Click: "https://radarr.example/",
      Attach: poster,
    });
    expect(req.init.body).toContain("**Arrival**");
    expect(req.init.body).toContain("**Quality:** Bluray-1080p");
    expect(req.init.body).toContain("[Open in Radarr](https://radarr.example)");
  });

  it("ntfy: an alert keeps its priority and tag, and a title beyond ASCII goes encoded", () => {
    const req = buildReportRequest(ch({ format: "ntfy" }), down, ctx0, "down");
    expect(req.init.headers).toMatchObject({ Title: "Plex is down", Priority: "high", Tags: "red_circle", Click: "https://plex.test/" });
    expect(req.init.body).toBe("🔴 **Service down**\n\n[Open Plex](https://plex.test/)\n\nCtrlCenter · Home · Jun 30, 2026, 12:00 PM UTC");
    // A header takes only Latin-1; ntfy reads the RFC 2047 form.
    const cafe = alertNotification({ id: "a", type: "warning", detail: "certificat expiré" }, { name: "Café", url: "" });
    const title = (buildReportRequest(ch({ format: "ntfy" }), cafe, ctx0, "warning").init.headers as Record<string, string>).Title;
    expect(title).toMatch(/^=\?UTF-8\?B\?[A-Za-z0-9+/=]+\?=$/);
    expect(Buffer.from(title.slice(10, -2), "base64").toString("utf8")).toBe("Café: certificat expiré");
    // And every header is one fetch will send.
    expect(() => new Headers(buildReportRequest(ch({ format: "ntfy" }), cafe, ctx0).init.headers)).not.toThrow();
  });

  it("ntfy: stays under the 4,096 bytes past which a message turns into a file", () => {
    const wordy = { ...grab, report: { ...grab.report!, message: "日本語のあらすじ。".repeat(70), facts: Array.from({ length: 80 }, (_, i) => ({ label: `項目 ${i}`, value: "値 ".repeat(20) })) } };
    const req = buildReportRequest(ch({ format: "ntfy" }), wordy, ctx0);
    expect(Buffer.byteLength(req.init.body as string, "utf8")).toBeLessThanOrEqual(4096);
    expect(req.init.body).toMatch(/…and \d+ more/);
  });

  it("Gotify: Markdown, the poster as the big image and the link on a tap", () => {
    const req = buildReportRequest(ch({ type: "gotify", url: "https://gotify.test/", token: " tok " }), grab, ctx0);
    expect(req.url).toBe("https://gotify.test/message");
    expect((req.init.headers as Record<string, string>)["X-Gotify-Key"]).toBe("tok");
    const body = json(req);
    expect(body).toMatchObject({
      title: "[Radarr] Grabbed: Arrival (2016)",
      priority: 5,
      extras: {
        "client::display": { contentType: "text/markdown" },
        "client::notification": { click: { url: "https://radarr.example/" }, bigImageUrl: poster },
      },
    });
    expect(body.message).toContain("**Arrival**");
    // An alert without a link or a poster asks for neither.
    const alert = alertNotification({ id: "a", type: "down" }, { name: "Plex", url: "" });
    const plain = json(buildReportRequest(ch({ type: "gotify", url: "https://gotify.test", token: "tok" }), alert, ctx0, "down"));
    expect(plain.priority).toBe(8);
    expect(plain.extras).toEqual({ "client::display": { contentType: "text/markdown" } });
  });

  it("Telegram: the poster as a photo under an HTML caption, and the message alone as its twin", () => {
    const req = buildReportRequest(ch({ type: "telegram", token: " 123:abc ", chatId: " -100 " }), grab, ctx0);
    expect(req.url).toBe("https://api.telegram.org/bot123:abc/sendPhoto");
    const photo = json(req);
    expect(photo).toMatchObject({ chat_id: "-100", photo: poster, parse_mode: "HTML" });
    expect(photo.caption).toContain("🔵 Radarr · Grabbed\n<b>Arrival</b>");
    expect(req.unattached?.url).toBe("https://api.telegram.org/bot123:abc/sendMessage");
    expect(json(req.unattached!)).toEqual({
      chat_id: "-100",
      text: photo.caption,
      parse_mode: "HTML",
      link_preview_options: { is_disabled: true },
    });
    // Without a poster it is the message from the start.
    const bare = buildReportRequest(ch({ type: "telegram", token: "t", chatId: "1" }), down, ctx0, "down");
    expect(bare.url).toMatch(/\/sendMessage$/);
    expect(bare.unattached).toBeUndefined();
  });

  it("Pushover: HTML under the title, the link in its own field", () => {
    const req = buildReportRequest(ch({ type: "pushover", token: " app ", userKey: " user " }), grab, ctx0);
    expect(req.unattached).toBeUndefined();
    const form = Object.fromEntries(new URLSearchParams(req.init.body as string));
    expect(form).toMatchObject({
      token: "app",
      user: "user",
      title: "[Radarr] Grabbed: Arrival (2016)",
      html: "1",
      priority: "0",
      url: "https://radarr.example",
      url_title: "Open in Radarr",
    });
    expect(form.message).toContain("<b>Arrival</b>");
    expect(form.message).not.toContain("radarr.example");
    expect(form).not.toHaveProperty("attachment");
    const alert = Object.fromEntries(
      new URLSearchParams(buildReportRequest(ch({ type: "pushover", token: "a", userKey: "u" }), down, ctx0, "down").init.body as string)
    );
    expect(alert).toMatchObject({ title: "Plex is down", priority: "1", url: "https://plex.test/", url_title: "Open Plex" });
  });

  it("Pushover: sends the poster it was handed as the attachment, with a twin without it", async () => {
    const image = { bytes: new Uint8Array([0xff, 0xd8, 0xff]), type: "image/jpeg" };
    const req = buildReportRequest(ch({ type: "pushover", token: "a", userKey: "u" }), grab, ctx0, "info", image);
    const form = req.init.body as FormData;
    expect(form).toBeInstanceOf(FormData);
    // fetch writes the multipart header itself.
    expect(req.init.headers).toBeUndefined();
    expect(form.get("html")).toBe("1");
    const file = form.get("attachment") as File;
    expect(file.type).toBe("image/jpeg");
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(image.bytes);
    expect(new URLSearchParams(req.unattached!.init.body as string).get("message")).toBe(form.get("message"));
  });

  describe("fetchPoster", () => {
    const jpeg = (init: ResponseInit = {}) =>
      new Response(new Uint8Array([1, 2, 3]), { status: 200, headers: { "content-type": "image/jpeg" }, ...init });

    it("fetches an image from TMDB or TheTVDB", async () => {
      const fetchMock = vi.fn().mockImplementation(async () => jpeg());
      vi.stubGlobal("fetch", fetchMock);
      expect(await fetchPoster("https://image.tmdb.org/t/p/w780/a.jpg")).toEqual({ bytes: Buffer.from([1, 2, 3]), type: "image/jpeg" });
      expect(await fetchPoster("https://artworks.thetvdb.com/banners/posters/1.jpg")).toBeDefined();
      expect(fetchMock.mock.calls.map((c) => c[0])).toEqual([
        "https://image.tmdb.org/t/p/w780/a.jpg",
        "https://artworks.thetvdb.com/banners/posters/1.jpg",
      ]);
    });

    it("fetches nothing from anywhere else: the address comes in a webhook's payload", async () => {
      const fetchMock = vi.fn().mockImplementation(async () => jpeg());
      vi.stubGlobal("fetch", fetchMock);
      for (const url of [
        undefined,
        "http://image.tmdb.org/t/p/w780/a.jpg",
        "https://169.254.169.254/latest/meta-data",
        "https://localhost/a.jpg",
        "https://image.tmdb.org.evil.test/a.jpg",
        "https://evil.test/image.tmdb.org/a.jpg",
        "https://image.tmdb.org@evil.test/a.jpg",
        "not a url",
      ]) {
        expect(await fetchPoster(url)).toBeUndefined();
      }
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("takes only an image, of a size Pushover would, and never throws", async () => {
      vi.stubGlobal("fetch", vi.fn().mockImplementation(async () => new Response("<html>", { headers: { "content-type": "text/html" } })));
      expect(await fetchPoster("https://image.tmdb.org/a.jpg")).toBeUndefined();
      vi.stubGlobal("fetch", vi.fn().mockImplementation(async () => jpeg({ status: 404 })));
      expect(await fetchPoster("https://image.tmdb.org/a.jpg")).toBeUndefined();
      const big = new Response(new Uint8Array(5 * 1024 * 1024 + 1), { headers: { "content-type": "image/jpeg" } });
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue(big));
      expect(await fetchPoster("https://image.tmdb.org/a.jpg")).toBeUndefined();
      vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
      expect(await fetchPoster("https://image.tmdb.org/a.jpg")).toBeUndefined();
      // A redirect off the host is refused, as every service request's is.
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue(new Response(null, { status: 302, headers: { location: "https://evil.test/a.jpg" } }))
      );
      expect(await fetchPoster("https://image.tmdb.org/a.jpg")).toBeUndefined();
    });
  });

  describe("delivery", () => {
    const urls = (fetchMock: ReturnType<typeof vi.fn>) => fetchMock.mock.calls.map((c) => String(c[0]));

    it("Telegram: sends the message alone when the photo is refused", async () => {
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(new Response('{"ok":false,"description":"Bad Request: failed to get HTTP URL content"}', { status: 400 }))
        .mockResolvedValueOnce(new Response('{"ok":true}', { status: 200 }));
      vi.stubGlobal("fetch", fetchMock);
      const config = alertsSchema.parse({ channels: [ch({ id: "tg", type: "telegram", token: "t", chatId: "1" })] });
      await sendNotification(config, grab, ctx0);
      expect(urls(fetchMock)).toEqual(["https://api.telegram.org/bott/sendPhoto", "https://api.telegram.org/bott/sendMessage"]);
    });

    it("Pushover: fetches the poster and attaches it; without one it sends the form", async () => {
      const fetchMock = vi.fn().mockImplementation(async (url: string) =>
        url.startsWith("https://image.tmdb.org/")
          ? new Response(new Uint8Array([9, 9]), { headers: { "content-type": "image/png" } })
          : new Response('{"status":1}', { status: 200 })
      );
      vi.stubGlobal("fetch", fetchMock);
      const config = alertsSchema.parse({ channels: [ch({ id: "po", type: "pushover", token: "a", userKey: "u" })] });
      await sendNotification(config, grab, ctx0);
      expect(urls(fetchMock)).toEqual([poster, "https://api.pushover.net/1/messages.json"]);
      const form = (fetchMock.mock.calls[1][1] as RequestInit).body as FormData;
      expect((form.get("attachment") as File).type).toBe("image/png");

      // The Poster switch off: nothing is fetched.
      fetchMock.mockClear();
      await sendNotification(config, grab, { ...ctx0, options: { poster: false } });
      expect(urls(fetchMock)).toEqual(["https://api.pushover.net/1/messages.json"]);
      expect(typeof (fetchMock.mock.calls[0][1] as RequestInit).body).toBe("string");
    });

    it("Pushover: a poster that can't be fetched costs the message nothing", async () => {
      const fetchMock = vi.fn().mockImplementation(async (url: string) =>
        url.startsWith("https://image.tmdb.org/") ? new Response(null, { status: 404 }) : new Response('{"status":1}', { status: 200 })
      );
      vi.stubGlobal("fetch", fetchMock);
      const config = alertsSchema.parse({ channels: [ch({ id: "po", type: "pushover", token: "a", userKey: "u" })] });
      await sendNotification(config, grab, ctx0);
      expect(typeof (fetchMock.mock.calls[1][1] as RequestInit).body).toBe("string");
    });

    it("sends one line, as before, from a channel with the report turned off, and from a generic webhook", async () => {
      const fetchMock = vi.fn().mockImplementation(async () => new Response(null, { status: 200 }));
      vi.stubGlobal("fetch", fetchMock);
      const config = alertsSchema.parse({
        enabled: true,
        channels: [
          ch({ id: "d", format: "discord", url: "https://discord.test/hook", rich: false }),
          ch({ id: "t", type: "telegram", token: "t", chatId: "1", rich: false }),
          ch({ id: "g", format: "generic", url: "https://generic.test/hook" }),
        ],
      });
      await sendNotification(config, grab, ctx0);
      const sent = Object.fromEntries(
        fetchMock.mock.calls.map((c) => [new URL(String(c[0])).host, JSON.parse((c[1] as RequestInit).body as string) as Record<string, unknown>])
      );
      expect(sent["discord.test"]).toEqual({
        content: `${grab.title}\n${grab.body}\n${grab.url}`,
        allowed_mentions: { parse: [] },
      });
      expect(sent["api.telegram.org"]).toMatchObject({ text: `${grab.title}\n${grab.body}\n${grab.url}`, disable_web_page_preview: true });
      expect(sent["api.telegram.org"]).not.toHaveProperty("parse_mode");
      // A generic webhook's fields are read by a handler of the admin's own.
      expect(Object.keys(sent["generic.test"]).sort()).toEqual(["at", "message", "title", "url"]);

      // An alert, the same: the report where it is on, the line where it isn't.
      fetchMock.mockClear();
      const plex = { kind: "app" as const, id: "plex", name: "Plex", url: "https://plex.test/" };
      await dispatchAlerts(config, [{ event: { id: "plex", type: "down" }, subject: plex }], ctx0.at, { title: "Home", timeZone: "UTC", timeFormat: "12h" });
      const alerts = Object.fromEntries(
        fetchMock.mock.calls.map((c) => [new URL(String(c[0])).host, JSON.parse((c[1] as RequestInit).body as string) as Record<string, unknown>])
      );
      expect(alerts["discord.test"]).toEqual({ content: "🔴 Plex is down\nhttps://plex.test/", allowed_mentions: { parse: [] } });
      expect(alerts["generic.test"]).toMatchObject({ service: "Plex", status: "down", message: "🔴 Plex is down", kind: "app", id: "plex" });
    });

    it("sends an alert as a report, with its facts, footed by the site's title", async () => {
      const fetchMock = vi.fn().mockImplementation(async () => new Response(null, { status: 200 }));
      vi.stubGlobal("fetch", fetchMock);
      const config = alertsSchema.parse({ enabled: true, channels: [ch({ id: "d", format: "discord", url: "https://discord.test/hook" })] });
      const nas = { kind: "integration" as const, id: "nas", name: "TrueNAS", url: "https://home.example/admin/integrations/nas" };
      await dispatchAlerts(
        config,
        [{ event: { id: "nas|pool|tank", type: "warning", detail: "pool tank is DEGRADED", facts: [{ label: "Pool tank", value: "DEGRADED" }] }, subject: nas }],
        ctx0.at,
        { title: "Home", timeZone: "UTC", timeFormat: "12h" }
      );
      const body = JSON.parse((fetchMock.mock.calls[0][1] as RequestInit).body as string) as { embeds: Record<string, unknown>[] };
      expect(body.embeds[0]).toEqual({
        author: { name: "TrueNAS · Warning" },
        title: "Pool tank is DEGRADED",
        url: "https://home.example/admin/integrations/nas",
        color: 0xb45309,
        fields: [{ name: "Pool tank", value: "DEGRADED", inline: true }],
        footer: { text: "CtrlCenter · Home" },
        timestamp: "2026-06-30T12:00:00.000Z",
      });
    });
  });
});

// #541: a channel's quiet hours. What it may not send waits in the burst
// merger's store and goes out as one summary when the window ends.
describe("Quiet hours (#541)", () => {
  let dir: string;
  let fetchMock: ReturnType<typeof vi.fn>;
  const HOUR = 3_600_000;
  const site = { title: "Home", timeZone: "UTC", timeFormat: "12h" as const };
  const ctx = (at: number) => ({ at, timeZone: "UTC", timeFormat: "12h" as const, siteTitle: "Home" });
  const plex = { kind: "app" as const, id: "plex", name: "Plex", url: "https://plex.test/" };
  const quiet = (over: Record<string, unknown> = {}) => ({ enabled: true, start: "23:00", end: "07:00", ...over });
  const event = { title: "Sonarr imported The Bear S04E01", body: "WEBDL-1080p", url: "https://sonarr.test/" };
  // What reached each host, as the generic webhook's payload.
  const got = () =>
    fetchMock.mock.calls.map((c) => [new URL(String(c[0])).host, JSON.parse((c[1] as RequestInit).body as string) as Record<string, unknown>] as const);
  const hosts = () => got().map(([host]) => host).sort();

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "ctrl-quiet-"));
    vi.stubEnv("CONFIG_PATH", path.join(dir, "config.yaml"));
    vi.useFakeTimers();
    // Half past eleven at night, by the site's clock.
    vi.setSystemTime(new Date("2026-06-10T23:30:00Z"));
    fetchMock = vi.fn().mockImplementation(async () => new Response(null, { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(async () => {
    resetWebhookDigest();
    await webhookDigestSpooled();
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.doUnmock("./webhook-relay");
  });

  const config = (channels: Record<string, unknown>[]) => alertsSchema.parse({ enabled: true, channels: channels.map((c) => channel(c)) });

  it("holds what the window names and lets the rest by, channel by channel", async () => {
    const cfg = config([
      { id: "phone", url: "https://phone.test/h", quiet: quiet() },
      { id: "desk", url: "https://desk.test/h" },
    ]);
    // A relayed event: held on the quiet channel, sent on the other.
    await sendNotification(cfg, event, ctx(Date.now()));
    expect(hosts()).toEqual(["desk.test"]);
    // A service's own Test goes through, as one from here does (#1398).
    fetchMock.mockClear();
    await sendNotification(cfg, { title: "Radarr: Test", report: { event: "Test" } } as never, ctx(Date.now()));
    expect(hosts()).toEqual(["desk.test", "phone.test"]);
    // A warning waits too; an outage and a security notice go through.
    fetchMock.mockClear();
    await dispatchAlerts(cfg, [{ event: { id: "plex", type: "warning", detail: "Certificate expires in 3 days" }, subject: plex }], Date.now(), site);
    expect(hosts()).toEqual(["desk.test"]);
    fetchMock.mockClear();
    await dispatchAlerts(cfg, [{ event: { id: "plex", type: "down" }, subject: plex }], Date.now(), site);
    expect(hosts()).toEqual(["desk.test", "phone.test"]);
    fetchMock.mockClear();
    await sendNotification(cfg, { title: "Sign-in from a new address" }, ctx(Date.now()), (ch) => ch.onSecurity, "security");
    expect(hosts()).toEqual(["desk.test", "phone.test"]);
    expect(pendingHeld()).toEqual([{ channel: "phone", events: 2, due: Date.parse("2026-06-11T07:00:00Z") }]);
    // Its log keeps when the summary goes out, for the page to tell.
    expect((await deliveryLogs(["phone"])).phone.recent.find((e) => e.outcome === "held")?.until).toBe(Date.parse("2026-06-11T07:00:00Z"));
  });

  it("holds an outage and its recovery alike once the window names outages", async () => {
    const cfg = config([{ id: "phone", url: "https://phone.test/h", quiet: quiet({ hold: ["outages"] }) }]);
    await dispatchAlerts(cfg, [{ event: { id: "plex", type: "down" }, subject: plex }], Date.now(), site);
    await dispatchAlerts(cfg, [{ event: { id: "plex", type: "up" }, subject: plex }], Date.now(), site);
    // A warning isn't named, so it goes out.
    await dispatchAlerts(cfg, [{ event: { id: "plex", type: "warning", detail: "slow" }, subject: plex }], Date.now(), site);
    expect(got().map(([, body]) => body.status)).toEqual(["warning"]);
    expect(pendingHeld()[0].events).toBe(2);
  });

  // #1419: a power cut at night waited until morning, by when the server was off.
  it("takes a warning that says it's an outage for one, and its clearing with it", async () => {
    const ups = { kind: "integration" as const, id: "ups", name: "PeaNUT", url: "" };
    const cut = { id: "ups|health|rule-0", type: "warning" as const, detail: "ups is on battery", quiet: "outages" as const };
    const cfg = config([
      { id: "phone", url: "https://phone.test/h", quiet: quiet() },
      { id: "asleep", url: "https://asleep.test/h", quiet: quiet({ hold: ["outages"] }) },
      { id: "downs", url: "https://downs.test/h", onWarning: false },
    ]);
    await dispatchAlerts(cfg, [{ event: cut, subject: ups }], Date.now(), site);
    await dispatchAlerts(cfg, [{ event: { ...cut, type: "cleared" }, subject: ups }], Date.now(), site);
    // Which channels it's for is still a warning's to say.
    expect(got().map(([host, body]) => [host, body.status])).toEqual([["phone.test", "warning"], ["phone.test", "cleared"]]);
    expect(pendingHeld()).toMatchObject([{ channel: "asleep", events: 2 }]);
    // Its report says what it is, in the red of its priority: ntfy had a red
    // circle by the title and an orange one under it. And in the UPS's own name.
    const said = alertNotification({ ...cut, as: "On battery power", named: true }, ups);
    expect(said).toMatchObject({ title: "🔴 PeaNUT: ups is on battery", sheet: { event: "On battery power", level: "error", headline: "ups is on battery" } });
    expect(alertNotification({ ...cut, type: "cleared" }, ups)).toMatchObject({ title: "🟢 PeaNUT: ups is on battery", sheet: { level: "success" } });
    expect(alertNotification({ ...cut, quiet: undefined }, ups)).toMatchObject({ title: "🟠 PeaNUT: ups is on battery", sheet: { level: "warning", headline: "Ups is on battery" } });
  });

  // And it came as quietly as any other warning, to be found in the morning.
  it("sends a warning that's an outage with an outage's priority, and its clearing as any", async () => {
    const ups = { kind: "integration" as const, id: "ups", name: "PeaNUT", url: "" };
    const cut = { id: "ups|health|rule-0", type: "warning" as const, detail: "ups is on battery", quiet: "outages" as const };
    for (const rich of [true, false]) {
      const cfg = config([{ id: "phone", url: "https://phone.test/h", format: "ntfy", rich }]);
      for (const event of [cut, { ...cut, type: "cleared" as const }, { ...cut, quiet: undefined }]) await dispatchAlerts(cfg, [{ event, subject: ups }], Date.now(), site);
      const sent = fetchMock.mock.calls.slice(-3).map((c) => c[1].headers as Record<string, string>);
      expect(sent.map((h) => h.Priority), `rich ${rich}`).toEqual(["high", "default", "default"]);
    }
    expect([cut, { ...cut, type: "cleared" as const }, { ...cut, quiet: undefined }].map((e) => plainAlert(e, ups).level)).toEqual(["down", "up", "warning"]);
  });

  it("goes by the site's clock", async () => {
    const cfg = config([{ id: "phone", url: "https://phone.test/h", quiet: quiet() }]);
    // 23:30 UTC is 19:30 in New York: not quiet there yet.
    await sendNotification(cfg, event, { at: Date.now(), timeZone: "America/New_York", timeFormat: "12h", siteTitle: "Home" });
    expect(hosts()).toEqual(["phone.test"]);
    expect(pendingHeld()).toEqual([]);
  });

  it("sends the channel one summary when the window ends, and nothing is held outside it", async () => {
    // The relay reads the saved config; here it is handed this one.
    const cfg = config([{ id: "phone", url: "https://phone.test/h", quiet: quiet() }]);
    vi.doMock("./webhook-relay", () => ({
      relayHeld: (summary: Parameters<typeof sendToChannel>[2], id: string) => sendToChannel(cfg, id, summary, ctx(Date.now())),
    }));
    await sendNotification(cfg, event, ctx(Date.now()));
    await dispatchAlerts(cfg, [{ event: { id: "plex", type: "warning", detail: "Certificate expires in 3 days" }, subject: plex }], Date.now(), site);
    expect(fetchMock).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(7.5 * HOUR - 1);
    expect(fetchMock).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    // The relay is loaded when first needed, which takes a real moment.
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(got()).toEqual([
      [
        "phone.test",
        expect.objectContaining({
          title: "2 updates during quiet hours",
          message: "Sonarr imported The Bear S04E01\n🟠 Plex: Certificate expires in 3 days",
        }),
      ],
    ]);
    // Seven in the morning: the window is over, and a new event goes out.
    fetchMock.mockClear();
    await sendNotification(cfg, event, ctx(Date.now()));
    expect(hosts()).toEqual(["phone.test"]);
    expect(pendingHeld()).toEqual([]);
  });

  it("drops what it would have held on a channel set to drop", async () => {
    const cfg = config([{ id: "phone", url: "https://phone.test/h", quiet: quiet({ drop: true }) }]);
    await sendNotification(cfg, event, ctx(Date.now()));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(pendingHeld()).toEqual([]);
  });

  it("sends a test or a sample whatever the hour", async () => {
    const cfg = config([{ id: "phone", url: "https://phone.test/h", quiet: quiet({ hold: ["outages", "warnings", "webhooks", "security"] }) }]);
    const { results } = await sendTestAlert(cfg, "phone");
    expect(results).toMatchObject([{ id: "phone", ok: true }]);
    const settings = settingsSchema.parse({ alerts: cfg, webhooks: { enabled: true } });
    await sendSampleNotification(settings, "radarr-grab", "phone");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(pendingHeld()).toEqual([]);
  });

  it("sends the summary nowhere once its channel is gone or switched off", async () => {
    const cfg = config([{ id: "phone", url: "https://phone.test/h", enabled: false }]);
    await sendToChannel(cfg, "phone", event, ctx(Date.now()));
    await sendToChannel(cfg, "gone", event, ctx(Date.now()));
    expect(fetchMock).not.toHaveBeenCalled();
    // And to the channel alone, even at night, when it is there.
    const on = config([
      { id: "phone", url: "https://phone.test/h", quiet: quiet() },
      { id: "desk", url: "https://desk.test/h" },
    ]);
    await sendToChannel(on, "phone", event, ctx(Date.now()));
    expect(hosts()).toEqual(["phone.test"]);
  });
});

// #565: a delivery a channel couldn't take is kept and tried again at the
// status-check interval for up to an hour, in the order it was meant to go
// out, and a down alert whose app is back before it got out becomes one note.
describe("trying failed deliveries again (#565)", () => {
  const MIN = 60_000;
  const apps = [
    { id: "a", name: "Alpha", url: "" },
    { id: "b", name: "Beta", url: "" },
  ];
  const prior = new Map([
    ["a", 0],
    ["b", 0],
  ]);
  let dir: string;
  let fetchMock: ReturnType<typeof vi.fn>;
  let warn: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    delete (globalThis as { __ctrlcenterAlertState?: unknown }).__ctrlcenterAlertState;
    (globalThis as { __ctrlcenterFailureLog?: Map<string, unknown> }).__ctrlcenterFailureLog?.clear();
    resetAlertState();
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "ctrl-retry-"));
    vi.stubEnv("CONFIG_PATH", path.join(dir, "config.yaml"));
    fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 503 }));
    vi.stubGlobal("fetch", fetchMock);
    warn = vi.spyOn(log, "warn").mockImplementation(() => undefined);
    vi.spyOn(log, "info").mockImplementation(() => undefined);
  });
  afterEach(async () => {
    await alertStateSaved();
    resetAlertState();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const config = (over: Record<string, unknown> = {}) =>
    alertsSchema.parse({ enabled: true, confirmations: 1, channels: [channel({ id: "hook", url: "https://hook.test", ...over })] });
  const sent = () => fetchMock.mock.calls.map((c) => JSON.parse(c[1].body).message as string);
  const answer = (status: number) => fetchMock.mockResolvedValue(new Response(null, { status }));
  const restart = async () => {
    await alertStateSaved();
    resetAlertState();
  };

  it("keeps an alert its channel couldn't take, through a restart, and sends it when the channel answers", async () => {
    const cfg = config();
    await processAlerts([{ id: "a", up: false }], apps, cfg, prior);
    expect(sent()).toEqual(["🔴 Alpha is down"]);
    expect(await pendingDeliveries()).toEqual([{ channel: "hook", title: "🔴 Alpha is down", tries: 1 }]);
    expect(warn.mock.calls[0][1]).toMatchObject({ reason: "HTTP 503", then: "will try again for up to an hour" });
    await restart();
    expect(await pendingDeliveries()).toHaveLength(1);
    // Not before the status-check interval has passed since the last try.
    await retryDeliveries(cfg, 5, Date.now() + 2 * MIN);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    answer(200);
    await retryDeliveries(cfg, 5, Date.now() + 5 * MIN);
    expect(sent()).toEqual(["🔴 Alpha is down", "🔴 Alpha is down"]);
    expect(await pendingDeliveries()).toEqual([]);
  });

  // #843: once a test gets through (a fixed address), what waits goes next round.
  // #1364: it said "within a minute" of what quiet hours then held.
  it("says what waits goes once quiet hours end, when a test gets through during them", async () => {
    const night = { enabled: true, start: "22:00", end: "07:00", hold: ["outages"] };
    vi.useFakeTimers({ toFake: ["Date"], now: Date.UTC(2026, 11, 14, 21, 58) });
    try {
      await processAlerts([{ id: "a", up: false }], apps, config({ quiet: night }), prior);
      vi.setSystemTime(Date.now() + 5 * MIN);
      answer(200);
      const { results } = await sendTestAlert(config({ quiet: night }), "hook");
      expect(results[0].detail).toMatch(/ · the alert waiting for it goes out once its quiet hours end$/);
      // By the site's clock, where it's still afternoon.
      const west = { title: "Home", timeZone: "America/Los_Angeles", timeFormat: "12h" as const };
      expect((await sendTestAlert(config({ quiet: night }), "hook", west)).results[0].detail).toMatch(/ is tried again within a minute$/);
      // Set to send nothing, they'd drop it.
      expect((await sendTestAlert(config({ quiet: { ...night, drop: true } }), "hook")).results[0].detail).not.toMatch(/waiting/);
    } finally {
      vi.useRealTimers();
    }
  });

  it("sends what waits for a channel at the next round once a test gets through, and says so", async () => {
    const cfg = config();
    await processAlerts([{ id: "a", up: false }], apps, cfg, prior);
    answer(200);
    const { results } = await sendTestAlert(cfg, "hook");
    expect(results[0].ok).toBe(true);
    expect(results[0].detail).toMatch(/ · the alert waiting for it is tried again within a minute$/);
    // A minute on, not the interval's five.
    await retryDeliveries(cfg, 5, Date.now() + MIN);
    expect(sent().at(-1)).toBe("🔴 Alpha is down");
    expect(await pendingDeliveries()).toEqual([]);
  });

  it("keeps a channel's alerts in order: what comes next waits behind what it couldn't take", async () => {
    const cfg = config();
    await processAlerts([{ id: "a", up: false }], apps, cfg, prior);
    await processAlerts([{ id: "b", up: false }], apps, cfg, prior);
    // Beta's alert wasn't tried: it waits behind Alpha's.
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(await pendingDeliveries()).toEqual([
      { channel: "hook", title: "🔴 Alpha is down", tries: 1 },
      { channel: "hook", title: "🔴 Beta is down", tries: 0 },
    ]);
    // Still failing: the oldest is tried, and the rest keep waiting.
    await retryDeliveries(cfg, 5, Date.now() + 5 * MIN);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    answer(200);
    await retryDeliveries(cfg, 5, Date.now() + 10 * MIN);
    expect(sent().slice(2)).toEqual(["🔴 Alpha is down", "🔴 Beta is down"]);
    expect(await pendingDeliveries()).toEqual([]);
  });

  it("makes a down a channel never got one note when its app is back, whether or not the channel takes recoveries", async () => {
    const cfg = alertsSchema.parse({
      enabled: true,
      confirmations: 1,
      channels: [channel({ id: "hook", url: "https://hook.test" }), channel({ id: "noUp", url: "https://noup.test", onRecovery: false })],
    });
    await processAlerts([{ id: "a", up: false }], apps, cfg, prior, { title: "Home", timeZone: "America/Chicago", timeFormat: "12h" });
    await processAlerts([{ id: "a", up: true }], apps, cfg, prior, { title: "Home", timeZone: "America/Chicago", timeFormat: "12h" });
    // The recovery went to neither: each gets the note in the down's place.
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const notes = await pendingDeliveries();
    expect(notes.map((n) => n.channel)).toEqual(["hook", "noUp"]);
    for (const n of notes) expect(n.title).toMatch(/^🟢 Alpha was down from \d{1,2}:\d{2} [AP]M to \d{1,2}:\d{2} [AP]M$/);
    answer(200);
    await retryDeliveries(cfg, 5, Date.now() + 5 * MIN);
    expect(sent().slice(2)).toEqual(notes.map((n) => n.title));
  });

  it("spans midnight with the dates, in the site's zone", () => {
    const from = Date.UTC(2026, 11, 2, 5, 50);
    expect(outageSpan(from, from + 5 * MIN, "America/Chicago")).toBe("from 11:50 PM to 11:55 PM");
    expect(outageSpan(from, from + 20 * MIN, "America/Chicago")).toBe("from Dec 1, 11:50 PM to Dec 2, 12:10 AM");
  });

  // #875: refused outright, an alert was never sent again, though the
  // Overview said to fix the channel and send it a test.
  it("keeps what its channel refused, holding nothing up, until a test gets through", async () => {
    answer(404);
    const cfg = config();
    await processAlerts([{ id: "a", up: false }], apps, cfg, prior);
    await processAlerts([{ id: "b", up: false }], apps, cfg, prior);
    // Each was tried, not left behind the first; and neither is again.
    expect(sent()).toEqual(["🔴 Alpha is down", "🔴 Beta is down"]);
    expect(warn.mock.calls[0][1]).not.toHaveProperty("then");
    await retryDeliveries(cfg, 5, Date.now() + 5 * MIN);
    await sendTestAlert(cfg, "hook");
    await retryDeliveries(cfg, 5, Date.now() + 6 * MIN);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect((await deliveryLogs(["hook"])).hook.recent.map((e) => e.outcome)).toEqual(["failed", "failed", "failed"]);
    await restart();
    // Put right three hours on, by the clock an alert is kept by.
    answer(200);
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 180 * MIN });
    try {
      const { results } = await sendTestAlert(cfg, "hook");
      expect(results[0].detail).toMatch(/ · the 2 alerts waiting for it are tried again within a minute$/);
      await retryDeliveries(cfg, 5, Date.now() + MIN);
    } finally {
      vi.useRealTimers();
    }
    expect(sent().slice(-2)).toEqual(["🔴 Alpha is down", "🔴 Beta is down"]);
    expect(await pendingDeliveries()).toEqual([]);
    const { recent } = (await deliveryLogs(["hook"])).hook;
    expect(recent.map((e) => e.outcome)).toEqual(["sent", "sent", "sent", "failed"]);
    expect(recent[0].detail).toBe("HTTP 200 on try 2, 3 hr late");
  });

  it("keeps what's refused again, for the next test", async () => {
    answer(404);
    const cfg = config();
    await processAlerts([{ id: "a", up: false }], apps, cfg, prior);
    answer(200);
    await sendTestAlert(cfg, "hook");
    answer(401);
    await retryDeliveries(cfg, 5, Date.now() + MIN);
    expect(await pendingDeliveries()).toEqual([{ channel: "hook", title: "🔴 Alpha is down", tries: 2, kept: true }]);
    // Nothing by itself, however long it waits.
    await retryDeliveries(cfg, 5, Date.now() + 90 * MIN);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(await pendingDeliveries()).toHaveLength(1);
  });

  it("forgets what was refused after a day, past the last 20, and with its channel", async () => {
    answer(404);
    const cfg = config();
    await processAlerts([{ id: "a", up: false }], apps, cfg, prior);
    await retryDeliveries(cfg, 5, Date.now() + 23 * 60 * MIN);
    expect(await pendingDeliveries()).toHaveLength(1);
    await retryDeliveries(cfg, 5, Date.now() + 25 * 60 * MIN);
    expect(await pendingDeliveries()).toEqual([]);
    for (let i = 0; i < 22; i++) await sendNotification(cfg, { title: `Event ${i}` });
    const kept = await pendingDeliveries();
    expect(kept).toHaveLength(20);
    expect(kept[0].title).toContain("Event 2");
    // Switched off, it keeps them; removed, it doesn't.
    await retryDeliveries({ ...cfg, channels: cfg.channels.map((c) => ({ ...c, enabled: false })) }, 5);
    expect(await pendingDeliveries()).toHaveLength(20);
    await retryDeliveries({ ...cfg, channels: [] }, 5);
    expect(await pendingDeliveries()).toEqual([]);
  });

  it("sends one note once its app is back, in case the channel was put right without a test", async () => {
    answer(404);
    const cfg = config();
    await processAlerts([{ id: "a", up: false }], apps, cfg, prior);
    answer(200);
    await processAlerts([{ id: "a", up: true }], apps, cfg, prior);
    await retryDeliveries(cfg, 5, Date.now() + MIN);
    expect(sent()).toHaveLength(2);
    expect(sent()[1]).toMatch(/^🟢 Alpha was down from /);
    expect(await pendingDeliveries()).toEqual([]);
  });

  // #1364: up to twenty went out one by one within a minute.
  describe("what a channel missed, as one message", () => {
    type Embed = { title?: string; color?: number; fields?: { name: string; value: string }[]; description?: string };
    const START = Date.UTC(2026, 11, 14, 15, 0);
    const site = { title: "Home", timeZone: "UTC", timeFormat: "24h" as const };
    const at = (min: number) => vi.setSystemTime(START + min * MIN);
    const embeds = () => fetchMock.mock.calls.map((c) => JSON.parse(c[1].body).embeds[0] as Embed);
    const down = (id: string, cfg: ReturnType<typeof config>) => processAlerts([{ id, up: false }], apps, cfg, prior, site);
    const round = (cfg: ReturnType<typeof config>) => retryDeliveries(cfg, 5, Date.now());
    const lines = async () => (await deliveryLogs(["hook"])).hook.recent.map((l) => [l.what, l.outcome, l.detail]);

    beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"], now: START }));
    afterEach(() => void vi.useRealTimers());

    it("sends what waited together, with when each happened, and says so on each one's line", async () => {
      const cfg = config({ format: "discord" });
      await down("a", cfg);
      at(2);
      await down("b", cfg);
      await sendNotification(cfg, { title: "Backup finished" }, { at: Date.now(), timeZone: "UTC", timeFormat: "24h", siteTitle: "Home" });
      // Still failing: one try for them all.
      at(5);
      await round(cfg);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(await pendingDeliveries()).toHaveLength(3);
      // Not before the interval has passed for the three of them.
      answer(204);
      at(7);
      await round(cfg);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      at(10);
      await round(cfg);
      expect(fetchMock).toHaveBeenCalledTimes(3);
      const [, , one] = embeds();
      expect(JSON.stringify(one)).toContain("3 updates that couldn't be sent earlier");
      expect(one.fields).toMatchObject([
        { name: "Alpha · Service down · 15:00", value: "Alpha is down" },
        { name: "Beta · Service down · 15:02", value: "Beta is down" },
        { name: "Notification · 15:02", value: "Backup finished" },
      ]);
      expect(await pendingDeliveries()).toEqual([]);
      expect(await lines()).toEqual([
        ["Backup finished", "sent", "HTTP 204 on try 2, 8 min late, with 2 others"],
        ["🔴 Beta is down", "sent", "HTTP 204 on try 2, 8 min late, with 2 others"],
        ["🔴 Alpha is down", "sent", "HTTP 204 on try 3, 10 min late, with 2 others"],
      ]);
    });

    it("says when each happened with Full report off too", async () => {
      const cfg = config({ format: "discord", rich: false });
      await down("a", cfg);
      at(2);
      await down("b", cfg);
      // Back before its down got through: the note in its place says when.
      at(4);
      await processAlerts([{ id: "a", up: true }], apps, cfg, prior, site);
      answer(204);
      at(5);
      await round(cfg);
      expect(JSON.parse(fetchMock.mock.calls.at(-1)![1].body).content.split("\n")).toEqual([
        "2 updates that couldn't be sent earlier",
        "🟢 Alpha was down from 15:00 to 15:04",
        "🔴 Beta is down · 15:02",
      ]);
    });

    it("sends a single one as itself", async () => {
      const cfg = config({ format: "discord" });
      await down("a", cfg);
      answer(204);
      at(5);
      await round(cfg);
      const [first, again] = embeds();
      expect(again).toEqual(first);
      expect(await lines()).toEqual([["🔴 Alpha is down", "sent", "HTTP 204 on try 2, 5 min late"]]);
    });

    it("sends what was kept for it once a test gets through, dated when that was yesterday", async () => {
      const cfg = config({ format: "discord" });
      answer(404);
      await down("a", cfg);
      at(12 * 60);
      await down("b", cfg);
      answer(204);
      await sendTestAlert(cfg, "hook", site);
      at(12 * 60 + 1);
      await round(cfg);
      expect(fetchMock).toHaveBeenCalledTimes(4);
      expect(embeds().at(-1)!.fields!.map((f) => f.name)).toEqual(["Alpha · Service down · Dec 14, 15:00", "Beta · Service down · 03:00"]);
      expect(await pendingDeliveries()).toEqual([]);
    });

    it("is as urgent as the most urgent in it", async () => {
      for (const rich of [true, false]) {
        const cfg = config({ format: "ntfy", rich });
        const priority = () => (fetchMock.mock.calls.at(-1)![1].headers as Record<string, string>).Priority ?? "default";
        answer(503);
        await sendNotification(cfg, { title: "One" });
        await sendNotification(cfg, { title: "Two" });
        answer(200);
        await round(cfg);
        vi.setSystemTime(Date.now() + 5 * MIN);
        await round(cfg);
        expect(fetchMock.mock.calls.at(-1)![1].body).toContain("Two");
        expect(priority()).toBe("default");
        answer(503);
        await down(rich ? "a" : "b", cfg);
        await sendNotification(cfg, { title: "Three" });
        answer(200);
        vi.setSystemTime(Date.now() + 5 * MIN);
        await round(cfg);
        expect(fetchMock.mock.calls.at(-1)![1].body).toContain("Three");
        expect(priority()).toBe("high");
        expect(await pendingDeliveries()).toEqual([]);
      }
    });

    it("sends each alone when the summary is refused, so one the channel won't take costs the others nothing", async () => {
      const cfg = config({ format: "discord" });
      for (const title of ["One", "Odd event", "Two"]) await sendNotification(cfg, { title });
      fetchMock.mockClear();
      fetchMock.mockImplementation(async (_url: string, init: RequestInit) => new Response(null, { status: String(init.body).includes("Odd event") ? 400 : 204 }));
      at(5);
      await round(cfg);
      expect(fetchMock).toHaveBeenCalledTimes(4);
      expect(await pendingDeliveries()).toEqual([{ channel: "hook", title: "Odd event", tries: 1, kept: true }]);
      expect((await lines()).map(([what, outcome]) => [what, outcome])).toEqual([
        ["Two", "sent"],
        ["Odd event", "failed"],
        ["One", "sent"],
      ]);
    });

    it("lets go of the good ones when one the server fails on is kept among them", async () => {
      const cfg = config({ format: "discord" });
      answer(404);
      for (const title of ["One", "Odd event", "Two"]) await sendNotification(cfg, { title });
      fetchMock.mockImplementation(async (_url: string, init: RequestInit) => new Response(null, { status: String(init.body).includes("Odd event") ? 500 : 204 }));
      for (let i = 1; i <= 12; i++) {
        at(10 * i);
        await sendNotification(cfg, { title: `News ${i}` });
        for (const min of [1, 2, 3]) {
          at(10 * i + min);
          await round(cfg);
        }
      }
      expect(await pendingDeliveries()).toEqual([]);
      const outcome = Object.fromEntries((await lines()).map(([what, how]) => [what, how]));
      expect(outcome).toMatchObject({ One: "sent", Two: "sent", "Odd event": "dropped" });
    });

    // What reached the channel since `from`, a message each, as its text.
    const said = (from: number) =>
      fetchMock.mock.calls.slice(from).map((c) => {
        const body = String(c[1].body);
        return body.startsWith("{") ? body : new URLSearchParams(body).get("message") ?? decodeURIComponent(body);
      });

    // The review of #1364: Pushover had room for nine of twelve, and a channel
    // with Full report off named eight. All were settled as sent.
    describe("names each of them, in as many messages as that takes", () => {
      const names = Array.from({ length: 30 }, (_, i) => `Item${String(i + 1).padStart(2, "0")}`);
      const found = (text: string) => names.filter((n) => text.includes(`${n} went wrong`));
      const fill = async (cfg: ReturnType<typeof config>) => {
        for (const n of names) await sendNotification(cfg, { title: `${n} went wrong on the second shelf` });
      };
      const token = { token: "T", chatId: "1", userKey: "U" };
      const channels = [
        { format: "discord" },
        { format: "slack" },
        { format: "ntfy" },
        { type: "telegram", ...token },
        { type: "gotify", ...token },
        { type: "pushover", ...token },
      ];
      const every = [...channels.flatMap((c) => [c, { ...c, rich: false }]), { type: "apprise" }];

      it.each(every.map((c) => [JSON.stringify({ ...c, token: undefined, chatId: undefined, userKey: undefined }), c] as const))("%s", async (_, over) => {
        const cfg = config(over);
        await fill(cfg);
        fetchMock.mockImplementation(async () => new Response(null, { status: 200 }));
        const from = fetchMock.mock.calls.length;
        at(5);
        await round(cfg);
        const messages = said(from);
        expect(messages.flatMap(found)).toEqual(names);
        expect(messages.length).toBeLessThan(8);
        for (const m of messages) expect(m).not.toMatch(/\d+ more/);
        expect(await pendingDeliveries()).toEqual([]);
      });

      it("an email", async () => {
        const cfg = config({ type: "email", smtp: { host: "mail.test", from: "a@test", to: "b@test" } });
        sendMailMock.mockReset().mockRejectedValue(Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNECTION" }));
        await fill(cfg);
        sendMailMock.mockClear().mockResolvedValue({});
        at(5);
        await round(cfg);
        const mails = sendMailMock.mock.calls.map((c) => c[0].text as string);
        expect(mails.flatMap(found)).toEqual(names);
        expect(mails).toHaveLength(2);
      });
    });

    it("keeps what goes in the next message until that one is taken", async () => {
      const cfg = config({ type: "pushover", token: "T", userKey: "U", rich: false });
      const names = Array.from({ length: 30 }, (_, i) => `Item ${i + 1} went wrong on the second shelf`);
      for (const title of names) await sendNotification(cfg, { title });
      const from = fetchMock.mock.calls.length;
      fetchMock.mockResolvedValueOnce(new Response(null, { status: 200 }));
      at(5);
      await round(cfg);
      const [first, second] = said(from);
      expect(said(from)).toHaveLength(2);
      const inFirst = names.filter((n) => first.includes(n));
      expect(second).toContain(names[inFirst.length]);
      expect((await pendingDeliveries()).map((p) => p.title)).toEqual(names.slice(inFirst.length));
    });

    it("says each thing an alert about several found", async () => {
      const cfg = config({ format: "discord" });
      await down("a", cfg);
      const facts = [{ label: "Problems", value: "pool one is DEGRADED\npool two is FAULTED\npool six is OFFLINE" }];
      const event: AlertEvent = {
        id: "nas|pool|",
        type: "warning",
        detail: "pool one is DEGRADED; pool two is FAULTED; pool six is OFFLINE",
        headline: "pool one is DEGRADED and 2 more",
        facts,
      };
      await dispatchAlerts(cfg, [{ event, subject: { kind: "integration", id: "nas", name: "NAS", url: "" } }], Date.now(), site);
      answer(204);
      at(5);
      await round(cfg);
      expect(embeds().at(-1)!.fields![1].value).toBe("Pool one is DEGRADED and 2 more\npool one is DEGRADED\npool two is FAULTED\npool six is OFFLINE");
    });

    it("sends alone only what was in the message that's refused", async () => {
      const cfg = config({ type: "pushover", token: "T", userKey: "U", rich: false });
      const names = Array.from({ length: 30 }, (_, i) => `Item ${i + 1} went wrong on the second shelf`);
      for (const title of names) await sendNotification(cfg, { title });
      const from = fetchMock.mock.calls.length;
      fetchMock.mockImplementation(async (_url: string, init: RequestInit) => new Response(null, { status: String(init.body).includes("Item+2+") ? 400 : 200 }));
      at(5);
      await round(cfg);
      const alone = said(from).filter((m) => !m.includes("\n"));
      expect(alone.length).toBeGreaterThan(3);
      expect(alone.length).toBeLessThan(names.length);
      expect(alone).toEqual(names.slice(0, alone.length));
      expect((await pendingDeliveries()).map((p) => p.title)).toEqual([names[1]]);
    });

    // The review of #1364: one timeout settled the whole backlog as failed.
    describe("when an Apprise server may or may not have passed it on", () => {
      const timedOut = () => fetchMock.mockRejectedValueOnce(Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" }));
      const apprise = () => config({ type: "apprise" });
      const wait = async (cfg: ReturnType<typeof config>, titles: string[]) => {
        for (const title of titles) await sendNotification(cfg, { title });
      };
      const waiting = async () => (await pendingDeliveries()).map((p) => p.title);

      it.each([
        ["a timeout", timedOut],
        ["a 424", () => fetchMock.mockResolvedValueOnce(new Response(null, { status: 424 }))],
      ])("sends it once more after %s, as one", async (_, fails) => {
        const cfg = apprise();
        await wait(cfg, ["One", "Two", "Three"]);
        const from = fetchMock.mock.calls.length;
        answer(200);
        fails();
        at(5);
        await round(cfg);
        expect(await waiting()).toEqual(["One", "Two", "Three"]);
        expect((await lines()).map(([, how]) => how)).toEqual(["retrying", "retrying", "retrying"]);
        at(10);
        await round(cfg);
        const [, again] = said(from);
        expect(said(from)).toHaveLength(2);
        for (const title of ["One", "Two", "Three"]) expect(again).toContain(title);
        expect(await waiting()).toEqual([]);
        expect((await lines()).map(([, how]) => how)).toEqual(["sent", "sent", "sent"]);
      });

      it("gives up on those it was sent twice for, and not on one that has joined them", async () => {
        const cfg = apprise();
        await wait(cfg, ["One", "Two"]);
        const from = fetchMock.mock.calls.length;
        timedOut();
        at(5);
        await round(cfg);
        await wait(cfg, ["Three"]);
        timedOut();
        at(10);
        await round(cfg);
        expect(await waiting()).toEqual(["Three"]);
        expect((await lines()).slice(1).map(([what, how]) => [what, how])).toEqual([
          ["Two", "failed"],
          ["One", "failed"],
        ]);
        answer(200);
        at(15);
        await round(cfg);
        expect(said(from)).toHaveLength(3);
        expect(await waiting()).toEqual([]);
      });

      it("keeps the order when there's more than one message's worth", async () => {
        const cfg = apprise();
        const names = Array.from({ length: 30 }, (_, i) => `Item${String(i + 1).padStart(2, "0")} went wrong`);
        await wait(cfg, names);
        const from = fetchMock.mock.calls.length;
        fetchMock.mockImplementation(async () => new Response(null, { status: 200 }));
        timedOut();
        at(5);
        await round(cfg);
        expect(said(from)).toHaveLength(1);
        at(10);
        await round(cfg);
        expect(said(from).slice(1).flatMap((m) => names.filter((n) => m.includes(n)))).toEqual(names);
      });

      it("keeps one that was kept until it's known to have gone", async () => {
        const cfg = apprise();
        answer(404);
        await wait(cfg, ["One", "Two"]);
        answer(200);
        await sendTestAlert(cfg, "hook", site);
        timedOut();
        at(1);
        await round(cfg);
        expect(await waiting()).toEqual(["One", "Two"]);
        at(2);
        await round(cfg);
        expect(await waiting()).toEqual([]);
        expect((await lines()).filter(([, how]) => how === "sent").map(([what]) => what)).toEqual(expect.arrayContaining(["One", "Two"]));
      });
    });

    it("leaves out what its quiet hours hold", async () => {
      const cfg = config({ format: "discord", quiet: { enabled: true, start: "15:04", end: "16:00", hold: ["outages"] } });
      await down("a", cfg);
      await down("b", cfg);
      await sendNotification(cfg, { title: "One" });
      await sendNotification(cfg, { title: "Two" });
      answer(204);
      at(5);
      await round(cfg);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(embeds()[1].fields).toMatchObject([{ value: "One" }, { value: "Two" }]);
      expect((await lines()).filter(([, how]) => how === "held").map(([what]) => what)).toEqual(["🔴 Beta is down", "🔴 Alpha is down"]);
      resetWebhookDigest();
    });

    it("still sends a webhook that takes JSON each alert, for the program that reads them", async () => {
      const cfg = config();
      await down("a", cfg);
      await down("b", cfg);
      answer(200);
      at(5);
      await round(cfg);
      expect(sent().slice(1)).toEqual(["🔴 Alpha is down", "🔴 Beta is down"]);
    });
  });

  // The review of #875's change, each as it was run.
  describe("what's kept, let go", () => {
    const off = (c: ReturnType<typeof config>) => ({ ...c, channels: c.channels.map((x) => ({ ...x, enabled: false })) });
    // A refused down for Alpha, its channel then put right.
    const refused = async (cfg = config()) => {
      answer(404);
      await processAlerts([{ id: "a", up: false }], apps, cfg, prior);
      answer(200);
      return cfg;
    };
    const next = (cfg: ReturnType<typeof config>, after = 1) => retryDeliveries(cfg, 5, Date.now() + after * MIN);

    it("says an app was down, not that it is, once it's back with no channel on", async () => {
      const cfg = await refused();
      for (const on of [off(cfg), { ...cfg, enabled: false }]) {
        await processAlerts([{ id: "a", up: true }], apps, on, prior);
        await next(on);
        expect(await pendingDeliveries()).toMatchObject([{ kept: true, title: expect.stringMatching(/^🟢 Alpha was down from /) }]);
      }
      await sendTestAlert(cfg, "hook");
      await next(cfg);
      expect(sent().at(-1)).toMatch(/^🟢 Alpha was down from /);
      expect(sent().filter((t) => t === "🔴 Alpha is down")).toHaveLength(1);
      expect(await pendingDeliveries()).toEqual([]);
    });

    it("keeps the note while its own channel is off and another is on", async () => {
      const cfg = alertsSchema.parse({
        enabled: true,
        confirmations: 1,
        channels: [channel({ id: "hook", url: "https://hook.test" }), channel({ id: "other", url: "https://other.test" })],
      });
      fetchMock.mockImplementation(async (url: string | URL) => new Response("", { status: String(url).includes("hook.test") ? 404 : 200 }));
      await processAlerts([{ id: "a", up: false }], apps, cfg, prior);
      const half = { ...cfg, channels: cfg.channels.map((c) => ({ ...c, enabled: c.id === "other" })) };
      await processAlerts([{ id: "a", up: true }], apps, half, prior);
      await next(half);
      expect(await pendingDeliveries()).toMatchObject([{ channel: "hook", kept: true }]);
      // On again, it's tried by itself.
      answer(200);
      await next(cfg, 2);
      expect(sent().at(-1)).toMatch(/^🟢 Alpha was down from /);
      expect(await pendingDeliveries()).toEqual([]);
    });

    it("drops one about an app no longer monitored", async () => {
      const cfg = await refused();
      await forgetUnchecked(new Set(["a", "b"]));
      expect(await pendingDeliveries()).toHaveLength(1);
      await forgetUnchecked(new Set(["b"]));
      expect(await pendingDeliveries()).toEqual([]);
      expect(cfg.channels).toHaveLength(1);
    });

    it("drops a warning that has cleared", async () => {
      const cfg = config();
      await processAlerts([{ id: "a", up: true }], apps, cfg, prior);
      answer(404);
      await processAlerts([{ id: "a", up: true, warning: "Certificate expires in 6 days" }], apps, cfg, prior);
      expect(await pendingDeliveries()).toHaveLength(1);
      answer(200);
      await processAlerts([{ id: "a", up: true }], apps, cfg, prior);
      expect(await pendingDeliveries()).toEqual([]);
    });

    it("goes out once the channel is switched on, when the test came first, and says so", async () => {
      const cfg = await refused();
      const { results } = await sendTestAlert(off(cfg), "hook");
      expect(results[0].detail).toMatch(/ · the alert waiting for it goes out once it's switched on$/);
      await next(off(cfg));
      expect(sent()).toHaveLength(2);
      await next(cfg, 180);
      expect(sent().at(-1)).toBe("🔴 Alpha is down");
      expect(await pendingDeliveries()).toEqual([]);
    });

    it("waits for alerts to be switched on, all of them being off", async () => {
      const cfg = await refused();
      const { results } = await sendTestAlert({ ...cfg, enabled: false }, "hook");
      expect(results[0].detail).toMatch(/ · the alert waiting for it goes out once alerts are switched on$/);
      await next({ ...cfg, enabled: false });
      expect(await pendingDeliveries()).toHaveLength(1);
      await next(cfg, 2);
      expect(await pendingDeliveries()).toEqual([]);
    });

    // The try-out's: with no test sent, it stayed behind the ones after it,
    // and nothing said so.
    it("goes out once another alert gets through, with no test", async () => {
      const cfg = await refused();
      await processAlerts([{ id: "b", up: false }], apps, cfg, prior);
      expect(sent().at(-1)).toBe("🔴 Beta is down");
      await next(cfg);
      expect(sent().at(-1)).toBe("🔴 Alpha is down");
      expect(await pendingDeliveries()).toEqual([]);
    });

    it("says when the outage began as the history has it, not when its alert went", async () => {
      const cfg = await refused();
      const site = { title: "Home", timeZone: "UTC", timeFormat: "24h" as const };
      const began = new Date(Date.now() - 6 * MIN).toISOString().slice(11, 16);
      await processAlerts([{ id: "a", up: true }], apps, cfg, prior, site, new Map([["a", 360]]));
      // With its date, in the first minutes of a day.
      expect((await pendingDeliveries())[0].title).toMatch(new RegExp(`from (\\w+ \\d+, )?${began} to `));
    });

    // A second review's, of the change as it was then. One a server always
    // failed went back to the head of the queue at every success, and held
    // the channel up for an hour each time.
    for (const status of [400, 403, 500]) {
      it(`gives up on one the channel answers ${status} while it takes others, holding up nothing and raising no alarm`, async () => {
        const cfg = config();
        fetchMock.mockImplementation(async (_url: string, init: RequestInit) => new Response("", { status: String(init.body).includes("Odd event") ? status : 200 }));
        const bodies = () => fetchMock.mock.calls.map((c) => String((c[1] as RequestInit).body));
        const odd = () => bodies().filter((t) => t.includes("Odd event")).length;
        await sendNotification(cfg, { title: "Odd event" });
        // Its hour, for one that may pass.
        await next(cfg, 61);
        expect(await pendingDeliveries()).toMatchObject([{ kept: true }]);
        const before = odd();
        // One that may pass is tried a second time each round.
        const each = status === 500 ? 2 : 1;
        for (let i = 1; i <= 5; i++) {
          await sendNotification(cfg, { title: `Event ${i}` });
          expect(bodies().at(-1)).toContain(`Event ${i}`);
          await next(cfg, 61 + 3 * i);
          await next(cfg, 62 + 3 * i);
          await next(cfg, 63 + 3 * i);
          // The one that got through leads, so nothing says the channel fails.
          expect((await deliveryLogs(["hook"])).hook.recent[0]).toMatchObject({ outcome: "sent", what: `Event ${i}` });
          expect(odd()).toBe(before + Math.min(i * each, 2 * each + 1));
        }
        expect(await pendingDeliveries()).toEqual([]);
        const line = (await deliveryLogs(["hook"])).hook.recent.at(-1);
        expect(line).toMatchObject({ what: "Odd event", outcome: "dropped", detail: `HTTP ${status}, though others got through` });
        expect(line).not.toHaveProperty("kept");
      });
    }

    it("doesn't say an app recovered once it's down again", async () => {
      const cfg = config();
      answer(200);
      await processAlerts([{ id: "a", up: false }], apps, cfg, prior);
      answer(401);
      await processAlerts([{ id: "a", up: true }], apps, cfg, prior);
      expect(await pendingDeliveries()).toMatchObject([{ title: "🟢 Alpha recovered", kept: true }]);
      answer(200);
      await processAlerts([{ id: "a", up: false }], apps, cfg, prior);
      await next(cfg);
      expect(sent().at(-1)).toBe("🔴 Alpha is down");
      expect(await pendingDeliveries()).toEqual([]);
    });

    // The same, when both waited in the queue before the hour was up.
    it("doesn't keep a recovery given up on when the next outage is queued behind it", async () => {
      const cfg = config();
      const start = Date.now();
      const at = (min: number) => vi.setSystemTime(start + min * MIN);
      vi.useFakeTimers({ toFake: ["Date"], now: start });
      try {
        answer(200);
        await processAlerts([{ id: "a", up: false }], apps, cfg, prior);
        answer(503);
        at(5);
        await processAlerts([{ id: "a", up: true }], apps, cfg, prior);
        at(30);
        await processAlerts([{ id: "a", up: false }], apps, cfg, prior);
        at(66);
        await retryDeliveries(cfg, 5, Date.now());
        answer(200);
        for (const min of [72, 73, 74]) {
          at(min);
          await retryDeliveries(cfg, 5, Date.now());
        }
      } finally {
        vi.useRealTimers();
      }
      expect(sent().at(-1)).toBe("🔴 Alpha is down");
      expect(await pendingDeliveries()).toEqual([]);
    });

    it("tries one again the next round when a busy channel put it off", async () => {
      const cfg = await refused();
      await sendTestAlert(cfg, "hook");
      answer(429);
      await next(cfg);
      expect(await pendingDeliveries()).toMatchObject([{ kept: true }]);
      answer(200);
      await next(cfg, 2);
      expect(sent().at(-1)).toBe("🔴 Alpha is down");
      expect(await pendingDeliveries()).toEqual([]);
      // Not for good, when the channel is down again.
      answer(404);
      await processAlerts([{ id: "b", up: false }], apps, cfg, prior);
      answer(200);
      await sendTestAlert(cfg, "hook");
      answer(503);
      const already = sent().length;
      for (let i = 3; i < 10; i++) await next(cfg, i);
      expect(sent()).toHaveLength(already + 2);
      expect(await pendingDeliveries()).toHaveLength(1);
    });

    it("says an app is down again, after an outage whose end only its note told", async () => {
      const cfg = await refused();
      await processAlerts([{ id: "a", up: true }], apps, off(cfg), prior);
      await processAlerts([{ id: "a", up: false }], apps, off(cfg), prior);
      await processAlerts([{ id: "a", up: false }], apps, cfg, prior);
      expect(sent().at(-1)).toBe("🔴 Alpha is down");
      await next(cfg);
      expect(sent().at(-1)).toMatch(/^🟢 Alpha was down from /);
      expect(await pendingDeliveries()).toEqual([]);
    });

    it("keeps the note of an outage that's over when the next begins", async () => {
      const cfg = await refused();
      answer(404);
      await processAlerts([{ id: "a", up: true }], apps, cfg, prior);
      await next(cfg);
      await processAlerts([{ id: "a", up: false }], apps, cfg, prior);
      expect((await pendingDeliveries()).map((p) => p.title)).toEqual([expect.stringMatching(/^🟢 Alpha was down from /), "🔴 Alpha is down"]);
    });

    // A restart that finds no recent checks doesn't know the app was down.
    it("says an app was down, or says it's down once, after a stop too long to remember it", async () => {
      const forgotten = () => delete (globalThis as { __ctrlcenterAlertState?: unknown }).__ctrlcenterAlertState;
      const cfg = await refused();
      forgotten();
      await processAlerts([{ id: "a", up: true }, { id: "b", up: false }], apps, cfg, new Map());
      await next(cfg);
      expect(sent().slice(1)).toEqual(["🔴 Beta is down", expect.stringMatching(/^🟢 Alpha was down from /)]);
      expect(await pendingDeliveries()).toEqual([]);
      // Still down on return.
      answer(404);
      await processAlerts([{ id: "a", up: false }], apps, cfg, prior);
      forgotten();
      answer(200);
      const already = sent().length;
      await processAlerts([{ id: "a", up: false }], apps, cfg, new Map());
      await next(cfg);
      expect(sent().slice(already)).toEqual(["🔴 Alpha is down"]);
      expect(await pendingDeliveries()).toEqual([]);
    });

    it("drops only the warning that cleared, of an integration with several", async () => {
      const cfg = config();
      const nas = { kind: "integration" as const, id: "nas", name: "TrueNAS", url: "" };
      const say = (type: "warning" | "cleared", id: string, detail: string, covers?: string[]) =>
        dispatchAlerts(cfg, [{ event: { id, type, detail, ...(covers ? { covers } : {}) }, subject: nas }]);
      answer(404);
      await say("warning", "nas|pool|tank", "Pool tank is degraded");
      await say("warning", "nas|update|", "An update is ready");
      await say("warning", "nas|disk|", "sda is hot; sdb is hot", ["nas|disk|sda", "nas|disk|sdb"]);
      answer(200);
      const left = async () => (await pendingDeliveries()).map((p) => p.title.replace(/^\S+ TrueNAS: /, ""));
      await say("cleared", "nas|update|", "Up to date");
      expect(await left()).toEqual(["Pool tank is degraded", "sda is hot; sdb is hot"]);
      // One message about two goes once both have cleared.
      await say("cleared", "nas|disk|sda", "sda has cooled down");
      expect(await left()).toHaveLength(2);
      await say("cleared", "nas|disk|sdb", "sdb has cooled down");
      expect(await left()).toEqual(["Pool tank is degraded"]);
      await next(cfg);
      expect(sent().at(-1)).toContain("Pool tank is degraded");
      // Good news about two goes once one of them is bad again.
      answer(404);
      await say("cleared", "nas|disk|", "sda has cooled down; sdb has cooled down", ["nas|disk|sda", "nas|disk|sdb"]);
      expect(await left()).toHaveLength(1);
      answer(200);
      await say("warning", "nas|disk|sda", "sda is hot");
      expect(await left()).toEqual([]);
    });

    it("drops a warning that went without a word, after a failed check", async () => {
      const cfg = config();
      answer(404);
      const strict = { ...cfg, confirmations: 3 };
      await processAlerts([{ id: "a", up: true, warning: "Certificate expires in 6 days" }], apps, strict, prior);
      await processAlerts([{ id: "a", up: false }], apps, strict, prior);
      expect(await pendingDeliveries()).toHaveLength(1);
      await processAlerts([{ id: "a", up: true }], apps, strict, prior);
      expect(await pendingDeliveries()).toEqual([]);
    });

    it("drops a widget's warning once it has gone past critical and back", async () => {
      const cfg = config();
      const disk = { kind: "widget" as const, id: "disk", name: "Disk", url: "" };
      const say = (type: "warning" | "down" | "up", detail: string) => dispatchAlerts(cfg, [{ event: { id: "disk", type, detail }, subject: disk }]);
      answer(404);
      await say("warning", "85 % (warn ≥ 80)");
      answer(200);
      await say("down", "95 % (critical ≥ 90)");
      await say("up", "20 %, back under 80");
      await next(cfg);
      expect(sent().slice(1)).toEqual(["🔴 Disk: 95 % (critical ≥ 90)", "🟢 Disk: 20 %, back under 80"]);
      expect(await pendingDeliveries()).toEqual([]);
      // One it never heard of says where the number stands since: it may
      // still be past its warning, and says nothing more until it moves.
      answer(404);
      await say("down", "95 % (critical ≥ 90)");
      answer(200);
      await say("up", "85 %, back under 90");
      await next(cfg);
      expect(sent().at(-1)).toMatch(/^🟢 Disk was down from .+ to .+: 85 %, back under 90$/);
    });

    it("tells of an outage once when it ended with the channels off, and the others of its end", async () => {
      const cfg = alertsSchema.parse({
        enabled: true,
        confirmations: 1,
        channels: [channel({ id: "hook", url: "https://hook.test" }), channel({ id: "other", url: "https://other.test" })],
      });
      fetchMock.mockImplementation(async (url: string | URL) => new Response("", { status: String(url).includes("hook.test") ? 404 : 200 }));
      await processAlerts([{ id: "a", up: false }], apps, cfg, prior);
      await processAlerts([{ id: "a", up: true }], apps, off(cfg), prior);
      await processAlerts([{ id: "a", up: true }], apps, off(cfg), prior);
      answer(200);
      fetchMock.mockClear();
      await processAlerts([{ id: "a", up: true }], apps, cfg, prior);
      await next(cfg);
      const to = (host: string) => sent().filter((_, i) => String(fetchMock.mock.calls[i][0]).includes(host));
      expect(to("hook.test")).toEqual([expect.stringMatching(/^🟢 Alpha was down from /)]);
      expect(to("other.test")).toEqual(["🟢 Alpha recovered"]);
    });

    it("waits out quiet hours set to send nothing", async () => {
      const now = Date.now();
      const hhmm = (ms: number) => new Date(ms).toISOString().slice(11, 16);
      const cfg = config({ quiet: { enabled: true, start: hhmm(now + 2 * MIN), end: hhmm(now + 60 * MIN), hold: ["outages"], drop: true } });
      await refused(cfg);
      await processAlerts([{ id: "a", up: true }], apps, cfg, prior);
      await next(cfg, 5);
      expect(sent()).toHaveLength(1);
      expect(await pendingDeliveries()).toMatchObject([{ kept: true }]);
      await next(cfg, 62);
      expect(sent().at(-1)).toMatch(/^🟢 Alpha was down from /);
      expect(await pendingDeliveries()).toEqual([]);
    });

    // Its line said "waiting" for good once the note itself had gone.
    it("says of a note what its channel answered, whether it's still kept or not", async () => {
      const cfg = await refused();
      await processAlerts([{ id: "a", up: true }], apps, off(cfg), prior);
      const line = async () => (await deliveryLogs(["hook"])).hook.recent;
      expect(await line()).toMatchObject([{ what: expect.stringMatching(/^🟢 Alpha was down from /), outcome: "failed", detail: "HTTP 404", kept: true }]);
      await forgetUnchecked(new Set());
      expect(await line()).toMatchObject([{ outcome: "failed", detail: "HTTP 404" }]);
      expect((await line())[0]).not.toHaveProperty("kept");
    });

    it("tries one a test made due in the last minute of its hour", async () => {
      const cfg = config();
      await processAlerts([{ id: "a", up: false }], apps, cfg, prior);
      answer(200);
      await sendTestAlert(cfg, "hook");
      await next(cfg, 61);
      await next(cfg, 62);
      expect(sent().at(-1)).toBe("🔴 Alpha is down");
      expect(await pendingDeliveries()).toEqual([]);
    });

    it("stays due when a test gets through while it's being tried at the old address", async () => {
      const cfg = config();
      await processAlerts([{ id: "a", up: false }], apps, cfg, prior);
      let release: (r: Response) => void = () => {};
      fetchMock.mockImplementationOnce(() => new Promise<Response>((r) => (release = r)));
      const round = next(cfg, 5);
      await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
      answer(200);
      await sendTestAlert(cfg, "hook");
      release(new Response("", { status: 404 }));
      await round;
      expect(await pendingDeliveries()).toEqual([{ channel: "hook", title: "🔴 Alpha is down", tries: 2 }]);
      await next(cfg, 6);
      expect(await pendingDeliveries()).toEqual([]);
    });

    // The down had gone, and its note went with it: the channel never heard
    // the app was back.
    it("still says an app is back when its down gets through just as it is", async () => {
      const cfg = config();
      await processAlerts([{ id: "a", up: false }], apps, cfg, prior);
      let release: (r: Response) => void = () => {};
      fetchMock.mockImplementationOnce(() => new Promise<Response>((r) => (release = r)));
      const round = next(cfg, 5);
      await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
      answer(200);
      await processAlerts([{ id: "a", up: true }], apps, cfg, prior);
      release(new Response("", { status: 200 }));
      await round;
      expect(sent().at(-1)).toMatch(/^🟢 Alpha was down from /);
      expect(await pendingDeliveries()).toEqual([]);
    });
  });

  it("doesn't keep what some may already have: an Apprise 424", async () => {
    answer(424);
    const apprise = alertsSchema.parse({
      enabled: true,
      confirmations: 1,
      channels: [channel({ id: "ap", type: "apprise", url: "https://apprise.test/notify/home" })],
    });
    await processAlerts([{ id: "b", up: false }], apps, apprise, prior);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(await pendingDeliveries()).toEqual([]);
    // Nor on a later try, and its line doesn't say it is.
    answer(503);
    await processAlerts([{ id: "a", up: false }], apps, apprise, prior);
    answer(424);
    await retryDeliveries(apprise, 5, Date.now() + 5 * MIN);
    expect(await pendingDeliveries()).toEqual([]);
    expect((await deliveryLogs(["ap"])).ap.recent[0]).not.toHaveProperty("kept");
  });

  it("doesn't try an alert to a port fetch refuses again: it fails at once, saying why (#754)", async () => {
    fetchMock.mockRejectedValue(Object.assign(new TypeError("fetch failed"), { cause: new Error("bad port") }));
    await processAlerts([{ id: "a", up: false }], apps, config({ url: "http://127.0.0.1:9/" }), prior);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(await pendingDeliveries()).toEqual([{ channel: "hook", title: "🔴 Alpha is down", tries: 1, kept: true }]);
    expect(warn.mock.calls[0][1]).not.toHaveProperty("then");
    // The reason stays plain, and the advice is in the channel's own detail:
    // the URL with the port in it is the one this reader can change (#974).
    const [record] = (await deliveryLogs(["hook"])).hook?.recent ?? [];
    expect(record?.outcome).toBe("failed");
    expect(record?.detail).toBe("Port not allowed for web requests (127.0.0.1:9). Enter its URL again, with another port.");
  });

  // #1373: it was tried for an hour from its first try, whether or not
  // CtrlCenter ran, so a stop of an hour threw it away untried.
  it("leaves a stop out of a member's email's hour, for a day", async () => {
    const mailer = config().channels[0];
    const ch = memberChannel(mailer, "sam", "sam@example.com", { enabled: false, start: "22:00", end: "07:00" });
    const off = { ...config(), enabled: false };
    const mail = (title: string) => emailMember(ch, { title }, { at: Date.now(), timeZone: "UTC", timeFormat: "12h", siteTitle: "Home" });
    // Each in a process of its own, as the poller's first round counts it.
    const later = async (min: number) => {
      vi.resetModules();
      const next = await import("./alerts");
      await next.retryDeliveries(off, 5, Date.now() + min * MIN, "UTC", [ch]);
      return next;
    };
    await mail("Movie night");
    expect(await pendingDeliveries()).toEqual([{ channel: "member:sam", title: "Movie night", tries: 1 }]);
    const next = await later(3 * 60);
    expect((await pendingDeliveries()).map((p) => p.tries)).toEqual([2]);
    // It has the rest of its hour.
    await next.retryDeliveries(off, 5, Date.now() + (3 * 60 + 40) * MIN, "UTC", [ch]);
    expect((await pendingDeliveries()).map((p) => p.tries)).toEqual([3]);
    await next.retryDeliveries(off, 5, Date.now() + (4 * 60 + 5) * MIN, "UTC", [ch]);
    expect(await pendingDeliveries()).toEqual([]);
    // One the first round queues of its own doesn't stand for the stop.
    await mail("Backup is down");
    vi.resetModules();
    const third = await import("./alerts");
    const start = Date.now() + 3 * 60 * MIN;
    await third.countStops(5, start);
    await third.emailMember(ch, { title: "Backup is back up" }, { at: start, timeZone: "UTC", timeFormat: "12h", siteTitle: "Home" });
    await third.retryDeliveries(off, 5, start, "UTC", [ch]);
    expect((await pendingDeliveries()).map((p) => p.title)).toEqual(["Backup is down", "Backup is back up"]);
    await third.retryDeliveries(off, 5, start + 2 * 60 * MIN, "UTC", [ch]);
    expect(await pendingDeliveries()).toEqual([]);
    // One from the day before is late for an email.
    await mail("Old news");
    fetchMock.mockClear();
    await later(25 * 60);
    expect(await pendingDeliveries()).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("gives up an hour after it was first meant to go out, saying so", async () => {
    const cfg = config();
    await processAlerts([{ id: "a", up: false }], apps, cfg, prior);
    await retryDeliveries(cfg, 5, Date.now() + 61 * MIN);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    // Nothing's tried any more, so what stands is said (#1497).
    expect(warn.mock.calls.at(-1)).toEqual(["alert channel still failing", { channel: "Webhook", host: "hook.test", reason: "HTTP 503", waiting: 1, for: "1h 1m" }]);
    expect((await deliveryLogs(["hook"])).hook.recent[0]).toMatchObject({ outcome: "failed", detail: "after an hour: HTTP 503", kept: true });
    // It isn't tried again by itself, and goes out after a test: the address
    // may be the trouble, a name nobody finds as much as a page not found.
    expect(await pendingDeliveries()).toEqual([{ channel: "hook", title: "🔴 Alpha is down", tries: 1, kept: true }]);
    await retryDeliveries(cfg, 5, Date.now() + 90 * MIN);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    answer(200);
    await sendTestAlert(cfg, "hook");
    await retryDeliveries(cfg, 5, Date.now() + 91 * MIN);
    expect(sent().at(-1)).toBe("🔴 Alpha is down");
    expect(await pendingDeliveries()).toEqual([]);
  });

  // #1497: a line for each alert that waited, and one for each given up on.
  it("says a mail server that can't be reached once, then hourly with how many wait, then that it's over", async () => {
    const start = Date.UTC(2026, 11, 30, 8);
    vi.useFakeTimers({ toFake: ["Date"], now: start });
    const smtp = { host: "smtp.example.com", port: 587, from: "a@x.test", to: "b@y.test" };
    const cfg = alertsSchema.parse({ enabled: true, confirmations: 1, channels: [channel({ id: "mail", type: "email", name: "Mail", smtp })] });
    const sam = memberChannel(cfg.channels[0], "sam", "sam@example.com", { enabled: false, start: "22:00", end: "07:00" });
    sendMailMock.mockReset().mockRejectedValue(Object.assign(new Error("connect ECONNREFUSED"), { code: "ESOCKET", originalCode: "ECONNREFUSED" }));
    const info = vi.mocked(log.info);
    const lines = () => [...warn.mock.calls, ...info.mock.calls].filter(([m]) => m !== "alert firing");
    try {
      await emailMember(sam, { title: "Movie night" }, { at: start, timeZone: "UTC", timeFormat: "12h", siteTitle: "Home" });
      // Eighteen more in an hour and a half, tried each minute.
      for (let min = 0; min < 90; min++) {
        if (min % 5 === 0) await sendNotification(cfg, { title: `Event ${min}` });
        vi.setSystemTime(start + (min + 1) * MIN);
        await retryDeliveries(cfg, 1, Date.now(), "UTC", [sam]);
      }
      const reason = "Connection refused (smtp.example.com:587)";
      expect(lines()).toEqual([
        ["mail server failed", { host: "smtp.example.com", reason, then: "will try again for up to an hour" }],
        ["mail server still failing", { host: "smtp.example.com", reason, waiting: 12, for: "1h" }],
      ]);
      sendMailMock.mockResolvedValue({});
      for (let min = 91; min < 95; min++) {
        vi.setSystemTime(start + min * MIN);
        await retryDeliveries(cfg, 1, Date.now(), "UTC", [sam]);
      }
      expect(await pendingDeliveries()).toEqual([]);
      expect(lines().slice(2)).toEqual([["mail server works again", { host: "smtp.example.com", after: "1h 31m" }]]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("says each time a channel that worked again stops, and that a fixed address is over", async () => {
    const info = vi.mocked(log.info);
    const said = () => [...warn.mock.calls, ...info.mock.calls].map(([m]) => m).filter((m) => String(m).startsWith("alert channel"));
    answer(404);
    await sendNotification(config(), { title: "One" });
    await sendNotification(config(), { title: "Two" });
    expect(said()).toEqual(["alert channel failed"]);
    answer(200);
    await sendTestAlert(config({ url: "https://moved.test" }), "hook");
    expect(info.mock.calls.at(-1)?.[0]).toBe("alert channel works again");
    answer(404);
    await sendNotification(config(), { title: "Three" });
    expect(said().filter((m) => m === "alert channel failed")).toHaveLength(2);
  });

  it("drops a queue whose channel has gone", async () => {
    await processAlerts([{ id: "a", up: false }], apps, config(), prior);
    await retryDeliveries(alertsSchema.parse({ enabled: true, channels: [] }), 5, Date.now() + 5 * MIN);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(await pendingDeliveries()).toEqual([]);
  });

  it("keeps a relayed event the same way", async () => {
    const cfg = config();
    await sendNotification(cfg, { title: "Sonarr imported The Bear" });
    expect(await pendingDeliveries()).toEqual([{ channel: "hook", title: "Sonarr imported The Bear", tries: 1 }]);
    answer(200);
    await retryDeliveries(cfg, 5, Date.now() + 5 * MIN);
    expect(await pendingDeliveries()).toEqual([]);
  });

  // What a retry still has to respect (#655).
  const alpha = { kind: "app" as const, id: "a", name: "Alpha", url: "" };
  const hhmm = (ms: number) => new Date(ms).toISOString().slice(11, 16);

  it("drops a queued alert once alerts are switched off", async () => {
    await processAlerts([{ id: "a", up: false }], apps, config(), prior);
    expect(await pendingDeliveries()).toHaveLength(1);
    answer(200);
    await retryDeliveries({ ...config(), enabled: false }, 5, Date.now() + 5 * MIN);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(await pendingDeliveries()).toEqual([]);
  });

  it("drops a queued alert the channel no longer takes", async () => {
    await processAlerts([{ id: "a", up: false }], apps, config(), prior);
    answer(200);
    await retryDeliveries(config({ apps: ["b"] }), 5, Date.now() + 5 * MIN);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(await pendingDeliveries()).toEqual([]);
  });

  it("holds a retry for the channel's quiet hours, or drops it when they're set to", async () => {
    const at = Date.now() + 5 * MIN;
    const quiet = (drop: boolean) => ({ quiet: { enabled: true, start: hhmm(at - 2 * MIN), end: hhmm(at + 60 * MIN), hold: ["outages"], drop } });
    // Failed before the window opened; tried again inside it.
    await processAlerts([{ id: "a", up: false }], apps, config(quiet(false)), prior);
    expect(await pendingDeliveries()).toHaveLength(1);
    answer(200);
    await retryDeliveries(config(quiet(false)), 5, at);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(await pendingDeliveries()).toEqual([]);
    expect(pendingHeld()).toEqual([expect.objectContaining({ channel: "hook" })]);

    answer(503);
    await processAlerts([{ id: "b", up: false }], apps, config(quiet(true)), prior);
    answer(200);
    await retryDeliveries(config(quiet(true)), 5, at);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(await pendingDeliveries()).toEqual([]);
    resetWebhookDigest();
  });

  it("doesn't send an Apprise message again after a timeout, as Apprise may have passed it on", async () => {
    fetchMock.mockRejectedValue(Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" }));
    const apprise = alertsSchema.parse({ enabled: true, confirmations: 1, channels: [channel({ id: "ap", type: "apprise", url: "https://apprise.test/notify/home" })] });
    await processAlerts([{ id: "a", up: false }], apps, apprise, prior);
    expect(await pendingDeliveries()).toEqual([]);
    // A webhook that timed out is tried again.
    await processAlerts([{ id: "b", up: false }], apps, config(), prior);
    expect(await pendingDeliveries()).toEqual([{ channel: "hook", title: "🔴 Beta is down", tries: 1 }]);
  });

  it("sends a channel's deliveries one at a time, so a later one can't overtake one that fails", async () => {
    let release!: (r: Response) => void;
    fetchMock.mockImplementationOnce(() => new Promise<Response>((r) => (release = r)));
    const cfg = config();
    const first = dispatchAlerts(cfg, [{ event: { id: "a", type: "down" }, subject: alpha }]);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const second = dispatchAlerts(cfg, [{ event: { id: "b", type: "down" }, subject: { ...alpha, id: "b", name: "Beta" } }]);
    await new Promise((r) => setTimeout(r, 20));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    release(new Response(null, { status: 503 }));
    await Promise.all([first, second]);
    // The second waited, saw the first kept to try again, and queued behind it.
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect((await pendingDeliveries()).map((p) => p.title)).toEqual(["🔴 Alpha is down", "🔴 Beta is down"]);
  });

  it("makes a widget's down one note when it recovers before the channel got it, as an app's", async () => {
    const gauge = { kind: "widget" as const, id: "disk", name: "Disk", url: "" };
    const cfg = config();
    await dispatchAlerts(cfg, [{ event: { id: "disk", type: "down" }, subject: gauge }]);
    await dispatchAlerts(cfg, [{ event: { id: "disk", type: "up" }, subject: gauge }]);
    const pending = await pendingDeliveries();
    expect(pending).toHaveLength(1);
    expect(pending[0].title).toMatch(/was down from/);
  });
});

// #567: each channel's recent deliveries, kept in alert-state.json: what it
// was sent and what became of each, one line per delivery however many tries
// it takes, and the alerts it skipped and why.
describe("each channel's recent deliveries (#567)", () => {
  const MIN = 60_000;
  const apps = [
    { id: "a", name: "Alpha", url: "" },
    { id: "b", name: "Beta", url: "" },
  ];
  const prior = new Map([
    ["a", 0],
    ["b", 0],
  ]);
  let dir: string;
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    delete (globalThis as { __ctrlcenterAlertState?: unknown }).__ctrlcenterAlertState;
    resetAlertState();
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "ctrl-sent-"));
    vi.stubEnv("CONFIG_PATH", path.join(dir, "config.yaml"));
    fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);
    vi.spyOn(log, "warn").mockImplementation(() => undefined);
    vi.spyOn(log, "info").mockImplementation(() => undefined);
  });
  afterEach(async () => {
    await alertStateSaved();
    resetAlertState();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const lines = async (id: string, list: "recent" | "skipped" = "recent") =>
    ((await deliveryLogs([id]))[id]?.[list] ?? []).map((e) => `${e.what} | ${e.outcome} | ${e.detail}`);

  it("records what each channel was sent, and why each other one skipped it", async () => {
    const config = alertsSchema.parse({
      enabled: true,
      confirmations: 1,
      channels: [
        channel({ id: "all", url: "https://all.test" }),
        channel({ id: "off", url: "https://off.test", enabled: false }),
        channel({ id: "noUp", url: "https://noup.test", onRecovery: false }),
        channel({ id: "onlyB", url: "https://b.test", apps: ["b"] }),
        channel({ id: "unset", url: "" }),
      ],
    });
    await processAlerts([{ id: "a", up: false }], apps, config, prior);
    await processAlerts([{ id: "a", up: true }], apps, config, prior);
    expect(await lines("all")).toEqual(["🟢 Alpha recovered | sent | HTTP 204", "🔴 Alpha is down | sent | HTTP 204"]);
    expect(await lines("off", "skipped")).toEqual(["🟢 Alpha recovered | skipped | switched off", "🔴 Alpha is down | skipped | switched off"]);
    expect(await lines("noUp", "skipped")).toEqual(["🟢 Alpha recovered | skipped | doesn't send recoveries"]);
    expect(await lines("onlyB", "skipped")).toEqual(["🟢 Alpha recovered | skipped | narrowed to others", "🔴 Alpha is down | skipped | narrowed to others"]);
    expect(await lines("unset", "skipped")).toHaveLength(2);
    expect((await lines("unset", "skipped"))[0]).toMatch(/not set up yet$/);
  });

  it("keeps one line per delivery, however many tries it takes, through a restart", async () => {
    const config = alertsSchema.parse({ enabled: true, confirmations: 1, channels: [channel({ id: "hook", url: "https://hook.test" })] });
    fetchMock.mockResolvedValue(new Response(null, { status: 503 }));
    await processAlerts([{ id: "a", up: false }], apps, config, prior);
    expect(await lines("hook")).toEqual(["🔴 Alpha is down | retrying | HTTP 503; trying again for up to an hour"]);
    await retryDeliveries(config, 5, Date.now() + 5 * MIN);
    expect(await lines("hook")).toEqual(["🔴 Alpha is down | retrying | HTTP 503 on try 2; trying again"]);
    await alertStateSaved();
    resetAlertState();
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
    await retryDeliveries(config, 5, Date.now() + 10 * MIN);
    expect(await lines("hook")).toEqual(["🔴 Alpha is down | sent | HTTP 204 on try 3, 10 min late"]);
  });

  it("names a refusal, and the note that took a down's place", async () => {
    const config = alertsSchema.parse({ enabled: true, confirmations: 1, channels: [channel({ id: "hook", url: "https://hook.test" })] });
    fetchMock.mockResolvedValue(new Response(null, { status: 404 }));
    await processAlerts([{ id: "b", up: false }], apps, config, prior);
    expect(await lines("hook")).toEqual(["🔴 Beta is down | failed | HTTP 404"]);
    fetchMock.mockResolvedValue(new Response(null, { status: 503 }));
    await processAlerts([{ id: "a", up: false }], apps, config, prior);
    await processAlerts([{ id: "a", up: true }], apps, config, prior);
    const [note] = await lines("hook");
    expect(note).toMatch(/^🟢 Alpha was down from .+ \| waiting \| one note in place of its down alert, which hadn't gone out \(HTTP 503\)$/);
  });

  it("keeps the last 20 deliveries and, apart, the last 10 skips", async () => {
    const many = Array.from({ length: 25 }, (_, i) => ({ id: `app${i}`, name: `App ${i}`, url: "" }));
    const config = alertsSchema.parse({
      enabled: true,
      confirmations: 1,
      channels: [channel({ id: "hook", url: "https://hook.test" }), channel({ id: "few", url: "https://few.test", apps: ["none"] })],
    });
    await processAlerts(
      many.map((a) => ({ id: a.id, up: false })),
      many,
      config,
      new Map(many.map((a) => [a.id, 0]))
    );
    expect(await lines("hook")).toHaveLength(20);
    expect(await lines("few", "skipped")).toHaveLength(10);
    expect(await lines("few")).toEqual([]);
  });

  it("puts a line that changed at the top, so a dropped retry isn't hidden under a later event (#655)", async () => {
    const { recordDelivery } = await import("./delivery-log");
    await recordDelivery("hook", { at: 1, what: "Alpha is down", outcome: "retrying", detail: "HTTP 503", ref: "r1" });
    await recordDelivery("hook", { at: 2, what: "Sonarr: grabbed", outcome: "held", detail: "quiet hours" });
    await recordDelivery("hook", { at: 3, what: "Alpha is down", outcome: "dropped", detail: "after an hour: HTTP 503", ref: "r1" });
    expect(await lines("hook")).toEqual(["Alpha is down | dropped | after an hour: HTTP 503", "Sonarr: grabbed | held | quiet hours"]);
  });

  it("counts a quiet-hours drop as a skip the channel chose, not a delivery that went wrong (#655)", async () => {
    const now = Date.now();
    const hhmm = (ms: number) => new Date(ms).toISOString().slice(11, 16);
    const config = alertsSchema.parse({
      enabled: true,
      confirmations: 1,
      channels: [channel({ id: "hook", url: "https://hook.test", quiet: { enabled: true, start: hhmm(now - 60 * MIN), end: hhmm(now + 60 * MIN), hold: ["outages"], drop: true } })],
    });
    await processAlerts([{ id: "a", up: false }], apps, config, prior, { title: "Home", timeZone: "UTC", timeFormat: "12h" });
    expect(await lines("hook")).toEqual([]);
    expect(await lines("hook", "skipped")).toEqual(["🔴 Alpha is down | skipped | quiet hours, set to send nothing"]);
  });

  it("names the line of a delivery dropped with its channel (#655)", async () => {
    const config = alertsSchema.parse({ enabled: true, confirmations: 1, channels: [channel({ id: "hook", url: "https://hook.test" })] });
    fetchMock.mockResolvedValue(new Response(null, { status: 503 }));
    await processAlerts([{ id: "a", up: false }], apps, config, prior);
    await retryDeliveries({ ...config, channels: [{ ...config.channels[0], enabled: false }] }, 5, Date.now() + 5 * MIN);
    expect(await lines("hook")).toEqual(["🔴 Alpha is down | dropped | its channel was switched off"]);
  });

  // #753: so one that gets through after a fix says the channel works
  // again, on its row and on the Overview.
  it("logs a test and a sample as deliveries", async () => {
    const config = alertsSchema.parse({ channels: [channel({ id: "hook", url: "https://hook.test" })] });
    fetchMock.mockResolvedValue(new Response(null, { status: 401 }));
    await sendTestAlert(config, "hook");
    expect(await lines("hook")).toEqual(["Test alert | failed | HTTP 401"]);
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
    await sendTestAlert(config);
    await sendSampleNotification(settingsSchema.parse({ alerts: config }), "sonarr-import", "hook");
    const [sample, test] = await lines("hook");
    expect(test).toBe("Test alert | sent | HTTP 204");
    expect(sample).toMatch(/^Sample: .+ \| sent \| HTTP 204$/);
  });
});
