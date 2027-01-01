import { describe, it, expect } from "vitest";
import { render } from "@testing-library/react";
import {
  ADMIN_PAGE_HELP,
  HELP_GROUPS,
  HELP_TOPICS,
  OLD_HELP_ANCHORS,
  helpGroup,
  topicVisible,
  visibleTopics,
} from "@/lib/help-topics";
import { ADMIN_NAV, ADMIN_OVERVIEW } from "@/lib/admin-nav";
import { CARD_TARGETS } from "@/lib/card-search";
import { WIDGET_DEFS } from "@/lib/widgets/defs";
import { TOPIC_BODIES } from "./topics";
import { forReader, partsOf, textOf, withoutLinks } from "./ui";
import { searchHelp } from "./search";
import { AdminGuideNote, ProjectLinks } from "./HelpChrome";

// The help center (#277): a page per topic, the admin guide an admin's
// alone, and every link into it landing somewhere real.
const partIds = (id: string) => partsOf(TOPIC_BODIES[id]()).map((p) => p.id);

describe("the help center's topics", () => {
  // #1403: the calendar's link went nowhere for someone kept from it.
  it("names a page its reader can't open without a link, the rest unchanged", () => {
    const pages = (closed: string[]) => {
      const { container, unmount } = render(<>{withoutLinks(TOPIC_BODIES.pages(), new Set(closed))}</>);
      const links = [...container.querySelectorAll("a")].map((a) => a.getAttribute("href"));
      const text = container.textContent;
      unmount();
      return { links, text };
    };
    const all = pages([]);
    const some = pages(["/calendar", "/media"]);
    expect(all.links).toContain("/calendar");
    expect(some.links).toEqual(all.links.filter((href) => href !== "/calendar" && href !== "/media"));
    expect(some.text).toBe(all.text);
  });

  it("each has its words, a group, and at least one part, with no anchor twice", () => {
    expect(new Set(HELP_TOPICS.map((t) => t.id)).size).toBe(HELP_TOPICS.length);
    expect(Object.keys(TOPIC_BODIES).sort()).toEqual(HELP_TOPICS.map((t) => t.id).sort());
    for (const t of HELP_TOPICS) {
      expect(HELP_GROUPS.some((g) => g.id === t.group), t.id).toBe(true);
      const ids = partIds(t.id);
      expect(ids.length, t.id).toBeGreaterThan(0);
      expect(new Set(ids).size, t.id).toBe(ids.length);
    }
  });

  it("shows the admin guide to an admin alone", () => {
    const everyone = visibleTopics(false);
    expect(everyone.length).toBeGreaterThan(0);
    expect(everyone.every((t) => !helpGroup(t.group).forAdmins)).toBe(true);
    expect(visibleTopics(true)).toHaveLength(HELP_TOPICS.length);
    const alerts = HELP_TOPICS.find((t) => t.id === "alerts")!;
    expect(topicVisible(alerts, false)).toBe(false);
    expect(topicVisible(alerts, true)).toBe(true);
  });

  // A member's Your account was mostly an admin's: tokens, backups, Admin's pages.
  it("leaves an admin's passages out of a member's topic, and of their search", () => {
    const words = (isAdmin: boolean) => textOf(forReader(TOPIC_BODIES["your-account"](), isAdmin));
    expect(words(true)).toBe(textOf(TOPIC_BODIES["your-account"]()));
    expect(words(false)).not.toMatch(/API token|MCP|restoring a backup|X-Forwarded|Admin →/);
    expect(words(false)).toMatch(/recovery codes.*Signing in counts for ten minutes.*every session ends seven days after/);
    expect(partsOf(forReader(TOPIC_BODIES["your-account"](), false)).map((p) => p.id)).toEqual(["passkeys", "two-factor-authentication", "confirming-it-s-you", "sessions"]);
    expect(searchHelp("mcp endpoint", false).map((h) => h.topic.id)).not.toContain("your-account");
    expect(searchHelp("mcp endpoint", true).map((h) => h.topic.id)).toContain("your-account");
  });

  // #1256: an admin's search finds a kind of card, and leads to its part.
  it("has the part an admin's search for a kind of card leads to", () => {
    expect(CARD_TARGETS.map((t) => t.id)).toEqual(WIDGET_DEFS.map((d) => `card:${d.id}`));
    for (const t of CARD_TARGETS) {
      const [topic, part] = t.href.replace(/^\/help\//, "").split("#");
      if (part) expect(partIds(topic), t.label).toContain(part);
      else expect(Object.keys(TOPIC_BODIES), t.label).toContain(topic);
    }
  });

  it("sends every admin page's Help link to a topic and part that exist", () => {
    const pages = [ADMIN_OVERVIEW, ...ADMIN_NAV.flatMap((g) => g.pages)];
    for (const page of pages) {
      const help = ADMIN_PAGE_HELP[page.id];
      expect(help, page.id).toBeDefined();
      expect(TOPIC_BODIES[help.topic], page.id).toBeDefined();
      if (help.section) expect(partIds(help.topic), page.id).toContain(help.section);
    }
  });

  // #840's second try-out: General's Help said nothing of its Media page
  // card. Its part points to where each card is told of.
  it("points from the General page's part to the parts its cards are told of in", () => {
    expect(partIds("admin-portal")).toContain("the-general-page");
    expect(partIds("integrations")).toContain("the-media-page");
    expect(partIds("calendar-feeds")).toContain("the-calendar-page");
    expect(partIds("search-engine")).toContain("search-engine-and-custom-bangs");
  });

  // #1202: one led to an anchor spelled as nobody spells it, and opened the
  // topic at its top.
  it("lands every link between its parts on one that exists", () => {
    for (const t of HELP_TOPICS) {
      const { container, unmount } = render(<>{TOPIC_BODIES[t.id]()}</>);
      for (const a of container.querySelectorAll<HTMLAnchorElement>('a[href^="/help/"], a[href^="#"]')) {
        const [path, part] = a.getAttribute("href")!.split("#");
        const topic = path === "" ? t.id : path.replace("/help/", "").split("?")[0];
        if (part) expect(partIds(topic), `${t.id}: ${a.getAttribute("href")}`).toContain(part);
      }
      unmount();
    }
  });

  it("lands every link to the old one-page help on the part it became", () => {
    for (const [anchor, to] of Object.entries(OLD_HELP_ANCHORS)) {
      expect(partIds(to.topic), anchor).toContain(to.section);
    }
  });

  it("links each admin topic to a page of the portal", () => {
    const hrefs = new Set([ADMIN_OVERVIEW, ...ADMIN_NAV.flatMap((g) => g.pages)].map((p) => p.href));
    for (const t of HELP_TOPICS.filter((t) => t.admin)) {
      expect(hrefs.has(t.admin!.href), t.id).toBe(true);
    }
  });
});

// #703: Help gave every service the Arrs' Connect menu and a method to set.
describe("the inbound webhooks topic", () => {
  it("sends Seerr to its Notifications menu, and the Arrs to Connect", () => {
    const { container } = render(<>{TOPIC_BODIES["inbound-webhooks"]()}</>);
    const setup = container.querySelector("section#setting-one-up")!.textContent!;
    expect(setup).toMatch(/Sonarr and Radarr[^.]*Settings → Connect[^.]*POST/);
    expect(setup).toMatch(/Seerr[^.]*Settings → Notifications → Webhook/);
    expect(setup).not.toMatch(/Seerr[^.]*Connect → Webhook/);
  });
});

// #861: the long topics were paragraphs of everything a page can do, with the
// steps hard to pick out. Their sections with something to do open with it,
// as numbered steps, and the details follow.
describe("the long topics", () => {
  const STEPS_FIRST: Record<string, string[]> = {
    boards: ["boards", "a-board-as-a-kiosk", "home-page-components"],
    integrations: [
      "connecting-a-service",
      "truenas",
      "unraid",
      "home-assistant",
      "who-can-see-it",
      "a-docker-host-without-portainer",
      "actions-from-the-page",
      "gluetun-the-vpn-guard",
    ],
    alerts: ["channels", "what-a-channel-hears", "quiet-hours", "members-notifications", "api-widgets", "integrations-health"],
    accounts: ["signing-in", "accounts-and-groups", "signing-in-with-a-provider", "signing-in-through-the-reverse-proxy"],
  };

  it.each(Object.entries(STEPS_FIRST))("open each section of %s with its steps", (topic, sections) => {
    const { container } = render(<>{TOPIC_BODIES[topic]()}</>);
    for (const id of sections) {
      const first = container.querySelector(`section#${id} > h2 + *`);
      expect(first?.tagName, id).toBe("OL");
      expect(first!.querySelectorAll(":scope > li").length, id).toBeGreaterThan(1);
      expect(first!.nextElementSibling, id).not.toBeNull();
    }
  });
});

describe("searching help", () => {
  it("finds a part by its words, and a visitor only in the topics it sees", () => {
    const quiet = searchHelp("quiet hours", true);
    expect(quiet[0]?.topic.id).toBe("alerts");
    expect(quiet[0]?.parts[0]?.id).toBe("quiet-hours");
    expect(searchHelp("quiet hours", false).some((h) => h.topic.id === "alerts")).toBe(false);
    const bang = searchHelp("bang", false);
    expect(bang.some((h) => h.topic.id === "search")).toBe(true);
    expect(searchHelp("zzzz-not-a-word", true)).toEqual([]);
  });

  it("goes by what a question is about, not the words it's put with", () => {
    const ids = (q: string) => searchHelp(q, false).map((h) => h.topic.id);
    expect(ids("something is down")[0]).toBe("pages");
    expect(ids("How do I change my password?")).toEqual(ids("change password"));
    expect(ids("change password")).toContain("your-account");
    // Nothing else in it: searched for as it is.
    expect(ids("who")).not.toEqual([]);
  });

  // #1545's try-out: a topic's own line has "status", so Weather was first.
  it("leaves out a part with none of the words where another has them", () => {
    const parts = (q: string) => searchHelp(q, false).find((h) => h.topic.id === "pages")?.parts.map((p) => p.title) ?? [];
    expect(parts("down")).toContain("Status, and what it says");
    expect(parts("down")).not.toContain("Weather");
    expect(parts("media")).not.toContain("Weather");
    for (const q of ["news", "rss"]) expect(parts(q), q).toContain("Reading");
    expect(parts("movies")).toContain("Media");
  });

  it("shows a few words around the match", () => {
    const [hit] = searchHelp("passkey", false);
    const snippet = hit.parts[0].snippet;
    expect(snippet.match.toLowerCase()).toBe("passkey");
    expect((snippet.before + snippet.after).length).toBeGreaterThan(10);
  });
});

// #718: the documentation and the project's issues are for whoever runs the install.
describe("the project's own links", () => {
  const links = (el: HTMLElement) => [...el.querySelectorAll("a")].map((a) => a.textContent);

  it("are an admin's at the foot of the help center, and no member's", () => {
    expect(links(render(<ProjectLinks isAdmin />).container)).toEqual(["documentation", "Open an issue"]);
    expect(render(<ProjectLinks isAdmin={false} />).container.innerHTML).toBe("");
  });

  it("name the documentation to a visitor, who may run the install, and not to a member", () => {
    expect(links(render(<AdminGuideNote signedIn={false} />).container)).toEqual(["sign in as an admin", "documentation"]);
    expect(links(render(<AdminGuideNote signedIn />).container)).toEqual([]);
  });
});
