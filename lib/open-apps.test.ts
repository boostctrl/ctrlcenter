// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { openApp } from "./open-apps";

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
