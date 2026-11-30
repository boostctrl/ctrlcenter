import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { alertsSchema, webhooksSchema } from "@/lib/schema";

vi.mock("@/components/PrefsProvider", async (original) => ({
  ...(await original<typeof import("@/components/PrefsProvider")>()),
  useLookPrefs: () => ({ surfaceIsLight: true }),
}));

const { default: WebhookPreview } = await import("./WebhookPreview");

// The live preview of a relayed event (#347), rendered from the draft.
const channels = alertsSchema.parse({
  channels: [
    { id: "hook", type: "webhook", name: "Chat", url: "https://hook.test" },
    { id: "mail", type: "email", smtp: { host: "smtp.test", from: "a@x", to: "b@y" }, onWebhooks: false },
    { id: "off", type: "webhook", url: "https://off.test", enabled: false },
  ],
});
const props = {
  webhooks: webhooksSchema.parse({}),
  alerts: channels,
  siteTitle: "Home",
  timeZone: "UTC",
  saving: false,
};
const srcdoc = () => screen.getByTitle(/^Email preview: /).getAttribute("srcdoc") ?? "";

describe("WebhookPreview (#347)", () => {
  beforeEach(() => vi.stubGlobal("fetch", vi.fn()));
  afterEach(() => vi.unstubAllGlobals());

  it("renders the season sample into a titled, fully sandboxed frame with its subject", () => {
    render(<WebhookPreview {...props} />);
    const frame = screen.getByTitle("Email preview: Season import (Sonarr)");
    expect(frame.tagName).toBe("IFRAME");
    expect(frame.getAttribute("sandbox")).toBe("");
    expect(srcdoc()).toContain("<title>[Sonarr] Imported: The Bear S04E01-E08</title>");
    expect(srcdoc().startsWith("<!doctype html>\n<html lang=")).toBe(true);
    expect(screen.getByText("[Sonarr] Imported: The Bear S04E01-E08")).toBeTruthy();
    expect(screen.getByText("38/78")).toBeTruthy();
    expect(screen.getByText("Sonarr imported 8 episodes of The Bear (S04E01-E08)")).toBeTruthy();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("switches sample, and marks a shortened subject", async () => {
    const user = userEvent.setup();
    render(<WebhookPreview {...props} />);
    await user.selectOptions(screen.getByLabelText("Sample event"), "radarr-grab");
    expect(screen.getByText("[Radarr] Grabbed: Dune: Part Three (2026)")).toBeTruthy();
    expect(screen.getByText("Radarr grabbed: Dune: Part Three (2026)")).toBeTruthy();
    await waitFor(() => expect(srcdoc()).toContain("Dune: Part Three"));
    expect(screen.getByTitle("Email preview: Movie grab (Radarr)")).toBeTruthy();
    await user.selectOptions(screen.getByLabelText("Sample event"), "sonarr-health");
    const counter = screen.getByText("53/78");
    expect(counter.className).toContain("text-status-warning");
  });

  it("re-renders from the draft options without saving anything", async () => {
    const { rerender } = render(<WebhookPreview {...props} />);
    rerender(<WebhookPreview {...props} webhooks={{ ...props.webhooks, subjectPrefix: "[Lab]", poster: false }} />);
    expect(screen.getByText("[Lab] [Sonarr] Imported: The Bear S04E01-E08")).toBeTruthy();
    await waitFor(() => expect(srcdoc()).toContain("<title>[Lab] [Sonarr] Imported: The Bear S04E01-E08</title>"));
    expect(srcdoc()).not.toContain("<img");
    rerender(<WebhookPreview {...props} webhooks={{ ...props.webhooks, digestSeconds: 0 }} />);
    expect(screen.getByText("[Sonarr] Imported: The Bear S04E01")).toBeTruthy();
    expect(screen.getByText("Sonarr imported: The Bear S04E01")).toBeTruthy();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("offers the busy-minute sample only while bursts of different kinds are grouped (#359)", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<WebhookPreview {...props} />);
    const options = () => Array.from(screen.getByLabelText("Sample event").querySelectorAll("option")).map((o) => o.value);
    expect(options()).not.toContain("busy-minute");
    rerender(<WebhookPreview {...props} webhooks={{ ...props.webhooks, digestScope: "all" }} />);
    expect(options()).toContain("busy-minute");
    await user.selectOptions(screen.getByLabelText("Sample event"), "busy-minute");
    expect(screen.getByText("[Media] Digest: 4 updates from Sonarr, Radarr and Seerr")).toBeTruthy();
    expect(screen.getByText("Sonarr, Radarr and Seerr: 4 updates")).toBeTruthy();
    rerender(<WebhookPreview {...props} webhooks={{ ...props.webhooks, digestScope: "app" }} />);
    expect(screen.getByText("[Sonarr] Digest: 2 updates")).toBeTruthy();
    // Narrowed back to like events, the pick falls back to the season import.
    rerender(<WebhookPreview {...props} webhooks={{ ...props.webhooks, digestScope: "event" }} />);
    expect(options()).not.toContain("busy-minute");
    expect(screen.getByText("[Sonarr] Imported: The Bear S04E01-E08")).toBeTruthy();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("flags a subject shortened by dropping the year, not only one cut at a word", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<WebhookPreview {...props} />);
    await user.selectOptions(screen.getByLabelText("Sample event"), "radarr-grab");
    const whole = screen.getByText("41/78");
    expect(whole.className).toContain("text-ink-45");
    expect(whole.getAttribute("title")).toBeNull();
    // A prefix that costs the year: no ellipsis, but shortened all the same.
    rerender(<WebhookPreview {...props} webhooks={{ ...props.webhooks, subjectPrefix: "[Media server alerts]" }} />);
    expect(screen.getByText("[Media server alerts] [Radarr] Grabbed: Dune: Part Three")).toBeTruthy();
    const counter = screen.getByText("56/78");
    expect(counter.className).toContain("text-status-warning");
    expect(counter.getAttribute("title")).toBe("The title was shortened to fit the subject");
    expect(screen.getByText("Radarr grabbed: Dune: Part Three (2026)")).toBeTruthy();
  });

  it("gives each sample the draft's Application URL of its own service as the Open in button (#436)", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<WebhookPreview {...props} />);
    await user.selectOptions(screen.getByLabelText("Sample event"), "seerr-request");
    await waitFor(() => expect(srcdoc()).toContain("Wicked (2024)"));
    expect(srcdoc()).not.toContain("Open in Seerr");
    const seerr = { ...props.webhooks.seerr, url: "https://seerr.lan:5055" };
    rerender(<WebhookPreview {...props} webhooks={{ ...props.webhooks, seerr }} />);
    await waitFor(() => expect(srcdoc()).toContain(">Open in Seerr</a>"));
    expect(srcdoc()).toContain('href="https://seerr.lan:5055"');
    expect(screen.getByText(/Open in Seerr: https:\/\/seerr\.lan:5055/)).toBeTruthy();
    // Seerr's address is no button on the Sonarr sample, whose payload names
    // none, until Sonarr's own is filled in.
    await user.selectOptions(screen.getByLabelText("Sample event"), "sonarr-import");
    await waitFor(() => expect(srcdoc()).toContain("The Bear"));
    expect(srcdoc()).not.toContain("Open in");
    const sonarr = { ...props.webhooks.sonarr, url: "https://sonarr.lan" };
    rerender(<WebhookPreview {...props} webhooks={{ ...props.webhooks, seerr, sonarr }} />);
    await waitFor(() => expect(srcdoc()).toContain(">Open in Sonarr</a>"));
    expect(srcdoc()).toContain('href="https://sonarr.lan"');
    expect(fetch).not.toHaveBeenCalled();
  });

  it("follows the admin's surface, and forces dark through the data-ogsc hook", async () => {
    const user = userEvent.setup();
    render(<WebhookPreview {...props} />);
    expect(screen.getByRole("button", { name: "Light" }).getAttribute("aria-pressed")).toBe("true");
    // The stylesheet always carries the [data-ogsc] rules; only Dark sets the
    // attribute on the root.
    expect(srcdoc()).not.toContain("<html data-ogsc");
    await user.click(screen.getByRole("button", { name: "Dark" }));
    await waitFor(() => expect(srcdoc()).toContain("<html data-ogsc "));
    expect(screen.getByTitle(/^Email preview: /).style.colorScheme).toBe("dark");
  });

  it("offers Send sample once per channel that takes inbound webhooks, named for it, held while saving", () => {
    const { rerender } = render(<WebhookPreview {...props} />);
    // Named per channel, so two of them never sound alike to a screen reader;
    // the visible label stays the name's prefix.
    const buttons = screen.getAllByRole("button", { name: "Send sample to Chat" });
    expect(buttons).toHaveLength(1);
    expect(buttons[0].textContent).toBe("Send sample");
    expect(screen.getByText("Chat")).toBeTruthy();
    expect((buttons[0] as HTMLButtonElement).disabled).toBe(false);
    rerender(<WebhookPreview {...props} saving />);
    expect((screen.getByRole("button", { name: /^Send sample/ }) as HTMLButtonElement).disabled).toBe(true);
    const two = alertsSchema.parse({
      channels: [
        { id: "a", type: "webhook", name: "Chat", url: "https://a.test" },
        { id: "b", type: "webhook", url: "https://b.test" },
      ],
    });
    rerender(<WebhookPreview {...props} alerts={two} />);
    expect(screen.getAllByRole("button", { name: /^Send sample/ }).map((b) => b.getAttribute("aria-label"))).toEqual([
      "Send sample to Chat",
      "Send sample to Webhook",
    ]);
    rerender(<WebhookPreview {...props} alerts={alertsSchema.parse({})} />);
    expect(screen.queryByRole("button", { name: /^Send sample/ })).toBeNull();
  });

  it("shows the Markdown a channel that reads it gets, named for the ones there are (#532, #534)", () => {
    const { rerender } = render(<WebhookPreview {...props} />);
    // A generic webhook and an email read none.
    expect(screen.queryByText(/^Markdown version/)).toBeNull();
    // What a channel without the report sends is always shown, and says so.
    expect(screen.getByText("One-line summary")).toBeTruthy();
    expect(screen.getByText(/What a generic webhook sends, and a channel with Full report off\./)).toBeTruthy();
    const readers = alertsSchema.parse({
      channels: [
        { id: "n", type: "webhook", format: "ntfy", url: "https://ntfy.test/t" },
        { id: "g", type: "gotify", url: "https://gotify.test", token: "t" },
        { id: "a", type: "apprise", url: "http://apprise.test/notify" },
        { id: "d", type: "webhook", format: "discord", url: "https://discord.test/h" },
      ],
    });
    rerender(<WebhookPreview {...props} alerts={readers} />);
    expect(screen.getByText("Markdown version (Apprise, ntfy, Gotify)")).toBeTruthy();
    expect(screen.getByText(/\*\*The Bear\*\*/)).toBeTruthy();
    // One sending the line isn't a reader.
    const [ntfy, gotify, , discord] = readers.channels;
    rerender(<WebhookPreview {...props} alerts={{ ...readers, channels: [{ ...ntfy, rich: false }, gotify, discord] }} />);
    expect(screen.getByText("Markdown version (Gotify)")).toBeTruthy();
    rerender(<WebhookPreview {...props} alerts={{ ...readers, channels: [discord] }} />);
    expect(screen.queryByText(/^Markdown version/)).toBeNull();
  });

  it("tells two unnamed channels of one type apart by their place in the channel list (#434)", () => {
    const twins = alertsSchema.parse({
      channels: [
        { id: "a", type: "webhook", url: "https://a.test" },
        { id: "mail", type: "email", smtp: { host: "smtp.test", from: "a@x", to: "b@y" }, onWebhooks: false },
        { id: "b", type: "webhook", url: "https://b.test" },
      ],
    });
    const { rerender } = render(<WebhookPreview {...props} alerts={twins} />);
    const names = () => screen.getAllByRole("button", { name: /^Send sample/ }).map((b) => b.getAttribute("aria-label"));
    expect(names()).toEqual(["Send sample to Webhook", "Send sample to Webhook 2"]);
    expect(screen.getAllByRole("button", { name: /^Send sample/ }).map((b) => b.textContent)).toEqual([
      "Send sample",
      "Send sample",
    ]);
    // The rows' visible labels are told apart too (#442).
    expect(screen.getByText("Webhook")).toBeTruthy();
    expect(screen.getByText("Webhook 2")).toBeTruthy();
    // Numbered by place among all the channels, so it matches the Alerts
    // card: with the first webhook not taking inbound webhooks, the one
    // listed is still "Webhook 2".
    const [first, mail, second] = twins.channels;
    rerender(<WebhookPreview {...props} alerts={{ ...twins, channels: [{ ...first, onWebhooks: false }, mail, second] }} />);
    expect(names()).toEqual(["Send sample to Webhook 2"]);
  });
});
