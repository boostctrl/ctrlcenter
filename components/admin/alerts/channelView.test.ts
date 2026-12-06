import { describe, it, expect } from "vitest";
import { alertChannelSchema, type AlertChannel } from "@/lib/schema";
import {
  blankChannel,
  channelLine,
  channelProblem,
  channelSummaries,
  deliveryTime,
  eventsLine,
  lastDelivery,
  newChannelProblem,
  quietLine,
  subjectsLine,
} from "./channelView";

// An alert channel as the Alerts page lists it (#589).
const ch = (over: Record<string, unknown> = {}): AlertChannel => alertChannelSchema.parse({ id: "c", type: "webhook", url: "https://hook.test", ...over });

describe("what a channel hears", () => {
  it("says every kind when nothing is switched off", () => {
    expect(eventsLine(ch())).toBe("Every kind of event");
  });

  it("lists the kinds that are on", () => {
    expect(eventsLine(ch({ onWebhooks: false, onSecurity: false, onWarning: false }))).toBe("Down and recovered");
    expect(eventsLine(ch({ onDown: false, onRecovery: false }))).toBe("Warnings, inbound webhooks and security");
    expect(eventsLine(ch({ onDown: false, onRecovery: false, onWarning: false, onWebhooks: false, onSecurity: false }))).toBe(
      "No events: it sends nothing"
    );
  });

  it("says whether it was narrowed to some apps, widgets or integrations", () => {
    expect(subjectsLine(ch())).toBe("about everything");
    expect(subjectsLine(ch({ apps: ["plex", "widget:pool"] }))).toBe("about 2 chosen");
  });
});

describe("a channel's row", () => {
  it("says what stops it sending, before anything else", () => {
    expect(channelProblem(ch({ url: "" }))).toBe("Needs a webhook URL");
    expect(channelLine(ch({ url: "" }), "Webhook")).toEqual({ text: "Needs a webhook URL", warn: true });
    expect(channelProblem(ch({ type: "email" }))).toBe("Needs an SMTP host, a from address and a to address");
  });

  it("names the service only when the channel's own name doesn't", () => {
    expect(channelLine(ch(), "Webhook 2").text).toBe("Every kind of event, about everything");
    expect(channelLine(ch({ name: "Chat" }), "Chat").text).toBe("Webhook · Every kind of event, about everything");
  });

  it("says when it is off", () => {
    expect(channelLine(ch({ enabled: false, name: "Chat" }), "Chat")).toEqual({
      text: "Webhook · Off · every kind of event, about everything",
      warn: false,
    });
  });

  it("gives each of its editor's sections a line", () => {
    expect(channelSummaries(ch())).toEqual({ destination: "Webhook", events: "Every kind of event, about everything", quiet: "Off" });
    expect(channelSummaries(ch({ enabled: false })).destination).toBe("Webhook · off");
    expect(channelSummaries(ch({ url: "" })).destination).toBe("Needs a webhook URL");
  });
});

// #541: its quiet hours, on its row and under the editor's section.
describe("a channel's quiet hours", () => {
  const quiet = (over: Record<string, unknown> = {}) => ch({ quiet: { enabled: true, ...over } });

  it("says the window, what it holds and what becomes of that", () => {
    expect(quietLine(quiet())).toBe("11:00 PM–7:00 AM for warnings and inbound webhooks, then a summary");
    expect(quietLine(quiet({ drop: true }))).toBe("11:00 PM–7:00 AM for warnings and inbound webhooks, then nothing");
    expect(quietLine(quiet({ hold: ["security", "outages"] }))).toBe("11:00 PM–7:00 AM for outages and security notices, then a summary");
  });

  // #729: the row says what's held, so it doesn't read as if nothing comes
  // through.
  it("says on the row what waits", () => {
    const line = (over: Record<string, unknown> = {}) => channelLine(quiet({ name: "Phone", ...over }), "Phone").text;
    expect(line()).toBe("Webhook · Every kind of event, about everything · warnings and inbound webhooks wait 11:00 PM–7:00 AM");
    expect(line({ hold: ["outages"] })).toMatch(/· outages wait 11:00 PM–7:00 AM$/);
    expect(line({ hold: ["outages", "warnings", "webhooks", "security"] })).toMatch(/· everything waits 11:00 PM–7:00 AM$/);
    expect(line({ drop: true })).toMatch(/· warnings and inbound webhooks are dropped 11:00 PM–7:00 AM$/);
    expect(line({ hold: ["outages", "warnings", "webhooks", "security"], drop: true })).toMatch(/· everything is dropped 11:00 PM–7:00 AM$/);
  });

  it("says Off while there are none, or none that hold anything", () => {
    expect(quietLine(ch())).toBe("Off");
    expect(quietLine(quiet({ hold: [] }))).toBe("Off");
    expect(quietLine(quiet({ start: "07:00", end: "07:00" }))).toBe("Off");
    expect(channelLine(quiet({ hold: [] }), "Webhook").text).toBe("Every kind of event, about everything");
  });
});

describe("a new channel", () => {
  it("starts as a webhook that hears everything, and can't be added without its address", () => {
    const fresh = blankChannel("n1");
    expect(fresh).toMatchObject({ id: "n1", type: "webhook", enabled: true, onDown: true, apps: [] });
    expect(newChannelProblem(fresh)).toBe("It needs a webhook URL.");
    expect(newChannelProblem({ ...fresh, url: "https://hook.test" })).toBeNull();
  });
});

// #567: a channel's last delivery, in a few words.
describe("a channel's last delivery", () => {
  const at = Date.parse("2026-12-02T16:07:00Z");
  const one = (outcome: string, detail = "HTTP 204") => ({ recent: [{ at, what: "🔴 Plex is down", outcome, detail }], skipped: [] }) as never;

  it("says when it was sent, in the admin's zone, and nothing before anything was", () => {
    expect(lastDelivery(undefined, "UTC")).toBeNull();
    expect(lastDelivery({ recent: [], skipped: [] }, "UTC")).toBeNull();
    expect(lastDelivery(one("sent"), "America/Chicago")).toEqual({ text: "Last sent Dec 2, 10:07 AM", warn: false });
    expect(deliveryTime({ at }, "UTC")).toBe("Dec 2, 4:07 PM");
    // Named where the admin's zone isn't the site's (#747).
    expect(lastDelivery(one("sent"), "Europe/Berlin", "Berlin")).toEqual({ text: "Last sent Dec 2, 5:07 PM Berlin", warn: false });
  });

  it("warns, saying why, when it is being tried again, waiting, failed or dropped", () => {
    expect(lastDelivery(one("retrying", "HTTP 503; trying again for up to an hour"), "UTC")).toEqual({
      text: "Trying again since Dec 2, 4:07 PM: HTTP 503",
      warn: true,
    });
    expect(lastDelivery(one("waiting", "behind earlier ones"), "UTC")?.warn).toBe(true);
    expect(lastDelivery(one("failed", "HTTP 404"), "UTC")).toEqual({ text: "Last failed Dec 2, 4:07 PM: HTTP 404", warn: true });
    expect(lastDelivery(one("dropped", "after an hour: HTTP 503"), "UTC")?.text).toBe("Last dropped Dec 2, 4:07 PM: after an hour: HTTP 503");
    expect(lastDelivery(one("held", "quiet hours"), "UTC")).toEqual({ text: "Last held for quiet hours Dec 2, 4:07 PM", warn: false });
  });
});
