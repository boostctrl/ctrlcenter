import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import { act, fireEvent, render } from "@testing-library/react";

// The surface is dark, so a slug with a light variant asks for that first.
const look = vi.hoisted(() => ({ surfaceIsLight: false, iconsToned: false }));
vi.mock("./PrefsProvider", () => ({ useLookPrefs: () => look }));
vi.mock("@/lib/icons", async (original) => ({
  ...(await original<typeof import("@/lib/icons")>()),
  loadIconMetadata: () =>
    Promise.resolve({
      synology: { colors: { light: "synology-light" }, faint: "dark" },
      radarr: { faint: "dark" },
      rclone: { faint: "light" },
    }),
}));

import Icon from "./Icon";

// jsdom loads no images: decode() never settles, so a failure comes as the
// <img>'s error event.
HTMLImageElement.prototype.decode = () => new Promise(() => {});

const src = (c: HTMLElement) => c.querySelector("img")?.getAttribute("src") ?? null;

describe("an icon whose variant the CDN refuses (#1093)", () => {
  it("falls back to the base icon, and only then to its letter", async () => {
    const onMissing = vi.fn();
    const { container } = render(<Icon icon="synology" name="NAS" onMissing={onMissing} />);
    await act(async () => {});
    expect(src(container)).toMatch(/\/synology-light$/);

    fireEvent.error(container.querySelector("img")!);
    expect(src(container)).toMatch(/\/synology$/);
    expect(onMissing).not.toHaveBeenCalled();

    fireEvent.error(container.querySelector("img")!);
    expect(container.querySelector("img")).toBeNull();
    expect(container.textContent).toBe("N");
    expect(onMissing).toHaveBeenCalledTimes(1);
  });

  // The icon was there, beside "No icon called “sonarr” could be found".
  it("doesn't take one its variant replaced as it loaded for one that failed", async () => {
    const settled = HTMLImageElement.prototype.decode;
    let reject: () => void = () => {};
    HTMLImageElement.prototype.decode = () => new Promise((_, no) => (reject = () => no(new Error("The source image cannot be decoded."))));
    const onMissing = vi.fn();
    const { container } = render(<Icon icon="sonarr" name="Sonarr" onMissing={onMissing} />);
    await act(async () => {});
    const base = src(container)!;
    // As the browser has it before React's effects have run for the new one.
    container.querySelector("img")!.setAttribute("src", `${base}-dark`);
    await act(async () => reject());
    expect(onMissing).not.toHaveBeenCalled();
    HTMLImageElement.prototype.decode = settled;
  });

  it("shows the letter at once for an icon with no variant", async () => {
    const onMissing = vi.fn();
    const { container } = render(<Icon icon="nothing-here" name="app" onMissing={onMissing} />);
    await act(async () => {});
    fireEvent.error(container.querySelector("img")!);
    expect(container.textContent).toBe("A");
    expect(onMissing).toHaveBeenCalledTimes(1);
  });
});

describe("an icon that hardly shows on the page's cards (#1328)", () => {
  const faint = async (icon: string) => {
    const { container } = render(<Icon icon={icon} name="app" />);
    await act(async () => {});
    return container.querySelector("img")!;
  };

  it("is marked, for the stylesheet to draw an edge around it", async () => {
    expect((await faint("radarr")).dataset.faint).toBeDefined();
    // Lost on a light page, and this one is dark.
    expect((await faint("rclone")).dataset.faint).toBeUndefined();
    expect((await faint("plex")).dataset.faint).toBeUndefined();
    expect((await faint("/api/icons/radarr.png")).dataset.faint).toBeUndefined();
  });

  it("is marked by the file it's drawn from: the pale one isn't, and the base in its place is", async () => {
    const img = await faint("synology");
    expect(img.getAttribute("src")).toMatch(/\/synology-light$/);
    expect(img.dataset.faint).toBeUndefined();
    fireEvent.error(img);
    expect(img.getAttribute("src")).toMatch(/\/synology$/);
    expect(img.dataset.faint).toBeDefined();
  });
});

// #1381: a letter on a square of its own came out in two tones half as far
// apart as they are.
describe("an icon drawn in two tones", () => {
  const drawn = vi.fn();
  beforeEach(() => {
    HTMLImageElement.prototype.decode = () => Promise.resolve();
    // Black and Hacker News's orange, half and half.
    const data = Uint8ClampedArray.from({ length: 32 * 32 * 4 }, (_, i) => (i % 4 === 3 ? 255 : i < 2048 ? 0 : [255, 102, 0][i % 4]));
    HTMLCanvasElement.prototype.getContext = (() => ({ drawImage: drawn, getImageData: () => ({ data }) })) as never;
    drawn.mockReset();
  });
  afterEach(() => {
    look.iconsToned = false;
    HTMLImageElement.prototype.decode = () => new Promise(() => {});
  });
  const range = async (icon: string, filter?: string) => {
    const { container } = render(<Icon icon={icon} name="app" filter={filter} />);
    await act(async () => {});
    const { style } = container.querySelector("img")!;
    return [style.getPropertyValue("--icon-range"), style.filter];
  };

  it("is stretched to have the whole of both, and read once", async () => {
    look.iconsToned = true;
    const [by] = await range("ycombinator");
    expect(by).toMatch(/^grayscale\(1\) brightness\([\d.]+\) contrast\([\d.]+\)$/);
    expect(await range("ycombinator")).toEqual([by, ""]);
    expect(drawn).toHaveBeenCalledTimes(1);
    // In a preview's own tones too.
    expect((await range("ycombinator", "url(#icon-theme-a)"))[1].replaceAll('"', "")).toBe(`${by} url(#icon-theme-a)`);
  });

  it("isn't read where icons are as they come, or can't be, from another site", async () => {
    expect(await range("sonarr")).toEqual(["", ""]);
    expect(await range("sonarr", "none")).toEqual(["", "none"]);
    expect(drawn).not.toHaveBeenCalled();
    look.iconsToned = true;
    drawn.mockImplementation(() => {
      throw new DOMException("tainted", "SecurityError");
    });
    expect(await range("https://example.com/a.png")).toEqual(["", ""]);
  });
});
