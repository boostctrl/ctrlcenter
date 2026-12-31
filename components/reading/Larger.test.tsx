import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HeldBack } from "@/components/useHeldPage";
import type { ArticleNode } from "@/lib/article";
import ArticleBody from "./ArticleBody";
import Larger from "./Larger";

// A story's picture as large as the screen allows (#1523). jsdom loads no
// picture and lays nothing out, so each here is as large as `size` says.
const SRC = "/api/feed/picture?feed=news&story=one&p=strip";
let size = { natural: [1200, 400], drawn: [342, 114] };
const heard = vi.fn();

beforeEach(() => {
  size = { natural: [1200, 400], drawn: [342, 114] };
  const given = { naturalWidth: () => size.natural[0], naturalHeight: () => size.natural[1], clientWidth: () => size.drawn[0], clientHeight: () => size.drawn[1] };
  for (const [key, get] of Object.entries(given)) vi.spyOn(HTMLImageElement.prototype, key as "width", "get").mockImplementation(get);
  // What the focus is kept among: jsdom has none on the page.
  vi.spyOn(HTMLElement.prototype, "offsetParent", "get").mockReturnValue(document.body);
  window.history.replaceState({ page: "list" }, "", "/reading");
  window.history.pushState({ page: "story" }, "", "/reading/news/one");
  heard.mockReset();
});
afterEach(() => {
  window.removeEventListener("popstate", heard);
  vi.restoreAllMocks();
});

const img = (over: Partial<Exclude<ArticleNode, string>> = {}): ArticleNode => ({ tag: "img", src: SRC, alt: "Four panels", ...over });
const strip: ArticleNode[] = [{ tag: "figure", children: [img(), { tag: "figcaption", children: ["Drawn by ", { tag: "a", href: "https://ink.example/", children: ["Ink"] }] }] }];
const draw = (nodes: ArticleNode[] = strip) => {
  const drawn = render(
    <>
      <HeldBack />
      <ArticleBody nodes={nodes} />
    </>
  );
  // The router, which hears of Back after HeldBack has.
  window.addEventListener("popstate", heard);
  for (const i of drawn.container.querySelectorAll("img")) fireEvent.load(i);
  return drawn;
};
const opener = () => screen.queryByRole("button", { name: /^See the picture larger/ });
const dialog = () => screen.queryByRole("dialog");
const gone = () => waitFor(() => expect(dialog()).toBeNull());

describe("a picture in a story, pressed", () => {
  it("is over all the screen by the address it has, with its caption, and Close leaves the focus on it", async () => {
    const user = userEvent.setup();
    draw();
    await user.click(document.querySelector("article, figure img")!);
    const open = screen.getByRole("dialog", { name: "Drawn by Ink" });
    expect(open.getAttribute("aria-modal")).toBe("true");
    const large = within(open).getByRole("img", { name: "Four panels" });
    expect(large.getAttribute("src")).toContain(SRC);
    expect(within(open).getByRole("link", { name: "Ink" }).getAttribute("rel")).toBe("noreferrer");
    await waitFor(() => expect(document.activeElement).toBe(within(open).getByRole("button", { name: "Close" })));
    // Not by a press on what's to be looked at, or read.
    await user.click(large);
    await user.click(within(open).getByText(/Drawn by/));
    expect(dialog()).not.toBeNull();
    await user.click(within(open).getByRole("button", { name: "Close" }));
    await gone();
    expect(document.activeElement).toBe(opener());
  });

  it("opens by the keyboard, keeps it, and Escape or a press beside it closes it", async () => {
    const user = userEvent.setup();
    draw();
    await user.tab();
    expect(document.activeElement).toBe(opener());
    expect(opener()!.getAttribute("aria-label")).toBe("See the picture larger: Drawn by Ink");
    await user.keyboard("{Enter}");
    await waitFor(() => expect(document.activeElement!.textContent).toBe("Close"));
    await user.tab();
    expect(document.activeElement!.textContent).toBe("Ink");
    await user.tab();
    expect(document.activeElement!.textContent).toBe("Close");
    await user.keyboard("{Escape}");
    await gone();
    expect(document.activeElement).toBe(opener());
    await user.keyboard(" ");
    await user.click(dialog()!);
    await gone();
  });

  it("is what Back closes, and the page under it hears of nothing", async () => {
    const user = userEvent.setup();
    draw();
    await user.click(document.querySelector("figure img")!);
    expect(window.history.state).toMatchObject({ page: "story", overPage: true });
    act(() => window.history.back());
    await gone();
    expect(window.history.state).toMatchObject({ page: "story" });
    expect(window.history.state).not.toHaveProperty("overPage");
    expect(heard).not.toHaveBeenCalled();
    // The next one leaves the story, as ever.
    act(() => window.history.back());
    await waitFor(() => expect(heard).toHaveBeenCalledTimes(1));
    expect(window.location.pathname).toBe("/reading");
  });

  it("closes once, however often it's told to", async () => {
    const user = userEvent.setup();
    draw();
    await user.click(document.querySelector("figure img")!);
    const close = within(dialog()!).getByRole("button", { name: "Close" });
    fireEvent.click(close);
    fireEvent.click(close);
    fireEvent.keyDown(document, { key: "Escape" });
    await gone();
    await new Promise((done) => setTimeout(done, 30));
    expect(window.location.pathname).toBe("/reading/news/one");
  });
});

describe("a picture that doesn't open", () => {
  const opens = (natural: number[], drawn: number[], nodes: ArticleNode[] = [{ tag: "p", children: [img()] }]) => {
    size = { natural, drawn };
    const { unmount } = draw(nodes);
    const can = opener() !== null;
    fireEvent.click(document.querySelector("img")!);
    expect(dialog() !== null).toBe(can);
    unmount();
    return can;
  };
  it("is one shown at its full size, an icon, or one that isn't here", () => {
    expect(opens([1200, 400], [342, 114])).toBe(true);
    expect(opens([342, 114], [342, 114])).toBe(false);
    expect(opens([256, 256], [48, 48])).toBe(false);
    // A long thin one is no icon.
    expect(opens([3000, 300], [342, 34])).toBe(true);
    expect(opens([0, 0], [342, 228])).toBe(false);
  });
  it("is one that's a link in the story, which goes where it says", () => {
    const linked: ArticleNode[] = [{ tag: "p", children: [{ tag: "a", href: "https://shop.example/", children: [img()] }] }];
    expect(opens([1200, 400], [342, 114], linked)).toBe(false);
  });
  it("is one that couldn't be had", () => {
    const { container } = draw();
    fireEvent.error(container.querySelector("img")!);
    expect(opener()).toBeNull();
    expect(container.textContent).toContain("couldn’t be had");
  });
});

it("opens a story's lead picture, which its frame cuts, though it's no larger", async () => {
  size = { natural: [640, 640], drawn: [640, 320] };
  const { container } = render(
    <Larger as="div">
      {/* eslint-disable-next-line @next/next/no-img-element -- as the page has it */}
      <img src={SRC} alt="" />
    </Larger>
  );
  fireEvent.load(container.querySelector("img")!);
  await userEvent.click(container.querySelector("img")!);
  expect(screen.getByRole("dialog", { name: "The story’s picture" })).toBeTruthy();
});

it("lets a very tall picture scroll at a width it can be read at, and shows any other whole", async () => {
  const widthOf = async (natural: number[]) => {
    size = { natural, drawn: [342, 900] };
    const { unmount } = draw();
    await userEvent.click(document.querySelector("figure img")!);
    const { width } = dialog()!.querySelector("img")!.style;
    unmount();
    return width;
  };
  expect(await widthOf([800, 3200])).toBe("min(100cqw, 800px)");
  expect(await widthOf([1080, 2340])).toMatch(/cqh, 2160px\)$/);
});
