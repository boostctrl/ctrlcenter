import { describe, it, expect } from "vitest";
import {
  configSchema,
  configReadSchema,
  settingsSchema,
  appInputSchema,
  appUpdateSchema,
  bookmarkInputSchema,
  settingsInputSchema,
  weatherUpdateSchema,
  themesInputSchema,
  layoutSchema,
  appItemSchema,
  appsBulkSchema,
  groupsSchema,
  groupsUpdateSchema,
  feedUrls,
  widgetInstancesUpdateSchema,
  widgetInstancesUpdateSchemaFor,
  newInstance,
  MAX_FEED_CARDS,
  MAX_FEED_URLS,
  MAX_WIDGET_INSTANCES,
  weatherSchema, audienceInputSchema, audienceSchema, MAX_AUDIENCE, boardSchema, checkMinutes } from "./schema";

describe("feedUrls", () => {
  it("trims entries and drops blank rows", () => {
    expect(feedUrls({ urls: ["https://a", "  ", " https://b "] })).toEqual([
      "https://a",
      "https://b",
    ]);
  });

  it("returns nothing when the list is empty or blank-only", () => {
    expect(feedUrls({ urls: [] })).toEqual([]);
    expect(feedUrls({ urls: ["  ", ""] })).toEqual([]);
  });
});

describe("widgetInstancesUpdateSchema (#297)", () => {
  const feed = (over: Record<string, unknown> = {}) => ({
    ...newInstance("feed", "feed"),
    urls: ["https://a.example"],
    ...over,
  });
  const ok = (list: unknown) => widgetInstancesUpdateSchema.safeParse(list).success;

  it("rejects a non-http(s) feed url and more than the cap", () => {
    expect(ok([feed({ urls: ["ftp://nope"] })])).toBe(false);
    expect(
      ok([feed({ urls: Array.from({ length: MAX_FEED_URLS + 1 }, (_, i) => `https://a${i}.example`) })])
    ).toBe(false);
  });

  it("accepts blank feed rows (trimmed on read) up to the cap", () => {
    expect(ok([feed({ urls: ["https://a.example", ""] })])).toBe(true);
  });

  it("rejects duplicate ids, unsafe ids, too many feed cards, and a bad calendar url", () => {
    expect(ok([feed(), feed()])).toBe(false);
    expect(ok([feed({ id: "a b" })])).toBe(false);
    expect(ok(Array.from({ length: MAX_FEED_CARDS + 1 }, (_, i) => feed({ id: `f${i}` })))).toBe(false);
    expect(ok([{ ...newInstance("calendar", "c"), url: "javascript:x" }])).toBe(false);
    expect(ok([{ ...newInstance("calendar", "c"), url: "webcal://x.test/a.ics" }])).toBe(true);
  });

  it("requires whole instances", () => {
    expect(ok([{ id: "n", type: "notes", title: "x" }])).toBe(false);
    expect(ok([newInstance("notes", "n")])).toBe(true);
  });

  it("holds a list already past a cap only to what's stored (#426)", () => {
    const over = Array.from({ length: MAX_FEED_CARDS + 2 }, (_, i) => feed({ id: `f${i}` }));
    const against = (stored: typeof over, list: unknown) => widgetInstancesUpdateSchemaFor(stored).safeParse(list);
    // Edited in place, or trimmed: fine. One more: refused, naming the cap.
    expect(against(over, over).success).toBe(true);
    expect(against(over, over.slice(1)).success).toBe(true);
    const more = against(over, [...over, feed({ id: "one-more" })]);
    expect(more.success || more.error.issues[0]?.message).toBe(`At most ${MAX_FEED_CARDS} RSS feed cards`);
    // Another kind isn't held back by it; within the cap, the cap holds as
    // ever, and so it does with no stored list (an import).
    expect(against(over, [...over, newInstance("notes", "n")]).success).toBe(true);
    expect(against(over.slice(0, MAX_FEED_CARDS), over.slice(0, MAX_FEED_CARDS + 1)).success).toBe(false);
    expect(ok(over)).toBe(false);
  });

  it("holds a card written past its own limits only to what's stored, so the others save", () => {
    const entities = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `sensor.s${i}`, name: "" }));
    const many = { ...newInstance("sensors", "s"), entities: entities(13) };
    const byHand = [
      many,
      feed({ id: "f", urls: ["news.example.com/feed"] }),
      { ...newInstance("calendar", "c"), url: "cal.example.com/a.ics" },
      { ...newInstance("api", "a"), url: "api.example.com" },
    ];
    const against = (list: unknown) => widgetInstancesUpdateSchemaFor(byHand).safeParse(list).success;
    expect(against([...byHand, newInstance("notes", "n")])).toBe(true);
    expect(against([{ ...many, entities: entities(12) }])).toBe(true);
    // Not one more, nor in another card, nor another address that isn't one.
    expect(against([{ ...many, entities: entities(14) }])).toBe(false);
    expect(against([{ ...many, id: "other" }])).toBe(false);
    expect(against([feed({ id: "f", urls: ["news.example.com/feed", "other.example.com/feed"] })])).toBe(false);
    expect(against([{ ...newInstance("calendar", "c"), url: "other.example.com/a.ics" }])).toBe(false);
    expect(against([{ ...newInstance("api", "a"), url: "other.example.com" }])).toBe(false);
    for (const w of byHand) expect(ok([w])).toBe(false);
  });

  it("holds a list already past the cap on the whole list only to what's stored (#438)", () => {
    const over = Array.from({ length: MAX_WIDGET_INSTANCES + 2 }, (_, i) => newInstance("notes", `n${i}`));
    const against = (stored: typeof over, list: unknown) => widgetInstancesUpdateSchemaFor(stored).safeParse(list);
    const limit = `At most ${MAX_WIDGET_INSTANCES} widgets`;
    // Edited in place, or trimmed: fine. One more: refused, naming the limit.
    expect(against(over, over).success).toBe(true);
    expect(against(over, over.slice(1)).success).toBe(true);
    const more = against(over, [...over, newInstance("notes", "one-more")]);
    expect(more.success || more.error.issues[0]?.message).toBe(limit);
    // Within the cap it holds as ever, and so it does with no stored list (an
    // import) — as zod's own "too big" issue, which the import's message
    // reads the limit off (importListError).
    expect(against(over.slice(0, MAX_WIDGET_INSTANCES), over.slice(0, MAX_WIDGET_INSTANCES + 1)).success).toBe(false);
    const strict = widgetInstancesUpdateSchema.safeParse(over);
    expect(strict.success || strict.error.issues[0]).toMatchObject({
      code: "too_big",
      maximum: MAX_WIDGET_INSTANCES,
      message: limit,
    });
  });
});

describe("themesInputSchema", () => {
  const pack = {
    name: "Mariana",
    design: "flat",
    scene: "rays",
    dark: { background: "#000000", foreground: "#ffffff", accentFrom: "#ff0000", accentTo: "#00ff00" },
    light: { background: "#ffffff", foreground: "#000000", accentFrom: "#ff0000", accentTo: "#00ff00" },
  };

  it("accepts a well-formed override array", () => {
    const parsed = themesInputSchema.parse([pack]);
    expect(parsed[0].design).toBe("flat");
    expect(parsed[0].scene).toBe("rays");
  });

  it("accepts an optional key for renaming", () => {
    const parsed = themesInputSchema.parse([{ ...pack, key: "Mariana", name: "Ocean" }]);
    expect(parsed[0].key).toBe("Mariana");
    expect(parsed[0].name).toBe("Ocean");
  });

  it("drops a retired/unknown design or scene, for the resolver to fill in", () => {
    // `.catch` keeps an old config (e.g. a since-removed scene) loadable instead
    // of failing the whole parse; resolveThemeGallery then uses the built-in's
    // value, or the stock one for a theme of the admin's own.
    const d = themesInputSchema.parse([{ ...pack, design: "nope" }]);
    expect(d[0].design).toBeUndefined();
    const s = themesInputSchema.parse([{ ...pack, scene: "hologram" }]);
    expect(s[0].scene).toBeUndefined();
  });

  it("rejects a non-hex color", () => {
    const bad = { ...pack, dark: { ...pack.dark, background: "red" } };
    expect(themesInputSchema.safeParse([bad]).success).toBe(false);
  });

  it("takes a bare or hidden built-in reference, and a theme of the admin's own with its colors (#334)", () => {
    expect(themesInputSchema.safeParse([{ key: "Tide", builtin: "Tide" }]).success).toBe(true);
    expect(themesInputSchema.safeParse([{ key: "Tide", builtin: "Tide", hidden: true, name: "Surf" }]).success).toBe(true);
    expect(themesInputSchema.safeParse([{ key: "custom-1", ...pack, name: "Mine" }]).success).toBe(true);
    expect(themesInputSchema.safeParse([{ key: "custom-1", ...pack, name: "Mine", designLight: "paper", sceneLight: "none" }]).success).toBe(true);
  });

  it("takes a theme's light fonts and its type settings per mode (#1265, #824)", () => {
    const parsed = themesInputSchema.parse([
      {
        key: "custom-1",
        ...pack,
        font: "inter",
        fontLight: "lora",
        headingFont: "playfair",
        headingFontLight: "outfit",
        typography: { textSize: "large", headingWeight: "bold", headingSpacing: "wide", headingCase: "smallcaps", numberFont: "jetbrains" },
        typographyLight: {},
      },
    ]);
    expect(parsed[0]).toMatchObject({
      fontLight: "lora",
      headingFontLight: "outfit",
      typography: { textSize: "large", headingWeight: "bold", headingSpacing: "wide", headingCase: "smallcaps", numberFont: "jetbrains" },
      typographyLight: {},
    });
  });

  it("drops a font or a type setting it doesn't know, and keeps the theme (#824)", () => {
    const parsed = themesInputSchema.parse([
      { ...pack, fontLight: "comic", headingFontLight: "papyrus", typography: { textSize: "huge", headingCase: "normal", numberFont: "comic" }, typographyLight: "large" },
    ]);
    expect(parsed[0].fontLight).toBeUndefined();
    expect(parsed[0].headingFontLight).toBeUndefined();
    expect(parsed[0].typography).toEqual({ headingCase: "normal" });
    expect(parsed[0].typographyLight).toBeUndefined();
  });

  it("rejects a reference to a built-in that doesn't exist, and an own theme missing its colors (#334)", () => {
    expect(themesInputSchema.safeParse([{ key: "x", builtin: "Nope" }]).success).toBe(false);
    expect(themesInputSchema.safeParse([{ key: "custom-1", name: "Mine", design: "flat" }]).success).toBe(false);
    expect(themesInputSchema.safeParse([{ key: "custom-1", name: "Mine", dark: pack.dark }]).success).toBe(false);
  });
});

describe("configSchema defaults", () => {
  it("fills a fully empty config with defaults", () => {
    const config = configSchema.parse({});
    expect(config.apps).toEqual([]);
    expect(config.bookmarks).toEqual([]);
    expect(config.themes).toEqual([]);
    expect(config.settings.title).toBe("Home");
    expect(config.settings.theme.mode).toBe("system");
    expect(config.settings.theme.design).toBe("glass");
    expect(config.settings.theme.scene).toBe("aurora");
    expect(config.settings.theme.accentFrom).toBe("#a78bfa");
    expect(config.settings.statusChecks).toBe(false);
    expect(config.groups).toEqual([]);
    expect(config.settings.statusInterval).toBe(5);
    expect(config.settings.statusDefaultRange).toBe("d1");
    expect(config.settings.statusAnnouncements).toEqual([]);
    expect(config.settings.weather.enabled).toBe(true);
    expect(config.settings.weather.units).toBe("imperial");
    expect(config.settings.webhooks.digestSeconds).toBe(60);
    expect(config.settings.webhooks.digestScope).toBe("event");
    // The email report shows everything unless switched off (#347).
    expect(config.settings.webhooks).toMatchObject({ poster: true, facts: true, synopsis: true, subjectPrefix: "" });
  });

  it("coerces per-field on a status announcement, keeping the row", () => {
    // A hand-edited row with a bad kind / non-string title stays, coerced.
    const config = configSchema.parse({
      settings: {
        statusAnnouncements: [
          { id: "x", kind: "bogus", title: 42, body: "hi" },
        ],
      },
    });
    expect(config.settings.statusAnnouncements).toEqual([
      { id: "x", kind: "info", title: "", body: "hi", startsAt: "", endsAt: "", apps: [] },
    ]);
  });

  it("drops a status announcement missing its id without failing the read", () => {
    // The resilient READ variant must never let one malformed announcement row
    // fail the whole settings parse (which would 500 every page). A row with no
    // id can't coerce per-field, so it's dropped whole; the valid row survives.
    const config = configReadSchema.parse({
      settings: {
        title: "Dash",
        statusAnnouncements: [
          { title: "no id here" },
          { id: "keep", title: "Maintenance" },
        ],
      },
    });
    expect(config.settings.title).toBe("Dash");
    expect(config.settings.statusAnnouncements.map((a) => a.id)).toEqual([
      "keep",
    ]);
  });

  it("drops a malformed bang row, or a bangs value that isn't a list, instead of failing the read (#459)", () => {
    const rows = configReadSchema.parse({
      settings: { search: { bangs: [{ key: 5, url: "x" }, { key: "y", url: "https://y/?q=%s" }] } },
    });
    expect(rows.settings.search.bangs).toEqual([{ key: "y", url: "https://y/?q=%s" }]);
    const notList = configReadSchema.parse({ settings: { title: "Dash", search: { bangs: "oops" } } });
    expect(notList.settings.title).toBe("Dash");
    expect(notList.settings.search.bangs).toEqual([]);
  });

  it("keeps a countdown, world-clocks or system-stats widget when one of its rows is malformed (#459)", () => {
    const config = configReadSchema.parse({
      widgets: [
        { id: "cd", type: "countdown", title: "Dates", items: [{ label: "a", date: "2027-01-01" }, 5] },
        { id: "wc", type: "worldClocks", title: "Zones", items: ["UTC", { label: "Tokyo", timeZone: "Asia/Tokyo" }] },
        { id: "ss", type: "systemStats", title: "Host", disks: [null, { label: "Data", path: "/data" }] },
      ],
    });
    const byId = Object.fromEntries(config.widgets.map((w) => [w.id, w]));
    expect(byId.cd).toMatchObject({ title: "Dates", items: [{ label: "a", date: "2027-01-01" }] });
    expect(byId.wc).toMatchObject({ title: "Zones", items: [{ label: "Tokyo", timeZone: "Asia/Tokyo" }] });
    expect(byId.ss).toMatchObject({ title: "Host", disks: [{ label: "Data", path: "/data" }] });
  });

  it("still refuses a malformed bang row on the admin input path", () => {
    expect(settingsInputSchema.safeParse({ search: { bangs: [{ key: 5, url: "x" }] } }).success).toBe(false);
  });

  it("accepts an optional theme preset pointer", () => {
    const config = configSchema.parse({ settings: { theme: { preset: "Mariana" } } });
    expect(config.settings.theme.preset).toBe("Mariana");
    expect(configSchema.parse({}).settings.theme.preset).toBeUndefined();
  });

  it("has no type settings until some are set, and reads them per mode (#824)", () => {
    expect(configSchema.parse({}).settings.theme.typography).toBeUndefined();
    expect(configSchema.parse({}).settings.theme.typographyLight).toBeUndefined();
    const theme = configSchema.parse({
      settings: { theme: { typography: { textSize: "large", numberFont: "jetbrains" }, typographyLight: { headingCase: "smallcaps" } } },
    }).settings.theme;
    expect(theme.typography).toEqual({ textSize: "large", numberFont: "jetbrains" });
    expect(theme.typographyLight).toEqual({ headingCase: "smallcaps" });
  });

  it("reads a type setting it doesn't know as standard instead of failing (#824)", () => {
    // A config from a later release, or one edited by hand: the rest of
    // the theme, and of the settings, still loads.
    const theme = configSchema.parse({
      settings: { theme: { font: "inter", typography: { textSize: "enormous", headingWeight: "bold", numberFont: "comic" }, typographyLight: 3 } },
    }).settings.theme;
    expect(theme.font).toBe("inter");
    expect(theme.typography).toEqual({ headingWeight: "bold" });
    expect(theme.typographyLight).toBeUndefined();
    // What the admin's pages send is checked, not forgiven.
    expect(settingsInputSchema.safeParse({ theme: { ...theme, typography: { textSize: "enormous" } } }).success).toBe(false);
    // Icon styles (#832): a part it doesn't know is left out of a file, and refused from a form.
    const drawn = configSchema.parse({ settings: { theme: { icons: { color: "mono", shape: "star", size: "large" } } } }).settings.theme;
    expect(drawn.icons).toEqual({ color: "mono", size: "large" });
    expect(configSchema.parse({ settings: { theme: { icons: "mono" } } }).settings.theme.icons).toBeUndefined();
    expect(settingsInputSchema.safeParse({ theme: { ...drawn, icons: { shape: "star" } } }).success).toBe(false);
    expect(settingsInputSchema.safeParse({ theme: { ...drawn, icons: { shape: "squircle" } } }).success).toBe(true);
    expect(settingsInputSchema.safeParse({ theme: { ...theme, typography: { textSize: "small" }, typographyLight: {} } }).success).toBe(true);
  });

  it("keeps the site's own fonts and type settings where they're recorded, through an export and back (#1289)", () => {
    expect("ownType" in configSchema.parse({}).settings.theme).toBe(false);
    const ownType = { font: "inter", headingFont: "lora", typography: { textSize: "small" }, typographyLight: {} };
    const theme = configSchema.parse({ settings: { theme: { preset: "Mariana", font: "jetbrains", ownType } } }).settings.theme;
    expect(theme.ownType).toEqual(ownType);
    // What an export writes is what an import reads, and what Site look sends back.
    expect(configSchema.parse(JSON.parse(JSON.stringify({ settings: { theme } }))).settings.theme.ownType).toEqual(ownType);
    expect(settingsInputSchema.parse({ theme }).theme?.ownType).toEqual(ownType);
    // One that can't be read is dropped, and the rest of the theme loads:
    // the site's own are then worked out as they were before the record.
    const broken = configSchema.parse({ settings: { theme: { font: "jetbrains", ownType: "inter" } } }).settings.theme;
    expect(broken.font).toBe("jetbrains");
    expect(broken.ownType).toBeUndefined();
    expect(configSchema.parse({ settings: { theme: { ownType: { font: "comic", typography: { textSize: "huge" } } } } }).settings.theme.ownType).toEqual({ font: "jakarta", typography: {} });
    // What the admin's pages send is checked, not forgiven.
    expect(settingsInputSchema.safeParse({ theme: { ...theme, ownType: { font: "comic" } } }).success).toBe(false);
  });

  it("coerces a retired design/scene in the default theme instead of failing", () => {
    // A pre-1.4 config whose admin default used a since-removed scene must
    // still load (the whole settings parse would otherwise 500 every page).
    const config = configSchema.parse({
      settings: { theme: { design: "nope", scene: "mesh" } },
    });
    expect(config.settings.theme.design).toBe("glass");
    expect(config.settings.theme.scene).toBe("aurora");
  });

  it("preserves provided values while defaulting the rest", () => {
    const config = configSchema.parse({ settings: { title: "Dash" } });
    expect(config.settings.title).toBe("Dash");
    expect(config.settings.timezone).toBe("UTC");
  });
});

describe("settingsSchema", () => {
  it("defaults the visitor theming policy to everything, and takes the others (#335)", () => {
    expect(settingsSchema.parse({}).visitorTheming).toBe("all");
    expect(settingsSchema.parse({ visitorTheming: "packs" }).visitorTheming).toBe("packs");
    expect(settingsInputSchema.safeParse({ visitorTheming: "none" }).success).toBe(true);
    expect(settingsInputSchema.safeParse({ visitorTheming: "some" }).success).toBe(false);
  });

  it("nests weather defaults", () => {
    const settings = settingsSchema.parse({});
    expect(settings.weather).toMatchObject({
      enabled: true,
      units: "imperial",
    });
  });

});

describe("settingsInputSchema", () => {
  it("leaves an omitted field absent, so the partial merge keeps it", () => {
    expect(settingsInputSchema.parse({ statusChecks: true })).toEqual({ statusChecks: true });
    expect(settingsInputSchema.parse({}).statusChecks).toBeUndefined();
  });

  // What an alert about a widget links to (#539).
  it("takes a site address that is http(s) or blank, trimmed", () => {
    expect(settingsInputSchema.parse({ siteUrl: " https://home.example " }).siteUrl).toBe("https://home.example");
    expect(settingsInputSchema.parse({ siteUrl: "" }).siteUrl).toBe("");
    for (const bad of ["home.example", "javascript:alert(1)", "https://", "ftp://home.example"]) {
      expect(settingsInputSchema.safeParse({ siteUrl: bad }).success).toBe(false);
    }
    // A stored one that won't do reads as none.
    expect(settingsSchema.parse({ siteUrl: 5 }).siteUrl).toBe("");
    expect(settingsSchema.parse({}).siteUrl).toBe("");
  });
});

describe("layoutSchema topGap", () => {
  it("defaults to the stock large-screen value on configs saved before it existed", () => {
    const layout = layoutSchema.parse({
      sections: [{ id: "apps", span: 24 }],
      columns: 24,
    });
    expect(layout.topGap).toBe(64);
  });

  it("keeps a stored value and coerces an out-of-range one back to the default", () => {
    expect(layoutSchema.parse({ topGap: 8 }).topGap).toBe(8);
    expect(layoutSchema.parse({ topGap: 9999 }).topGap).toBe(64);
    expect(layoutSchema.parse({ topGap: -4 }).topGap).toBe(64);
  });
});

describe("appInputSchema", () => {
  it("requires name and a valid url, defaulting optional fields", () => {
    const parsed = appInputSchema.parse({
      name: "Plex",
      url: "https://plex.example.com",
    });
    expect(parsed).toMatchObject({
      name: "Plex",
      subtitle: "",
      icon: "",
      expectStatus: "",
    });
  });

  // #720: a new app is the members' unless the request says otherwise, so
  // nothing new is public by accident; a stored one keeps what it was.
  it("makes a new app the members' when it doesn't say who sees it", () => {
    const app = { name: "Plex", url: "https://plex.example.com" };
    expect(appInputSchema.parse(app)).toMatchObject({ private: true, audience: { members: true } });
    expect(appInputSchema.parse({ ...app, private: false })).toMatchObject({ private: false });
    expect(appInputSchema.parse({ ...app, private: false }).audience).toBeUndefined();
    expect(appInputSchema.parse({ ...app, private: true, audience: null })).toMatchObject({ private: true, audience: null });
    expect(bookmarkInputSchema.parse({ groupName: "Links", ...app })).toMatchObject({ private: true, audience: { members: true } });
    expect(appItemSchema.parse({ id: "a", ...app })).toMatchObject({ private: false });
    expect(appItemSchema.parse({ id: "a", ...app }).audience).toBeUndefined();
  });

  it("reads a stored audience for members, and anything else there as none", () => {
    const stored = (members: unknown) => appItemSchema.parse({ id: "a", name: "A", url: "https://a.com", private: true, audience: { members } }).audience;
    expect(stored(true)).toEqual({ members: true });
    expect(stored("yes")).toEqual({});
  });

  it("reads a private flag as a yes or a no, and as private when it's neither", () => {
    const url = "https://x.com";
    const read = (row: object) => {
      const { apps, bookmarks } = configReadSchema.parse({ apps: [{ id: "a", name: "X", url, ...row }], bookmarks: [{ id: "b", name: "Y", url, ...row }] });
      return [apps[0].private, bookmarks[0].private];
    };
    for (const yes of [true, "true", "yes", "Yes", " on ", "ture", "constructor", "", 1, null, {}]) expect([yes, ...read({ private: yes })]).toEqual([yes, true, true]);
    for (const no of [false, "false", "no", "OFF"]) expect([no, ...read({ private: no })]).toEqual([no, false, false]);
    expect(read({})).toEqual([false, false]);
  });

  it("rejects a missing name", () => {
    expect(appInputSchema.safeParse({ url: "https://x.com" }).success).toBe(
      false
    );
  });

  it("rejects a non-url", () => {
    expect(
      appInputSchema.safeParse({ name: "X", url: "not a url" }).success
    ).toBe(false);
  });
});

describe("bookmarkInputSchema", () => {
  it("requires a group name, a name and a URL", () => {
    expect(bookmarkInputSchema.safeParse({ name: "A", url: "https://a.com" }).success).toBe(false);
    expect(bookmarkInputSchema.safeParse({ groupName: "  ", name: "A", url: "https://a.com" }).success).toBe(false);
    expect(
      bookmarkInputSchema.parse({ groupName: " Shopping ", name: "A", url: "https://a.com" }).groupName
    ).toBe("Shopping");
  });
});

describe("app groups and tags (#299)", () => {
  it("defaults to no group and no tags, and cleans stored tags", () => {
    const app = appItemSchema.parse({ id: "a", name: "A", url: "https://a.com" });
    expect(app.group).toBe("");
    expect(app.tags).toEqual([]);
    expect(appItemSchema.parse({ id: "a", name: "A", url: "https://a.com", tags: [" x ", "X", "", 3, "y"] }).tags).toEqual([
      "x",
      "y",
    ]);
  });

  it("cleans tag input and caps it", () => {
    expect(appInputSchema.parse({ name: "A", url: "https://a.com", tags: ["a", " a ", "b"] }).tags).toEqual(["a", "b"]);
    expect(appInputSchema.safeParse({ name: "A", url: "https://a.com", tags: Array(13).fill("t") }).success).toBe(false);
  });

  it("validates a bulk change", () => {
    expect(appsBulkSchema.safeParse({ ids: ["a"] }).success).toBe(false);
    expect(appsBulkSchema.safeParse({ ids: [], groupName: "X" }).success).toBe(false);
    expect(appsBulkSchema.safeParse({ ids: ["a"], groupName: "" }).success).toBe(true);
    expect(appsBulkSchema.safeParse({ ids: ["a"], addTags: ["t"] }).success).toBe(true);
  });

  it("keeps groups lenient on read and strict on input", () => {
    expect(groupsSchema.parse([{ id: "a", name: "A" }, { id: "a", name: "Again" }, { id: "b c", name: "B" }, { id: "d", name: " " }])).toEqual([
      { id: "a", name: "A" },
    ]);
    expect(groupsUpdateSchema.safeParse([{ id: "a", name: "A" }, { id: "a", name: "B" }]).success).toBe(false);
    expect(groupsUpdateSchema.safeParse([{ id: "a", name: "A" }, { id: "b", name: "a" }]).success).toBe(true);
  });
});


describe("weatherUpdateSchema range validation", () => {
  it("accepts in-range coordinates", () => {
    expect(
      weatherUpdateSchema.safeParse({ latitude: 38.9, longitude: -77 }).success
    ).toBe(true);
  });

  it("rejects out-of-range latitude", () => {
    expect(weatherUpdateSchema.safeParse({ latitude: 200 }).success).toBe(
      false
    );
  });

  it("rejects out-of-range longitude", () => {
    expect(weatherUpdateSchema.safeParse({ longitude: -200 }).success).toBe(
      false
    );
  });
});

describe("URL scheme validation", () => {
  const valid = { name: "X", groupName: "C", url: "https://ok.example.com" };

  it("accepts http and https URLs", () => {
    expect(
      appInputSchema.safeParse({ ...valid, url: "https://a.com" }).success
    ).toBe(true);
    expect(
      bookmarkInputSchema.safeParse({ ...valid, url: "http://a.com" }).success
    ).toBe(true);
  });

  it("rejects javascript:, data:, and vbscript: URLs", () => {
    for (const url of [
      "javascript:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "vbscript:msgbox(1)",
    ]) {
      expect(appInputSchema.safeParse({ ...valid, url }).success).toBe(false);
      expect(bookmarkInputSchema.safeParse({ ...valid, url }).success).toBe(
        false
      );
    }
  });
});

describe("settingsInputSchema partial merge semantics", () => {
  // This guards the documented footgun: update schemas must NOT carry
  // `.default()`, so omitted fields stay absent rather than being silently
  // replaced by defaults during a partial merge.
  it("leaves omitted fields absent instead of substituting defaults", () => {
    const parsed = settingsInputSchema.parse({ title: "Only Title" });
    expect(parsed.title).toBe("Only Title");
    expect("timezone" in parsed).toBe(false);
    expect("weather" in parsed).toBe(false);
    expect("theme" in parsed).toBe(false);
    expect("statusChecks" in parsed).toBe(false);
  });

  it("takes the webhook burst window within its bounds, leaving the services alone (#346)", () => {
    expect(settingsInputSchema.parse({ webhooks: { digestSeconds: 0 } })).toEqual({
      webhooks: { digestSeconds: 0 },
    });
    expect(settingsInputSchema.safeParse({ webhooks: { digestSeconds: 300 } }).success).toBe(true);
    expect(settingsInputSchema.safeParse({ webhooks: { digestSeconds: 301 } }).success).toBe(false);
    expect(settingsInputSchema.safeParse({ webhooks: { digestSeconds: 1.5 } }).success).toBe(false);
    expect(settingsInputSchema.safeParse({ webhooks: { digestSeconds: -1 } }).success).toBe(false);
    // The burst scope (#359): one of the three, nothing else.
    expect(settingsInputSchema.parse({ webhooks: { digestScope: "app" } })).toEqual({ webhooks: { digestScope: "app" } });
    expect(settingsInputSchema.safeParse({ webhooks: { digestScope: "everything" } }).success).toBe(false);
  });

  it("takes the email report options one at a time, the prefix capped (#347)", () => {
    expect(settingsInputSchema.parse({ webhooks: { synopsis: false } })).toEqual({
      webhooks: { synopsis: false },
    });
    expect(settingsInputSchema.safeParse({ webhooks: { subjectPrefix: "[Home]" } }).success).toBe(true);
    expect(settingsInputSchema.safeParse({ webhooks: { subjectPrefix: "x".repeat(41) } }).success).toBe(false);
    expect(settingsInputSchema.safeParse({ webhooks: { poster: "no" } }).success).toBe(false);
  });

  it("takes a service's application URL as http(s) or blank, and reads a bad stored one as blank (#352)", () => {
    expect(settingsInputSchema.parse({ webhooks: { seerr: { url: "https://seerr.lan:5055" } } })).toEqual({
      webhooks: { seerr: { url: "https://seerr.lan:5055" } },
    });
    expect(settingsInputSchema.safeParse({ webhooks: { sonarr: { url: "" } } }).success).toBe(true);
    for (const url of ["seerr.lan", "javascript:alert(1)", "ftp://seerr.lan", 7]) {
      expect(settingsInputSchema.safeParse({ webhooks: { seerr: { url } } }).success, String(url)).toBe(false);
    }
    // Stored: a config from before the field, and a hand-edited value that
    // is no http(s) URL, both read as none; a good one is kept.
    const s = settingsSchema.parse({
      webhooks: { radarr: { url: "http://radarr.lan:7878" }, seerr: { url: "javascript:x" } },
    });
    expect([s.webhooks.sonarr.url, s.webhooks.radarr.url, s.webhooks.seerr.url]).toEqual([
      "",
      "http://radarr.lan:7878",
      "",
    ]);
  });

  it("takes the page-level layout values partially, with no rows (#298)", () => {
    const parsed = settingsInputSchema.parse({ layout: { gap: 24 } });
    expect(parsed.layout).toEqual({ gap: 24 });
    expect(settingsInputSchema.safeParse({ layout: { gap: 999 } }).success).toBe(false);
  });

  it("accepts a valid theme and rejects an invalid one", () => {
    expect(
      settingsInputSchema.safeParse({
        theme: {
          mode: "dark",
          design: "cyber",
          scene: "abyss",
          font: "inter",
          accentFrom: "#a78bfa",
          accentTo: "#22d3ee",
        },
      }).success
    ).toBe(true);
    // Unknown design.
    expect(
      settingsInputSchema.safeParse({
        theme: {
          mode: "dark",
          design: "hologram",
          scene: "aurora",
          font: "jakarta",
          accentFrom: "#a78bfa",
          accentTo: "#22d3ee",
        },
      }).success
    ).toBe(false);
    // Unknown scene.
    expect(
      settingsInputSchema.safeParse({
        theme: {
          mode: "dark",
          design: "glass",
          scene: "hologram",
          font: "jakarta",
          accentFrom: "#a78bfa",
          accentTo: "#22d3ee",
        },
      }).success
    ).toBe(false);
    // Bad hex color.
    expect(
      settingsInputSchema.safeParse({
        theme: {
          mode: "dark",
          design: "glass",
          scene: "aurora",
          font: "jakarta",
          accentFrom: "violet",
          accentTo: "#22d3ee",
        },
      }).success
    ).toBe(false);
    // Unknown font.
    expect(
      settingsInputSchema.safeParse({
        theme: {
          mode: "dark",
          design: "glass",
          scene: "aurora",
          font: "comic-sans",
          accentFrom: "#a78bfa",
          accentTo: "#22d3ee",
        },
      }).success
    ).toBe(false);
  });
});

describe("countdown date resilience", () => {
  it("folds a YAML-parsed Date back to the calendar string instead of failing", () => {
    // A hand-edited config's unquoted `date: 2026-09-01` reaches the schema as
    // a JS Date (YAML's timestamp type); one such row must not 500 every page.
    const config = configSchema.parse({
      widgets: [
        {
          id: "countdown",
          type: "countdown",
          items: [
            { label: "Renewal", date: new Date("2026-09-01") },
            { label: "Typed", date: "2026-10-15" },
            { label: "Junk", date: 42 },
          ],
        },
      ],
    });
    const countdown = config.widgets[0];
    expect(countdown.type === "countdown" && countdown.items).toEqual([
      { label: "Renewal", date: "2026-09-01" },
      { label: "Typed", date: "2026-10-15" },
      { label: "Junk", date: "" },
    ]);
  });

  it("stores a date that doesn't exist as empty, keeping the row (#390)", () => {
    const config = configSchema.parse({
      widgets: [
        {
          id: "countdown",
          type: "countdown",
          items: [
            { label: "Month 13", date: "2026-13-01" },
            { label: "Dec 32", date: "2026-12-32" },
            { label: "Padded", date: " 2026-10-15 " },
          ],
        },
      ],
    });
    const countdown = config.widgets[0];
    expect(countdown.type === "countdown" && countdown.items).toEqual([
      { label: "Month 13", date: "" },
      { label: "Dec 32", date: "" },
      { label: "Padded", date: "2026-10-15" },
    ]);
  });
});

describe("the first-visit IP location switch (#404)", () => {
  it("is on by default, and the settings PUT can turn it off", () => {
    expect(weatherSchema.parse({}).ipLocation).toBe(true);
    expect(weatherSchema.parse({ ipLocation: false }).ipLocation).toBe(false);
    expect(weatherUpdateSchema.parse({ ipLocation: false })).toEqual({ ipLocation: false });
    expect(weatherUpdateSchema.parse({})).toEqual({});
  });
});

describe("audience (#423)", () => {
  it("takes lists of sign-in and group names on input and refuses anything else", () => {
    expect(audienceInputSchema.safeParse({ users: ["sam"], groups: ["family"] }).success).toBe(true);
    expect(audienceInputSchema.safeParse({}).success).toBe(true);
    expect(audienceInputSchema.safeParse({ users: ["Sam Smith"] }).success).toBe(false);
    expect(audienceInputSchema.safeParse({ groups: "family" }).success).toBe(false);
    expect(audienceInputSchema.safeParse({ users: Array.from({ length: MAX_AUDIENCE + 1 }, (_, i) => `u${i}`) }).success).toBe(false);
  });
  it("reads a stored audience leniently: bad names dropped, a bad list read as none", () => {
    expect(audienceSchema.parse({ users: ["sam", "Not A Slug", 7], groups: "family" })).toEqual({ users: ["sam"], groups: [] });
    const app = appItemSchema.parse({ id: "a", name: "A", url: "http://a", private: true, audience: { groups: ["family"] } });
    expect(app.audience).toEqual({ groups: ["family"] });
    expect(appItemSchema.parse({ id: "a", name: "A", url: "http://a", audience: "everyone" }).audience).toBeUndefined();
    const board = boardSchema.parse({ id: "b", visibility: "private", audience: { users: ["sam"] } });
    expect(board.audience).toEqual({ users: ["sam"] });
    expect(boardSchema.parse({ id: "b" }).audience).toBeUndefined();
  });
});

// #775: a push check watching a nightly job.
describe("a push check's interval", () => {
  const app = { name: "Backup", url: "http://nas.lan" };
  it("goes up to a week for a push check, and an hour for any other", () => {
    expect(appInputSchema.safeParse({ ...app, checkType: "push", interval: 1440 }).success).toBe(true);
    expect(appInputSchema.safeParse({ ...app, checkType: "push", interval: 10081 }).success).toBe(false);
    expect(appInputSchema.safeParse({ ...app, checkType: "http", interval: 1440 }).success).toBe(false);
    expect(appInputSchema.safeParse({ ...app, interval: 60 }).success).toBe(true);
  });

  it("is kept in the file", () => {
    expect(appItemSchema.parse({ id: "b", ...app, checkType: "push", interval: 1440 }).interval).toBe(1440);
  });

  it("is looked at on the global interval, while other checks run on their own, at most hourly", () => {
    expect(checkMinutes({ checkType: "push", interval: 1440 }, 5)).toBe(5);
    expect(checkMinutes({ checkType: "push", interval: 2 }, 5)).toBe(2);
    expect(checkMinutes({ checkType: "http", interval: 1440 }, 5)).toBe(60);
    expect(checkMinutes({ checkType: "http", interval: 15 }, 5)).toBe(15);
    expect(checkMinutes({}, undefined)).toBe(5);
  });
});

// An app's figures (#1231): which integration, which of its figures, for whom.
describe("an app's figures", () => {
  const read = (over: object) => appItemSchema.parse({ id: "a", name: "A", url: "https://a.example", ...over });
  const typed = (over: object) => appInputSchema.safeParse({ name: "A", url: "https://a.example", ...over });

  it("adds nothing to an app without them, and drops what isn't one rather than the app", () => {
    expect(Object.keys(read({}))).not.toEqual(expect.arrayContaining(["integration"]));
    for (const key of ["integration", "figures", "figuresFor"]) expect(key in read({}), key).toBe(false);
    const set = { integration: "sonarr", figures: ["week", "response"], figuresFor: "members" as const };
    expect(read(set)).toMatchObject(set);
    const odd = read({ integration: 7, figures: "week", figuresFor: "nobody" });
    expect([odd.name, odd.integration, odd.figures, odd.figuresFor]).toEqual(["A", undefined, undefined, undefined]);
    // A long list, one twice, and a line that's no key.
    expect(read({ figures: ["a", "a", 3, "b", "c", "d", "e"] }).figures).toEqual(["a", "b", "c", "d"]);
  });

  it("refuses the same from a form", () => {
    expect(typed({ integration: "sonarr", figures: ["week"], figuresFor: "public" }).success).toBe(true);
    expect(typed({ figures: ["a", "b", "c", "d", "e"] }).error?.issues[0].message).toBe("A card shows up to 4 figures");
    expect(typed({ figuresFor: "nobody" }).success).toBe(false);
    expect(appUpdateSchema.parse({ integration: null, figures: null, figuresFor: null })).toEqual({ integration: null, figures: null, figuresFor: null });
  });
});
