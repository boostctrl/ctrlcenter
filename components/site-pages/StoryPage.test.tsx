import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ViewAsAccount } from "@/components/SiteHref";
import { READ_KEY } from "@/components/reading/store";
import StoryPage, { NoStory, type StoryOnPage } from "./StoryPage";

// A story read in the app (#1430): what the page says of it, what opening it
// remembers, and what it says when there's no text or no story.

const NOW = Date.UTC(2026, 11, 30, 15);
const story: StoryOnPage = {
  key: "https://news.example/park",
  title: "Riverside park reopens",
  url: "https://news.example/park",
  publishedAt: NOW - 86_400_000,
  author: "Dana Whitfield",
  feed: "Local news",
  newer: { id: "newer", title: "Library extends its hours" },
  older: { id: "older", title: "Snow on Thursday" },
};
const page = (over: Partial<StoryOnPage> = {}, text: React.ReactNode = <p>Two years after the flood.</p>) => (
  <StoryPage card="news" story={{ ...story, ...over }} now={NOW} bar={null}>
    {text}
  </StoryPage>
);
const readHere = () => JSON.parse(window.localStorage.getItem(READ_KEY) ?? "[]") as string[];

beforeEach(() => window.localStorage.clear());
afterEach(cleanup);

describe("a story's page", () => {
  it("has its title, its feed, when and who, its text, the original and the stories either side", () => {
    render(page());
    expect(screen.getByRole("heading", { level: 1, name: "Riverside park reopens" })).toBeTruthy();
    expect(document.querySelector("header")!.textContent).toMatch(/Local news, Yesterday, .+, By Dana Whitfield/);
    expect(within(screen.getByRole("article")).getByText("Two years after the flood.")).toBeTruthy();
    const original = screen.getByRole("link", { name: "Open the original" });
    expect(original.getAttribute("href")).toBe("https://news.example/park");
    // It says nothing of where it was followed from.
    expect(original.getAttribute("rel")).toBe("noreferrer");
    expect(screen.getByRole("link", { name: "Reading" }).getAttribute("href")).toBe("/reading");
    const beside = within(screen.getByRole("navigation", { name: "Next and previous stories" }));
    expect(beside.getAllByRole("link").map((a) => [a.textContent, a.getAttribute("href")])).toEqual([
      ["PreviousLibrary extends its hours", "/reading/news/newer"],
      ["NextSnow on Thursday", "/reading/news/older"],
    ]);
  });

  it("marks it read by opening it, and can leave it unread", async () => {
    const user = userEvent.setup();
    render(page());
    expect(readHere()).toEqual([story.key]);
    await user.click(screen.getByRole("button", { name: "Mark as unread" }));
    expect(readHere()).toEqual([]);
    await user.click(screen.getByRole("button", { name: "Mark as read" }));
    expect(readHere()).toEqual([story.key]);
  });

  it("marks the next one too, opened from it", async () => {
    const user = userEvent.setup();
    const { rerender } = render(page());
    await user.click(screen.getByRole("button", { name: "Mark as unread" }));
    rerender(page({ key: "older", title: "Snow on Thursday" }));
    expect(readHere()).toEqual(["older"]);
    expect(screen.getByRole("button", { name: "Mark as unread" })).toBeTruthy();
  });

  // Neither person's is changed by the admin's look at a member's pages (#786).
  it("marks nothing under View as, and stays there", () => {
    render(<ViewAsAccount account="sam">{page()}</ViewAsAccount>);
    expect(readHere()).toEqual([]);
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByRole("link", { name: "Reading" }).getAttribute("href")).toBe("/admin/view-as/sam/reading");
    expect(screen.getByRole("link", { name: /Snow on Thursday/ }).getAttribute("href")).toBe("/admin/view-as/sam/reading/news/older");
  });

  it("leads to the original where its feed has only a summary, once", () => {
    render(page({ summary: "The park is open again." }, null));
    expect(screen.queryByRole("article")).toBeNull();
    expect(screen.getByText("The park is open again.")).toBeTruthy();
    expect(screen.getByRole("heading", { level: 2, name: "Its text isn't in its feed" })).toBeTruthy();
    expect(screen.getAllByRole("link", { name: "Open the original" })).toHaveLength(1);
  });

  it("offers no original where its feed gives no address", () => {
    render(page({ url: "" }, null));
    expect(screen.queryByRole("link", { name: "Open the original" })).toBeNull();
    screen.getByText(/doesn't say where the rest is/);
  });

  it("says when there's more of it than is kept, and where", () => {
    render(page({ cut: true }));
    expect(screen.getByRole("link", { name: "Read the rest on news.example" }).getAttribute("href")).toBe(story.url);
  });
});

describe("no story to show", () => {
  it("says it's gone from its feed, or that the feed can't be read and to try again", () => {
    const { rerender } = render(<NoStory missing="story" here="/reading/news/x" bar={null} />);
    expect(screen.getByRole("heading", { level: 1, name: "This story isn't in its feed any more" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Try again" })).toBeNull();
    rerender(<NoStory missing="feed" here="/reading/news/x" bar={null} />);
    expect(screen.getByRole("heading", { level: 1, name: "Couldn't read this story's feed" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Try again" }).getAttribute("href")).toBe("/reading/news/x");
  });
});
