import { act, render, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import EmbedWidget from "./EmbedWidget";

// An embed card (#1439): the page in its frame, or why there's none.
const card = (over: Partial<Parameters<typeof EmbedWidget>[0]> = {}) => (
  <EmbedWidget src="/api/embed/e?v=1" url="http://graphs.lan:3000/solar" title="Solar panels" refuses={false} sentTo={null} admin={false} {...over} />
);
const frame = () => screen.queryByTitle("Solar panels") as HTMLIFrameElement | null;
const heard = (from: Window | null, data = "embed:blocked", origin = window.location.origin) =>
  act(() => void window.dispatchEvent(new MessageEvent("message", { data, origin, source: from })));

describe("EmbedWidget", () => {
  it("frames this site's page for it, and links to the page itself", () => {
    render(card());
    expect(frame()!.getAttribute("src")).toBe("/api/embed/e?v=1");
    expect(screen.getByRole("link", { name: "Open Solar panels" }).getAttribute("href")).toBe("http://graphs.lan:3000/solar");
  });

  it("says a page won't be framed, with the way to open it", () => {
    render(card({ refuses: true }));
    expect(frame()).toBeNull();
    expect(screen.getByText("graphs.lan:3000 doesn't let itself be shown inside another page.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Open graphs.lan:3000" }).getAttribute("href")).toBe("http://graphs.lan:3000/solar");
  });

  it("says so when the browser held it back, and tells the admin what to do", () => {
    const { rerender } = render(card({ sentTo: "https://auth.lan" }));
    // It's framed until then: someone signed in there may not be sent on.
    const own = frame()!.contentWindow;
    // Not from the page inside, whatever it says.
    heard(window);
    heard(own, "embed:blocked", "http://graphs.lan:3000");
    heard(own, "other");
    expect(frame()).toBeTruthy();
    heard(own);
    expect(frame()).toBeNull();
    expect(screen.getByText("graphs.lan:3000 sends you on to https://auth.lan, and a card shows only the address it was given.")).toBeTruthy();
    rerender(card({ sentTo: "https://auth.lan", admin: true }));
    expect(screen.getByText(/give the card that address\.$/)).toBeTruthy();
    // Another address is another try.
    rerender(card({ src: "/api/embed/e?v=2" }));
    expect(frame()).toBeTruthy();
  });

  // The frame is in the page before its scripts are.
  it("finds out that it was held back before anyone was listening", () => {
    const place = document.createElement("div");
    document.body.append(place);
    place.innerHTML = renderToString(card());
    const doc = place.querySelector("iframe")!.contentDocument!;
    doc.open();
    doc.write('<!DOCTYPE html><html data-blocked=""></html>');
    doc.close();
    render(card(), { container: place, hydrate: true });
    expect(frame()).toBeNull();
    expect(screen.getByText(/sends you on to another address/)).toBeTruthy();
  });
});
