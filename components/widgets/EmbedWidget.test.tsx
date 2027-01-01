import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { EmbedAnswer } from "@/lib/embed";
import EmbedWidget from "./EmbedWidget";

// An embed card (#1439): the page in its frame, or why there's none.
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
const fine: EmbedAnswer = { silent: false, refuses: null, sentTo: null, blank: null };
const card = (over: Partial<Parameters<typeof EmbedWidget>[0]> = {}) => (
  <EmbedWidget src="/api/embed/e?v=1" url="http://graphs.lan:3000/solar" title="Solar panels" said={fine} admin={false} drawnAt={0} {...over} />
);
const frame = () => screen.queryByTitle("Solar panels") as HTMLIFrameElement | null;
const says = (more: object) => ({ embed: { shown: false, up: false, over: null, to: null, ...more } });
const heard = (from: Window | null, data: unknown = says({ over: "moved" }), origin = window.location.origin) =>
  act(() => void window.dispatchEvent(new MessageEvent("message", { data, origin, source: from })));
const loading = () => document.querySelector("[data-loading]");
afterEach(() => vi.useRealTimers());

describe("EmbedWidget", () => {
  it("frames this site's page for it, and links to the page itself", () => {
    render(card());
    expect(frame()!.getAttribute("src")).toBe("/api/embed/e?v=1");
    expect(screen.getByRole("link", { name: "Open Solar panels" }).getAttribute("href")).toBe("http://graphs.lan:3000/solar");
  });

  it("says a page won't be framed, with the way to open it", () => {
    render(card({ said: { ...fine, refuses: "always" } }));
    expect(frame()).toBeNull();
    expect(screen.getByText("The page doesn't let itself be shown inside another page.")).toBeTruthy();
    expect(screen.getAllByRole("link", { name: "Open Solar panels" })[1].getAttribute("href")).toBe("http://graphs.lan:3000/solar");
  });

  it("says so when the browser held it back, and tells the admin what to do", () => {
    const said = { ...fine, sentTo: "https://auth.lan" };
    const { rerender } = render(card({ said }));
    // It's framed until then: someone signed in there may not be sent on.
    const own = frame()!.contentWindow;
    // Not from the page inside, whatever it says.
    heard(window);
    heard(own, says({ over: "moved" }), "http://graphs.lan:3000");
    heard(own, "other");
    heard(own, { embed: "moved" });
    expect(frame()).toBeTruthy();
    heard(own);
    expect(frame()).toBeNull();
    expect(screen.getByText("The page sends you on to https://auth.lan, and a card shows only the address it was given.")).toBeTruthy();
    rerender(card({ said, admin: true }));
    expect(screen.getByText(/^graphs\.lan:3000 sends you on to .*give the card that address\.$/)).toBeTruthy();
    // Another address is another try.
    rerender(card({ src: "/api/embed/e?v=2" }));
    expect(frame()).toBeTruthy();
  });

  // The try-out's: a page that lets itself be framed, but not the sign-in it
  // sends the server to, was called one that refuses.
  it("frames one that only refuses signed out, and says what to do if it's blank", () => {
    render(card({ said: { ...fine, refuses: "signedOut" } }));
    expect(frame()).toBeTruthy();
    expect(screen.getByText(/^Blank\?/).textContent).toBe("Blank? Sign in to Solar panels, then reload.");
    expect(screen.getByRole("link", { name: "Sign in to Solar panels" }).getAttribute("href")).toBe("http://graphs.lan:3000/solar");
  });

  it("says where a link in it led, and goes back", () => {
    // Not where the server was sent on to, signed out.
    render(card({ said: { ...fine, sentTo: "https://auth.lan" } }));
    const own = frame()!;
    heard(own.contentWindow, says({ shown: true }));
    heard(own.contentWindow, says({ shown: true, over: "link", to: "https://elsewhere.lan" }));
    expect(screen.getByText("The page went on to https://elsewhere.lan, and a card shows only the one it was given.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Back to Solar panels" }));
    expect(frame()).toBeTruthy();
    expect(frame()).not.toBe(own);
    // A browser that names the page itself says nothing of where it led.
    heard(frame()!.contentWindow, says({ shown: true, over: "link", to: "http://graphs.lan:3000" }));
    expect(screen.getByText(/went on to another address/)).toBeTruthy();
  });

  // A page that's down is a gray icon in a browser's frame.
  it("has the browser look where the server got no answer, out of sight till it has", () => {
    const silent = { ...fine, silent: true };
    const { rerender } = render(card({ said: silent }));
    const own = frame()!;
    const posted = vi.spyOn(own.contentWindow!, "postMessage").mockImplementation(() => {});
    expect(posted).not.toHaveBeenCalled();
    heard(own.contentWindow, says({}));
    heard(own.contentWindow, says({ shown: true }));
    rerender(card({ said: { ...silent } }));
    expect(posted).toHaveBeenCalledWith("embed:look", window.location.origin);
    expect(own.className).toContain("invisible");
    expect(loading()).toBeTruthy();
    heard(own.contentWindow, says({ shown: true, up: true }));
    expect(frame()).toBe(own);
    expect(own.className).not.toContain("invisible");
    expect(loading()).toBeNull();
  });

  // What a browser does to a frame whose card is put somewhere else on the
  // board: it loads again, and knows nothing of what it said.
  it("asks a frame that's started over again", () => {
    render(card({ said: { ...fine, silent: true } }));
    const own = frame()!;
    const posted = vi.spyOn(own.contentWindow!, "postMessage").mockImplementation(() => {});
    heard(own.contentWindow, says({}));
    heard(own.contentWindow, says({}));
    expect(posted).toHaveBeenCalledTimes(2);
    heard(own.contentWindow, says({ up: true }));
    heard(own.contentWindow, says({}));
    expect(own.className).not.toContain("invisible");
  });

  it("says a page is down till it answers, and looks again when it's pressed and by itself, out of sight", () => {
    vi.useFakeTimers();
    const silent = { ...fine, silent: true };
    const { rerender } = render(card({ said: silent }));
    const words = () => screen.queryByText("The page doesn't answer.");
    const down = () => heard(frame()!.contentWindow, says({ shown: true, over: "down" }));
    down();
    expect(words()).toBeTruthy();
    expect(frame()).toBeNull();
    const press = screen.getByRole("button", { name: "Try again" });
    press.focus();
    fireEvent.click(press);
    // The words stay, and so does the focus.
    expect(words()).toBeTruthy();
    expect(frame()!.parentElement!.className).toContain("invisible");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Trying…" }));
    down();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Try again" }));
    // The dashboard itself was started again, and hasn't heard anything yet.
    rerender(card({ said: null }));
    expect(words()).toBeTruthy();
    rerender(card({ said: silent }));
    act(() => void vi.advanceTimersByTime(120_000));
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
    const own = frame()!;
    heard(own.contentWindow, says({ shown: true, up: true }));
    expect(words()).toBeNull();
    // The one that looked is the one that's shown.
    expect(frame()).toBe(own);
    expect(own.parentElement!.className).not.toContain("invisible");
    // Not left on a button that's gone.
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Skip past Solar panels" }));
    act(() => void vi.advanceTimersByTime(600_000));
    expect(frame()).toBe(own);
  });

  it("is framed again by the server's word alone", () => {
    const { rerender } = render(card({ said: { ...fine, silent: true } }));
    heard(frame()!.contentWindow, says({ over: "down" }));
    expect(frame()).toBeNull();
    rerender(card());
    expect(frame()).toBeTruthy();
  });

  // A page that lets no other site ask it anything, or a camera, is as good as
  // down to a browser that looks.
  it("shows one that's said to be down, for who knows better", () => {
    const silent = { ...fine, silent: true };
    const { rerender } = render(card({ said: silent }));
    heard(frame()!.contentWindow, says({ over: "down" }));
    fireEvent.click(screen.getByRole("button", { name: "Show it anyway" }));
    const posted = vi.spyOn(frame()!.contentWindow!, "postMessage").mockImplementation(() => {});
    heard(frame()!.contentWindow, says({}));
    rerender(card({ said: { ...silent } }));
    expect(frame()!.className).not.toContain("invisible");
    expect(posted).not.toHaveBeenCalled();
  });

  // Somebody can be in the middle of something in it.
  it("leaves a page that was there alone, whatever the server hears from it after", () => {
    const { rerender } = render(card());
    const own = frame()!;
    const posted = vi.spyOn(own.contentWindow!, "postMessage").mockImplementation(() => {});
    heard(own.contentWindow, says({ shown: true }));
    expect(loading()).toBeNull();
    for (const bad of [{ silent: true }, { blank: { error: 502 } }, { refuses: "always" as const }]) {
      rerender(card({ said: { ...fine, ...bad } }));
      expect(frame()).toBe(own);
      expect(own.className).not.toContain("invisible");
    }
    expect(posted).not.toHaveBeenCalled();
    // Nor one only this browser can reach.
    rerender(card({ src: "/api/embed/e?v=3", said: { ...fine, silent: true } }));
    heard(frame()!.contentWindow, says({ shown: true, up: true }));
    rerender(card({ src: "/api/embed/e?v=3", said: { ...fine, blank: { error: 502 } } }));
    expect(frame()).toBeTruthy();
    // At another address it's another page.
    rerender(card({ src: "/api/embed/e?v=2", said: { ...fine, blank: { error: 502 } } }));
    expect(frame()).toBeNull();
  });

  it("isn't left loading by a camera, whose page never ends", () => {
    vi.useFakeTimers();
    const { rerender } = render(card({ said: null }));
    act(() => void vi.advanceTimersByTime(60_000));
    expect(loading()).toBeTruthy();
    rerender(card());
    act(() => void vi.advanceTimersByTime(9_000));
    expect(loading()).toBeTruthy();
    rerender(card({ said: { ...fine } }));
    act(() => void vi.advanceTimersByTime(1_000));
    expect(loading()).toBeNull();
  });

  it("isn't left loading by a frame with no word in it", () => {
    render(card());
    expect(loading()).toBeTruthy();
    fireEvent.load(frame()!);
    expect(loading()).toBeNull();
  });

  it("has the board's light or dark around the page, and turns with it", async () => {
    document.documentElement.style.colorScheme = "dark";
    render(card());
    const doc = frame()!.contentDocument!;
    doc.append(doc.createElement("html"));
    const inside = doc.documentElement;
    heard(frame()!.contentWindow, says({}));
    expect(inside.style.colorScheme).toBe("dark");
    document.documentElement.style.colorScheme = "light";
    await waitFor(() => expect(inside.style.colorScheme).toBe("light"));
    document.documentElement.style.colorScheme = "";
  });

  it("says when there's nothing to frame: a file, or an error with no page", () => {
    const { rerender } = render(card({ said: { ...fine, blank: { file: true } } }));
    expect(screen.getByText("The page sends a file to save here, not a page to show.")).toBeTruthy();
    rerender(card({ said: { ...fine, blank: { error: 500 } } }));
    expect(screen.getByText("The page answered with an error (500) and nothing to show.")).toBeTruthy();
    expect(frame()).toBeNull();
  });

  it("can be passed with one press, whatever's in it", () => {
    render(card());
    fireEvent.click(screen.getByRole("button", { name: "Skip past Solar panels" }));
    expect(document.activeElement?.getAttribute("tabindex")).toBe("-1");
    expect(frame()!.compareDocumentPosition(document.activeElement!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  // The frame is in the page before its scripts are.
  it("finds out that it was held back before anyone was listening", () => {
    const place = document.createElement("div");
    document.body.append(place);
    place.innerHTML = renderToString(card());
    const doc = place.querySelector("iframe")!.contentDocument!;
    doc.open();
    doc.write(`<!DOCTYPE html><html data-embed='${JSON.stringify(says({ shown: true, over: "moved" }).embed)}'></html>`);
    doc.close();
    render(card(), { container: place, hydrate: true });
    expect(frame()).toBeNull();
    expect(screen.getByText(/sends you on to another address/)).toBeTruthy();
  });
});
