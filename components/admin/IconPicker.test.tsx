import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import IconPicker, { uploadedIconLabel, uploadedIconLabels } from "./IconPicker";

vi.mock("@/components/PrefsProvider", () => ({ useLookPrefs: () => ({ surfaceIsLight: false }) }));
vi.mock("@/lib/icons", async (real) => ({ ...(await real<typeof import("@/lib/icons")>()), fetchIconSlugs: async () => ["plex"] }));

// jsdom has no decode(): each image loads.
beforeEach(() => {
  Object.defineProperty(HTMLImageElement.prototype, "decode", { value: () => Promise.resolve(), configurable: true });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) =>
      url === "/api/icons"
        ? Response.json([
            { name: "wide-a5565051.png", url: "/api/icons/wide-a5565051.png" },
            { name: "logo-0f1e2d3c.svg", url: "/api/icons/logo-0f1e2d3c.svg" },
          ])
        : Response.json({})
    )
  );
});
afterEach(() => {
  cleanup();
  delete (HTMLImageElement.prototype as { decode?: unknown }).decode;
  vi.unstubAllGlobals();
});

// #913: "Your icons" named each by the server's file name, cut to
// "wide-a556505…", so two couldn't be told apart.
describe("an uploaded icon's name", () => {
  it("is the name it was uploaded with", () => {
    expect(uploadedIconLabel("wide-a5565051.png")).toBe("wide.png");
    expect(uploadedIconLabel("my-logo-0f1e2d3c.svg")).toBe("my-logo.svg");
  });
  it("keeps a name the server didn't make", () => {
    expect(uploadedIconLabel("flame-icon.png")).toBe("flame-icon.png");
  });

  // The same file uploaded twice made two tiles, and two Delete buttons,
  // named alike.
  it("numbers a name uploaded more than once", () => {
    expect(uploadedIconLabels(["logo-0f1e2d3c.svg", "wide-11111111.png", "wide-22222222.png"])).toEqual({
      "logo-0f1e2d3c.svg": "logo.svg",
      "wide-11111111.png": "wide.png",
      "wide-22222222.png": "wide.png (2)",
    });
  });

  it("names each tile, and its Delete, so", async () => {
    render(<IconPicker onPick={() => {}} onClose={() => {}} />);
    const tile = await screen.findByTitle("wide-a5565051.png");
    expect(tile.textContent).toBe("wide.png");
    // Shown without a hover, and a 44px target on a phone (#1074).
    const del = screen.getByRole("button", { name: "Delete logo.svg" });
    expect(del.className).not.toMatch(/opacity-0/);
    expect(del.className).toContain("h-11");
    // Each tile's image is drawn on a square, whatever its shape (#913).
    expect(tile.querySelector("img")?.getAttribute("class")).toContain("size-7");
  });

  // #962: the set has no CtrlCenter, so its own card kept a letter.
  it("offers CtrlCenter's own logo, found by its name", async () => {
    const picked: string[] = [];
    render(<IconPicker onPick={(v) => picked.push(v)} onClose={() => {}} />);
    await screen.findByTitle("plex");
    const search = screen.getByRole("textbox");
    const user = (await import("@testing-library/user-event")).default.setup();
    await user.type(search, "ctrl");
    await user.click(screen.getByTitle("CtrlCenter"));
    expect(picked).toEqual(["/icon.svg"]);
  });
});
