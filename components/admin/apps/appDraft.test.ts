import { describe, it, expect } from "vitest";
import { appItemSchema, type Group } from "@/lib/schema";
import { visibilitySummary } from "../editor/visibility";
import {
  BLANK_APP,
  UP_OK,
  UP_SIGNIN,
  appPayload,
  appSummaries,
  draftOfApp,
  expectForMode,
  modeFromExpect,
  stateDetail,
  stateWord,
  validateApp,
  type AppDraft,
} from "./appDraft";
import { bookmarkPayload, blankBookmark, validateBookmark } from "../bookmarks/bookmarkDraft";

// What an app's editor sends, what it refuses to send, and what its sections
// say of themselves (#585).
const draft = (over: Partial<AppDraft> = {}): AppDraft => ({ ...BLANK_APP, name: "Plex", url: "https://plex.lan", ...over });
const GROUPS: Group[] = [{ id: "g_media", name: "Media" }];

describe("an app's draft", () => {
  it("reads a stored app back into the fields as typed", () => {
    const app = appItemSchema.parse({
      id: "a",
      name: "Plex",
      url: "https://plex.lan",
      group: "g_media",
      tags: ["video", "family"],
      private: true,
      audience: { users: ["sam"] },
      expectStatus: "200-399",
      interval: 10,
    });
    expect(draftOfApp(app, GROUPS)).toMatchObject({
      groupName: "Media",
      tags: "video, family",
      private: true,
      some: true,
      upMode: "ok",
      interval: "10",
      timeout: "",
      methodChosen: true,
    });
  });

  // #569: the common "counts as up" choices are one click, and a new app
  // starts on a success or a redirect.
  it("starts a new app on 2xx & 3xx, and sends it so", () => {
    expect(BLANK_APP).toMatchObject({ upMode: "ok", expectStatus: "200-399" });
    expect(appPayload(draft(), false).expectStatus).toBe("200-399");
  });

  it("knows each choice by its codes, however they were typed", () => {
    expect(modeFromExpect("")).toBe("any");
    expect(modeFromExpect("  ")).toBe("any");
    expect(modeFromExpect("200-399")).toBe("ok");
    expect(modeFromExpect("200-399, 401, 403")).toBe("signin");
    expect(modeFromExpect("403,401 , 200-399")).toBe("signin");
    expect(modeFromExpect("200-399, 401")).toBe("custom");
    expect(modeFromExpect("200-299")).toBe("custom");
    // A stored app reads back as its choice.
    const app = appItemSchema.parse({ id: "a", name: "HA", url: "https://ha.lan", expectStatus: "200-399, 401, 403" });
    expect(draftOfApp(app, GROUPS)).toMatchObject({ upMode: "signin", expectStatus: "200-399, 401, 403" });
  });

  it("saves each choice's codes, and starts Custom from the ones the app had", () => {
    expect(expectForMode("any", "200-399")).toBe("");
    expect(expectForMode("ok", "")).toBe(UP_OK);
    expect(expectForMode("signin", "")).toBe(UP_SIGNIN);
    expect(expectForMode("custom", UP_SIGNIN)).toBe(UP_SIGNIN);
    expect(expectForMode("custom", " 200-299, 418 ")).toBe("200-299, 418");
    // Nothing to start from: a success or a redirect.
    expect(expectForMode("custom", "")).toBe(UP_OK);
  });

  it("says what the last check got: the code, up or down, and an answer's time", () => {
    expect(stateDetail(undefined)).toBe("");
    expect(stateDetail({ up: true, status: 401, ms: 12 })).toBe("HTTP 401 · 12 ms");
    expect(stateDetail({ up: false, status: 502, ms: 30 })).toBe("HTTP 502");
    expect(stateDetail({ up: false, status: null, ms: 5000 })).toBe("");
    // #666: or why it got no answer.
    expect(stateDetail({ up: false, status: null, ms: 5000, reason: "Name not found" })).toBe("Name not found");
    // A TCP or DNS check has no code.
    expect(stateDetail({ up: true, status: null, ms: 3 })).toBe("3 ms");
    // What's to look at, which it said nothing of (#1332).
    expect(stateDetail({ up: true, status: 200, ms: 7, warning: "Certificate expires in 5 days" })).toBe("Certificate expires in 5 days · HTTP 200 · 7 ms");
    // #1071: a keyword or JSON check's miss first, then the code it expected.
    expect(stateDetail({ up: false, status: 200, ms: 30, reason: "The JSON query didn't match" })).toBe(
      "The JSON query didn't match · HTTP 200"
    );
  });

  // #873: one name for the waiting state, whatever the check, as the status
  // pages say it.
  it("says an app with no reading is waiting for its first check", () => {
    expect(stateWord(undefined, true)).toBe("Waiting for its first check");
    expect(stateWord({ up: false, status: null, ms: 0, reason: "No ping yet" }, true)).toBe("Down");
    // #1074: before the statuses have come, it's being checked, not new.
    expect(stateWord(undefined, false)).toBe("Checking");
    // And while nothing answers, neither.
    expect(stateWord(undefined, "failing")).toBe("Can’t check now");
    expect(appSummaries(draft(), true, undefined).monitoring).toBe("HTTP · checking");
    expect(appSummaries(draft(), true, undefined, true).monitoring).toBe("HTTP · waiting for its first check");
  });

  it("sends a bare host with a scheme, tags as a list, and trims what was typed", () => {
    expect(appPayload(draft({ name: " Plex ", url: "plex.lan:32400", tags: "video, ,family" }), false)).toMatchObject({
      name: "Plex",
      url: "http://plex.lan:32400",
      tags: ["video", "family"],
    });
  });

  it("sends only the fields the check method uses, so a change of method leaves nothing stale", () => {
    const sent = appPayload(draft({ checkType: "keyword", keyword: "Welcome", expectStatus: "200-299", jsonQuery: "$.ok", port: "8080" }), true);
    expect(sent).toMatchObject({ keyword: "Welcome", expectStatus: "", jsonQuery: "", port: null });
    // #873: a push check has no timeout or retries to send, though the
    // fields held them from the check before.
    const push = draft({ checkType: "push", timeout: "90", retries: "2", interval: "1440" });
    expect(appPayload(push, true)).toMatchObject({ timeout: null, retries: null, interval: 1440 });
    expect(appPayload(push, false)).toMatchObject({ timeout: undefined, retries: undefined, interval: 1440 });
    expect(appPayload(draft({ timeout: "30", retries: "2" }), true)).toMatchObject({ timeout: 30, retries: 2 });
  });

  it("clears a blanked number when editing, and leaves it out when adding", () => {
    expect(appPayload(draft({ interval: "" }), true).interval).toBeNull();
    expect(appPayload(draft({ interval: "" }), false).interval).toBeUndefined();
    expect(appPayload(draft({ interval: "15" }), true).interval).toBe(15);
  });

  // #720: nothing new is public by accident.
  it("starts a new app at members", () => {
    expect(appPayload({ ...BLANK_APP, name: "Plex", url: "plex.lan" }, true)).toMatchObject({ private: true, audience: { members: true } });
    expect(visibilitySummary(BLANK_APP)).toBe("Members");
  });

  it("sends an audience only for an app shared with chosen people", () => {
    const audience = { users: ["sam"] };
    expect(appPayload(draft({ private: true, some: true, audience }), true).audience).toEqual(audience);
    // Admins only, or public again: the list that was ticked isn't sent.
    expect(appPayload(draft({ private: true, some: false, audience }), true).audience).toBeNull();
    expect(appPayload(draft({ private: false, some: true, audience }), true).audience).toBeNull();
  });

  it("says what stops a draft from being stored, and nothing when it can be", () => {
    expect(validateApp(draft())).toBeNull();
    expect(validateApp(draft({ name: "  " }))).toBe("It needs a name.");
    expect(validateApp(draft({ url: "" }))).toBe("It needs a URL, under Details. Only a push check can go without one.");
    // #775: a backup job has none, but one that's typed is still an address.
    expect(validateApp(draft({ url: " ", checkType: "push" }))).toBeNull();
    expect(validateApp(draft({ url: "ftp://files.lan", checkType: "push" }))).toBe("The URL isn't a web address (http:// or https://).");
    expect(validateApp(draft({ url: "ftp://files.lan" }))).toBe("The URL isn't a web address (http:// or https://).");
    expect(validateApp(draft({ url: "http://" }))).toBe("The URL isn't a web address (http:// or https://).");
    // A bare host is one: it gets its scheme when stored.
    expect(validateApp(draft({ url: "plex.lan:32400" }))).toBeNull();
    expect(validateApp(draft({ interval: "0" }))).toBe("Interval must be a whole number from 1 to 60.");
    // #775: a push check's interval is how often its job runs, up to a week.
    expect(validateApp(draft({ checkType: "push", interval: "1440" }))).toBeNull();
    expect(validateApp(draft({ checkType: "push", interval: "20000" }))).toBe("Interval must be a whole number from 1 to 10080.");
    expect(validateApp(draft({ interval: "1440" }))).toBe("Interval must be a whole number from 1 to 60.");
    expect(validateApp(draft({ retries: "2.5" }))).toBe("Retries must be a whole number from 0 to 5.");
    // #873: nor are they asked of a push check, whose editor hides them.
    expect(validateApp(draft({ timeout: "90" }))).toBe("Timeout must be a whole number from 1 to 60.");
    expect(validateApp(draft({ checkType: "push", timeout: "90", retries: "2.5" }))).toBeNull();
    expect(validateApp(draft({ checkType: "json", jsonQuery: "status ==" }))).toMatch(/^JSON query: /);
    // Without one it could never pass (#1071's review).
    expect(validateApp(draft({ checkType: "json", jsonQuery: "  " }))).toMatch(/^It needs a JSON query/);
    // What the chosen method doesn't use, and an app that isn't checked, can't hold it up.
    expect(validateApp(draft({ checkType: "http", port: "99999" }))).toBeNull();
    expect(validateApp(draft({ monitor: false, interval: "0" }))).toBeNull();
  });

  it("gives each section a line on what it holds", () => {
    expect(appSummaries(draft({ subtitle: "Media", groupName: "Home" }), true, undefined).details).toBe("Media · Home");
    expect(appSummaries(draft(), true, undefined).details).toBe("plex.lan");
    expect(appSummaries(draft({ monitor: false }), true, undefined).monitoring).toBe("Not checked");
    expect(appSummaries(draft(), false, undefined).monitoring).toBe("HTTP · checks are off");
    expect(appSummaries(draft({ checkType: "tcp" }), true, { up: true, ms: 12 } as never).monitoring).toBe("TCP port · up");
    expect(appSummaries(draft(), true, { up: false, ms: 0 } as never).monitoring).toBe("HTTP · down");
  });

  it("puts who sees an item in a few words", () => {
    expect(visibilitySummary({ private: false, audience: null, some: false })).toBe("Everyone");
    expect(visibilitySummary({ private: true, audience: null, some: false })).toBe("Admins only");
    expect(visibilitySummary({ private: true, audience: { users: ["sam"], groups: ["family"] }, some: true })).toBe("Admins and 2 more");
    // Chosen, with nobody ticked yet, is still admins only.
    expect(visibilitySummary({ private: true, audience: {}, some: true })).toBe("Admins only");
  });
});

describe("a bookmark's draft", () => {
  it("needs a name, a group and a web address", () => {
    const b = { ...blankBookmark("News"), name: "BBC", url: "bbc.co.uk" };
    expect(validateBookmark(b)).toBeNull();
    // A new one is the members' (#720).
    expect(bookmarkPayload(b)).toMatchObject({ name: "BBC", groupName: "News", url: "http://bbc.co.uk", private: true, audience: { members: true } });
    expect(validateBookmark({ ...b, groupName: "" })).toBe("It needs a group.");
    expect(validateBookmark({ ...b, name: "" })).toBe("It needs a name.");
    expect(validateBookmark({ ...b, url: "" })).toBe("It needs a URL.");
  });
});

describe("Wake-on-LAN in the editor (#546)", () => {
  const base = { ...BLANK_APP, name: "NAS", url: "https://nas.lan" };
  it("sends the MAC address and broadcast as typed, and refuses ones that aren't", () => {
    expect(appPayload({ ...base, mac: " AA-BB-CC-DD-EE-FF ", wakeAddress: "192.168.1.255" }, false)).toMatchObject({
      mac: "AA-BB-CC-DD-EE-FF",
      wakeAddress: "192.168.1.255",
    });
    expect(validateApp({ ...base, mac: "aa:bb" })).toMatch(/MAC address/);
    expect(validateApp({ ...base, mac: "AA-BB-CC-DD-EE-FF", wakeAddress: "nas.lan" })).toMatch(/broadcast address/);
    expect(validateApp({ ...base, mac: "aabbccddeeff" })).toBeNull();
  });

  it("sums the section up by its MAC address, or Off", () => {
    expect(appSummaries({ ...base, mac: "AABBCCDDEEFF" }, true, undefined).wake).toBe("aa:bb:cc:dd:ee:ff");
    expect(appSummaries(base, true, undefined).wake).toBe("Off");
  });
});

describe("an app from a service found behind a proxy's access list (#653)", () => {
  it("counts the proxy's sign-in page as up", async () => {
    const { draftOfFound } = await import("./appDraft");
    const d = draftOfFound({
      key: "k", source: "npm", from: "NPM", name: "qBittorrent", subtitle: "", url: "https://qbit.lan", icon: "", group: "", via: "npm", integration: null,
      check: { type: "http", signIn: true },
    });
    expect(d).toMatchObject({ checkType: "http", expectStatus: "200-399, 401, 403", upMode: "signin" });
  });
});

// #780: a DNS check's name to look up.
describe("a DNS check's name in the editor", () => {
  const dns = { ...BLANK_APP, name: "Pi-hole", url: "http://192.168.1.2", checkType: "dns" as const, methodChosen: true };

  it("is sent trimmed for a DNS check, and cleared for any other", () => {
    expect(appPayload({ ...dns, dnsName: " home.lan " }, true).dnsName).toBe("home.lan");
    expect(appPayload({ ...dns, checkType: "http", dnsName: "home.lan" }, true).dnsName).toBe("");
  });

  it("asks for a fix while checked, and leaves a stored bad one alone while not", () => {
    expect(validateApp({ ...dns, dnsName: "not a name" })).toMatch(/^Name to look up: A name has no spaces/);
    expect(validateApp({ ...dns, dnsName: "not a name", monitor: false })).toBeNull();
    expect(appPayload({ ...dns, dnsName: "not a name", monitor: false }, true).dnsName).toBeUndefined();
  });
});

// #1406: an app opened through a proxy and checked on the LAN.
describe("a check's own address in the editor", () => {
  const photos = { ...BLANK_APP, name: "Photos", url: "https://photos.example.com", methodChosen: true };

  it("is sent with its scheme, and cleared for a push check, which asks nothing", () => {
    expect(appPayload({ ...photos, checkUrl: " 192.168.1.20:2283 " }, true).checkUrl).toBe("http://192.168.1.20:2283");
    expect(appPayload(photos, true).checkUrl).toBe("");
    expect(appPayload({ ...photos, checkType: "push", checkUrl: "http://192.168.1.20" }, true).checkUrl).toBe("");
  });

  it("asks for a fix while checked, and leaves a stored bad one alone while not", () => {
    expect(validateApp({ ...photos, checkUrl: "ftp://nas" })).toMatch(/^The address to check isn't a web address/);
    expect(validateApp({ ...photos, checkUrl: "ftp://nas", monitor: false })).toBeNull();
    expect(appPayload({ ...photos, checkUrl: "ftp://nas", monitor: false }, true).checkUrl).toBeUndefined();
  });

  it("says whether there's a certificate to watch", () => {
    const watched = { ...photos, certWarnDays: "14" };
    expect(appPayload(watched, true).certWarnDays).toBe(14);
    expect(appPayload({ ...watched, checkUrl: "http://192.168.1.20" }, true).certWarnDays).toBeNull();
  });
});
