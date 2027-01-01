import { describe, it, expect } from "vitest";
import { configSchema, type Config } from "../schema";
import { bringsLine, bringsWords, importBrings } from "./import-brings";
import { stripExportSecrets } from "./redact";

const config = (over: Record<string, unknown> = {}): Config => configSchema.parse(over);
const person = (id: string, over: Record<string, unknown> = {}) => ({ id, name: id[0].toUpperCase() + id.slice(1), role: "member", passwordHash: "scrypt$hash", enabled: true, ...over });
const sonarr = (over: Record<string, unknown> = {}) => ({ id: "s", type: "sonarr", url: "http://sonarr:8989", apiKey: "k", allowActions: true, ...over });
const words = (file: Config, now: Config, host = "home.example.com") => bringsWords(importBrings(file, now, host));

describe("what an import brings back", () => {
  it("is nothing for a file like what's there", () => {
    const same = { auth: { users: [person("ana")] }, integrations: [sonarr()] };
    expect(words(config(same), config(same))).toEqual([]);
    expect(bringsLine(importBrings(config(same), config(same)))).toBe("");
    // Nor for one with less than that.
    expect(words(config(), config(same))).toEqual([]);
  });

  it("names the accounts it adds, an admin as one, and whether they can sign in", () => {
    const file = config({ auth: { users: [person("ana", { role: "admin" }), person("bo"), person("cy", { passwordHash: "" }), person("di", { enabled: false })] } });
    expect(words(file, config({ auth: { users: [person("bo")] } }))).toEqual([
      "An account comes back: Ana (an admin). It can sign in with the password it had.",
      "An account comes back: Cy. It has no password until you give it one.",
      "An account comes back: Di. It's disabled until you enable it.",
    ]);
  });

  it("says an account without a password signs in another way, where it has one that works", () => {
    const passkey = { id: "k", publicKey: "p", rpId: "home.example.com" };
    const users = [person("ana", { passwordHash: "", passkeys: [passkey] }), person("bo", { passwordHash: "", provider: { iss: "https://id.example.com", sub: "b", name: "bo" } })];
    const cloud = { signIn: { oidc: { enabled: true, label: "Cloud", issuer: "https://id.example.com", clientId: "c", clientSecret: "k" } } };
    expect(words(config({ auth: { users }, settings: cloud }), config({ settings: cloud }))).toEqual(["2 accounts come back: Ana and Bo. None has a password, and each signs in with its passkey or provider."]);
    expect(words(config({ auth: { users } }), config())).toEqual([
      "An account comes back: Ana. It has no password, and signs in with its passkey or provider.",
      "An account comes back: Bo. It has no password until you give it one.",
    ]);
    // The passkey is for the address it was made at.
    expect(words(config({ auth: { users } }), config(), "new.example.com")).toEqual(["2 accounts come back: Ana and Bo. None has a password until you give it one."]);
  });

  it("names the admins first, where a long list is cut short", () => {
    const users = Array.from({ length: 30 }, (_, i) => person(`p${i}`, i > 27 ? { role: "admin" } : {}));
    expect(words(config({ auth: { users } }), config())[0]).toMatch(/^30 accounts come back: P28 \(an admin\), P29 \(an admin\), P0, .* and 20 more\./);
  });

  it("names the services whose actions it turns on, and one that's moved with them on", () => {
    const now = config({ integrations: [sonarr({ allowActions: false }), sonarr({ id: "t" }), sonarr({ id: "u", name: "Second", url: "http://old:8989" })] });
    const file = config({ integrations: [sonarr({ name: "Shows" }), sonarr({ id: "t" }), sonarr({ id: "u", name: "Second" })] });
    expect(words(file, now)).toEqual(["Actions are turned on for Shows and Second."]);
  });

  it("says what here isn't checked or asked any more, and nothing of what comes with the file", () => {
    const site = (kept: boolean, ...ids: string[]) =>
      config({ integrations: ids.map((id) => sonarr({ id, name: id.toUpperCase(), allowActions: false, allowInsecureTls: !kept })), settings: { webhooks: { buttons: ids.map((id) => ({ id, name: `Run ${id}`, url: "http://ci.test/run", confirm: kept })) } } });
    expect(words(site(false, "a", "b", "c"), site(true, "a", "b"))).toEqual(["Certificates aren't checked any more for A and B.", "Buttons run without asking first: Run a and Run b."]);
    expect(words(site(false, "a"), site(true, "a"))[1]).toBe("A button runs without asking first: Run a.");
    expect(words(site(true, "a"), site(false, "a"))).toEqual([]);
    expect(bringsLine(importBrings(site(false, "a"), site(true, "a")))).toBe("certificates aren't checked any more for A; a button runs without asking first: Run a");
  });

  it("keeps a long list of names short", () => {
    const many = Array.from({ length: 14 }, (_, i) => sonarr({ id: `s${i}`, name: `S${i}` }));
    expect(words(config({ integrations: many }), config())).toEqual(["Actions are turned on for S0, S1, S2, S3, S4, S5, S6, S7, S8, S9 and 4 more."]);
  });

  it("names what's here that more people would see or fewer, and what comes with the file", () => {
    const site = (visibility: "public" | "private") =>
      config({
        schemaVersion: 3,
        boards: [{ id: "home", name: "Home", visibility: "public", layout: { sections: [{ widget: "c", span: 12 }] } }, { id: "attic", name: "Attic", visibility, layout: { sections: [{ widget: "n", span: 12 }] } }],
        widgets: [{ id: "c", type: "clock" }, { id: "n", type: "notes", title: "Chores", content: "Mind the step" }],
        apps: [{ id: "nas", name: "NAS", url: "http://nas", private: visibility === "private" }],
      });
    const said = importBrings(site("public"), site("private"));
    expect(bringsWords(said)).toEqual(["More people would see boards: Attic (everyone).", "More people would see apps: NAS (everyone)."]);
    expect(bringsLine(said)).toBe("more people see boards: Attic (everyone); more people see apps: NAS (everyone)");
    const closed = importBrings(site("private"), site("public"));
    expect(bringsWords(closed)).toEqual(["Fewer people would see boards: Attic (everyone).", "Fewer people would see apps: NAS (everyone)."]);
    expect(bringsLine(closed)).toBe("fewer people see boards: Attic (everyone); fewer people see apps: NAS (everyone)");
    // Onto a new site, with none of it.
    const fresh = importBrings(site("public"), config());
    expect(bringsWords(fresh)).toEqual(["New boards: Attic (everyone).", "New cards: Clock (everyone).", "New apps: NAS (everyone)."]);
    expect(bringsLine(fresh)).toBe("new boards: Attic (everyone); new cards: Clock (everyone); new apps: NAS (everyone)");
    expect(words(site("private"), config())).toEqual(["New cards: Clock (everyone)."]);
  });

  it("reads a file exported without its secrets as it's stored", () => {
    const site = (url: string) =>
      config({ schemaVersion: 3, boards: [{ id: "home", name: "Home", visibility: "public", layout: { sections: [{ widget: "n", span: 12 }] } }], widgets: [{ id: "n", type: "feed", title: "News", urls: [url] }], auth: { permissions: { everyone: ["readingPage"], members: ["readingPage"] } } });
    const now = site("https://news.example.com/feed");
    expect(words(config(stripExportSecrets(now)), now)).toEqual([]);
    expect(now.widgets[0]).toMatchObject({ urls: ["https://news.example.com/feed"] });
  });

  it("says what changes in how people sign in, and what may read the site", () => {
    const site = (oidc = {}, forwardAuth = {}, mcp = false) => config({ settings: { mcp: { enabled: mcp }, signIn: { oidc, forwardAuth } } });
    const cloud = { enabled: true, label: "Cloud", issuer: "https://id.example.com", clientId: "c", clientSecret: "k" };
    const proxy = { enabled: true, proxies: ["10.0.0.2"] };
    expect(words(site(cloud, proxy, true), site())).toEqual(["Signing in through Cloud is turned on.", "Signing in through the reverse proxy is turned on.", "The MCP endpoint is turned on."]);
    expect(words(site(), site(cloud, proxy, true))).toEqual(["Signing in through Cloud is turned off.", "Signing in through the reverse proxy is turned off.", "The MCP endpoint is turned off."]);
    expect(words(site({ ...cloud, label: "", createAccounts: true }), site())).toEqual(["Signing in through a provider is turned on, and makes an account for anyone new."]);
    expect(words(site(cloud, { ...proxy, proxies: ["0.0.0.0/0"] }), site(cloud, proxy))).toEqual(["Signing in through the reverse proxy is set up differently."]);
    // Another provider's people, each given an account.
    expect(words(site({ ...cloud, issuer: "https://other.example.com", createAccounts: true }), site({ ...cloud, createAccounts: true }))).toEqual(["Signing in through Cloud is set up differently, and makes an account for anyone new."]);
    // On, and not set up: nobody can.
    expect(words(site({ ...cloud, clientId: "" }, { enabled: true }), site())).toEqual([]);
    // Exported without its secret, which stays as it is here; one that's off.
    expect(words(site({ ...cloud, clientSecret: "" }), site(cloud))).toEqual([]);
    expect(words(site({ label: "Old" }), site())).toEqual([]);
    expect(bringsLine(importBrings(site(cloud), site()))).toBe("signing in through Cloud is turned on");
  });

  it("says what may post to the site, and that search engines may list it", () => {
    const site = (webhook: boolean, settings: object = {}) => config({ integrations: [sonarr({ allowActions: false, webhook: { enabled: webhook, token: "t" } })], settings });
    const on = { webhooks: { enabled: true } };
    expect(words(site(true, on), site(true))).toEqual(["Inbound webhooks are turned on for Sonarr."]);
    expect(words(site(true, on), site(false, on))).toEqual(["Inbound webhooks are turned on for Sonarr."]);
    expect(words(site(true, on), site(true, on))).toEqual([]);
    expect(words(site(true), site(true, on))).toEqual([]);
    expect(words(site(true), site(true, { hideFromSearchEngines: true }))).toEqual(["Search engines aren't asked to leave the site out any more."]);
  });

  it("says what changes in who may see and do what", () => {
    const file = config({ auth: { permissions: { everyone: ["health"], members: ["health"] } } });
    const said = importBrings(file, config());
    expect(said.permissions).toContain("everyone got");
    expect(bringsWords(said)).toEqual([`Permissions change: ${said.permissions}.`]);
    expect(bringsLine(importBrings(config({ auth: { users: [person("ana")] }, integrations: [sonarr()] }), config()))).toBe("added Ana; actions turned on for Sonarr");
  });
});
