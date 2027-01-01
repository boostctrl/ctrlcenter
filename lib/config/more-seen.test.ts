import { describe, expect, it } from "vitest";
import { configSchema, type Config } from "../schema";
import { fewerSeen, moreSeen, newlySeen } from "./more-seen";

// What more people would see after going back to an earlier version (#1413),
// and who: by what the pages would give each of them.

const AT = Date.parse("2026-12-31T18:00:00Z");
const row = (widget: string, over = {}) => ({ widget, span: 12, ...over });
// A home with something of each kind that's shown to someone, all of it now
// for admins alone or kept off the pages.
const home = (edit: (c: Config) => void = () => {}): Config => {
  const c = configSchema.parse({
    schemaVersion: 3,
    auth: {
      users: [
        { id: "admin", name: "Admin", role: "admin" },
        { id: "sam", name: "Sam", role: "member", groups: ["family"] },
        { id: "kim", name: "Kim", role: "member", groups: [] },
      ],
      groups: ["family"],
    },
    settings: { title: "Home", statusChecks: true },
    apps: [{ id: "photos", name: "Photos", url: "https://photos.example.com" }],
    bookmarks: [{ id: "bank", name: "Bank", url: "https://bank.example.com", private: true }],
    integrations: [
      { id: "plex", type: "plex", url: "http://plex" },
      { id: "ha", type: "homeassistant", url: "http://ha" },
    ],
    widgets: [
      { id: "clock", type: "clock" },
      { id: "door", type: "notes", title: "Door code", content: "1234" },
    ],
    boards: [
      { id: "home", name: "Home", visibility: "public", layout: { sections: [row("clock")] } },
      { id: "mine", name: "Mine", visibility: "private", layout: { sections: [row("door")] } },
    ],
  });
  edit(c);
  return c;
};
const board = (c: Config, id: string) => c.boards.find((b) => b.id === id)!;
const seen = (then: (c: Config) => void, now?: (c: Config) => void) => moreSeen(home(now), home(then), AT);

describe("what more people would see", () => {
  it("is nothing when nobody would", () => {
    expect(seen(() => {})).toEqual([]);
    // The other way: hidden then, and shown now.
    expect(seen(() => {}, (c) => void board(c, "home").layout.sections.push(row("door") as never))).toEqual([]);
  });

  it("is a card back on a board they open", () => {
    expect(seen((c) => void board(c, "home").layout.sections.push(row("door") as never))).toEqual([{ what: "Cards", for: "everyone", names: ["Door code"] }]);
    // Shown again there, after it was hidden.
    const hidden = (is: boolean) => (c: Config) => void board(c, "home").layout.sections.push(row("door", { hidden: is }) as never);
    expect(seen(hidden(false), hidden(true))).toEqual([{ what: "Cards", for: "everyone", names: ["Door code"] }]);
    // Or by its own Who sees it, which cuts what the board gives.
    const on = (visibility?: string) => (c: Config) => {
      board(c, "home").layout.sections.push(row("door") as never);
      Object.assign(c.widgets[1], { visibility });
    };
    expect(seen(on("members"), on("admin"))).toEqual([{ what: "Cards", for: "all members", names: ["Door code"] }]);
    expect(seen(on("admin"))).toEqual([]);
  });

  it("is the board, not each card on it too, but for one kept off it since", () => {
    expect(seen((c) => void (board(c, "mine").visibility = "public"))).toEqual([{ what: "Boards", for: "everyone", names: ["Mine"] }]);
    expect(seen((c) => void Object.assign(board(c, "mine"), { visibility: "private", audience: { members: true } }))).toEqual([{ what: "Boards", for: "all members", names: ["Mine"] }]);
    // Taken off it since, or made the admins' since: what's on it today doesn't say that.
    const off = (c: Config) => void (board(c, "mine").layout.sections = [row("clock")] as never);
    const both = [
      { what: "Boards", for: "everyone", names: ["Mine"] },
      { what: "Cards", for: "everyone", names: ["Door code"] },
    ];
    expect(seen((c) => void (board(c, "mine").visibility = "public"), off)).toEqual(both);
    expect(seen((c) => void (board(c, "mine").visibility = "public"), (c) => void Object.assign(c.widgets[1], { visibility: "admin" }))).toEqual(both);
  });

  it("is what a card they open had on it then, and hasn't now", () => {
    const door = (over: object) => (c: Config) => {
      board(c, "home").layout.sections.push(row("door") as never);
      Object.assign(c.widgets[1], over);
    };
    expect(seen(door({}), door({ content: "Ask Sam" }))).toEqual([{ what: "What was on cards", for: "everyone", names: ["Door code"] }]);
    // Not its look or name, nor less on it than now.
    expect(seen(door({ content: "" }), door({}))).toEqual([]);
    expect(seen(door({ title: "Door" }), door({}))).toEqual([]);
    // With the card itself, or its board, that's said already.
    expect(seen(door({ visibility: "public" }), door({ visibility: "admin", content: "Ask Sam" }))).toEqual([{ what: "Cards", for: "everyone", names: ["Door code"] }]);
    expect(seen((c) => void (board(c, "mine").visibility = "public"), (c) => void Object.assign(c.widgets[1], { content: "Ask Sam" }))).toEqual([{ what: "Boards", for: "everyone", names: ["Mine"] }]);

    const locks = (...ids: string[]) => (c: Config) => {
      c.widgets.push({ id: "s", type: "sensors", title: "House", integration: "ha", visibility: "public", entities: ids.map((id) => ({ id, name: "" })) } as never);
      board(c, "home").layout.sections.push(row("s") as never);
    };
    expect(seen(locks("sensor.out", "lock.front"), locks("sensor.out"))).toEqual([{ what: "What was on cards", for: "everyone", names: ["House"] }]);
    expect(seen(locks("sensor.out"), locks("lock.front", "sensor.out"))).toEqual([]);

    const page = (url: string) => (c: Config) => {
      c.widgets.push({ id: "e", type: "embed", title: "Cameras", visibility: "public", url } as never);
      board(c, "home").layout.sections.push(row("e") as never);
    };
    expect(seen(page("https://cams.test"), page("https://map.test"))).toEqual([{ what: "What was on cards", for: "everyone", names: ["Cameras"] }]);
    expect(seen(page(""), page("https://map.test"))).toEqual([]);
  });

  it("is what a card had on it then, though it's on a board that's new to them too", () => {
    const both = (content: string, visibility: string) => (c: Config) => {
      board(c, "home").layout.sections.push(row("door") as never);
      Object.assign(board(c, "mine"), { visibility });
      Object.assign(c.widgets[1], { content });
    };
    expect(seen(both("1234", "public"), both("Ask Sam", "private"))).toEqual([
      { what: "Boards", for: "everyone", names: ["Mine"] },
      { what: "What was on cards", for: "everyone", names: ["Door code"] },
    ]);
  });

  it("is what an integration that's off or gone now would show again", () => {
    const with_ = (ha: object | null) => (c: Config) => {
      c.widgets.push(
        { id: "s", type: "sensors", title: "House", integration: "ha", visibility: "public", entities: [{ id: "lock.front", name: "" }] } as never,
        { id: "t", type: "integration", integration: "ha", view: "glance", visibility: "public" } as never
      );
      board(c, "home").layout.sections.push(row("s") as never, row("t") as never);
      Object.assign(c.apps[0], { integration: "plex", figuresFor: "public" });
      if (ha) for (const i of c.integrations) Object.assign(i, ha);
      else c.integrations = c.integrations.filter((i) => i.id !== "ha");
    };
    const cards = { what: "What was on cards", for: "everyone", names: ["House", "Home Assistant"] };
    const figures = { what: "App figures", for: "everyone", names: ["Photos"] };
    expect(seen(with_({}), with_({ enabled: false }))).toEqual([cards, figures]);
    expect(seen(with_({}), with_({ url: " " }))).toEqual([cards, figures]);
    expect(seen(with_({}), with_(null))).toEqual([cards]);
    // Off in both, or then, it's nobody more.
    expect(seen(with_({ enabled: false }), with_({ enabled: false }))).toEqual([]);
    expect(seen(with_({ enabled: false }), with_({}))).toEqual([]);
  });

  it("is what an API card showed of an answer then", () => {
    const api = (over: object) => (c: Config) => {
      c.widgets.push(...configSchema.parse({ ...home(), widgets: [{ id: "api", type: "api", title: "Hosts", url: "https://api.example.com", visibility: "public", ...over }] }).widgets);
      board(c, "home").layout.sections.push(row("api") as never);
    };
    const hosts = [{ what: "What was on cards", for: "everyone", names: ["Hosts"] }];
    const list = (label: string, value = "") => api({ display: "list", list: { path: "$.hosts", label, value } });
    expect(seen(list("$.ip"), list("$.state"))).toEqual(hosts);
    expect(seen(list("$.state", "$.ip"), list("$.state"))).toEqual(hosts);
    expect(seen(list("$.state"), list("$.state"))).toEqual([]);
    const fields = (display: string, ...paths: string[]) => api({ display, fields: paths.map((path) => ({ label: "", path })) });
    expect(seen(fields("kv", "$.a", "$.b"), fields("kv", "$.a"))).toEqual(hosts);
    expect(seen(fields("kv", "$.a", "$.b"), fields("stat", "$.a", "$.b"))).toEqual(hosts);
    // A figure shows the first alone.
    expect(seen(fields("stat", "$.a", "$.b"), fields("stat", "$.a"))).toEqual([]);
    expect(seen(api({ method: "POST", body: "{ all }" }), api({ method: "POST", body: "{ some }" }))).toEqual(hosts);
  });

  it("is what comes back after being deleted, for whoever it was for", () => {
    const gone = (c: Config) => {
      c.apps = [];
      c.bookmarks = [];
      c.boards = c.boards.slice(0, 1);
      c.widgets = c.widgets.slice(0, 1);
    };
    const then = (c: Config) => {
      Object.assign(c.bookmarks[0], { audience: { members: true } });
      board(c, "mine").visibility = "public";
    };
    expect(seen(then, gone)).toEqual([
      { what: "Boards", for: "everyone", names: ["Mine"] },
      { what: "Apps", for: "everyone", names: ["Photos"] },
      { what: "Bookmarks", for: "all members", names: ["Bank"] },
    ]);
    // For admins alone it's nobody more.
    expect(seen((c) => void (c.apps = []), (c) => Object.assign(c, { apps: [], bookmarks: [], boards: c.boards.slice(0, 1) }))).toEqual([]);
  });

  it("names the groups and accounts it would be for", () => {
    const to = (audience: object) => (c: Config) => void Object.assign(c.bookmarks[0], { audience });
    expect(seen(to({ groups: ["family"] }))).toEqual([{ what: "Bookmarks", for: "the group family", names: ["Bank"] }]);
    // By name, and not an account by itself that's in a group named already.
    expect(seen(to({ groups: ["family"], users: ["sam", "kim"] }))).toEqual([{ what: "Bookmarks", for: "the group family and Kim", names: ["Bank"] }]);
    expect(seen(to({ users: ["sam", "kim"] }), to({ groups: ["family"] }))).toEqual([{ what: "Bookmarks", for: "Kim", names: ["Bank"] }]);
    // Two of one name are told apart, and one without has its id.
    const three = (then: (c: Config) => void = () => {}) => (c: Config) => {
      const kim = c.auth.users[2];
      c.auth.users.push({ ...kim, id: "kim2" }, { ...kim, id: "lee", name: " " });
      then(c);
    };
    expect(seen(three(to({ users: ["kim", "kim2", "lee"] })), three())).toEqual([{ what: "Bookmarks", for: "Kim (kim), Kim (kim2) and lee", names: ["Bank"] }]);
  });

  it("is an app put back on the boards, its check and its figures", () => {
    const app = (over: object) => (c: Config) => void Object.assign(c.apps[0], over);
    const off = (c: Config) => void Object.assign(c.apps[0], { onBoards: false, monitor: false });
    expect(seen(() => {}, off)).toEqual([{ what: "Apps", for: "everyone", names: ["Photos"] }]);
    expect(seen(() => {}, app({ monitor: false }))).toEqual([{ what: "Status checks", for: "everyone", names: ["Photos"] }]);
    // Off the boards, it's on the Status page still.
    expect(seen(app({ onBoards: false }), off)).toEqual([{ what: "Apps", for: "everyone", names: ["Photos"] }]);
    // And that page gave nobody its card or its address.
    expect(seen(() => {}, app({ onBoards: false }))).toEqual([{ what: "Apps", for: "everyone", names: ["Photos"] }]);
    expect(seen(app({ onBoards: false }), () => {})).toEqual([]);
    const figures = (figuresFor: string) => app({ integration: "plex", figuresFor });
    expect(seen(figures("public"), figures("admin"))).toEqual([{ what: "App figures", for: "everyone", names: ["Photos"] }]);
    expect(seen(figures("public"), (c) => (figures("admin")(c), app({ private: true })(c)))).toEqual([
      { what: "Apps", for: "everyone", names: ["Photos"] },
      { what: "App figures", for: "everyone", names: ["Photos"] },
    ]);
  });

  it("is a page turned on again, or with more on it", () => {
    const set = (settings: object) => (c: Config) => void Object.assign(c.settings, settings);
    expect(seen(() => {}, set({ statusChecks: false }))).toEqual([{ what: "Pages", for: "everyone", names: ["Status"] }]);
    const weather = (enabled: boolean) => (c: Config) => void (c.settings.weather.enabled = enabled);
    expect(seen(weather(true), weather(false))).toEqual([{ what: "Pages", for: "everyone", names: ["Weather"] }]);
    const media = (to: object) => (c: Config) => {
      c.auth.permissions = { everyone: [], members: [], groups: { family: ["mediaPage"] } };
      Object.assign(c.settings.media, { enabled: true, integrations: ["plex"] }, to);
    };
    expect(seen(media({}), media({ enabled: false }))).toEqual([{ what: "Pages", for: "the group family", names: ["Media"] }]);
    const leaveOut = [{ integration: "plex", library: "7", name: "Home videos" }];
    expect(seen(media({}), media({ leaveOut }))).toEqual([{ what: "Pages", for: "the group family", names: ["Media (Home videos)"] }]);
    // A feed's card says it, not the Reading page with it as well.
    const feed = (reading?: string) => (c: Config) => {
      c.widgets.push(...configSchema.parse({ ...home(), widgets: [{ id: "news", type: "feed", title: "News", urls: ["https://news.example.com/rss"], reading }] }).widgets);
      board(c, "home").layout.sections.push(row("news") as never);
    };
    expect(seen(feed())).toEqual([{ what: "Cards", for: "everyone", names: ["News"] }]);
    expect(seen(feed(), feed("hidden"))).toEqual([{ what: "Pages", for: "everyone", names: ["Reading"] }]);
  });

  it("is an announcement that's still on", () => {
    const said = (message: string, enabled = true) => (c: Config) => void Object.assign(c.settings.announcement, { enabled, message });
    const banner = [{ what: "Announcements", for: "everyone", names: ["Site banner"] }];
    expect(seen(said("Party"), said("Party", false))).toEqual(banner);
    expect(seen(said("Party"), said("No party"))).toEqual(banner);
    expect(seen(said("Party"), said("Party"))).toEqual([]);
    const notice = (endsAt: string) => (c: Config) => void (c.settings.statusAnnouncements = [{ id: "n", title: "New disk", body: "", kind: "maintenance", startsAt: "", endsAt, apps: [] }]);
    expect(seen(notice(""))).toEqual([{ what: "Announcements", for: "everyone", names: ["New disk"] }]);
    expect(seen(notice("2026-12-30T18:00:00Z"))).toEqual([]);
  });
});

describe("what fewer people would see", () => {
  const lost = (then: (c: Config) => void, now?: (c: Config) => void) => fewerSeen(home(now), home(then), AT);

  it("names who no longer would, of those who do now", () => {
    expect(lost((c) => void (c.apps[0].private = true))).toEqual([{ what: "Apps", for: "everyone", names: ["Photos"] }]);
    // Members still have it.
    const signedIn = (c: Config) => Object.assign(board(c, "home"), { visibility: "private", audience: { members: true } });
    expect(lost(signedIn).filter((m) => m.what === "Boards")).toEqual([{ what: "Boards", for: "visitors", names: ["Home"] }]);
    expect(lost((c) => void Object.assign(board(c, "home"), { visibility: "private", audience: undefined }), signedIn).filter((m) => m.what === "Boards")).toEqual([{ what: "Boards", for: "all members", names: ["Home"] }]);
  });

  it("leaves out what's gone, and what a card says", () => {
    expect(lost((c) => void (c.apps = []))).toEqual([]);
    const open = (said: string) => (c: Config) => {
      board(c, "mine").visibility = "public";
      (c.widgets[1] as { content: string }).content = said;
    };
    expect(lost(open("5678"), open("1234"))).toEqual([]);
  });

  it("says who keeps what the rest lose", () => {
    const only = (audience: object) => (c: Config) => void Object.assign(c.apps[0], { private: true, audience });
    expect(lost(only({ groups: ["family"] }))).toEqual([{ what: "Apps", for: "everyone but the group family", names: ["Photos"] }]);
    expect(lost(only({ users: ["kim"] }))).toEqual([{ what: "Apps", for: "everyone but Kim", names: ["Photos"] }]);
    // Sam is in the family.
    expect(lost(only({ users: ["kim", "sam"], groups: ["family"] }), only({ members: true }))).toEqual([{ what: "Apps", for: "all members but the group family and Kim", names: ["Photos"] }]);
    // And of a group that does.
    expect(lost(only({ users: ["sam"] }), only({ groups: ["family"] }))).toEqual([{ what: "Apps", for: "the group family but Sam", names: ["Photos"] }]);
  });

  it("names a page that closes, and not one that's there with less on it", () => {
    const media = (...from: string[]) => (c: Config) => {
      Object.assign(c.settings.media, { enabled: true, integrations: from });
      c.integrations = [{ ...c.integrations[0] }, { ...c.integrations[0], id: "jelly", type: "jellyfin" } as Config["integrations"][number]].filter((i) => from.includes(i.id));
      c.auth.permissions = { everyone: ["mediaPage"], members: ["mediaPage"] };
    };
    const pages = (list: ReturnType<typeof lost>) => list.filter((m) => m.what === "Pages");
    expect(pages(lost((c) => void (c.settings.statusChecks = false)))).toEqual([{ what: "Pages", for: "everyone", names: ["Status"] }]);
    expect(pages(lost(media(), media("plex", "jelly")))).toEqual([{ what: "Pages", for: "everyone", names: ["Media"] }]);
    expect(pages(lost(media("plex"), media("plex", "jelly")))).toEqual([]);
    // All of it, whatever else of it is left out.
    const films = { leaveOut: [{ integration: "plex", library: "3", name: "Films" }] };
    const without = (edit: (c: Config) => void, over: object) => (c: Config) => (edit(c), void Object.assign(c.settings.media, over));
    expect(pages(lost(without(media("plex"), films), media("plex")))).toEqual([{ what: "Pages", for: "everyone", names: ["Media (Films)"] }]);
    expect(pages(lost(without(media("plex"), { ...films, enabled: false }), media("plex")))).toEqual([{ what: "Pages", for: "everyone", names: ["Media"] }]);
    // And the other way, with an import.
    expect(pages(moreSeen(home(media()), home(media("plex")), AT, true))).toEqual([{ what: "Pages", for: "everyone", names: ["Media"] }]);
    expect(pages(moreSeen(home(media("plex")), home(media("plex", "jelly")), AT, true))).toEqual([]);
  });

  it("is nothing where nothing changes, or more would see it", () => {
    expect(lost(() => {})).toEqual([]);
    expect(lost((c) => void (c.bookmarks[0].private = false))).toEqual([]);
  });
});

describe("who comes with a file", () => {
  const joe = (c: Config) => void c.auth.users!.push({ ...c.auth.users![1], id: "joe", name: "Joe", groups: ["crew"] });
  const to = (audience: object) => (c: Config) => (joe(c), void Object.assign(c.apps[0], { private: true, audience }));
  const hidden = (c: Config) => void (c.apps[0].private = true);

  it("is told apart in what's here", () => {
    const more = (edit: (c: Config) => void) => moreSeen(home(hidden), home(edit), AT, true).filter((m) => m.what === "Apps");
    expect(more(to({ users: ["joe"] }))).toEqual([{ what: "Apps", for: "Joe", names: ["Photos"] }]);
    expect(more((c) => (to({ groups: ["crew"] })(c), void c.auth.groups!.push("crew")))).toEqual([{ what: "Apps", for: "the group crew", names: ["Photos"] }]);
    expect(fewerSeen(home(), home(to({ users: ["joe"] })), AT)).toEqual([{ what: "Apps", for: "everyone but Joe", names: ["Photos"] }]);
  });
});

describe("what comes with a file, and for whom", () => {
  it("is what isn't here now, and not for the admins alone", () => {
    const more = (c: Config) => {
      const app = (id: string, name: string, over = {}) => ({ ...c.apps[0], id, name, ...over });
      c.apps.push(app("door", "Front door camera"), app("nas", "NAS", { private: true, audience: { members: true } }), app("files", "Files", { private: true, audience: { groups: ["family"] } }), app("router", "Router", { private: true }));
      c.widgets.push({ ...c.widgets[1], id: "bins", title: "Bins" } as Config["widgets"][number], { ...c.widgets[1], id: "seeds", title: "Seeds" } as Config["widgets"][number]);
      board(c, "home").layout.sections.push(row("bins") as never);
      c.boards.push({ ...board(c, "home"), id: "garden", name: "Garden", layout: { ...board(c, "home").layout, sections: [row("seeds") as never] } });
    };
    expect(newlySeen(home(), home(more), AT)).toEqual([
      { what: "Boards", for: "everyone", names: ["Garden"] },
      // The other comes with its board.
      { what: "Cards", for: "everyone", names: ["Bins"] },
      { what: "Apps", for: "everyone", names: ["Front door camera"] },
      { what: "Apps", for: "all members", names: ["NAS"] },
      { what: "Apps", for: "the group family", names: ["Files"] },
    ]);
    expect(newlySeen(home(more), home(more), AT)).toEqual([]);
    // What's here and opens isn't new.
    expect(newlySeen(home(), home((c) => void (c.bookmarks[0].private = false)), AT)).toEqual([]);
  });
});
