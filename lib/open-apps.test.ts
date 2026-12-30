// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { openApp, storyPlace } from "./open-apps";

// #1407: what the search's Enter opens, which has no link of its own to press.
describe("openApp", () => {
  it("opens a new tab, or goes there from this one, and says nothing of where from", () => {
    const opened = vi.spyOn(window, "open").mockReturnValue(null);
    const pressed: [string, string, string][] = [];
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      pressed.push([this.href, this.target, this.rel]);
    });
    openApp("https://plex.example.com/", "new-tab");
    expect(opened).toHaveBeenCalledWith("https://plex.example.com/", "_blank", "noopener,noreferrer");
    expect(pressed).toEqual([]);
    openApp("https://plex.example.com/", "same-tab");
    expect(opened).toHaveBeenCalledTimes(1);
    expect(pressed).toEqual([["https://plex.example.com/", "", "noreferrer"]]);
    opened.mockRestore();
    click.mockRestore();
  });
});

// #1431: every list of stories asks this one.
describe("storyPlace", () => {
  const url = "https://news.example/1";
  const page = "/reading/news/abc";
  const site = { site: url, target: "_blank", rel: "noreferrer" };
  it("is the story's page here when there is one, or its site for who chose that", () => {
    expect(storyPlace({ url, page }, "here")).toEqual({ page });
    expect(storyPlace({ url, page }, "site")).toEqual(site);
  });

  it("is the only one it has, whatever was chosen, and nothing when it has none", () => {
    for (const open of ["here", "site"] as const) {
      expect(storyPlace({ url }, open)).toEqual(site);
      expect(storyPlace({ url: "", page }, open)).toEqual({ page });
      expect(storyPlace({ url: "" }, open)).toBeNull();
    }
  });

  it("never takes a wall screen's own page away", () => {
    expect(storyPlace({ url, page }, "here", true)).toEqual(site);
    expect(storyPlace({ url: "", page }, "here", true)).toBeNull();
  });
});
