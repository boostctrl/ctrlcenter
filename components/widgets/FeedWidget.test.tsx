import { beforeEach, describe, expect, it } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import FeedWidget from "./FeedWidget";
import { ViewAsAccount } from "../SiteHref";
import { OnWall } from "../useAppLink";
import { READ_KEY, markRead } from "../reading/store";

// A feed card's stories and what's read of them (#1228), as the Reading
// page keeps it on the device.
const item = (n: number, over = {}) => ({ title: `Story ${n}`, url: `https://example.com/${n}`, publishedAt: null, ...over });
const card = (items: ReturnType<typeof item>[], over = {}) => <FeedWidget readingCard="news" feed={{ title: "News", items }} titleOverride="" {...over} />;
// A story that opens on its site says so to a screen reader (#1431).
const named = (name: string) => screen.getByRole("link", { name: `${name} (opens in a new tab)` });
const kept = () => JSON.parse(window.localStorage.getItem(READ_KEY) ?? "[]");
beforeEach(() => markRead(kept(), false));

describe("a feed card's stories", () => {
  it("are set back once read, on the card or on the Reading page, and say so", () => {
    render(card([item(1), item(2)]));
    fireEvent.click(named("Story 1"));
    expect(kept()).toEqual(["https://example.com/1"]);
    expect(named("Story 1, read")).toBeTruthy();
    expect(named("Story 2")).toBeTruthy();
    act(() => markRead(["https://example.com/2"], true));
    expect(named("Story 2, read")).toBeTruthy();
    act(() => markRead(["https://example.com/1"], false));
    expect(named("Story 1")).toBeTruthy();
  });

  it("aren't read by the browser's menu, only by opening them", () => {
    render(card([item(1), item(2)]));
    fireEvent(named("Story 1"), new MouseEvent("auxclick", { bubbles: true, button: 2 }));
    expect(kept()).toEqual([]);
    fireEvent(named("Story 2"), new MouseEvent("auxclick", { bubbles: true, button: 1 }));
    expect(kept()).toEqual(["https://example.com/2"]);
  });

  it("are all unread under View as, where nothing is kept", () => {
    markRead(["https://example.com/1"], true);
    render(<ViewAsAccount account="sam">{card([item(1), item(2)])}</ViewAsAccount>);
    fireEvent.click(named("Story 2"));
    expect(screen.queryByText(/, read/)).toBeNull();
    expect(kept()).toEqual(["https://example.com/1"]);
  });

  it("open here when there's something to read here, or on their sites (#1431)", () => {
    render(card([item(1), item(2)], { pageOf: (i: { title: string }) => (i.title === "Story 1" ? "/reading/news/one" : undefined) }));
    const here = screen.getByRole("link", { name: "Story 1" });
    expect([here.getAttribute("href"), here.getAttribute("target")]).toEqual(["/reading/news/one", null]);
    const site = named("Story 2");
    expect([site.getAttribute("href"), site.getAttribute("target"), site.getAttribute("rel")]).toEqual(["https://example.com/2", "_blank", "noreferrer"]);
    // Only the one that leaves is marked.
    expect([here, site].map((a) => a.querySelectorAll("[data-leaves]").length)).toEqual([0, 1]);
  });

  it("say when they're a video, in a sign and in words (#1501)", () => {
    render(card([item(1, { video: true }), item(2)]));
    expect(named("Story 1, video").querySelectorAll("[data-video]")).toHaveLength(1);
    expect(named("Story 2").querySelector("[data-video]")).toBeNull();
  });

  it("stay under View as when they open here, and leave a wall screen's page up", () => {
    const pageOf = () => "/reading/news/one";
    const { unmount } = render(<ViewAsAccount account="sam">{card([item(1)], { pageOf })}</ViewAsAccount>);
    expect(screen.getByRole("link", { name: "Story 1" }).getAttribute("href")).toBe("/admin/view-as/sam/reading/news/one");
    unmount();
    render(<OnWall>{card([item(1)], { pageOf })}</OnWall>);
    expect(screen.getByRole("link", { name: "Story 1" }).getAttribute("target")).toBe("_blank");
  });

  it("have a picture through this server, only on a card that shows them", () => {
    const items = [item(1, { image: "https://cdn.example/a.jpg" }), item(2)];
    const { container, rerender } = render(card(items));
    expect(container.querySelector("img")).toBeNull();
    rerender(card(items, { pictureOf: () => "/api/feed/picture?feed=news&p=x" }));
    expect([...container.querySelectorAll("img")].map((i) => i.getAttribute("src"))).toEqual(["/api/feed/picture?feed=news&p=x"]);
    expect(container.innerHTML).not.toContain("cdn.example");
    // The one with none keeps the room, and none do where no story has one.
    expect(container.querySelectorAll("li span.size-14")).toHaveLength(1);
    rerender(card([item(1)], { pictureOf: () => "x" }));
    expect(container.querySelector("li .size-14, img")).toBeNull();
  });

  // #1257: the room is there while a picture came or may yet.
  it("keep no room for pictures once every one on the card has failed", () => {
    const { container } = render(card([item(1, { image: "a" }), item(2), item(3, { image: "b" })], { pictureOf: (i: string) => i }));
    const places = () => [...container.querySelectorAll("li .size-14")];
    expect(places()).toHaveLength(3);
    const kept = "ul:not(:has([data-picture]))";
    for (const place of places()) expect(place.className).toContain(`in-[${kept}]:hidden`);
    fireEvent.error(container.querySelector("img[src=a]")!);
    expect(places()).toHaveLength(3);
    expect(container.querySelector(kept)).toBeNull();
    fireEvent.error(container.querySelector("img[src=b]")!);
    expect(places().every((place) => place.closest(kept))).toBe(true);
  });

  // Whether there's room for them goes by the card's own width: a container on
  // the card itself is as wide as what's inside its border, so a design with
  // no border had pictures where the others had none (#1335).
  it("have room by the card's width, whatever its border takes", () => {
    const { container } = render(card([item(1)]));
    expect(container.querySelector(".glass-card")!.className).not.toContain("@container");
    expect(container.querySelector(".glass-card")!.closest("section")!.className).toContain("@container");
  });

  it("say it couldn't be loaded in plainer ink than that there's nothing in it", () => {
    render(card([], { feed: null }));
    expect(screen.getByText("Couldn't load the feed right now.").className).toContain("text-ink-70");
    render(card([]));
    expect(screen.getByText("Nothing in this feed yet.").className).toContain("text-ink-60");
  });
});
