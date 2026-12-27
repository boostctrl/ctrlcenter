import { describe, it, expect } from "vitest";
import { newInstance, type WidgetInstanceType, appItemSchema, bookmarkItemSchema } from "../schema";
import { WIDGET_IDS } from "./defs";
import { PUBLIC_FIELDS, publicApp, publicBookmark, publicInstance, type PublicInstanceOf } from "./public";

// What a visitor's page carries of each widget instance (#380).
describe("publicInstance", () => {
  it("keeps an instance's id, type and listed fields, and nothing else, for every type", () => {
    for (const type of WIDGET_IDS as readonly WidgetInstanceType[]) {
      const out = publicInstance(newInstance(type, "w"));
      expect(Object.keys(out).sort(), type).toEqual(["id", "type", ...PUBLIC_FIELDS[type]].sort());
    }
  });

  it("drops what the server fetches with", () => {
    const calendar = {
      ...newInstance("calendar", "cal"),
      url: "https://calendar.google.test/private-abc/basic.ics",
      username: "me",
      password: "pw",
    };
    const feed = { ...newInstance("feed", "news"), title: "News", urls: ["https://feeds.test/rss?key=k"] };
    const stats = { ...newInstance("systemStats", "s"), title: "Server", disks: [{ label: "Media", path: "/mnt/media" }] };
    const api = { ...newInstance("api", "a"), title: "NAS", url: "http://nas.lan/?apikey=k", body: "{}" };
    expect([calendar, feed, stats, api].map(publicInstance)).toEqual([
      { id: "cal", type: "calendar" },
      { id: "news", type: "feed" },
      { id: "s", type: "systemStats", title: "Server" },
      { id: "a", type: "api", title: "NAS" },
    ]);
    // What the renderers do read comes through whole.
    const apps = { ...newInstance("apps", "apps"), title: "Media", filter: { group: "g", tag: "t", private: "hide" as const } };
    expect(publicInstance(apps)).toEqual(apps);
  });

  it("keeps a card's own look for every type, and nothing with it (#831)", () => {
    const look = { fill: "none", border: "none", accent: "sky", title: "large" } as const;
    for (const type of WIDGET_IDS as readonly WidgetInstanceType[]) {
      const out = publicInstance({ ...newInstance(type, "w"), look });
      expect(out.look, type).toEqual(look);
      expect(Object.keys(out).sort(), type).toEqual(["id", "look", "type", ...PUBLIC_FIELDS[type]].sort());
    }
  });

  it("is what the renderers are typed against", () => {
    // Compile-time: a renderer can't read a field the page doesn't carry.
    const cal = publicInstance(newInstance("calendar", "c")) as PublicInstanceOf<"calendar">;
    // @ts-expect-error a calendar's address stays on the server
    expect(cal.url).toBeUndefined();
    const stats = publicInstance(newInstance("systemStats", "s")) as PublicInstanceOf<"systemStats">;
    // @ts-expect-error disk paths stay on the server
    expect(stats.disks).toBeUndefined();
    expect(stats.title).toBe("System stats");
  });
});

describe("publicApp and publicBookmark", () => {
  const audience = { users: ["sam", "alex"], groups: ["finance"] };
  const app = appItemSchema.parse({
    id: "nas", name: "NAS", url: "https://nas.example", checkType: "dns", dnsName: "hidden.lan", keyword: "hidden-word", jsonQuery: '$.hidden == "x"',
    expectStatus: "418", port: 5353, interval: 7, private: true, audience, group: "home", tags: ["disks"],
  });

  it("leave out how an app is checked and who else it's shared with", () => {
    expect(publicApp(app)).toEqual({
      id: "nas", name: "NAS", subtitle: "", url: "https://nas.example", icon: "", monitor: true, onBoards: true, private: true, group: "home", tags: ["disks"],
    });
    expect(publicBookmark(bookmarkItemSchema.parse({ id: "b", name: "Wiki", url: "https://wiki.example", private: true, audience }))).toEqual({
      id: "b", name: "Wiki", url: "https://wiki.example", icon: "", private: true, group: "",
    });
  });

  it("leave out the address of a check alone, which no card links to", () => {
    const out = publicApp({ ...app, onBoards: false, url: "http://10.0.0.5:9000/healthz" });
    expect(out.url).toBe("");
    expect(JSON.stringify(out)).not.toMatch(/10\.0\.0\.5|hidden|finance|alex/);
  });
});
