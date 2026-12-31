import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import FeedTest from "./FeedTest";

afterEach(() => vi.unstubAllGlobals());

const tried = async (result: object) => {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json(result)));
  const { unmount } = render(<FeedTest url="https://news.test/feed.xml" />);
  fireEvent.click(screen.getByRole("button", { name: "Test feed" }));
  const said = (await screen.findByText(/^✓/)).textContent;
  unmount();
  return said;
};

// #1501: which of the two a feed is was only found out once it was on a board.
describe("Test feed", () => {
  it("says where its stories open", async () => {
    expect(await tried({ ok: true, title: "News", count: 30, stories: { here: 25, of: 25 } })).toBe("✓ “News” — 30 entries. Its stories open here, in Reading.");
    expect(await tried({ ok: true, title: "News", count: 30, stories: { here: 0, of: 25 } })).toBe(
      "✓ “News” — 30 entries. It carries summaries, or titles alone, so its stories open on their own site."
    );
    expect(await tried({ ok: true, title: "News", count: 30, stories: { here: 12, of: 25 } })).toBe("✓ “News” — 30 entries. 12 of 25 stories open here, in Reading, and the rest on their own site.");
    expect(await tried({ ok: true, title: "", count: 1, stories: { here: 1, of: 1 } })).toBe("✓ Readable — 1 entry. Its story opens here, in Reading.");
    expect(await tried({ ok: true, title: "Quiet", count: 0, stories: { here: 0, of: 0 } })).toBe("✓ “Quiet” — 0 entries.");
  });
});
