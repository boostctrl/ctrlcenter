import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";
import { JUMP_TARGETS, jumpMatches, jumpWhy, ownTargets, searchJump } from "./admin-search";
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
    expect(labels("check interval")).toEqual(["Uptime check interval"]);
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
    expect(searchJump("incident note")[0]).toMatchObject({ label: "Incident notes", where: "Status page", href: "/status" });
    expect(searchJump("outage").map((t) => t.href)).toContain("/status");
    expect(labels("hide apps")[0]).toBe("Who sees an app");
    expect(labels("visibility")[0]).toBe("Who sees an app");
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
    expect(searchJump("add an account")[0]).toMatchObject({ href: "/admin/people?add=1" });
    expect(searchJump("connect a service")[0]).toMatchObject({ href: "/admin/integrations?add=1" });
    expect(searchJump("add a theme")[0]).toMatchObject({ href: "/admin/themes?add=1" });
    expect(searchJump("maintenance windows")[0]).toMatchObject({ href: "/admin/announcements?add=maintenance" });
    // #968: an incident is posted, where "incident note" found only the
    // notes on past outages.
    expect(searchJump("post an incident")[0]).toMatchObject({ where: "Announcements", href: "/admin/announcements?add=incident" });
    for (const q of ["incident", "incident note", "outage"]) expect(labels(q), q).toContain("Post an incident");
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
      if (!t.href.startsWith("/account") && t.href !== "/status") expect(adminPageAt(t.href.split("?")[0]), t.label).not.toBeNull();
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

  it("are found by name, opening their editors", () => {
    expect(first("sonarr")).toMatchObject({ label: "Sonarr", where: "Integration", href: "/admin/integrations?edit=sonarr" });
    expect(first("radarr 4k")).toMatchObject({ label: "Radarr 4K", href: "/admin/integrations?edit=radarr-4k" });
    expect(first("phone")).toMatchObject({ label: "Phone", where: "Alert channel", href: "/admin/alerts?edit=c1" });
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
    expect(two.map((t) => t.label)).toEqual(["SABnzbd", "SABnzbd 2"]);
  });

  it("are where a service's key is changed", () => {
    expect(first("sonarr key")).toMatchObject({ where: "Integration" });
    expect(first("sonarr api")).toMatchObject({ where: "Integration" });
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
    expect(all.filter((t) => t.where === "Integration")).toHaveLength(28);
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

  it("is never said of a setting, whose other words aren't a sentence", () => {
    const connect = page("sonarr", "Connect a service");
    expect(jumpWhy(connect, "sonarr")).toBeUndefined();
  });
});
