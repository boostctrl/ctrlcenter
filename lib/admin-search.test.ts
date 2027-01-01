import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";
import { SERVICE_IDS, SERVICE_META } from "./services/ids";
import { JUMP_TARGETS, jumpMatches, jumpWhy, ownTargets, searchJump, jumpHref, type JumpTarget } from "./admin-search";
import { ADMIN_PAGES, adminPageAt } from "./admin-nav";

const labels = (q: string) => searchJump(q).map((t) => t.label);

describe("jump to a setting (#591)", () => {
  it("finds every page by its name, first", () => {
    for (const p of ADMIN_PAGES) expect(searchJump(p.label)[0], p.label).toMatchObject({ label: p.label, href: p.href, kind: "page" });
    expect(searchJump("my account")[0]).toMatchObject({ label: "My account", href: "/account" });
    // Its old name still finds it.
    expect(searchJump("you").map((r) => r.href)).toContain("/account");
  });

  it("finds a setting by its name, and by the other words for it", () => {
    expect(searchJump("time zone")[0]).toMatchObject({ label: "Default time zone", where: "General", href: "/admin/general", card: "settings-card-site" });
    expect(labels("timezone")).toContain("Default time zone");
    expect(searchJump("favicon")[0]).toMatchObject({ where: "General" });
    expect(searchJump("oidc")[0]).toMatchObject({ label: "Sign-in provider", href: "/admin/sign-in", card: "settings-card-sign-in-with-a-provider" });
    // Of two that hold the word, the plainer name comes first.
    expect(labels("time").slice(0, 2)).toEqual(["Default time zone", "Theme by time of day"]);
    expect(searchJump("discord")[0]).toMatchObject({ label: "Alert channels", href: "/admin/alerts?add=1" });
    expect(searchJump("restore")[0]).toMatchObject({ label: "Import a configuration", href: "/admin/backup", card: "settings-card-import" });
    // Your own sign-in is on your account page.
    expect(searchJump("passkey")[0]).toMatchObject({ label: "Passkeys", where: "My account", href: "/account?section=sign-in" });
    expect(searchJump("2fa").map((t) => t.href)).toContain("/account?section=sign-in");
  });

  it("matches the start of a word as it is typed, every word having to be found", () => {
    expect(labels("the")[0]).toBe("Themes");
    expect(labels("ann")[0]).toBe("Announcements");
    expect(labels("mon")[0]).toBe("Monitors");
    // The page's old name (#678) finds its main setting first.
    expect(labels("check")[0]).toBe("Status checks");
    expect(labels("check interval")).toEqual(["Uptime check interval", "How an app is checked"]);
    // The persona audit's (#1547): a search of the web alone.
    for (const q of ["invite someone", "family member"]) expect(labels(q), q).toContain("Add an account");
    for (const q of ["mute alerts", "silence"]) expect(labels(q), q).toContain("Quiet hours");
    // #1406's try-out: neither found a thing.
    expect(labels("address to check")[0]).toBe("Address to check");
    expect(labels("address to open")[0]).toBe("Where an Open button leads");
    expect(labels("general weather")).toEqual(["Weather"]);
    expect(searchJump("zzz")).toEqual([]);
    // The corner menu and its switch were retired with the site bar (#641, #694).
    expect(searchJump("floating")).toEqual([]);
    expect(labels("corner menu")).toEqual([]);
    expect(searchJump("   ")).toEqual([]);
    expect(searchJump("a").length).toBeLessThanOrEqual(8);
  });

  // #734: the everyday words an admin looked for and found nothing by.
  it("finds things by the everyday words for them", () => {
    expect(searchJump("incident note")[0]).toMatchObject({ label: "Notes on past incidents", where: "Status page", href: "/status" });
    expect(searchJump("outage").map((t) => t.href)).toContain("/status");
    expect(labels("hide apps")[0]).toBe("Who sees an app");
    expect(labels("visibility")[0]).toBe("Who sees an app");
    expect(labels("who sees it").slice(0, 2).sort()).toEqual(["Who sees a card", "Who sees an app"]);
    expect(labels("who sees a card")[0]).toBe("Who sees a card");
    for (const q of ["view as a visitor", "view as", "see the site as"]) expect(searchJump(q)[0], q).toMatchObject({ label: "View the site as a visitor", href: "/admin/people?view=permissions" });
    expect(labels("permissions")[0]).toBe("Permissions");
    expect(labels("internet")[0]).toBe("Internet connection");
    expect(labels("safe to expose")[0]).toBe("Security checklist");
    expect(searchJump("coming up")[0]).toMatchObject({ label: "Coming up", href: "/admin" });
    for (const q of ["homepage", "kuma", "import"]) expect(labels(q), q).toContain("Bring in from another dashboard");
    expect(searchJump("homepage")[0]).toMatchObject({ href: "/admin/backup", card: "settings-card-bring-in-from-another-dashboard" });
  });

  // #735: something to add opens its form, not the list it is added to.
  it("opens the form for something to add", () => {
    expect(searchJump("add an app")[0]).toMatchObject({ label: "Add an app", href: "/admin/apps?add=1" });
    expect(searchJump("add a bookmark")[0]).toMatchObject({ href: "/admin/bookmarks?add=1" });
    expect(searchJump("permissions")[0]).toMatchObject({ href: "/admin/people?view=permissions" });
    expect(searchJump("add an account")[0]).toMatchObject({ href: "/admin/people?add=1" });
    expect(searchJump("connect a service")[0]).toMatchObject({ href: "/admin/integrations?add=1" });
    expect(searchJump("add a theme")[0]).toMatchObject({ href: "/admin/themes?add=1" });
    expect(searchJump("maintenance windows")[0]).toMatchObject({ href: "/admin/announcements?add=maintenance" });
    // #968: an incident is posted, where "incident note" found only the
    // notes on past outages.
    expect(searchJump("post an incident")[0]).toMatchObject({ where: "Announcements", href: "/admin/announcements?add=incident" });
    // In the words the window's own page uses, and someone hiding things from one person.
    expect(labels("hold alerts")).toContain("Maintenance windows");
    expect(labels("hide apps from someone")).toContain("Who sees an app");
    for (const q of ["incident", "incident note", "outage"]) expect(labels(q), q).toContain("Post an incident");
    // #1397: the notes came first, and only open the Status page.
    expect(labels("incident")[0]).toBe("Post an incident");
    // A page is still the page.
    expect(searchJump("apps")[0]).toMatchObject({ label: "Apps", href: "/admin/apps" });
  });

  it("leads only to pages that exist, and to cards that are on them", () => {
    const sources = new Map<string, string>();
    const read = (dir: string) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, e.name);
        if (e.isDirectory()) read(full);
        else if (/\.tsx$/.test(e.name) && !/\.test\./.test(e.name)) sources.set(full, fs.readFileSync(full, "utf8"));
      }
    };
    read(path.join(__dirname, "..", "components", "admin"));
    const titles = new Set([...sources.values()].flatMap((s) => [...s.matchAll(/title="([^"]+)"/g)].map((m) => m[1])));
    const slug = (t: string) => "settings-card-" + t.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
    const cards = new Set([...titles].map(slug));
    for (const t of JUMP_TARGETS) {
      // A kind of card's part of the Help: app/help/help.test.tsx.
      if (t.href.startsWith("/help/")) continue;
      // The layout editor is on the home board itself (#1392).
      if (!t.href.startsWith("/account") && t.href !== "/status" && t.href !== "/?edit=1") expect(adminPageAt(t.href.split("?")[0]), t.label).not.toBeNull();
      if (t.card) expect(cards.has(t.card), `${t.label}: no card ${t.card}`).toBe(true);
    }
    expect(new Set(JUMP_TARGETS.map((t) => t.id)).size).toBe(JUMP_TARGETS.length);
  });
});

// #784: the admin's own integrations and channels, by their names.
describe("the admin's own integrations and channels", () => {
  const targets = [
    ...JUMP_TARGETS,
    ...ownTargets({
      integrations: [
        { id: "sonarr", type: "sonarr", name: "" },
        { id: "radarr-4k", type: "radarr", name: "Radarr 4K" },
      ],
      channels: [{ id: "c1", type: "telegram", name: "Phone" }],
    }),
  ];
  const first = (q: string) => searchJump(q, 8, targets)[0];

  // #1442: each has a page of its own, and its name opened its settings.
  it("are found by name: an integration's page, then its settings", () => {
    expect(searchJump("sonarr", 2, targets)).toMatchObject([
      { label: "Sonarr", where: "Integration", href: "/admin/integrations/sonarr" },
      { label: "Sonarr", where: "Integration settings", href: "/admin/integrations?edit=sonarr" },
    ]);
    expect(first("radarr 4k")).toMatchObject({ label: "Radarr 4K", href: "/admin/integrations/radarr-4k" });
    for (const q of ["sonarr settings", "configure sonarr"]) expect(first(q), q).toMatchObject({ href: "/admin/integrations?edit=sonarr" });
    expect(first("phone")).toMatchObject({ label: "Phone", where: "Alert channel", href: "/admin/alerts?edit=c1" });
  });

  // The media persona (#1402): these offered a search of the web alone.
  it("are found by what's on their page", () => {
    const own = (types: Parameters<typeof ownTargets>[0]["integrations"][number]["type"][]) =>
      ownTargets({ integrations: types.map((type) => ({ id: type, type, name: "" })), channels: [] });
    const labels = (q: string, of: JumpTarget[]) => searchJump(q, 8, of).map((t) => t.label);
    const all = own(["qbittorrent", "sonarr", "plex", "seerr", "gluetun"]);
    expect(labels("streams", all)[0]).toBe("Streams");
    expect(searchJump("streams", 1, all)[0].href).toBe("/admin/integrations/streams");
    // What downloads them, and not what asks for them.
    expect(labels("downloads", own(["sonarr", "radarr", "qbittorrent", "sabnzbd"])).sort()).toEqual(["SABnzbd", "qBittorrent"]);
    expect(labels("queue", all)).toEqual(expect.arrayContaining(["qBittorrent", "Sonarr"]));
    expect(labels("requests", all)).toEqual(["Seerr"]);
    expect(searchJump("leak", 1, all)[0]).toMatchObject({ label: "Gluetun", href: "/admin/integrations/gluetun" });
    // No page of streams with nothing that has any.
    expect(labels("streams", own(["sonarr"]))).toEqual([]);
  });

  // #1136: two SABnzbds both read "SABnzbd · Integration".
  it("are told apart as their cards are, two of a kind numbered", () => {
    const two = ownTargets({
      integrations: [
        { id: "sab", type: "sabnzbd", name: "" },
        { id: "sab-2", type: "sabnzbd", name: "" },
      ],
      channels: [],
    });
    expect(two.map((t) => t.label)).toEqual(["SABnzbd", "SABnzbd", "SABnzbd 2", "SABnzbd 2"]);
  });

  // #1347: "palette" found only where to add a theme.
  // #1536: "Kids" found nothing, though a group has the name.
  it("are found by a group's name, of apps and of accounts", () => {
    const groups = [
      { id: "g 1", name: "Downloads" },
      { id: "g2", name: "Tools" },
      { id: "g3", name: "Garage" },
    ];
    const own = [
      ...JUMP_TARGETS,
      ...ownTargets({ integrations: [], channels: [], groups, apps: [{ group: "g 1" }], bookmarks: [{ group: "g 1" }, { group: "g2" }], accountGroups: ["kids"] }),
    ];
    // Where its things are: one with bookmarks alone opened Apps, on nothing.
    expect(searchJump("downloads", 2, own)).toMatchObject([
      { label: "Downloads", where: "Group of apps", href: "/admin/apps?group=g%201" },
      { label: "Downloads", where: "Group of bookmarks", href: "/admin/bookmarks?at=g%201" },
    ]);
    expect(searchJump("tools", 1, own)).toMatchObject([{ where: "Group of bookmarks", href: "/admin/bookmarks?at=g2" }]);
    expect(searchJump("garage", 1, own)).toMatchObject([{ where: "Group with nothing in it", href: "/admin/apps?groups=1" }]);
    expect(searchJump("kids", 1, own)).toMatchObject([{ label: "kids", where: "Account group", href: "/admin/people?view=groups&at=kids" }]);
    expect(searchJump("groups", 1, own)).toMatchObject([{ label: "Groups", href: "/admin/apps?groups=1" }]);
  });

  it("have the palette of the site's theme among them, in its editor", () => {
    const themed = [...targets, ...ownTargets({ integrations: [], channels: [], theme: "Deep water" })];
    expect(searchJump("palette", 8, themed)[0]).toMatchObject({ label: "Palette of a theme", where: "Themes", href: "/admin/themes?edit=Deep%20water&field=palette" });
    expect(searchJump("accent", 8, themed).map((t) => t.label)).toContain("Palette of a theme");
    expect(searchJump("palette", 8, themed).map((t) => t.label)).toContain("Add a theme");
    expect(searchJump("default theme", 8, themed)[0].label).toBe("Default theme");
    // With no theme to open, it isn't there.
    expect(searchJump("palette", 8, targets).map((t) => t.label)).not.toContain("Palette of a theme");
  });

  it("are where a service's key is changed", () => {
    expect(first("sonarr key")).toMatchObject({ where: "Integration settings" });
    expect(first("sonarr api")).toMatchObject({ where: "Integration settings" });
  });

  // #875: "sonarr api key" opened Sonarr's settings at their first field.
  it("open on the field the search names", () => {
    const href = (q: string) => jumpHref(first(q), q);
    for (const q of ["sonarr api key", "sonarr key", "sonarr token", "rotate sonarr", "sonarr password", "leaked sonarr key"])
      expect(href(q), q).toBe("/admin/integrations?edit=sonarr&field=secret");
    expect(href("sonarr address")).toBe("/admin/integrations?edit=sonarr&field=address");
    expect(href("radarr url")).toBe("/admin/integrations?edit=radarr-4k&field=address");
    expect(href("phone token")).toBe("/admin/alerts?edit=c1&field=secret");
    expect(href("phone chat id")).toBe("/admin/alerts?edit=c1&field=chat");
    // A word of no field's opens it as it is.
    expect(href("sonarr connection")).toBe("/admin/integrations?edit=sonarr");
    // A page has no fields.
    expect(jumpHref(first("security"), "security key")).toBe("/admin/security");
  });

  // #1364: "phone quiet hours" found nothing but a web search.
  it("open on the part of the editor the search names", () => {
    const href = (q: string) => jumpHref(first(q), q);
    expect(href("sonarr alerts")).toBe("/admin/integrations?edit=sonarr&section=alerts");
    expect(href("sonarr tile")).toBe("/admin/integrations?edit=sonarr&section=dashboard");
    expect(href("phone quiet hours")).toBe("/admin/alerts?edit=c1&section=quiet");
    expect(href("phone recent deliveries")).toBe("/admin/alerts?edit=c1&section=deliveries");
    expect(href("phone send test")).toBe("/admin/alerts?edit=c1&section=destination");
    // Alone, they're the pages' and settings'.
    expect(first("quiet hours").label).toBe("Quiet hours");
    // On the channel's own, and only on the list while there's none (#1386).
    expect(href("quiet hours")).toBe("/admin/alerts?edit=c1&section=quiet");
    expect(searchJump("quiet hours")[0].href).toBe("/admin/alerts");
    expect(searchJump("alerts", 30, targets).map((t) => t.label)).not.toContain("Sonarr");
  });

  // #1364: "sonarr api key" read "Sonarr · Integration", with no word of where
  // it opened.
  it("say which field or part they open on, as the form calls it", () => {
    const why = (q: string) => jumpWhy(first(q), q);
    expect(why("sonarr token")).toBe("API key");
    expect(why("radarr url")).toBe(SERVICE_META.radarr.urlLabel);
    expect(why("phone token")).toBe("Bot token");
    expect(why("phone quiet")).toBe("Quiet hours");
    expect(why("sonarr")).toBeUndefined();
    // Sonarr signs in with its key alone: its settings open as they are.
    expect(first("sonarr username").label).toBe("Sonarr");
    expect(why("sonarr username")).toBeUndefined();
    expect(jumpHref(first("sonarr username"), "sonarr username")).toBe("/admin/integrations?edit=sonarr");
  });

  it("take a word in their name for the name, not for a field", () => {
    const [token] = ownTargets({ integrations: [], channels: [{ id: "c2", type: "gotify", name: "Token ring" }] });
    expect(jumpHref(token, "token ring")).toBe("/admin/alerts?edit=c2");
    expect(jumpHref(token, "token ring url")).toBe("/admin/alerts?edit=c2&field=address");
  });

  // "address" alone is the site's, not each integration's.
  it("aren't found by a field's name alone", () => {
    for (const q of ["address", "url", "username", "site address"])
      expect(jumpMatches(q, targets).filter((t) => t.id.startsWith("integration:")), q).toEqual([]);
  });

  // #875: "add integration" led with Caddy, whose name holds "add".
  // Alone, a short word is what's looked for: "nas" is TrueNAS.
  it("are found by a few letters inside their name", () => {
    const own = [...JUMP_TARGETS, ...ownTargets({ integrations: (["truenas", "sonarr"] as const).map((type) => ({ id: type, type, name: "" })), channels: [] })];
    expect(searchJump("nas", 8, own)[0]).toMatchObject({ label: "TrueNAS" });
    expect(searchJump("arr", 8, own)[0]).toMatchObject({ label: "Sonarr" });
  });

  it("gives way to the page's own Add for a channel", () => {
    for (const q of ["add a channel", "add channel", "new channel"]) expect(first(q), q).toMatchObject({ label: "Alert channels", href: "/admin/alerts?add=1" });
  });

  it("aren't put first by a short word inside their name", () => {
    const services = ["plex", "caddy", "sonarr"] as const;
    const caddy = [...JUMP_TARGETS, ...ownTargets({ integrations: services.map((type) => ({ id: type, type, name: "" })), channels: [] })];
    for (const q of ["add integration", "add an integration"]) expect(searchJump(q, 8, caddy)[0], q).toMatchObject({ href: "/admin/integrations?add=1" });
    expect(jumpMatches("add integration", caddy).filter((t) => t.where === "Integration").map((t) => t.label)).toEqual(["Caddy"]);
    expect(searchJump("caddy", 8, caddy)[0]).toMatchObject({ label: "Caddy" });
    expect(searchJump("cad", 8, caddy)[0]).toMatchObject({ label: "Caddy" });
  });

  // #875: "api key" listed 6 of 28 with nothing to say there were more.
  it("are all among the matches, for a list to say how many it leaves out", () => {
    const many = [
      ...JUMP_TARGETS,
      ...ownTargets({
        integrations: Array.from({ length: 28 }, (_, i) => ({ id: `s${i}`, type: "sonarr" as const, name: `Sonarr ${i}` })),
        channels: [],
      }),
    ];
    const all = jumpMatches("api key", many);
    expect(all.filter((t) => t.where === "Integration settings")).toHaveLength(28);
    expect(searchJump("api key", 8, many)).toEqual(all.slice(0, 8));
  });
});

// #875: a page found by what it's for, not its name, says what it's for.
describe("why a page was found", () => {
  const page = (q: string, label: string) => jumpMatches(q).find((t) => t.label === label)!;

  it("is what the page is for, when its name doesn't hold what was typed", () => {
    const webhooks = page("sonarr", "Inbound webhooks");
    expect(jumpWhy(webhooks, "sonarr")).toMatch(/^Events pushed in by Sonarr/);
    expect(jumpWhy(page("inbound", "Inbound webhooks"), "inbound")).toBeUndefined();
    expect(jumpWhy(page("webhooks sonarr", "Inbound webhooks"), "webhooks sonarr")).toBeUndefined();
    expect(jumpWhy(page("inb", "Inbound webhooks"), "inb")).toBeUndefined();
  });

  // Any letters of the name hid it: the "in" of "sonarr in" is in "Inbound".
  it("is said unless what was typed starts a word of the name, three letters or more", () => {
    const webhooks = page("sonarr", "Inbound webhooks");
    expect(jumpWhy(webhooks, "sonarr in")).toMatch(/^Events pushed in by Sonarr/);
    expect(jumpWhy(webhooks, "sonarr bound")).toMatch(/^Events pushed in by Sonarr/);
    expect(jumpWhy(webhooks, "sonarr hooks")).toMatch(/^Events pushed in by Sonarr/);
    expect(jumpWhy(webhooks, "sonarr web")).toBeUndefined();
  });

  // #1477: "add" starts "Added lately", a kind of card.
  it("leads what's done to a card to the layout editor", () => {
    for (const asked of ["add a card", "Add card", "remove a card", "move cards", "new card"]) expect(jumpMatches(asked)[0].label, asked).toBe("Layout editor");
  });

  it("is never said of a setting, whose other words aren't a sentence", () => {
    const connect = page("sonarr api", "Connect a service");
    expect(jumpWhy(connect, "sonarr api")).toBeUndefined();
  });
});

// #1505: only the services someone had thought to write down found it, Grocy's
// neighbours in the list among those that didn't.
describe("Connect a service by the name of one", () => {
  const connect = (query: string) => jumpMatches(query).slice(0, 6).find((t) => t.label === "Connect a service");

  it("is found for every service in the list, and opens with it chosen", () => {
    for (const id of SERVICE_IDS) {
      const { label } = SERVICE_META[id];
      const found = connect(label);
      expect(found, label).toBeDefined();
      expect(jumpHref(found!, label), label).toBe(`/admin/integrations?add=${id}`);
      expect(jumpWhy(found!, label), label).toBe(label);
    }
  });

  it("is found as a name is typed, and then opens with none chosen", () => {
    for (const typed of ["jelly", "vaultw", "whats up docker", "pi hole"]) expect(Boolean(connect(typed)), typed).toBe(typed !== "vaultw");
    expect(jumpHref(connect("jelly")!, "jelly")).toBe("/admin/integrations?add=1");
    expect(jumpHref(connect("connect a service")!, "connect a service")).toBe("/admin/integrations?add=1");
    expect(jumpHref(connect("pi hole")!, "pi hole")).toBe("/admin/integrations?add=pihole");
  });

  it("comes after one that's connected already", () => {
    const own = ownTargets({ integrations: [{ id: "sonarr", type: "sonarr", name: "" }], channels: [] });
    expect(jumpMatches("sonarr", [...JUMP_TARGETS, ...own])[0].href).toBe("/admin/integrations/sonarr");
  });
});
