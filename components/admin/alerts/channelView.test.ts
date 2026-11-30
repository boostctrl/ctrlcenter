import { describe, it, expect } from "vitest";
import { alertChannelSchema, type AlertChannel } from "@/lib/schema";
import { blankChannel, channelLine, channelProblem, channelSummaries, eventsLine, newChannelProblem, subjectsLine } from "./channelView";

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
    expect(channelSummaries(ch())).toEqual({ destination: "Webhook", events: "Every kind of event, about everything" });
    expect(channelSummaries(ch({ enabled: false })).destination).toBe("Webhook · off");
    expect(channelSummaries(ch({ url: "" })).destination).toBe("Needs a webhook URL");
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
