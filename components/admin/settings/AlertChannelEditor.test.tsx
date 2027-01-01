import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { alertsSchema, type AlertChannel } from "@/lib/schema";
import { channelNamer } from "@/lib/alert-channels";
import { ChannelDestination, ChannelEvents, ChannelQuiet } from "./AlertChannelEditor";

// Each channel's Send test is named for the channel (#350), the way the
// preview's Send sample buttons are, so a screen reader can tell the
// channels' buttons apart; the visible label stays "Send test". Two unnamed
// channels of one type are told apart by position (#434).
const { channels } = alertsSchema.parse({
  channels: [
    { id: "chat", type: "webhook", name: "Chat", url: "https://hook.test" },
    { id: "tg", type: "telegram", token: "t", chatId: "1" },
    { id: "mail", type: "email", name: "  " },
    { id: "hook-a", type: "webhook", url: "https://a.test" },
    { id: "hook-b", type: "webhook", url: "https://b.test" },
  ],
});
const [chat, telegram, email, hookA, hookB] = channels;
const nameOf = channelNamer(channels);

const formatLabel = { generic: "Generic JSON webhook", discord: "Discord", slack: "Slack", ntfy: "ntfy" };
const urlPlaceholder = { generic: "", discord: "", slack: "", ntfy: "" };

// Both panes of a channel's editor, as the Alerts page hosts them (#589).
function renderChannel(channel: AlertChannel, saving = false, stored = true) {
  return render(
    <>
      <ChannelDestination
        channel={channel}
        name={nameOf(channel)}
        saving={saving}
        stored={stored}
        formatLabel={formatLabel}
        urlPlaceholder={urlPlaceholder}
        onChange={() => {}}
      />
      <ChannelEvents channel={channel} name={nameOf(channel)} apps={[]} onChange={() => {}} />
    </>
  );
}

describe("A channel's Send test (#350)", () => {
  it("is named for the channel, keeping its visible label", () => {
    renderChannel(chat);
    const button = screen.getByRole("button", { name: "Send test from Chat" });
    expect(button.textContent).toBe("Send test");
    expect((button as HTMLButtonElement).disabled).toBe(false);
  });

  it("lets go of what a test said once where it sends changes", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ results: [{ id: "chat", label: "Chat", ok: false, detail: "HTTP 404" }] })));
    const pane = (channel: AlertChannel) => (
      <ChannelDestination channel={channel} name="Chat" saving={false} formatLabel={formatLabel} urlPlaceholder={urlPlaceholder} onChange={() => {}} />
    );
    const { rerender } = render(pane(chat));
    await userEvent.click(screen.getByRole("button", { name: "Send test from Chat" }));
    await screen.findByText(/^✗ Failed: HTTP 404/);
    rerender(pane({ ...chat, name: "Chat room" }));
    screen.getByText(/^✗ Failed/);
    rerender(pane({ ...chat, url: "https://other.test" }));
    expect(screen.queryByText(/^✗ Failed/)).toBeNull();
    vi.unstubAllGlobals();
  });

  it("falls back to the service's name", () => {
    renderChannel(telegram);
    expect(screen.getByRole("button", { name: "Send test from Telegram" })).toBeTruthy();
  });

  it("ignores a blank name and waits out a save", () => {
    renderChannel(email, true);
    const button = screen.getByRole("button", { name: "Send test from Email (SMTP)" });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    // And says what it still needs before it can send.
    expect(screen.getByText("Add an SMTP host, a from address and a to address to start sending.")).toBeTruthy();
  });

  it("tells two unnamed channels of one type apart by their place in the list (#434)", () => {
    renderChannel(hookA);
    renderChannel(hookB);
    const buttons = screen.getAllByRole("button", { name: /^Send test/ });
    expect(buttons.map((b) => b.getAttribute("aria-label"))).toEqual(["Send test from Webhook", "Send test from Webhook 2"]);
    expect(buttons.map((b) => b.textContent)).toEqual(["Send test", "Send test"]);
    // The second's other controls are told apart the same way (#442).
    expect(screen.getByRole("group", { name: "Webhook 2: events" })).toBeTruthy();
  });

  it("has nothing to test before the channel is added", () => {
    renderChannel(chat, false, false);
    expect(screen.queryByRole("button", { name: /^Send test/ })).toBeNull();
  });
});

// A channel's filter offers the API widgets (#539) and integrations (#540)
// that send alerts beside the apps, each named by its kind and id.
describe("A channel's filter", () => {
  const filter = (
    channel: AlertChannel,
    widgets?: { id: string; name: string }[],
    integrations?: { id: string; name: string }[]
  ) => {
    const onChange = vi.fn();
    render(
      <ChannelEvents
        channel={channel}
        name={nameOf(channel)}
        apps={[{ id: "plex", name: "Plex" }]}
        widgets={widgets}
        integrations={integrations}
        onChange={onChange}
      />
    );
    return onChange;
  };

  it("names only apps while no widget sends alerts", () => {
    filter({ ...chat, apps: ["plex"] });
    expect(screen.getByText("Apps")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Pool used" })).toBeNull();
  });

  it("offers the widgets that send alerts, as widget:<id>", async () => {
    const onChange = filter({ ...chat, apps: ["plex"] }, [{ id: "pool", name: "Pool used" }]);
    expect(screen.getByText("Apps & widgets")).toBeTruthy();
    await userEvent.setup().click(screen.getByRole("button", { name: "Pool used" }));
    expect(onChange).toHaveBeenLastCalledWith({ apps: ["plex", "widget:pool"] });
  });

  it("offers the integrations that send alerts, as integration:<id>", async () => {
    const onChange = filter({ ...chat, apps: ["plex"] }, undefined, [{ id: "nas", name: "NAS" }]);
    expect(screen.getByText("Apps & integrations")).toBeTruthy();
    await userEvent.setup().click(screen.getByRole("button", { name: "NAS" }));
    expect(onChange).toHaveBeenLastCalledWith({ apps: ["plex", "integration:nas"] });
  });

  it("names all three when widgets and integrations send alerts", () => {
    filter({ ...chat, apps: [] }, [{ id: "pool", name: "Pool used" }], [{ id: "nas", name: "NAS" }]);
    expect(screen.getByText("Apps, widgets & integrations")).toBeTruthy();
  });
});

// #534: the services that can show a report send one, with a switch back to
// the one line.
describe("A channel's Full report switch (#534)", () => {
  const destination = (channel: AlertChannel) => {
    const onChange = vi.fn();
    render(
      <ChannelDestination
        channel={channel}
        name={nameOf(channel)}
        saving={false}
        formatLabel={formatLabel}
        urlPlaceholder={urlPlaceholder}
        onChange={onChange}
      />
    );
    return onChange;
  };

  it("is on for a service that shows one, saying how, and turns it off", async () => {
    const onChange = destination(telegram);
    const toggle = screen.getByRole("switch", { name: /^Full report/ });
    expect((toggle as HTMLInputElement).checked).toBe(true);
    expect(screen.getByText("An event arrives formatted, its poster as a photo. Off sends one line.")).toBeTruthy();
    await userEvent.setup().click(toggle);
    expect(onChange).toHaveBeenLastCalledWith({ rich: false });
  });

  it("is offered on a Discord, Slack or ntfy webhook, each saying how it shows", () => {
    for (const [format, words] of [
      ["discord", /as an embed/],
      ["slack", /as blocks/],
      ["ntfy", /the iOS app shows Markdown as typed/],
    ] as const) {
      const view = render(
        <ChannelDestination
          channel={{ ...chat, format }}
          name="Chat"
          saving={false}
          formatLabel={formatLabel}
          urlPlaceholder={urlPlaceholder}
          onChange={() => {}}
        />
      );
      expect(screen.getByRole("switch", { name: /^Full report/ })).toBeTruthy();
      expect(screen.getByText(words)).toBeTruthy();
      view.unmount();
    }
  });

  it("isn't offered where it doesn't apply: a generic webhook, an email", () => {
    destination(chat);
    expect(screen.queryByRole("switch", { name: /^Full report/ })).toBeNull();
    destination(email);
    expect(screen.queryByRole("switch", { name: /^Full report/ })).toBeNull();
  });
});

// #541: a channel's quiet hours, in its editor's third section.
describe("A channel's quiet hours (#541)", () => {
  const night = Date.parse("2026-06-10T23:30:00Z");
  const quietPane = (channel: AlertChannel, now = night, timeZone = "UTC") => {
    const onChange = vi.fn();
    render(<ChannelQuiet channel={channel} name={nameOf(channel)} onChange={onChange} timeZone={timeZone} now={now} />);
    return onChange;
  };
  const withQuiet = (over: Record<string, unknown> = {}): AlertChannel => ({ ...chat, quiet: { ...chat.quiet, enabled: true, ...over } });

  it("is a switch while off, saying whose clock it goes by", async () => {
    const onChange = quietPane(chat);
    expect(screen.getByText(/by the site's clock \(UTC\)/)).toBeTruthy();
    expect(screen.queryByLabelText("From")).toBeNull();
    await userEvent.setup().click(screen.getByRole("switch", { name: /^Quiet hours/ }));
    expect(onChange).toHaveBeenLastCalledWith({ quiet: { ...chat.quiet, enabled: true } });
  });

  it("sets the window, the kinds it holds, and what happens when it ends", async () => {
    const user = userEvent.setup();
    const onChange = quietPane(withQuiet());
    expect((screen.getByLabelText("From") as HTMLInputElement).value).toBe("23:00");
    expect((screen.getByLabelText(/^Until/) as HTMLInputElement).value).toBe("07:00");
    // Past midnight, it says so.
    expect(screen.getByText("The next morning.")).toBeTruthy();
    // A power cut is sent as a warning, and holding those doesn't hold it (#1419).
    expect(screen.getByText(/A power cut that PeaNUT reports counts as an outage here\./)).toBeTruthy();
    // Warnings and inbound webhooks are held by default; outages and security go through.
    const pressed = (name: string) => screen.getByRole("button", { name }).getAttribute("aria-pressed");
    expect([pressed("Down & recovered"), pressed("Warnings"), pressed("Inbound webhooks"), pressed("Security")]).toEqual([
      "false",
      "true",
      "true",
      "false",
    ]);
    await user.click(screen.getByRole("button", { name: "Down & recovered" }));
    expect(onChange).toHaveBeenLastCalledWith({ quiet: expect.objectContaining({ hold: ["warnings", "webhooks", "outages"] }) });
    await user.click(screen.getByRole("button", { name: "Send nothing" }));
    expect(onChange).toHaveBeenLastCalledWith({ quiet: expect.objectContaining({ drop: true }) });
  });

  it("takes a whole time only, so a half-typed one never saves", () => {
    const onChange = quietPane(withQuiet());
    fireEvent.change(screen.getByLabelText("From"), { target: { value: "22:30" } });
    expect(onChange).toHaveBeenLastCalledWith({ quiet: expect.objectContaining({ start: "22:30" }) });
    onChange.mockClear();
    fireEvent.change(screen.getByLabelText("From"), { target: { value: "" } });
    expect(onChange).not.toHaveBeenCalled();
  });

  it("says when it is quiet right now, by the site's clock", () => {
    quietPane(withQuiet());
    expect(screen.getByRole("status").textContent).toBe("Quiet now, until 7:00 AM.");
  });

  it("says nothing of the kind outside the window, or when it holds nothing", () => {
    quietPane(withQuiet(), Date.parse("2026-06-10T12:00:00Z"));
    expect(screen.queryByRole("status")).toBeNull();
    // 23:30 UTC is still evening in New York.
    quietPane(withQuiet(), night, "America/New_York");
    expect(screen.queryByRole("status")).toBeNull();
    quietPane(withQuiet({ hold: [] }));
    expect(screen.queryByRole("status")).toBeNull();
  });
});
