import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";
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
    expect((await screen.findByRole("status")).textContent).toBe(
      "No icon called “nosuchicon” could be found, so it shows a letter. Browse the icons to find its name."
    );
  });

  it("says when an image address doesn't load", async () => {
    decode = () => Promise.reject(new Error("404"));
    render(<IconField value="https://example.test/plex.png" onChange={() => {}} name="Plex" />);
    expect((await screen.findByRole("status")).textContent).toMatch(/^Couldn't load that image/);
  });

  it("says nothing of an icon that loads, or of an empty field", async () => {
    const { rerender } = render(<IconField value="plex" onChange={() => {}} name="Plex" />);
    await Promise.resolve();
    expect(screen.getByRole("status").textContent).toBe("");
    rerender(<IconField value="" onChange={() => {}} name="Plex" />);
    expect(screen.getByRole("status").textContent).toBe("");
  });
});
