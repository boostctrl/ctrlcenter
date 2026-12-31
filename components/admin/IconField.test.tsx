import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ConfirmProvider } from "./Confirm";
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

  // The form can have more in it by the time the upload is there (#1529).
  it("gives an uploaded one to the form as it is by then", async () => {
    let uploaded: () => void = () => {};
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        if (init?.method === "POST") await new Promise<void>((r) => (uploaded = r));
        return Response.json(init?.method === "POST" ? { url: "/api/icons/own.svg" } : []);
      })
    );
    const [before, now] = [vi.fn(), vi.fn()];
    const { rerender, container } = render(<ConfirmProvider><IconField value="" onChange={before} name="Plex" /></ConfirmProvider>);
    fireEvent.click(screen.getByRole("button", { name: "Browse icons" }));
    const file = container.ownerDocument.querySelector<HTMLInputElement>("input[type=file]")!;
    fireEvent.change(file, { target: { files: [new File(["<svg/>"], "own.svg", { type: "image/svg+xml" })] } });
    await waitFor(() => expect(fetch).toHaveBeenCalledWith("/api/icons", expect.objectContaining({ method: "POST" })));
    rerender(<ConfirmProvider><IconField value="" onChange={now} name="Plex" /></ConfirmProvider>);
    uploaded();
    await waitFor(() => expect(now).toHaveBeenCalledWith("/api/icons/own.svg"));
    expect(before).not.toHaveBeenCalled();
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
