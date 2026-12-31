import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { registerReauthPrompt } from "@/components/admin/reauth";
import NotificationsSection, { type EmailState, type NotificationChoices, type QuietState } from "./NotificationsSection";

// Members' notifications on their account page (#635): following apps, and
// email as a second way, from an address through its code to on.
const NO_EMAIL: EmailState = { address: "", confirmed: false, on: false, pending: false };
const QUIET: QuietState = { enabled: false, start: "22:00", end: "07:00" };
const choices = (over: Partial<NotificationChoices> = {}): NotificationChoices => ({
  apps: [{ id: "plex", name: "Plex" }],
  following: [],
  announcements: false,
  checks: true,
  emailOffered: true,
  email: NO_EMAIL,
  quiet: QUIET,
  zone: "Europe/London",
  ownZone: true,
  ...over,
});

let sent: unknown[];
// The server's answers, in turn; past the last, the last again.
const serve = (...answers: { status?: number; email?: EmailState; quiet?: QuietState; error?: string }[]) => {
  sent = [];
  let i = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init?: RequestInit) => {
      sent.push(JSON.parse(String(init?.body)));
      const a = answers[Math.min(i++, answers.length - 1)];
      const body = a.error ? { error: a.error } : { email: a.email ?? NO_EMAIL, quiet: a.quiet ?? QUIET };
      return new Response(JSON.stringify(body), { status: a.status ?? 200 });
    })
  );
};
afterEach(() => vi.unstubAllGlobals());

describe("Your notifications' email (#635)", () => {
  it("isn't offered until an admin picks a way to send it", () => {
    serve({});
    render(<NotificationsSection initial={choices({ emailOffered: false })} />);
    expect(screen.queryByRole("group", { name: "Email" })).toBeNull();
    expect(screen.getByRole("switch", { name: "Follow Plex" })).toBeTruthy();
  });

  it("goes from an address, through its code, to on", async () => {
    const user = userEvent.setup();
    const pending = { address: "sam@example.com", confirmed: false, on: false, pending: true };
    const confirmed = { address: "sam@example.com", confirmed: true, on: true, pending: false };
    serve({ email: pending }, { email: confirmed }, { email: { ...confirmed, on: false } });
    render(<NotificationsSection initial={choices()} />);

    await user.type(screen.getByLabelText("Email address"), "sam@example.com");
    await user.click(screen.getByRole("button", { name: "Send a code" }));
    expect(sent.at(-1)).toEqual({ email: { address: "sam@example.com" } });

    expect(await screen.findByText(/A code went to/)).toBeTruthy();
    const confirm = screen.getByRole("button", { name: "Confirm" }) as HTMLButtonElement;
    await user.type(screen.getByLabelText("Code"), "12a34 56");
    expect((screen.getByLabelText("Code") as HTMLInputElement).value).toBe("123456");
    await user.click(confirm);
    expect(sent.at(-1)).toEqual({ code: "123456" });

    const on = (await screen.findByRole("switch", { name: "Email me these too" })) as HTMLInputElement;
    expect(on.checked).toBe(true);
    // Quiet hours come with a confirmed address.
    expect(screen.getByRole("group", { name: "Quiet hours" }).textContent).toContain("Europe/London");
    await user.click(on);
    expect(sent.at(-1)).toEqual({ emailOn: false });
    await waitFor(() => expect(on.checked).toBe(false));
  });

  it("says what the server said when a step fails", async () => {
    const user = userEvent.setup();
    serve({ status: 429, error: "A code went out a moment ago. Wait a minute before asking for another." });
    render(<NotificationsSection initial={choices()} />);
    await user.type(screen.getByLabelText("Email address"), "sam@example.com");
    await user.click(screen.getByRole("button", { name: "Send a code" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/Wait a minute/);
    // Still on the address, to try again.
    expect(screen.getByRole("button", { name: "Send a code" })).toBeTruthy();
  });

  it("says they've been signed out, once signing in again is cancelled", async () => {
    const user = userEvent.setup();
    serve({ status: 401, error: "Unauthorized" });
    const unregister = registerReauthPrompt(async () => false);
    render(<NotificationsSection initial={choices()} />);
    await user.type(screen.getByRole("textbox"), "sam@example.com");
    await user.click(screen.getByRole("button", { name: /code/i }));
    await screen.findByText(/^You've been signed out\./);
    expect(screen.queryByText("Unauthorized")).toBeNull();
    unregister();
  });

  it("changes or removes a confirmed address", async () => {
    const user = userEvent.setup();
    const confirmed = { address: "sam@example.com", confirmed: true, on: true, pending: false };
    serve({ email: NO_EMAIL });
    render(<NotificationsSection initial={choices({ email: confirmed })} />);

    await user.click(screen.getByRole("button", { name: "Change address" }));
    expect((screen.getByLabelText(/^Email address/) as HTMLInputElement).value).toBe("sam@example.com");
    expect(screen.getByText(/Nothing goes to the new address until/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    await user.click(screen.getByRole("button", { name: "Remove" }));
    expect(sent.at(-1)).toEqual({ email: null });
    expect(((await screen.findByLabelText("Email address")) as HTMLInputElement).value).toBe("");
    expect(screen.queryByRole("group", { name: "Quiet hours" })).toBeNull();
  });

  it("says quiet hours go by the site's zone until they choose their own", () => {
    serve({});
    const confirmed = { address: "sam@example.com", confirmed: true, on: true, pending: false };
    const { unmount } = render(<NotificationsSection initial={choices({ email: confirmed, ownZone: false, zone: "America/Chicago" })} />);
    expect(screen.getByRole("group", { name: "Quiet hours" }).textContent).toMatch(/the site's time zone, America\/Chicago, until you choose your own/);
    unmount();
    render(<NotificationsSection initial={choices({ email: confirmed })} />);
    expect(screen.getByRole("group", { name: "Quiet hours" }).textContent).toMatch(/your time zone, Europe\/London, from Preferences/);
  });

  it("saves quiet hours as they're set", async () => {
    const user = userEvent.setup();
    const confirmed = { address: "sam@example.com", confirmed: true, on: true, pending: false };
    serve({ email: confirmed, quiet: { ...QUIET, enabled: true } });
    render(<NotificationsSection initial={choices({ email: confirmed })} />);
    await user.click(screen.getByRole("switch", { name: "Quiet hours" }));
    expect(sent.at(-1)).toEqual({ quiet: { enabled: true, start: "22:00", end: "07:00" } });
    expect(await screen.findByText("The next morning.")).toBeTruthy();
  });
});
