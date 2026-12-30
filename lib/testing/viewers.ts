// A sample site for the tests of who gets what (#1436): everyone who can look
// at it, signed in, and a config whose every name says who it's for. A name
// is a mark, `zz-<who>-<what>`: one for `everyone`, `members`, `ops` (a
// custom group) or `admins` is what an app, a bookmark, a board or a card is
// called; a `secret` one is a host, an address or an error's own words, which
// only an admin may have; a `credential` one is nobody's to be sent. So what
// a page or a route gives someone is checked by the marks in it.
//
// lib/config reads CONFIG_PATH as it loads, so this imports nothing that
// loads it: a test calls openSite() first, and imports the routes after.
import fs from "node:fs/promises";
import * as YAML from "js-yaml";
import { vi } from "vitest";
import { memberSession, useScratchConfig as scratchConfig } from "./routes";
import { FAKE_KEY, startFakeServices } from "../../scripts/fake-services.mjs";

// A visitor, a member, a member of a custom group with a set of its own, an
// admin held until it sets up two-factor (#449), an admin's personal API
// token that only reads (#538), and an admin.
export const VIEWERS = ["visitor", "member", "group", "held", "token", "admin"] as const;
export type ViewerKind = (typeof VIEWERS)[number];

export const WHOSE = ["everyone", "members", "ops", "admins"] as const;
export type Whose = (typeof WHOSE)[number];
type Kind = Whose | "secret" | "credential";

export const mark = (kind: Kind, what: string) => `zz-${kind}-${what}`;
const host = (what: string) => `http://${mark("secret", what)}.test`;

// Each viewer's marks. An account held for its second factor is a visitor,
// and a token is its account.
export const MAY_HAVE: Record<ViewerKind, readonly Kind[]> = {
  visitor: ["everyone"],
  member: ["everyone", "members"],
  group: ["everyone", "members", "ops"],
  held: ["everyone"],
  token: [...WHOSE, "secret"],
  admin: [...WHOSE, "secret"],
};

const MARK = /zz-(everyone|members|ops|admins|secret|credential)-[a-z0-9-]*[a-z0-9]/g;
// The marks in what someone was sent, each once, in order. An address in it
// may be written as part of another.
export function marksIn(text: string): string[] {
  let all = text;
  try {
    all += `\n${decodeURIComponent(text)}`;
  } catch {
    // Not all of it is an address.
  }
  return [...new Set(all.match(MARK) ?? [])].sort();
}
// Those of them that aren't this viewer's to have.
export const notTheirs = (viewer: ViewerKind, marks: readonly string[]) => marks.filter((m) => !MAY_HAVE[viewer].includes(m.split("-")[1] as Kind));

const audienceOf = (whose: Whose) => (whose === "everyone" ? {} : whose === "members" ? { audience: { members: true } } : whose === "ops" ? { audience: { groups: ["ops"] } } : {});
const itemFor = (whose: Whose) => ({ private: whose !== "everyone", ...audienceOf(whose) });
const boardFor = (whose: Whose) => ({ id: mark(whose, "board"), name: mark(whose, "board-name"), visibility: whose === "everyone" ? "public" : "private", ...audienceOf(whose) });

export const feedAddress = (whose: Whose) => `${host(`feed-${whose}`)}/feed.xml`;
export const feedPictureAddress = (whose: Whose) => `${host(`feed-${whose}`)}/picture.png`;
export const PASSWORD = mark("credential", "admin-password");
export const PUSH_TOKEN = mark("secret", "push-token");
export const HOOK_TOKEN = mark("credential", "hook-token");

// Everyone gets less than the sets do as they come, and the group's own set
// adds to it, so that whoever has a page is told apart.
export const PERMISSIONS = { everyone: ["counts", "calendarPage", "readingPage"], members: ["mediaPage"], groups: { ops: ["health", "playing"] } };

export function siteConfig() {
  return {
    schemaVersion: 3,
    settings: {
      setupComplete: true,
      title: "Home",
      siteUrl: host("site"),
      statusChecks: true,
      weather: { enabled: false },
      media: { enabled: true, who: "members", integrations: ["plex"] },
      mcp: { enabled: true },
      alerts: {
        enabled: true,
        members: { enabled: true, emailChannel: "mail" },
        channels: [
          { id: "chat", type: "webhook", name: mark("admins", "channel"), url: `${host("chat")}/${mark("credential", "chat-token")}` },
          {
            id: "mail",
            type: "email",
            name: mark("admins", "mail"),
            smtp: { host: `${mark("secret", "smtp")}.test`, user: mark("secret", "smtp-user"), pass: mark("credential", "smtp-password"), from: `${mark("secret", "from")}@mail.test`, to: `${mark("secret", "to")}@mail.test` },
          },
        ],
      },
      webhooks: {
        enabled: true,
        digestSeconds: 0,
        sonarr: { enabled: true, token: HOOK_TOKEN, url: host("sonarr") },
        buttons: [{ id: "lights", name: mark("admins", "button"), url: `${host("button")}/${mark("credential", "button-token")}`, body: mark("secret", "button-body") }],
      },
      signIn: {
        oidc: { enabled: true, label: "House sign-in", issuer: host("provider"), clientId: mark("secret", "client"), clientSecret: mark("credential", "client-secret") },
        forwardAuth: { logoutUrl: `${host("logout")}/` },
      },
      statusAnnouncements: [{ id: "works", title: mark("everyone", "announcement"), body: "Back at noon", kind: "info", startsAt: "", endsAt: "", apps: [] }],
    },
    groups: WHOSE.map((w) => ({ id: mark(w, "items"), name: mark(w, "items-name") })),
    apps: [
      ...WHOSE.map((w) => ({
        id: mark(w, "app"),
        name: mark(w, "app-name"),
        url: `https://${mark(w, "app-address")}.test`,
        checkUrl: `${host(`check-${w}`)}/health`,
        keyword: mark("secret", "keyword"),
        mac: "aa:bb:cc:dd:ee:ff",
        group: mark(w, "items"),
        tags: [mark(w, "tag")],
        integration: "plex",
        figuresFor: w === "everyone" ? "public" : w === "admins" ? "admin" : "members",
        ...itemFor(w),
      })),
      // A check alone, on no board (#1190).
      { id: mark("everyone", "alone"), name: mark("everyone", "alone-name"), url: `${host("check-alone")}/`, onBoards: false, group: mark("everyone", "items") },
      { id: mark("admins", "backup"), name: mark("admins", "backup-name"), url: "", checkType: "push", pushToken: PUSH_TOKEN, private: true, group: mark("admins", "items") },
    ],
    bookmarks: WHOSE.map((w) => ({ id: mark(w, "link"), name: mark(w, "link-name"), url: `https://${mark(w, "link-address")}.test`, group: mark(w, "items"), ...itemFor(w) })),
    integrations: [
      { id: "plex", type: "plex", name: mark("admins", "plex"), url: host("plex"), apiKey: mark("credential", "plex-key") },
      { id: "portainer", type: "portainer", name: mark("admins", "portainer"), url: host("portainer"), apiKey: mark("credential", "portainer-key"), allowActions: true },
      { id: "sonarr", type: "sonarr", name: mark("admins", "sonarr"), url: host("unreachable"), apiKey: mark("credential", "sonarr-key"), webhook: { enabled: true, token: mark("credential", "sonarr-hook"), url: "" } },
    ],
    // A board for each of them, with a feed on it, whose stories and pictures
    // are only theirs.
    boards: WHOSE.map((w) => ({ ...boardFor(w), layout: { sections: [{ widget: mark(w, "feed") }, { widget: mark(w, "notes") }] } })),
    widgets: WHOSE.flatMap((w) => [
      { id: mark(w, "feed"), type: "feed", title: mark(w, "feed-title"), urls: [feedAddress(w)], pictures: true },
      { id: mark(w, "notes"), type: "notes", title: mark(w, "notes-title"), content: mark(w, "note") },
    ]),
    auth: {
      groups: ["ops"],
      permissions: PERMISSIONS,
      users: [
        { id: "admin", role: "admin", passwordHash: mark("credential", "admin-hash"), passwordSalt: mark("credential", "admin-salt") },
        { id: mark("admins", "account"), name: "Someone else", role: "member", passwordHash: mark("credential", "other-hash"), passwordSalt: "s" },
        { id: "kept", role: "admin", requireTwoFactor: true, passwordHash: mark("credential", "kept-hash"), passwordSalt: "s" },
      ],
    },
  };
}

const rss = (whose: string) =>
  `<rss><channel><title>${mark(whose as Whose, "feed-source")}</title><item><title>${mark(whose as Whose, "story")}</title><link>https://example.com/${whose}</link>` +
  `<pubDate>${new Date(Date.now() - 3600_000).toUTCString()}</pubDate><description>${mark(whose as Whose, "summary")}</description>` +
  `<enclosure url="${feedPictureAddress(whose as Whose)}" type="image/png"/></item></channel></rss>`;

// The site's network, in place of fetch: its feeds, a Plex and a Portainer
// from the sample services, a button that does nothing, and no other, whose
// failure names its host.
function answerFor(sample: string, real: typeof fetch): typeof fetch {
  return async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const name = /^zz-secret-([a-z0-9-]+)\.test$/.exec(url.hostname)?.[1];
    const feed = name && /^feed-(\w+)$/.exec(name)?.[1];
    if (feed) return new Response(rss(feed), { headers: { "content-type": "application/rss+xml" } });
    if (name === "button" || (name === "portainer" && init?.method === "POST")) return new Response(null, { status: 204 });
    if (name === "plex" || name === "portainer") {
      const headers = new Headers(init?.headers);
      for (const [k, v] of [...headers]) if (v.includes("zz-credential-")) headers.set(k, FAKE_KEY);
      return real(`${sample}/${name}${url.pathname}${url.search}`, { ...init, headers });
    }
    throw new TypeError("fetch failed", { cause: Object.assign(new Error(`getaddrinfo ENOTFOUND ${url.hostname}`), { code: "ENOTFOUND", hostname: url.hostname }) });
  };
}

export type Site = {
  // A session (or a token, by its Authorization header) for a viewer: a new
  // one each time, as some routes end it.
  as: (viewer: ViewerKind) => Promise<{ session?: string; headers?: Record<string, string> }>;
  // Its config as it was opened, whatever a test has changed since.
  reset: () => Promise<void>;
  text: () => Promise<string>;
  write: (change: (config: ReturnType<typeof siteConfig>) => void) => Promise<void>;
  close: () => Promise<void>;
};

export async function openSite(change: (config: ReturnType<typeof siteConfig>) => void = () => {}): Promise<Site> {
  const services = await startFakeServices();
  vi.stubGlobal("fetch", answerFor(services.base, globalThis.fetch));
  vi.stubEnv("ADMIN_PASSWORD", PASSWORD);
  const config = siteConfig();
  change(config);
  const path = await scratchConfig(YAML.dump(config));
  const { createSessionToken } = await import("../auth");
  const { createSession } = await import("../sessions");
  const { readConfigInternal } = await import("../config");
  await memberSession("sam");
  await memberSession("olive", ["ops"]);
  const opened = await fs.readFile(path, "utf8");
  // Each write is read as a new one, however soon after the last.
  let at = Date.now();
  const put = async (text: string) => {
    await fs.writeFile(path, text, "utf8");
    at += 1000;
    await fs.utimes(path, at / 1000, at / 1000);
  };
  const signedIn = async (id: string, twoFactor = false) => {
    const account = (await readConfigInternal()).auth.users.find((u) => u.id === id)!;
    return createSessionToken(account, await createSession({ ip: "127.0.0.1", userAgent: "test", account: id, twoFactor }));
  };
  const { createToken } = await import("../api-tokens");
  const { token } = await createToken("admin", "Reads", "read", null);
  return {
    as: async (viewer) => {
      if (viewer === "visitor") return {};
      if (viewer === "token") return { headers: { authorization: `Bearer ${token}` } };
      // The admin's second factor, which running an action takes (#1089).
      return { session: await signedIn({ member: "sam", group: "olive", held: "kept", admin: "admin" }[viewer], viewer === "admin") };
    },
    reset: () => put(opened),
    text: () => fs.readFile(path, "utf8"),
    write: async (edit) => {
      const now = YAML.load(opened) as ReturnType<typeof siteConfig>;
      edit(now);
      await put(YAML.dump(now));
    },
    close: async () => {
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
      await services.close();
    },
  };
}
