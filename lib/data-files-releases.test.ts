import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { RELEASES, openHome } from "./__fixtures__/open";
import { log } from "./log";

// The files beside config.yaml as each release wrote them (#1461), opened by
// today's code: every one has a version and a tolerance of its own, and their
// own tests build them by hand. What a fixture holds is read from the
// fixture (lib/__fixtures__/README.md), and nothing in it may be lost.

type Raw = Record<string, unknown>;
const json = (file: string): Raw => JSON.parse(fs.readFileSync(file, "utf8")) as Raw;
const has = (release: string, file: string) => fs.existsSync(path.join(__dirname, "__fixtures__", `data-${release}`, file));

const rowsOf = (file: string, tables: string[]) => {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    return Object.fromEntries(tables.map((table) => [table, db.prepare(`SELECT count(*) AS n FROM "${table}"`).get()!.n]));
  } finally {
    db.close();
  }
};

// For a book whose entries are compared whole.
const isAnything = (v: unknown): v is unknown => v !== undefined;

describe.each(RELEASES)("the data %s left", (release) => {
  let home: ReturnType<typeof openHome>;
  beforeAll(() => {
    home = openHome(release);
  });
  afterAll(() => home.close());

  const rows = () => rowsOf(home.at("status-history.db"), Object.keys(home.about.history));

  it("has every check and outage in the status history", async () => {
    const history = await import("./status-history");
    await history.loadHistory();
    for (const [app, was] of Object.entries(home.about.outages)) {
      // How long one still going on has been is up to when it's asked.
      const bare = (o: { startMs: number; endMs: number | null; exact: boolean; note?: string }) => ({ startMs: o.startMs, endMs: o.endMs, exact: o.exact, note: o.note });
      expect(history.getAppDetail(app, "UTC", 1).outages.map(bare), app).toEqual(was.map(bare));
    }
    // Nothing leaves the file as it's opened (what today's code notes of it
    // goes in `meta`), and a check of its own goes in beside them.
    const { meta, ...was } = home.about.history;
    expect(rows()).toMatchObject(was);
    expect(rows().meta).toBeGreaterThanOrEqual(meta);
    history.recordResults([{ id: "new-app", up: true, status: 200, ms: 12 }], home.about.wroteAt);
    await history.flush();
    expect(rows()).toMatchObject({ ...was, buckets: was.buckets + 1, readings: was.readings + 1 });
  });

  it("keeps everyone signed in, and takes their passwords and codes", async () => {
    const [{ readConfigInternal }, { verifySession }, { listSessions }, { accountsOf }, { verifyCredentials }] = await Promise.all([import("./config"), import("./auth"), import("./sessions"), import("./accounts"), import("./credentials")]);
    const { auth } = await readConfigInternal();
    expect(await listSessions()).toHaveLength((json(home.at("sessions.json")).sessions as Raw[]).length);
    for (const [who, cookies] of Object.entries(home.about.cookies)) expect((await verifySession(Object.values(cookies)[0], auth))?.account.id, who).toBe(who);
    const accounts = new Map(accountsOf(auth).map((a) => [a.id, a]));
    const { PEOPLE, totpCode } = await import("../scripts/running-release.mjs");
    for (const { username, password } of Object.values(PEOPLE)) {
      const account = accounts.get(username);
      // 3.0 has the one account.
      if (release === "3.0" && username !== "admin") continue;
      const second = home.about.totp.id === username;
      expect(await verifyCredentials(account!, password, second ? totpCode(home.about.totp.secret, home.about.wroteAt + 30_000) : undefined), username).toMatchObject({ ok: true });
      expect((await verifyCredentials(account!, "wrong", undefined)).ok, username).toBe(false);
      if (second) expect(await verifyCredentials(account!, password, home.about.totp.recovery[0]), "a recovery code").toMatchObject({ ok: true });
    }
  });

  it("has its security log", async () => {
    const { listSecurityEvents } = await import("./security-events");
    expect(await listSecurityEvents(1000)).toHaveLength(fs.readFileSync(home.at("security-events.jsonl"), "utf8").trim().split("\n").length);
  });

  it.runIf(has(release, "api-tokens.json"))("takes its API tokens and its invite link", async () => {
    const [{ verifyToken }, { findInvite }] = await Promise.all([import("./api-tokens"), import("./invites")]);
    const tokens = await Promise.all(home.about.tokens!.map((t) => verifyToken(t)));
    expect(tokens.map((t) => [t?.name, t?.scope])).toEqual([["Home Assistant", "read"], ["Backup job", "actions"]]);
    expect(await findInvite(home.about.invite!)).toMatchObject({ account: "jo" });
  });

  it.runIf(has(release, "alert-state.json"))("goes on with the alerts it had open or waiting", async () => {
    const [state, { deliveryLogs }] = await Promise.all([import("./alert-state"), import("./delivery-log")]);
    const books = json(home.at("alert-state.json")).books as Record<string, Raw>;
    await state.loadAlertState();
    for (const [name, book] of Object.entries(books)) expect(Object.fromEntries(state.readBook(name as Parameters<typeof state.readBook>[0], isAnything)), name).toEqual(book);
    const sent = (books.sent ?? {}) as Record<string, { recent: unknown[] }>;
    const logs = await deliveryLogs(Object.keys(sent));
    for (const [channel, { recent }] of Object.entries(sent)) expect(logs[channel]?.recent, channel).toHaveLength(recent.length);
  });

  it.runIf(has(release, "webhook-digest.json"))("still has the events it held to send together", async () => {
    const digest = await import("./webhook-digest");
    const groups = json(home.at("webhook-digest.json")).groups as { bursts: { items: unknown[] }[] }[];
    const restored = await digest.restoreWebhookDigests({ send: async () => {} });
    expect(restored).toBe(groups.length);
    expect(digest.pendingWebhookDigests().map((g) => g.count)).toEqual(groups.map((g) => g.bursts.reduce((n, b) => n + b.items.length, 0)));
    digest.resetWebhookDigest();
  });

  it.runIf(has(release, "monitor-history.json"))("has the day's readings for the charts", async () => {
    const history = await import("./monitor-history");
    const { historyOf } = history;
    await history.loadHistory();
    const { version, series } = json(home.at("monitor-history.json")) as { version: number; series: Record<string, { readings: unknown[] }> };
    const drawn = () => Object.fromEntries(Object.keys(series).map((id) => [id, historyOf(id, "hour")]));
    const first = drawn();
    for (const [id, h] of Object.entries(first)) expect(Object.keys(h.series).length, id).toBeGreaterThan(0);
    // Written again in today's form, and read from it.
    expect(version).toBeLessThanOrEqual(2);
    await history.writeSpool();
    history.resetHistory();
    await history.loadHistory();
    expect(drawn()).toEqual(first);
  });

  it.runIf(has(release, "discovery.json"))("leaves alone the services it was told to", async () => {
    const { readIgnored } = await import("./discovery-server");
    expect([...(await readIgnored())]).toEqual(json(home.at("discovery.json")).ignored);
  });

  it.runIf(has(release, "notifications/sam.json"))("tells its members of the same apps", async () => {
    const { readMemberNotifications } = await import("./member-notifications");
    expect(await readMemberNotifications("sam")).toMatchObject(json(home.at("notifications/sam.json")).values as Raw);
  });

  it.runIf(has(release, "todo"))("has what's on its to-do lists", async () => {
    const { readTodoList } = await import("./todo-lists");
    const { items } = json(home.at("todo/shopping.json")) as { items: Raw[] };
    expect(items.length).toBeGreaterThan(0);
    expect((await readTodoList("shopping")).items).toEqual(items);
  });
});

// What today's code does with a file from a version it doesn't know, a newer
// release's after going back to this one: these begin again, and what they
// held is lost at their next write. The rest read what they know of it.
describe("a file from a version this one doesn't know", () => {
  const newest = RELEASES.at(-1)!;
  let home: ReturnType<typeof openHome>;
  const inVersion99 = (file: string) => {
    const kept = json(home.at(file));
    fs.writeFileSync(home.at(file), JSON.stringify({ ...kept, version: 99 }));
  };
  const opened = async <T>(run: () => Promise<T>): Promise<T> => {
    home = openHome(newest);
    const warn = vi.spyOn(log, "warn").mockImplementation(() => {});
    try {
      return await run();
    } finally {
      warn.mockRestore();
      home.close();
    }
  };

  it("starts afresh: the alert state, the webhook digest, the charts' day and the services left alone", async () => {
    await opened(async () => {
      for (const file of ["alert-state.json", "webhook-digest.json", "monitor-history.json", "discovery.json"]) inVersion99(file);
      const [alerts, digest, charts, discovery] = await Promise.all([import("./alert-state"), import("./webhook-digest"), import("./monitor-history"), import("./discovery-server")]);
      const ids = Object.keys(json(home.at("monitor-history.json")).series as Raw);
      await alerts.loadAlertState();
      expect(alerts.readBook("deliveries", isAnything).size).toBe(0);
      expect(await digest.restoreWebhookDigests({ send: async () => {} })).toBe(0);
      await charts.loadHistory();
      expect(ids.filter((id) => Object.keys(charts.historyOf(id, "hour").series).length > 0)).toEqual([]);
      expect((await discovery.readIgnored()).size).toBe(0);
    });
  });

  it("reads on: sessions, tokens, invites, members' alerts and accounts' choices", async () => {
    await opened(async () => {
      for (const file of ["sessions.json", "api-tokens.json", "invites.json", "notifications/sam.json", "prefs/sam.json"]) inVersion99(file);
      const [{ listSessions }, { listTokens }, { findInvite }, { readMemberNotifications }, { readAccountPrefs }] = await Promise.all([import("./sessions"), import("./api-tokens"), import("./invites"), import("./member-notifications"), import("./account-prefs")]);
      expect((await listSessions()).length).toBeGreaterThan(0);
      expect(await listTokens()).toHaveLength(2);
      expect(await findInvite(home.about.invite!)).not.toBeNull();
      expect((await readMemberNotifications("sam")).apps).not.toEqual([]);
      expect(Object.keys((await readAccountPrefs("sam"))!)).not.toEqual([]);
    });
  });

  it("leaves the status history as it is, and keeps its own in memory", async () => {
    await opened(async () => {
      const db = new DatabaseSync(home.at("status-history.db"));
      db.exec("PRAGMA user_version = 99");
      db.close();
      const history = await import("./status-history");
      await history.loadHistory();
      history.recordResults([{ id: "new-app", up: true, status: 200, ms: 12 }], Date.now());
      await history.flush();
      expect(rowsOf(home.at("status-history.db"), Object.keys(home.about.history))).toEqual(home.about.history);
      expect(history.getHistory(["new-app"]).apps[0].uptime.d1).toBe(100);
    });
  });
});
