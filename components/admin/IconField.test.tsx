import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import IconField from "./IconField";

vi.mock("@/components/PrefsProvider", () => ({ useLookPrefs: () => ({ surfaceIsLight: false }) }));

// #732: a typed icon name that doesn't exist showed its letter with no word
// why, and saved that way.
// jsdom has no decode(): each test says how the image settles.
let decode: () => Promise<void>;
beforeEach(() => {
  decode = () => Promise.resolve();
  Object.defineProperty(HTMLImageElement.prototype, "decode", { value: () => decode(), configurable: true });
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
});
afterEach(() => {
  delete (HTMLImageElement.prototype as { decode?: unknown }).decode;
  vi.unstubAllGlobals();
});

describe("IconField", () => {
  it("says when a typed name has no icon", async () => {
    decode = () => Promise.reject(new Error("404"));
    render(<IconField value="nosuchicon" onChange={() => {}} name="Plex" />);
    // The line is there from the start, and its words come once the icon fails.
    await screen.findByText("No icon called “nosuchicon” could be found, so it shows a letter. Browse the icons to find its name.", { selector: "[role=status]" });
  });

  it("says when an image address doesn't load", async () => {
    decode = () => Promise.reject(new Error("404"));
    render(<IconField value="https://example.test/plex.png" onChange={() => {}} name="Plex" />);
    await screen.findByText(/^Couldn't load that image/, { selector: "[role=status]" });
  });

  it("says nothing of an icon that loads, or of an empty field", async () => {
    const { rerender } = render(<IconField value="plex" onChange={() => {}} name="Plex" />);
    await Promise.resolve();
    expect(screen.getByRole("status").textContent).toBe("");
    rerender(<IconField value="" onChange={() => {}} name="Plex" />);
    expect(screen.getByRole("status").textContent).toBe("");
  });

  // #1400: renamed from "Cloud" to "Nextcloud", an app kept its letter.
  it("offers the icon a new name has, and not over one that's chosen", async () => {
    const asked = vi.fn(async (url: string) => Response.json(url === "/api/setup/icons" ? { icons: ["nextcloud"] } : {}));
    vi.stubGlobal("fetch", asked);
    const picked: string[] = [];
    const field = (value: string, name: string) => <IconField value={value} onChange={(v) => picked.push(v)} name={name} />;
    const { rerender } = render(field("", "Cloud"));
    rerender(field("", "Nextcloud"));
    const use = await screen.findByRole("button", { name: "Use Nextcloud's icon" });
    fireEvent.click(use);
    expect(picked).toEqual(["nextcloud"]);
    rerender(field("plex", "Nextcloud"));
    expect(screen.queryByRole("button", { name: "Use Nextcloud's icon" })).toBeNull();
  });

  // The tab's own icon isn't a letter without one, so none is offered there.
  it("offers a letter only to a thing that can have the icon of its name", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => Response.json(url === "/api/setup/icons" ? { icons: ["jellyfin"] } : {})));
    const { rerender } = render(<IconField value="" onChange={() => {}} name="Site" />);
    rerender(<IconField value="" onChange={() => {}} name="Jellyfin" />);
    await screen.findByRole("button", { name: "Use Jellyfin's icon" });
    rerender(<IconField value="jellyfin" onChange={() => {}} name="Jellyfin" />);
    expect(screen.queryByRole("button", { name: "Use a letter instead" })).toBeNull();
    rerender(<IconField value="jellyfin" onChange={() => {}} name="Jellyfin" own={{ follows: false, onFound: () => {} }} />);
    screen.getByRole("button", { name: "Use a letter instead" });
  });
});
