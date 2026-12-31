import { useState } from "react";
import { describe, expect, it } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { newInstance, type InstanceOf } from "@/lib/schema";
import { applyInstancePatch, type InstancePatch } from "./instancePatch";
import type { FeedHealth } from "@/lib/feed";
import { FeedCardEditor } from "./FeedCardEditor";

type Feed = InstanceOf<"feed">;

function setup(health: Record<string, FeedHealth> | null = null, given: Partial<Feed> = {}) {
  function Harness() {
    const [feed, setFeed] = useState<Feed>({ ...newInstance("feed", "feed-1"), ...given });
    const onChange = (patch: InstancePatch<Feed>) =>
      setFeed((current) => applyInstancePatch(current, patch));
    return <FeedCardEditor feed={feed} label="Feed 1" health={health} onChange={onChange} />;
  }

  render(<Harness />);
  return userEvent.setup();
}

describe("feed entry count", () => {
  it("stops at 15 while the admin types (#921)", async () => {
    const user = setup();
    const count = screen.getByLabelText("Entries to show") as HTMLInputElement;

    await user.clear(count);
    await user.type(count, "20");

    expect(count.value).toBe("15");
    expect(screen.queryByRole("alert")).toBeNull();
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe("At most 15."));
    // A digit more is stopped again, and said again (#929).
    await user.type(count, "9");
    expect(screen.getByRole("status").textContent).toBe("");
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe("At most 15."));
    await user.tab();
    expect(count.value).toBe("15");
  });

  it("lets a number under 1 wait for the next digit, so 10 can become 8", async () => {
    const user = setup();
    const count = screen.getByLabelText("Entries to show") as HTMLInputElement;

    await user.clear(count);
    await user.type(count, "0");

    expect(count.value).toBe("0");
    expect(screen.getByRole("alert").textContent).toBe("Enter a whole number from 1 to 15.");
    await user.type(count, "8");
    await user.tab();
    expect(count.value).toBe("8");
  });
});

describe("the card on the Reading page (#1147)", () => {
  it("is shown there with its pictures until the admin keeps them, or it, off", async () => {
    const user = setup();
    const select = screen.getByLabelText(/^On the Reading page/) as HTMLSelectElement;
    expect(select.value).toBe("shown");
    await user.selectOptions(select, "Its stories, without pictures");
    expect(select.value).toBe("noPictures");
    await user.selectOptions(select, "Not shown");
    expect(select.value).toBe("hidden");
  });

  // #1437: the server asks a site for nothing until an admin says so.
  it("fetches no articles until the admin turns that on, and can't when it isn't there", async () => {
    const user = setup();
    const toggle = () => screen.queryByRole("switch", { name: /^Fetch full articles/ }) as HTMLInputElement | null;
    expect(toggle()!.checked).toBe(false);
    await user.click(toggle()!);
    expect(toggle()!.checked).toBe(true);
    await user.selectOptions(screen.getByLabelText(/^On the Reading page/), "Not shown");
    expect(toggle()).toBeNull();
  });

  it("names the sites whose articles can't be had, by the feed whose stories they have", async () => {
    const url = "https://feeds.example/town.xml";
    const last = { ok: true, count: 9, at: Date.now() };
    const line = () => screen.queryByText(/give CtrlCenter/)?.textContent;
    const user = setup({ [url]: { ...last, away: ["news.example"] } }, { urls: [url] });
    // It says nothing to who hasn't asked for articles.
    expect(line()).toBeUndefined();
    await user.click(screen.getByRole("switch", { name: /^Fetch full articles/ }));
    expect(line()).toBe("news.example doesn't give CtrlCenter its articles, so its stories open there.");
    for (const [away, said] of [
      [["a.example", "b.example"], "a.example and b.example don't give CtrlCenter their articles, so their stories open there."],
      [["a.example", "b.example", "c.example"], "a.example and 2 other sites don't give CtrlCenter their articles, so their stories open there."],
    ] as const) {
      cleanup();
      setup({ [url]: { ...last, away: [...away] } }, { urls: [url], fullArticles: true });
      expect(line()).toBe(said);
    }
  });
});
