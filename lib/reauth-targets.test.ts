import { alertChannelSchema } from "./schema";
import { describe, it, expect } from "vitest";
import { newInstance, type WebhookButton, type WidgetInstance } from "./schema";
import { alertChannelChanges, alertChannelsChangeTarget, alertChannelsDivertSecurity, alertChannelsHoldSecurity, alertChannelsCredentialsChanged, alertChannelsRedirect, webhookButtonsChangeTarget, widgetsChangeTarget } from "./reauth-targets";

// Which saves re-point where a secret is sent, and so need a recent
// confirmation (#378).
const api = { ...newInstance("api", "api-1"), url: "http://nas.lan/stats", headers: [{ name: "Authorization", value: "Bearer ${NAS_TOKEN}" }] } as WidgetInstance;
const calendar = { ...newInstance("calendar", "cal-1"), url: "https://dav.lan/cal", username: "me", password: "pw" } as WidgetInstance;
const notes = { ...newInstance("notes", "notes-1"), content: "hi" } as WidgetInstance;

describe("widgetsChangeTarget", () => {
  const stored = [api, calendar, notes];

  it("passes edits that don't move a secret", () => {
    expect(widgetsChangeTarget(stored, stored)).toBe(false);
    expect(widgetsChangeTarget([{ ...api, title: "NAS", refresh: 120 } as WidgetInstance, calendar, notes], stored)).toBe(false);
    expect(widgetsChangeTarget([api, { ...calendar, count: 9 } as WidgetInstance, { ...notes, content: "bye" } as WidgetInstance], stored)).toBe(false);
    // Removing one never asks.
    expect(widgetsChangeTarget([notes], stored)).toBe(false);
  });

  it("flags an API widget's URL, method, headers or body", () => {
    for (const change of [
      { url: "https://evil.example/" },
      { method: "POST" },
      { headers: [{ name: "Authorization", value: "Bearer ${OTHER}" }] },
      { headers: [...(api as { headers: unknown[] }).headers, { name: "X-Leak", value: "${NAS_TOKEN}" }] },
      { body: "{}" },
    ]) {
      expect(widgetsChangeTarget([{ ...api, ...change } as WidgetInstance], stored)).toBe(true);
    }
  });

  it("flags a calendar's address or sign-in", () => {
    for (const change of [{ url: "https://evil.example/cal" }, { username: "you" }, { password: "x" }]) {
      expect(widgetsChangeTarget([{ ...calendar, ...change } as WidgetInstance], stored)).toBe(true);
    }
  });

  it("flags a new widget once it has a request or an address, not the palette's empty one", () => {
    expect(widgetsChangeTarget([...stored, newInstance("api", "api-2")], stored)).toBe(false);
    expect(widgetsChangeTarget([...stored, newInstance("calendar", "cal-2")], stored)).toBe(false);
    expect(widgetsChangeTarget([...stored, { ...newInstance("api", "api-2"), url: "http://x" } as WidgetInstance], stored)).toBe(true);
    expect(widgetsChangeTarget([...stored, { ...newInstance("calendar", "cal-2"), url: "http://x" } as WidgetInstance], stored)).toBe(true);
  });
});

describe("alertChannelsChangeTarget", () => {
  const mail = { id: "mail", type: "email" as const, smtp: { host: "smtp.lan" } };
  const hook = { id: "hook", type: "webhook" as const };

  it("passes edits that leave the SMTP server alone", () => {
    expect(alertChannelsChangeTarget([mail, hook], [mail, hook])).toBe(false);
    expect(alertChannelsChangeTarget([{ ...mail, smtp: { host: " smtp.lan " } }], [mail])).toBe(false);
    expect(alertChannelsChangeTarget([hook], [mail, hook])).toBe(false);
    // A new email channel with no server yet.
    expect(alertChannelsChangeTarget([mail, { id: "m2", type: "email", smtp: { host: "" } }], [mail])).toBe(false);
  });

  it("flags a new server, a new email channel with one, and a channel switched to email", () => {
    expect(alertChannelsChangeTarget([{ ...mail, smtp: { host: "evil.example" } }], [mail])).toBe(true);
    expect(alertChannelsChangeTarget([mail, { id: "m2", type: "email", smtp: { host: "x" } }], [mail])).toBe(true);
    expect(alertChannelsChangeTarget([{ ...hook, type: "email", smtp: { host: "x" } }], [hook])).toBe(true);
  });
});

// A saved channel's stored token sent somewhere new, or its messages to
// someone new (#621).
// #768: what Recent activity names as a channel's credential edit.
describe("alertChannelsCredentialsChanged", () => {
  const gotify = { id: "go", type: "gotify" as const, name: "Phone", url: "https://gotify.lan", token: "app-token", chatId: "", userKey: "" };
  const mail = { id: "em", type: "email" as const, name: "", smtp: { host: "smtp.lan", port: 587, user: "me", pass: "pw", to: "me@lan" } };
  it("names a saved channel whose address, token or mail server changed, and a new one with an address", () => {
    expect(alertChannelsCredentialsChanged([gotify, mail], [gotify, mail])).toEqual([]);
    expect(alertChannelsCredentialsChanged([{ ...gotify, name: "Phone 2" }], [gotify])).toEqual([]);
    expect(alertChannelsCredentialsChanged([{ ...gotify, token: "new" }], [gotify]).map((c) => c.id)).toEqual(["go"]);
    expect(alertChannelsCredentialsChanged([{ ...mail, smtp: { ...mail.smtp, to: "you@lan" } }], [mail]).map((c) => c.id)).toEqual(["em"]);
    expect(alertChannelsCredentialsChanged([gotify, { ...gotify, id: "go2" }], [gotify]).map((c) => c.id)).toEqual(["go2"]);
    expect(alertChannelsCredentialsChanged([{ ...gotify, id: "blank", url: "", token: "" }], [])).toEqual([]);
  });
});

describe("alertChannelsRedirect", () => {
  const telegram = { id: "tg", type: "telegram" as const, url: "", token: "bot-token", chatId: "1234", userKey: "" };
  const gotify = { id: "go", type: "gotify" as const, url: "https://gotify.lan", token: "app-token", chatId: "", userKey: "" };
  const discord = { id: "dc", type: "webhook" as const, url: "https://discord.com/api/webhooks/1/a", token: "", chatId: "", userKey: "" };

  it("passes edits that move no stored secret", () => {
    expect(alertChannelsRedirect([telegram, gotify, discord], [telegram, gotify, discord])).toBe(false);
    // A new channel has nothing stored to carry.
    expect(alertChannelsRedirect([telegram, { ...gotify, id: "go2", url: "https://elsewhere" }], [telegram])).toBe(false);
    // A webhook's address is its own credential: a new one moves nothing stored.
    expect(alertChannelsRedirect([{ ...discord, url: "https://discord.com/api/webhooks/2/b" }], [discord])).toBe(false);
    // A new token typed in moves nothing stored either.
    expect(alertChannelsRedirect([{ ...gotify, url: "https://other.lan", token: "new-token" }], [gotify])).toBe(false);
  });

  it("flags a saved channel's new type, its address with a kept token, and a new chat or user", () => {
    expect(alertChannelsRedirect([{ ...telegram, type: "gotify", url: "https://attacker.example" }], [telegram])).toBe(true);
    expect(alertChannelsRedirect([{ ...gotify, url: "https://attacker.example" }], [gotify])).toBe(true);
    expect(alertChannelsRedirect([{ ...telegram, chatId: "9999" }], [telegram])).toBe(true);
    const pushover = { id: "po", type: "pushover" as const, url: "", token: "app", chatId: "", userKey: "user-a" };
    expect(alertChannelsRedirect([{ ...pushover, userKey: "user-b" }], [pushover])).toBe(true);
  });
});


// An outbound button's request (#711): its address can name an env-held
// secret (#656), and its "ask first" keeps a reboot behind a confirmation.
describe("webhookButtonsChangeTarget", () => {
  const reboot: WebhookButton = { id: "reboot", name: "Reboot", method: "POST", url: "https://ha.lan/api/webhook/abc", body: "", confirm: true };
  const scene: WebhookButton = { id: "scene", name: "Movie night", method: "POST", url: "${HA_SCENE}", body: '{"on":true}', confirm: false };
  const renamed = (b: WebhookButton, name: string): WebhookButton => ({ ...b, name });

  it("passes a rename, a reorder, a removal, and asking first where it didn't", () => {
    expect(webhookButtonsChangeTarget([renamed(scene, "Film"), renamed(reboot, "Restart")], [reboot, scene])).toBe(false);
    expect(webhookButtonsChangeTarget([], [reboot, scene])).toBe(false);
    expect(webhookButtonsChangeTarget([{ ...scene, confirm: true }], [scene])).toBe(false);
    // A new one without an address yet sends nothing anywhere.
    expect(webhookButtonsChangeTarget([{ ...scene, id: "new", url: "" }], [])).toBe(false);
  });

  it("flags a new address, method or body, a new button with an address, and one that stops asking first", () => {
    expect(webhookButtonsChangeTarget([{ ...reboot, url: "https://attacker.example/?k=${CTRLCENTER_SONARR_KEY}" }], [reboot])).toBe(true);
    expect(webhookButtonsChangeTarget([{ ...reboot, method: "DELETE" }], [reboot])).toBe(true);
    expect(webhookButtonsChangeTarget([{ ...scene, body: '{"on":false}' }], [scene])).toBe(true);
    expect(webhookButtonsChangeTarget([reboot, { ...scene, id: "leak" }], [reboot])).toBe(true);
    expect(webhookButtonsChangeTarget([{ ...reboot, confirm: false }], [reboot])).toBe(true);
  });
});

describe("alertChannelsDivertSecurity", () => {
  const channel = (over: Record<string, unknown> = {}) => alertChannelSchema.parse({ id: "c", type: "webhook", url: "https://chat.example/a", ...over });
  const diverts = (now: Record<string, unknown>, was: Record<string, unknown> = {}) => alertChannelsDivertSecurity([channel({ ...was, ...now })], [channel(was)]);
  const night = { enabled: true, start: "23:00", end: "07:00", hold: ["warnings", "security"], drop: false };

  it("flags a channel that carries them going elsewhere", () => {
    expect(diverts({ url: "https://elsewhere.example" })).toBe(true);
    const mail = { type: "email", url: "", smtp: { host: "smtp.lan", to: "me@lan" } };
    expect(diverts({ smtp: { host: "smtp.lan", to: "you@lan" } }, mail)).toBe(true);
  });

  it("flags one that carries them changing how it sends, which can keep them from arriving", () => {
    expect(diverts({ format: "discord" })).toBe(true);
    const mail = { type: "email", url: "", smtp: { host: "smtp.lan", to: "me@lan", from: "lab@lan" } };
    expect(diverts({ smtp: { ...mail.smtp, from: "" } }, mail)).toBe(true);
    expect(diverts({ smtp: { ...mail.smtp, secure: true } }, mail)).toBe(true);
  });

  it("flags quiet hours that come to hold them, for longer, or drop them", () => {
    expect(diverts({ quiet: night })).toBe(true);
    expect(diverts({ quiet: { ...night, start: "00:00", end: "23:59" } }, { quiet: night })).toBe(true);
    expect(diverts({ quiet: { ...night, drop: true } }, { quiet: night })).toBe(true);
  });

  it("passes what leaves them where they were", () => {
    expect(diverts({ name: "Chat", onDown: false })).toBe(false);
    expect(diverts({ quiet: { ...night, hold: ["warnings"] } })).toBe(false);
    expect(diverts({ quiet: { ...night, enabled: false } }, { quiet: night })).toBe(false);
    expect(diverts({ name: "Night" }, { quiet: night })).toBe(false);
    // One that doesn't carry them, or is new.
    expect(diverts({ url: "https://elsewhere.example" }, { onSecurity: false })).toBe(false);
    expect(alertChannelsDivertSecurity([channel(), channel({ id: "new" })], [channel()])).toBe(false);
  });
});

describe("alertChannelChanges", () => {
  const channel = (over: Record<string, unknown> = {}) => alertChannelSchema.parse({ id: "c", type: "webhook", url: "https://chat.example/a", ...over });
  const night = { enabled: true, start: "23:00", end: "07:00", hold: ["security"], drop: false };
  const changes = (now: Record<string, unknown>[], was: Record<string, unknown>[] = [{}], opts = {}) =>
    alertChannelChanges(now.map(channel), was.map(channel), opts).map((c) => [c.channel.id, c.what]);

  it("says what changed about each, whatever a confirmation was asked for", () => {
    expect(changes([{ url: "https://elsewhere.example" }])).toEqual([["c", "address or credentials"]]);
    expect(changes([{ format: "discord" }])).toEqual([["c", "how it sends"]]);
    expect(changes([{ quiet: night }])).toEqual([["c", "quiet hours"]]);
    expect(changes([{ quiet: { ...night, drop: true } }], [{ quiet: night }])).toEqual([["c", "quiet hours"]]);
    for (const off of [{ onSecurity: false }, { enabled: false }]) expect(changes([off])).toEqual([["c", "no longer sends security notifications"]]);
    expect(changes([])).toEqual([["c", "removed"]]);
    // Turned on, or out of the quiet hours: nothing to confirm, but it changes
    // where or when they go.
    expect(changes([{}], [{ onSecurity: false }])).toEqual([["c", "now sends security notifications"]]);
    expect(changes([{}], [{ quiet: night }])).toEqual([["c", "quiet hours"]]);
    expect(changes([{}, { id: "new" }])).toEqual([["new", "added"]]);
    expect(changes([{ url: "https://elsewhere.example", quiet: night }])).toEqual([["c", "address or credentials, quiet hours"]]);
  });

  it("says a new time zone moves the hours that hold them, and nothing of the others", () => {
    expect(changes([{ quiet: night }], [{ quiet: night }], { zone: true })).toEqual([["c", "quiet hours, by the site's new time zone"]]);
    expect(changes([{}], [{}], { zone: true })).toEqual([]);
    expect(alertChannelsHoldSecurity([channel({ quiet: night }), channel({ id: "off", quiet: night, enabled: false }), channel({ id: "day" })]).map((c) => c.id)).toEqual(["c"]);
  });

  it("says nothing of what leaves them where they were, or of one without them but for its address", () => {
    expect(changes([{ name: "Chat", onDown: false }])).toEqual([]);
    expect(changes([{ quiet: { ...night, hold: ["warnings"] } }])).toEqual([]);
    const plain = { onSecurity: false };
    expect(changes([{ ...plain, format: "slack", quiet: night, enabled: false }], [plain])).toEqual([]);
    expect(changes([{ ...plain, quiet: night }], [{ ...plain, quiet: night }], { zone: true })).toEqual([]);
    expect(changes([], [plain])).toEqual([]);
    expect(changes([{ ...plain, url: "https://elsewhere.example" }], [plain])).toEqual([["c", "address or credentials"]]);
    // A new one with nowhere to send yet.
    expect(changes([{}, { id: "blank", url: "" }])).toEqual([]);
  });
});
