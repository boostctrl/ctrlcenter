import { describe, expect, it } from "vitest";
import { APP_FIELDS, BOOKMARK_FIELDS, sameField, whoChanged } from "./item-merge";
import { appItemSchema, appUpdateSchema, bookmarkUpdateSchema } from "./schema/apps-bookmarks";

const app = (over: object = {}) => appItemSchema.parse({ id: "plex", name: "Plex", url: "https://plex.test", ...over });
const changed = (was: object, mine: object, now: object) => whoChanged(APP_FIELDS, app(was), { ...app(was), ...mine }, app(now));

// Two people changing one item (#1529).
describe("whoChanged", () => {
  it("tells what was changed here, elsewhere and in both", () => {
    expect(changed({}, { name: "TV" }, { subtitle: "Films", name: "Plex" })).toEqual({ here: ["name"], elsewhere: ["subtitle"], both: [] });
    expect(changed({}, { name: "TV", icon: "tv" }, { name: "Telly" })).toEqual({ here: ["icon"], elsewhere: ["name"], both: ["name"] });
    // To the same: nothing to ask.
    expect(changed({}, { name: "TV" }, { name: "TV" })).toEqual({ here: ["name"], elsewhere: ["name"], both: [] });
    expect(changed({}, {}, {})).toEqual({ here: [], elsewhere: [], both: [] });
  });

  it("takes a default sent where nothing is stored for no change, and nothing for nothing", () => {
    const blank = { subtitle: "", port: null, interval: null, audience: null, figures: null, integration: null, figuresFor: null, tags: [] };
    const now = { subtitle: "Films", port: 81, interval: 9, private: true, audience: { users: ["sam"] }, integration: "plex", figures: ["streams"], figuresFor: "members", tags: ["tv"] };
    expect(changed({}, blank, now)).toMatchObject({ here: [], both: [] });
    expect(changed({ figuresFor: "admin" }, blank, now).both).toEqual([]);
    expect(changed({ private: false, audience: { members: true } }, { audience: null }, { private: false, audience: { users: ["sam"] } }).both).toEqual([]);
  });

  it("minds no order in the tags or the people who see it, and minds it in the figures", () => {
    const two = { private: true, audience: { users: ["sam", "kim"], groups: ["family"] }, tags: ["tv", "home"], integration: "plex", figures: ["a", "b"] };
    const turned = { private: true, audience: { groups: ["family"], users: ["kim", "sam"] }, tags: ["home", "tv"], integration: "plex", figures: ["b", "a"] };
    expect(changed(two, {}, turned).elsewhere).toEqual(["figures"]);
    // Put in another order here, it's still what's asked for.
    expect(changed(two, { tags: ["home", "tv"] }, two).here).toEqual(["tags"]);
    expect(changed(two, { tags: ["home", "tv"] }, { ...two, tags: ["new"] })).toEqual({ here: [], elsewhere: ["tags"], both: [] });
  });

  it("holds together what means something only together", () => {
    // Half of each would be for people nobody chose.
    expect(changed({ private: true }, { audience: { users: ["sam"] } }, { private: false }).both).toEqual(["who"]);
    expect(changed({}, { checkType: "tcp", port: 22 }, { checkType: "keyword", keyword: "ok" }).both).toEqual(["check"]);
    expect(changed({ integration: "plex" }, { figuresFor: "public" }, { integration: "unifi" }).both).toEqual(["figures"]);
    expect(changed({}, { checkType: "tcp", port: 22 }, { interval: 5, timeout: 9 }).both).toEqual([]);
  });

  it("has every field an update can change", () => {
    const own = new Set(["was", "restoreAt"]);
    for (const [schema, fields] of [[appUpdateSchema, APP_FIELDS], [bookmarkUpdateSchema, BOOKMARK_FIELDS]] as const) {
      const keys = Object.keys(schema.shape).filter((k) => !own.has(k)).map((k) => (k === "groupName" ? "group" : k));
      expect(fields.flatMap((f) => f.keys).sort()).toEqual(keys.sort());
    }
  });

  it("knows a value that isn't one for itself", () => {
    const name = APP_FIELDS.find((f) => f.id === "name")!;
    expect(sameField(name, { name: undefined }, { name: "" })).toBe(true);
    expect(sameField(name, { name: "A" }, { name: "a" })).toBe(false);
  });
});
