import { describe, it, expect, vi } from "vitest";
import { adminFallback, isPrivateIp, publicMedia, securityChecklist, truenasFacts, type SecurityFacts } from "./security-checklist";
import { configSchema } from "./schema";

// A deployment with nothing to fix, to vary one fact at a time.
const GREEN: SecurityFacts = {
  adminsWithoutTwoFactor: [],
  passwordStored: true,
  passwordEnv: false,
  sessionSecret: "volume",
  sessionsPersisted: true,
  trustedProxyHops: 1,
  trustedProxies: { cloudflare: false, bad: [] },
  productionEntry: true,
  sessions: [{ ip: "203.0.113.9", https: true, forwarded: true }],
  actionsOn: [],
  idleHours: 24,
  credentials: { source: "file", encrypted: 3, plaintext: 0, unreadable: 0 },
  forwardAuth: { enabled: false, proxies: [] },
  provider: { enabled: false, http: false },
  adminFallback: { password: true, passkey: false, localPasskey: false },
  truenas: { enabled: false, http: [] },
};

const row = (facts: Partial<SecurityFacts>, id: string) => {
  const found = securityChecklist({ ...GREEN, ...facts }).find((r) => r.id === id);
  if (!found) throw new Error(`no row ${id}`);
  return found;
};

describe("securityChecklist (#367)", () => {
  it("is all green for a hardened deployment", () => {
    const rows = securityChecklist(GREEN);
    expect(rows.map((r) => r.id)).toEqual(["totp", "password", "https", "proxy", "secret", "credentials", "sessions", "actions", "idle"]);
    expect(rows.every((r) => r.level === "ok")).toBe(true);
  });

  it("flags two-factor authentication off as red", () => {
    expect(row({ adminsWithoutTwoFactor: ["admin"] }, "totp")).toMatchObject({
      level: "bad",
      detail: expect.stringContaining("Off for admin: a password alone signs in as that admin."),
    });
    // Every admin's own, not only the founding admin's (#1089).
    expect(row({ adminsWithoutTwoFactor: ["sam", "kim"] }, "totp").detail).toContain("Off for sam, kim:");
  });

  it("grades the admin password: stored, env-only, none", () => {
    expect(row({}, "password").level).toBe("ok");
    expect(row({ passwordStored: false, passwordEnv: true }, "password")).toMatchObject({
      level: "warn",
      detail: expect.stringContaining("ADMIN_PASSWORD"),
    });
    expect(row({ passwordStored: false, passwordEnv: false }, "password").level).toBe("bad");
  });

  it("judges HTTPS from the sessions' sign-ins", () => {
    expect(row({ sessions: [{ ip: "10.0.0.5", https: false, forwarded: true }] }, "https").level).toBe("warn");
    expect(row({ sessions: [{ ip: null, https: false, forwarded: true }] }, "https").level).toBe("warn");
    expect(row({ sessions: [{ ip: "203.0.113.9", https: false, forwarded: true }] }, "https")).toMatchObject({
      level: "bad",
      detail: expect.stringContaining("203.0.113.9"),
    });
    expect(
      row(
        { sessions: [{ ip: "10.0.0.5", https: true, forwarded: true }, { ip: "10.0.0.6", https: false, forwarded: true }] },
        "https"
      ).level
    ).toBe("warn");
  });

  it("leaves the sign-in rows out when no session has been seen (boot)", () => {
    const ids = securityChecklist({ ...GREEN, sessions: [] }).map((r) => r.id);
    expect(ids).not.toContain("https");
    expect(ids).not.toContain("proxy");
    expect(ids).toContain("totp");
  });

  describe("reverse proxy (#383)", () => {
    // The proxy row for sign-ins that arrived with X-Forwarded-For (true),
    // without it (false), or the app couldn't tell (null).
    const proxy = (trustedProxyHops: number, forwarded: (boolean | null)[], facts: Partial<SecurityFacts> = {}) =>
      row(
        { trustedProxyHops, sessions: forwarded.map((f) => ({ ip: "1.2.3.4", https: true, forwarded: f })), ...facts },
        "proxy"
      );

    it("is green when the setting matches how sign-ins arrive", () => {
      expect(proxy(0, [false])).toMatchObject({ level: "ok", detail: expect.stringContaining("Reached directly") });
      expect(proxy(1, [true])).toMatchObject({ level: "ok", detail: expect.stringContaining("Behind a reverse proxy") });
      expect(proxy(2, [true])).toMatchObject({ level: "ok", detail: expect.stringContaining("2 proxies") });
    });

    it("is red when it trusts a proxy but a sign-in came straight in", () => {
      // Exposed directly with the default setting: a client can forge
      // X-Forwarded-For to dodge the throttle.
      expect(proxy(1, [false])).toMatchObject({ level: "bad", detail: expect.stringContaining("TRUSTED_PROXY_HOPS=0") });
      expect(proxy(2, [false]).level).toBe("bad");
    });

    it("is amber when sign-ins come through a proxy it doesn't trust", () => {
      // Every client behind the proxy shares one throttle.
      expect(proxy(0, [true])).toMatchObject({
        level: "warn",
        detail: expect.stringMatching(/TRUSTED_PROXY_HOPS is 0.*number of proxies in front\.$/),
      });
    });

    it("says it can't tell, instead of judging, when no sign-in's arrival is known", () => {
      for (const hops of [0, 1]) {
        // Outside the Docker image it never knows.
        expect(proxy(hops, [null], { productionEntry: false })).toMatchObject({
          level: "warn",
          detail: expect.stringMatching(new RegExp(`Can't tell.*Docker image.*TRUSTED_PROXY_HOPS \\(now ${hops}\\)`)),
        });
        // In it, only sessions from before it recorded that are unknown.
        expect(proxy(hops, [null, null])).toMatchObject({
          level: "warn",
          detail: expect.stringMatching(/Can't tell yet.*Sign out and back in/),
        });
      }
    });

    it("judges mixed sessions from the known ones", () => {
      // Unknown sessions neither clear nor raise the verdict.
      expect(proxy(1, [null, true]).level).toBe("ok");
      expect(proxy(1, [null, false]).level).toBe("bad");
      expect(proxy(0, [null, false]).level).toBe("ok");
      expect(proxy(0, [true, null]).level).toBe("warn");
      // One direct sign-in among proxied ones leaves the throttle open at
      // hops=1 ...
      expect(proxy(1, [true, false]).level).toBe("bad");
      // ... so at hops=0 the advice to raise it waits for the direct path to
      // close.
      expect(proxy(0, [true, false])).toMatchObject({
        level: "warn",
        detail: expect.stringContaining("once the portal can be reached only through them"),
      });
      expect(proxy(0, [true]).detail).not.toContain("once the portal");
    });

    // Behind Cloudflare with only the reverse proxy counted, the app takes
    // Cloudflare's servers for the visitors (#675).
    it("is amber when sign-ins come from Cloudflare's servers it doesn't step past", () => {
      const cloudflare = (facts: Partial<SecurityFacts>) =>
        row({ sessions: [{ ip: "172.70.4.5", https: true, forwarded: true }], ...facts }, "proxy");
      expect(cloudflare({})).toMatchObject({
        level: "warn",
        detail: expect.stringMatching(/172\.70\.4\.5, one of Cloudflare's servers.*Set TRUSTED_PROXIES=cloudflare\.$/),
      });
      // Named, a session from before the setting leaves it green.
      expect(cloudflare({ trustedProxies: { cloudflare: true, bad: [] } })).toMatchObject({
        level: "ok",
        detail: expect.stringContaining("Cloudflare in front"),
      });
      // A sign-in that came straight in still outranks it.
      expect(
        row(
          {
            sessions: [
              { ip: "172.70.4.5", https: true, forwarded: true },
              { ip: "203.0.113.9", https: true, forwarded: false },
            ],
          },
          "proxy"
        ).level
      ).toBe("bad");
    });

    it("names what in TRUSTED_PROXIES it can't use", () => {
      expect(securityChecklist(GREEN).some((r) => r.id === "trusted-proxies")).toBe(false);
      expect(row({ trustedProxies: { cloudflare: true, bad: ["cloudfare"] } }, "trusted-proxies")).toMatchObject({
        level: "warn",
        detail: expect.stringContaining(`"cloudfare", which isn't an address, a range or cloudflare`),
      });
    });
  });

  // #1069: a sign-in with no address can't be called new, so the warning
  // of one from a new address can't go out; the checklist says so.
  it("says when the last sign-in came with no address, and how to fix it", () => {
    for (const signInAddresses of [undefined, { lastKnown: null, lastUnknownAt: null }, { lastKnown: true, lastUnknownAt: null }]) {
      expect(securityChecklist({ ...GREEN, signInAddresses }).some((r) => r.id === "addresses")).toBe(false);
    }
    const lastSignInAddress = { lastKnown: false, lastUnknownAt: Date.UTC(2026, 11, 18) };
    expect(row({ signInAddresses: lastSignInAddress, productionEntry: false, trustedProxyHops: 0 }, "addresses")).toMatchObject({
      level: "warn",
      title: "Sign-in addresses",
      detail: expect.stringMatching(/^The last sign-in came with no address, so CtrlCenter can't warn of a sign-in from a new one\. Run it from the Docker image.*TRUSTED_PROXY_HOPS \(now 0\)/),
    });
    const detail = row({ signInAddresses: lastSignInAddress, productionEntry: true, trustedProxyHops: 3 }, "addresses").detail;
    expect(detail).toContain("TRUSTED_PROXY_HOPS (now 3) counts more proxies than it came through");
    expect(detail).toMatch(/Sign out and back in to check\.$/);
  });

  // #1069's review: one with no address among others that had one may have
  // come past the proxy, and stays in view rather than going with the
  // admin's next sign-in.
  it("keeps a sign-in with no address in view when the latest had one", () => {
    const detail = row({ signInAddresses: { lastKnown: true, lastUnknownAt: Date.UTC(2026, 11, 18, 9) } }, "addresses").detail;
    expect(detail).toMatch(/^A sign-in on 2026-12-18 came with no address, though the latest had one/);
    expect(detail).toContain("one that comes past the proxy has no address");
  });

  it("flags a session secret derived from the password", () => {
    expect(row({ sessionSecret: "env" }, "secret").level).toBe("ok");
    expect(row({ sessionSecret: "password" }, "secret")).toMatchObject({
      level: "bad",
      detail: expect.stringContaining("SESSION_SECRET"),
    });
  });

  it("warns about a sign-in provider reached over plain http, only when it's on (#558)", () => {
    expect(securityChecklist(GREEN).some((r) => r.id === "provider")).toBe(false);
    expect(row({ provider: { enabled: true, http: false } }, "provider")).toMatchObject({ level: "ok" });
    expect(row({ provider: { enabled: true, http: true } }, "provider")).toMatchObject({
      level: "warn",
      detail: expect.stringContaining("plain http"),
    });
  });

  it("warns about a TrueNAS reached over plain http, only when one is set up (#560)", () => {
    expect(securityChecklist(GREEN).some((r) => r.id === "truenas")).toBe(false);
    expect(row({ truenas: { enabled: true, http: [] } }, "truenas")).toMatchObject({ level: "ok" });
    expect(row({ truenas: { enabled: true, http: ["TrueNAS"] } }, "truenas")).toMatchObject({
      level: "warn",
      detail: expect.stringMatching(/^TrueNAS is reached over plain http.*revoke/),
    });
    expect(row({ truenas: { enabled: true, http: ["TrueNAS", "Backup"] } }, "truenas").detail).toMatch(
      /^TrueNAS, Backup are reached/
    );
  });

  it("finds the TrueNAS integrations on plain http, an address from the environment included (#560)", () => {
    vi.stubEnv("NAS_URL", "http://nas.lan");
    const integrations = (list: object[]) => configSchema.parse({ integrations: list }).integrations;
    try {
      expect(truenasFacts(integrations([]))).toEqual({ enabled: false, http: [] });
      expect(
        truenasFacts(
          integrations([
            { id: "truenas", type: "truenas", url: "https://nas.lan" },
            { id: "b", type: "truenas", name: "Backup", url: "${NAS_URL}" },
            { id: "c", type: "truenas", name: "Off", url: "http://old.lan", enabled: false },
            { id: "d", type: "truenas", name: "Blank", url: "" },
            { id: "s", type: "sonarr", url: "http://sonarr.lan" },
          ])
        )
      ).toEqual({ enabled: true, http: ["Backup"] });
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("grades sign-in from proxy headers only when it's on (#504)", () => {
    expect(securityChecklist(GREEN).some((r) => r.id === "forward")).toBe(false);
    const on = (forwardAuth: SecurityFacts["forwardAuth"], productionEntry = true) =>
      row({ forwardAuth, productionEntry }, "forward");
    expect(on({ enabled: true, proxies: ["172.18.0.2"] })).toMatchObject({ level: "ok", detail: expect.stringContaining("172.18.0.2") });
    expect(on({ enabled: true, proxies: [] })).toMatchObject({ level: "warn", detail: expect.stringContaining("no proxy address") });
    expect(on({ enabled: true, proxies: ["172.18.0.2"] }, false)).toMatchObject({ level: "warn", detail: expect.stringContaining("Docker image") });
  });

  it("warns when no admin can sign in without the provider or the proxy (#570)", () => {
    const provider = { enabled: true, http: false };
    const forwardAuth = { enabled: true, proxies: ["172.18.0.2"] };
    // Neither is on: nothing to say, whatever the accounts have.
    expect(securityChecklist({ ...GREEN, adminFallback: { password: false, passkey: false, localPasskey: false } }).some((r) => r.id === "fallback")).toBe(false);
    // A provider that is down leaves the usual address: either way in will do.
    expect(row({ provider, adminFallback: { password: true, passkey: false, localPasskey: false } }, "fallback")).toMatchObject({ level: "ok", detail: expect.stringContaining("password") });
    expect(row({ provider, adminFallback: { password: false, passkey: true, localPasskey: false } }, "fallback")).toMatchObject({ level: "ok", detail: expect.stringContaining("passkey") });
    expect(row({ provider, adminFallback: { password: false, passkey: false, localPasskey: false } }, "fallback")).toMatchObject({
      level: "warn",
      title: "Signing in without the provider",
      detail: expect.stringContaining("Add a passkey"),
    });
    // A proxy that is down leaves the app's own address, where a passkey
    // made at the proxy's doesn't work: a password counts, and a passkey
    // only if made at localhost.
    expect(row({ forwardAuth, adminFallback: { password: true, passkey: false, localPasskey: false } }, "fallback")).toMatchObject({ level: "ok" });
    expect(row({ forwardAuth, adminFallback: { password: false, passkey: true, localPasskey: false } }, "fallback")).toMatchObject({
      level: "warn",
      title: "Signing in without the proxy",
      detail: expect.stringContaining("Set a password"),
    });
    expect(row({ forwardAuth, provider, adminFallback: { password: false, passkey: true, localPasskey: false } }, "fallback").level).toBe("warn");
    // A passkey made at localhost works at the app's own address (#661).
    expect(row({ forwardAuth, adminFallback: { password: false, passkey: true, localPasskey: true } }, "fallback")).toMatchObject({
      level: "ok",
      title: "Signing in without the proxy",
      detail: expect.stringContaining("localhost"),
    });
  });

  // Forward-auth whose headers are never believed signs nobody in, so
  // there's no proxy to be locked out by (#661): only the provider counts.
  it("leaves the proxy out of the fallback while its headers aren't believed (#661)", () => {
    const fallback = { password: false, passkey: true, localPasskey: false };
    const noProxies = { enabled: true, proxies: [] };
    const forwardAuth = { enabled: true, proxies: ["172.18.0.2"] };
    expect(securityChecklist({ ...GREEN, forwardAuth: noProxies, adminFallback: fallback }).some((r) => r.id === "fallback")).toBe(false);
    expect(securityChecklist({ ...GREEN, forwardAuth, productionEntry: false, adminFallback: fallback }).some((r) => r.id === "fallback")).toBe(false);
    expect(row({ forwardAuth: noProxies, provider: { enabled: true, http: false }, adminFallback: fallback }, "fallback")).toMatchObject({
      level: "ok",
      title: "Signing in without the provider",
    });
  });

  it("counts only enabled admins' own ways in (#570)", () => {
    const user = (o: Record<string, unknown>) => ({ id: "x", role: "admin", ...o });
    const passkey = { id: "cred", publicKey: "key", counter: 0, transports: [], rpId: "dash.example.com", name: "", createdAt: "", lastUsedAt: "" };
    const of = (users: Record<string, unknown>[]) => adminFallback(configSchema.parse({ auth: { users } }).auth);
    expect(of([user({ id: "ana", provider: null })])).toEqual({ password: false, passkey: false, localPasskey: false });
    expect(of([user({ id: "ana", passwordHash: "h", passwordSalt: "s" })])).toMatchObject({ password: true });
    // A member's password, or a disabled admin's, lets no admin in.
    expect(of([user({ id: "ana" }), user({ id: "bo", role: "member", passwordHash: "h", passwordSalt: "s" })])).toMatchObject({ password: false });
    expect(of([user({ id: "ana" }), user({ id: "bo", enabled: false, passwordHash: "h", passwordSalt: "s" })])).toMatchObject({ password: false });
    expect(of([user({ id: "ana", passkeys: [passkey] })])).toMatchObject({ passkey: true, localPasskey: false });
    expect(of([user({ id: "ana", passkeys: [{ ...passkey, rpId: "localhost" }] })])).toMatchObject({ passkey: true, localPasskey: true });
    expect(of([user({ id: "ana", passkeys: [{ ...passkey, rpId: "dash.localhost" }] })]).localPasskey).toBe(true);
    // ADMIN_PASSWORD stands in for the founding account alone.
    vi.stubEnv("ADMIN_PASSWORD", "from-env");
    expect(of([user({ id: "admin" })]).password).toBe(true);
    expect(of([user({ id: "ana" })]).password).toBe(false);
    vi.unstubAllEnvs();
  });

  it("grades the stored credentials at rest (#370)", () => {
    const of = (credentials: Partial<SecurityFacts["credentials"]>) =>
      row({ credentials: { ...GREEN.credentials, ...credentials } }, "credentials");
    expect(of({}).detail).toContain("config.key");
    expect(of({ source: "env" })).toMatchObject({ level: "ok", detail: expect.stringContaining("CONFIG_KEY") });
    expect(of({ plaintext: 2 })).toMatchObject({ level: "warn", detail: expect.stringContaining("2 stored credentials still in plaintext") });
    expect(of({ source: "none", encrypted: 0, plaintext: 2 })).toMatchObject({ level: "warn", detail: expect.stringContaining("can't hold") });
    expect(of({ unreadable: 1 })).toMatchObject({ level: "bad", detail: expect.stringContaining("1 stored credential can't be opened") });
  });

  it("warns when the session list can't be persisted", () => {
    expect(row({ sessionsPersisted: false }, "sessions").level).toBe("warn");
  });

  it("ties dashboard actions to the second factor", () => {
    expect(row({ actionsOn: ["qBittorrent"] }, "actions")).toMatchObject({
      level: "ok",
      detail: expect.stringContaining("qBittorrent"),
    });
    expect(row({ actionsOn: ["qBittorrent", "Portainer"], adminsWithoutTwoFactor: ["sam"] }, "actions")).toMatchObject({
      level: "ok",
      detail: expect.stringContaining("for the admins with two-factor authentication on, or signed in with a passkey"),
    });
    expect(row({ actionsOn: ["a", "b", "c", "d", "e"] }, "actions").detail).toContain("a, b, c and 2 more");
  });

  it("warns on an idle timeout over a day", () => {
    expect(row({ idleHours: 1 }, "idle").detail).toContain("an hour");
    expect(row({ idleHours: 24 }, "idle").level).toBe("ok");
    expect(row({ idleHours: 72 }, "idle")).toMatchObject({ level: "warn", detail: expect.stringContaining("3 days") });
  });
});

describe("isPrivateIp", () => {
  it("knows the private and loopback ranges, and treats unknown as private", () => {
    for (const ip of ["10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.1.1", "127.0.0.1", "169.254.1.1", "::1", "fd12::1", "fe80::1", "::ffff:10.0.0.1", null]) {
      expect(isPrivateIp(ip), String(ip)).toBe(true);
    }
    for (const ip of ["8.8.8.8", "172.32.0.1", "203.0.113.9", "2001:db8::1", "::ffff:203.0.113.9"]) {
      expect(isPrivateIp(ip), ip).toBe(false);
    }
  });
});

// #785: what a signed-out visitor sees, said in the checklist.
describe("securityChecklist: signed-out visitors (#785)", () => {
  it("isn't a row without the facts (at boot)", () => {
    expect(securityChecklist(GREEN).find((r) => r.id === "everyone")).toBeUndefined();
  });

  // #840: the Media page open to everyone shows signed-out visitors what
  // the media servers hold.
  it("names the Media page when it's for everyone", () => {
    const only = row({ everyone: { apps: 0, bookmarks: 0, boards: [], media: true } }, "everyone");
    expect(only.detail).toMatch(/^The Media page is for everyone: anyone who reaches the site sees it\. The Media page shows them the titles and posters/);
    expect(only.detail).toMatch(/To keep it for members, set Who sees it to Members on General\.$/);
    expect(only.href).toBe("/admin/general#settings-card-media-page");
    const all = row({ everyone: { apps: 2, bookmarks: 0, boards: ["Home"], media: true } }, "everyone");
    expect(all.detail).toMatch(/^2 apps, the Home board and the Media page are for everyone: anyone who reaches the site sees them/);
    expect(all.href).toBe("/admin/apps");
    expect(all.detail).toContain("for the Media page, set Who sees it to Members on General.");
    expect(row({ everyone: { apps: 2, bookmarks: 0, boards: [], media: false } }, "everyone").detail).not.toContain("Media page");
    expect(only.detail).not.toContain("calendar page");
  });

  // #839: with a Sonarr or Radarr among its feeds, the calendar page lists
  // their releases for visitors too.
  it("says the calendar lists the releases when an *arr feeds the page", () => {
    const arrs = row({ everyone: { apps: 0, bookmarks: 0, boards: [], media: true, releases: true } }, "everyone");
    expect(arrs.detail).toContain("The calendar page lists the episodes and films coming, too.");
  });

  // Whether visitors see it goes by the page's own rule (#840's review): on
  // for everyone and fed by an integration switched on and set up. A
  // chosen one switched off feeds nothing, and a visitor gets "not found".
  it("counts the Media page as everyone's only while something feeds it", () => {
    const config = (media: object, integrations: object[]) => {
      const c = configSchema.parse({ settings: { media }, integrations: integrations.map((i) => ({ url: "http://media.lan", apiKey: "k", ...i })) });
      return { settings: c.settings, integrations: c.integrations };
    };
    const everyone = { enabled: true, who: "everyone", integrations: ["plex", "radarr"] };
    expect(publicMedia(config(everyone, [{ id: "plex", type: "plex" }, { id: "radarr", type: "radarr" }]))).toEqual({ media: true, releases: true });
    expect(publicMedia(config(everyone, [{ id: "plex", type: "plex" }, { id: "radarr", type: "radarr", enabled: false }]))).toEqual({ media: true, releases: false });
    expect(publicMedia(config(everyone, [{ id: "plex", type: "plex", enabled: false }]))).toEqual({ media: false, releases: false });
    expect(publicMedia(config(everyone, [{ id: "radarr", type: "radarr", url: "" }]))).toEqual({ media: false, releases: false });
    expect(publicMedia(config({ ...everyone, who: "members" }, [{ id: "plex", type: "plex" }]))).toEqual({ media: false, releases: false });
    expect(publicMedia(config({ ...everyone, enabled: false }, [{ id: "plex", type: "plex" }]))).toEqual({ media: false, releases: false });
  });

  it("says when nothing is for everyone", () => {
    expect(row({ everyone: { apps: 0, bookmarks: 0, boards: [] } }, "everyone")).toMatchObject({ level: "ok", detail: expect.stringContaining("everything is for members") });
  });

  it("counts what is, and is never a worry, even once someone signed in from outside (#1008)", () => {
    const everyone = { apps: 7, bookmarks: 1, boards: ["Home"] };
    const inside = row({ everyone, sessions: [{ ip: "192.168.1.5", https: true, forwarded: false }] }, "everyone");
    expect(inside.level).toBe("ok");
    expect(inside.detail).toMatch(/^7 apps, 1 bookmark and the Home board are for everyone/);
    expect(inside.detail).not.toContain("from outside your network");
    const outside = row({ everyone, sessions: [{ ip: "203.0.113.9", https: true, forwarded: true }] }, "everyone");
    expect(outside.level).toBe("ok");
    expect(outside.detail).toContain("from outside your network");
  });

  // #915: its title led nowhere, and its advice named only an item's editor,
  // and nothing for a board.
  it("leads to what it counts, and says how to keep apps, bookmarks and boards for members", () => {
    expect(row({ everyone: { apps: 3, bookmarks: 2, boards: ["Home"] } }, "everyone").href).toBe("/admin/apps");
    expect(row({ everyone: { apps: 0, bookmarks: 2, boards: ["Home"] } }, "everyone").href).toBe("/admin/bookmarks");
    expect(row({ everyone: { apps: 0, bookmarks: 0, boards: ["Home"] } }, "everyone").href).toBe("/admin/boards");
    expect(row({ everyone: { apps: 0, bookmarks: 0, boards: [] } }, "everyone").href).toBe("/admin/apps");
    expect(row({ everyone: { apps: 3, bookmarks: 0, boards: ["Home"] } }, "everyone").detail).toMatch(
      /To keep some for members, choose Select on Apps, tick them, and set Who sees them to Members; for a board, set Who can open it to Members under Board settings on Boards & widgets\.$/
    );
    expect(row({ everyone: { apps: 2, bookmarks: 1, boards: [] } }, "everyone").detail).toMatch(
      /To keep some for members, choose Select on Apps or Bookmarks, tick them, and set Who sees them to Members\.$/
    );
  });

  // #1101: the advice names only the kinds there are, and the status page
  // is named only when an app is for everyone.
  it("says only what applies to what's for everyone", () => {
    const inside = [{ ip: "192.168.1.5", https: true, forwarded: false }];
    const board = row({ everyone: { apps: 0, bookmarks: 0, boards: ["Home"] }, sessions: inside }, "everyone").detail;
    expect(board).toBe(
      "The Home board is for everyone: anyone who reaches the site sees it, with every widget on that board. To keep it for members, set Who can open it to Members under Board settings on Boards & widgets."
    );
    expect(board).not.toContain("status page");
    expect(board).not.toContain("Select");
    const one = row({ everyone: { apps: 1, bookmarks: 0, boards: [] }, sessions: inside }, "everyone").detail;
    expect(one).toBe(
      "1 app is for everyone: anyone who reaches the site sees it, and the status page lists the apps it checks. To keep it for members, choose Select on Apps, tick it, and set Who sees it to Members."
    );
  });

  it("starts with a capital and says \"it\" for one thing", () => {
    expect(row({ everyone: { apps: 0, bookmarks: 0, boards: ["Home"] } }, "everyone").detail).toMatch(/^The Home board is for everyone: anyone who reaches the site sees it, with every widget on that board\./);
  });
});
