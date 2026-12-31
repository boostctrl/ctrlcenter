import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";
import { useScratchConfig } from "@/lib/testing/routes";
import type { NotificationContent } from "./alerts";

// Members' notifications by email (#635).
const sent: { to: string; title: string; body?: string }[] = [];
let refuse = false;
vi.mock("./alerts", async (original) => {
  const real = await original<typeof import("./alerts")>();
  return {
    ...real,
    emailOnce: vi.fn(async (ch: { smtp: { to: string } }, c: NotificationContent) => {
      if (refuse) return { ok: false, detail: "550 mailbox unavailable" };
      sent.push({ to: ch.smtp.to, title: c.title, body: c.body });
      return { ok: true, detail: "sent" };
    }),
    emailMember: vi.fn(async (ch: { smtp: { to: string } }, c: NotificationContent) => {
      sent.push({ to: ch.smtp.to, title: c.title, body: c.body });
    }),
  };
});

const CONFIG = `
settings:
  title: Home
  timezone: UTC
  siteUrl: https://home.example
  alerts:
    members: { enabled: true, emailChannel: mail }
    channels:
      - { id: mail, type: email, enabled: false, smtp: { host: smtp.example, from: home@example.com } }
      - { id: hook, type: webhook, url: "https://hook.example" }
`;

let m: typeof import("./member-email");
let store: typeof import("./member-notifications");
let schema: typeof import("./schema");
const NOW = Date.UTC(2026, 11, 5, 12);

beforeAll(async () => {
  await useScratchConfig(CONFIG);
  m = await import("./member-email");
  store = await import("./member-notifications");
  schema = await import("./schema");
});
beforeEach(() => {
  sent.length = 0;
  refuse = false;
  store.resetMemberNotificationsCache();
});

describe("memberMailer", () => {
  it("is the email channel the admin picked, with its server and From set, on or off", () => {
    const alerts = (over: object) => schema.alertsSchema.parse({
      members: { enabled: true, emailChannel: "mail" },
      channels: [{ id: "mail", type: "email", enabled: false, smtp: { host: "smtp.example", from: "a@b.co" } }],
      ...over,
    });
    expect(m.memberMailer(alerts({}))?.id).toBe("mail");
    expect(m.memberMailer(alerts({ members: { enabled: false, emailChannel: "mail" } }))).toBeNull();
    expect(m.memberMailer(alerts({ members: { enabled: true, emailChannel: "" } }))).toBeNull();
    expect(m.memberMailer(alerts({ channels: [{ id: "mail", type: "email", smtp: { host: "", from: "a@b.co" } }] }))).toBeNull();
    expect(m.memberMailer(alerts({ channels: [{ id: "mail", type: "webhook", url: "https://x.example" }] }))).toBeNull();
  });
});

describe("entryEmail", () => {
  it("says what happened, until when in their zone, and links to the feed", () => {
    expect(m.entryEmail({ id: "1", at: NOW, kind: "maintenance", title: "Maintenance: NAS", detail: "New disks", until: NOW + 3_600_000 }, "https://home.example/", "America/New_York")).toEqual({
      title: "Maintenance: NAS",
      body: "New disks\n\nUntil Sat, Dec 5, 8:00 AM",
      url: "https://home.example/notifications",
    });
    expect(m.entryEmail({ id: "2", at: NOW, kind: "down", title: "Plex is down" }, "", "UTC")).toEqual({ title: "Plex is down" });
  });
});

describe("confirming an address", () => {
  const codeOf = () => /: (\d{6})$/.exec(sent.at(-1)!.title)![1];

  it("sends a code, and turns email on once it's entered", async () => {
    const start = await m.startMemberEmail("sam", "sam@example.com", NOW);
    expect(start.ok).toBe(true);
    expect(sent).toEqual([{ to: "sam@example.com", title: expect.stringMatching(/^Your code for Home: \d{6}$/), body: expect.stringContaining("30 minutes") }]);
    // Nothing goes there before.
    const { settings } = await (await import("./config")).readConfigInternal();
    expect(await m.memberEmailChannel(settings, "sam")).toBeNull();
    const wrong = await m.confirmMemberEmail("sam", codeOf() === "000000" ? "111111" : "000000", NOW + 1000);
    expect(wrong).toMatchObject({ ok: false, status: 400 });
    const right = await m.confirmMemberEmail("sam", codeOf(), NOW + 2000);
    expect(right.ok && right.n.email).toMatchObject({ on: true, confirmed: true, address: "sam@example.com" });
  });

  it("refuses an address that isn't one, and a code after its time or its tries", async () => {
    expect(await m.startMemberEmail("kai", "kai at home", NOW)).toMatchObject({ ok: false, status: 400 });
    await m.startMemberEmail("kai", "kai@example.com", NOW);
    expect(await m.confirmMemberEmail("kai", codeOf(), NOW + m.CODE_TTL_MS + 1)).toMatchObject({ ok: false, error: expect.stringMatching(/run out/) });
    await m.startMemberEmail("lee", "lee@example.com", NOW);
    for (let i = 0; i < m.CODE_TRIES; i++) await m.confirmMemberEmail("lee", "999999" === codeOf() ? "999998" : "999999", NOW + 1000);
    expect(await m.confirmMemberEmail("lee", codeOf(), NOW + 2000)).toMatchObject({ ok: false, status: 429 });
  });

  it("sends one a minute, five a day, whatever becomes of the address", async () => {
    expect((await m.startMemberEmail("ana", "ana@example.com", NOW)).ok).toBe(true);
    expect(await m.startMemberEmail("ana", "ana@example.com", NOW + 1000)).toMatchObject({ ok: false, status: 429 });
    for (let i = 1; i < m.CODES_PER_DAY; i++) expect((await m.startMemberEmail("ana", "ana@example.com", NOW + i * m.CODE_GAP_MS)).ok).toBe(true);
    await store.updateMemberNotifications("ana", (n) => ({ ...n, email: { ...store.NO_EMAIL, codeAt: n.email.codeAt, day: n.email.day, sent: n.email.sent } }));
    expect(await m.startMemberEmail("ana", "ana2@example.com", NOW + 10 * m.CODE_GAP_MS)).toMatchObject({ ok: false, error: expect.stringMatching(/a day/) });
    expect((await m.startMemberEmail("ana", "ana2@example.com", NOW + 24 * 3_600_000)).ok).toBe(true);
  });

  it("says so when the server turns the code down, and keeps none", async () => {
    refuse = true;
    expect(await m.startMemberEmail("bo", "bo@example.com", NOW)).toEqual({
      ok: false,
      status: 502,
      // Not what the mail server answered, which names it.
      error: "The code couldn't be sent. Check the address, or ask an admin: the server's log says why.",
    });
    expect(await m.confirmMemberEmail("bo", "123456", NOW + 1000)).toMatchObject({ ok: false, error: "Ask for a code first." });
  });
});

describe("tellMembers", () => {
  it("adds to the feed, and emails whoever has it on", async () => {
    await store.updateMemberNotifications("sam", (n) => ({ ...n, email: { on: true, address: "sam@example.com", confirmed: true } }));
    await store.updateMemberNotifications("kai", (n) => ({ ...n, email: { on: false, address: "kai@example.com", confirmed: true } }));
    const { settings } = await (await import("./config")).readConfigInternal();
    const entry = { id: "e", at: NOW, kind: "down" as const, title: "Plex is down" };
    await m.tellMembers(new Map([["sam", [entry]], ["kai", [entry]]]), settings, NOW);
    expect(sent).toEqual([{ to: "sam@example.com", title: "Plex is down", body: undefined }]);
    expect((await store.readMemberNotifications("kai")).feed).toHaveLength(1);
  });
});
