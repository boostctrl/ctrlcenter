import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ServiceId } from "@/lib/services/ids";
import ServicePicker from "./ServicePicker";

// The box over the list of services (#1505), by the keyboard and as a screen
// reader has it.
function setup(start: ServiceId | null = null) {
  const onChoose = vi.fn();
  const onApiCard = vi.fn();
  function Harness() {
    const [value, setValue] = useState(start);
    return (
      <>
        <ServicePicker
          value={value}
          connected={(t) => (t === "sonarr" ? 2 : 0)}
          onChoose={(t) => {
            onChoose(t);
            setValue(t);
          }}
          onApiCard={onApiCard}
        />
        <input aria-label="After" />
        <button onClick={() => setValue("jellyfin")}>As a link does</button>
      </>
    );
  }
  render(<Harness />);
  return { user: userEvent.setup(), onChoose, onApiCard };
}
const box = () => screen.getByRole<HTMLInputElement>("combobox", { name: "Service" });
const options = () => screen.queryAllByRole("option").map((o) => o.querySelector("span")!.textContent);
const active = () => {
  const id = box().getAttribute("aria-activedescendant");
  return id && document.getElementById(id)!.querySelector("span")!.textContent;
};

describe("ServicePicker", () => {
  it("has the whole list open under the box while none is chosen, and none marked", () => {
    setup();
    expect(box().getAttribute("aria-expanded")).toBe("true");
    expect(box().getAttribute("aria-controls")).toBe(screen.getByRole("listbox", { name: "Services" }).id);
    expect(screen.getAllByRole("group").map((g) => document.getElementById(g.getAttribute("aria-labelledby")!)!.textContent)).toEqual([
      "Network",
      "Storage & Containers",
      "Smart home",
      "Media",
      "Downloads",
      "Household",
    ]);
    expect(active()).toBeNull();
    expect(document.querySelector('[aria-selected="true"]')).toBeNull();
    within(screen.getByRole("group", { name: "Downloads" })).getByRole("option", { name: "Sonarr TV series · 2 connected" });
  });

  it("narrows as it's typed in, says how many are left, and Enter takes the likeliest", async () => {
    const { user, onChoose } = setup();
    await user.type(box(), "ups");
    expect(options()).toEqual(["PeaNUT"]);
    expect(screen.getAllByRole("group")).toHaveLength(1);
    expect(screen.getByRole("status").textContent).toBe("1 found.");
    expect(active()).toBe("PeaNUT");
    expect(onChoose).not.toHaveBeenCalled();
    await user.keyboard("{Enter}");
    expect(onChoose).toHaveBeenCalledExactlyOnceWith("peanut");
    expect(box().value).toBe("PeaNUT");
    expect(box().getAttribute("aria-expanded")).toBe("false");
    expect(options()).toEqual([]);
    expect(screen.getByRole("status").textContent).toBe("PeaNUT chosen.");
    expect(document.activeElement).toBe(box());
  });

  it("moves with the arrows, round from either end, and chooses nothing on the way", async () => {
    const { user, onChoose } = setup();
    await user.type(box(), "media server");
    const listed = options();
    expect(listed.length).toBeGreaterThan(2);
    await user.keyboard("{ArrowDown}");
    expect(active()).toBe(listed[1]);
    await user.keyboard("{ArrowUp}{ArrowUp}");
    expect(active()).toBe(listed.at(-1));
    await user.keyboard("{ArrowDown}");
    expect(active()).toBe(listed[0]);
    await user.tab();
    expect(onChoose).not.toHaveBeenCalled();
  });

  it("opens under one chosen at a press or an arrow, on that one, and Escape puts its name back", async () => {
    const { user, onChoose } = setup("jellyfin");
    expect(options()).toEqual([]);
    expect(screen.getByText(/Who's watching and whether/)).toBeTruthy();
    await user.tab();
    expect(options()).toEqual([]);
    await user.keyboard("{ArrowDown}");
    expect(active()).toBe("Jellyfin");
    expect(options().length).toBeGreaterThan(50);
    await user.keyboard("{Escape}");
    expect(options()).toEqual([]);
    // Typed over, as its name was picked out.
    await user.tab({ shift: true });
    await user.tab();
    await user.keyboard("plex");
    expect(box().value).toBe("plex");
    await user.keyboard("{Escape}");
    expect(box().value).toBe("Jellyfin");
    await user.click(box());
    await user.click(screen.getByRole("option", { name: /^Emby/ }));
    expect(onChoose).toHaveBeenCalledExactlyOnceWith("emby");
  });

  it("puts the name back when the keyboard goes on to the next field", async () => {
    const { user } = setup("jellyfin");
    await user.clear(box());
    await user.type(box(), "ple");
    await user.tab();
    expect(document.activeElement).toBe(screen.getByLabelText("After"));
    expect(box().value).toBe("Jellyfin");
    expect(options()).toEqual([]);
  });

  it("shows the one a link chose, not what was typed before", async () => {
    const { user, onChoose } = setup();
    await user.type(box(), "ple");
    await user.click(screen.getByRole("button", { name: "As a link does" }));
    expect(box().value).toBe("Jellyfin");
    expect(options()).toEqual([]);
    expect(onChoose).not.toHaveBeenCalled();
  });

  it("leaves what was typed, and the list, while none is chosen", async () => {
    const { user } = setup();
    await user.type(box(), "ple");
    await user.tab();
    expect(box().value).toBe("ple");
    expect(options()[0]).toBe("Plex");
  });

  it.each([[null], ["jellyfin" as const]])("says what to do about one that isn't there, with %s chosen", async (chosen) => {
    const { user, onApiCard, onChoose } = setup(chosen);
    await user.clear(box());
    await user.type(box(), "Grocy");
    expect(screen.getByText("Nothing found for “Grocy”")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("Nothing found for “Grocy”. Below: show a figure from its API, or ask for it.");
    expect(box().getAttribute("aria-expanded")).toBe("false");
    expect(box().hasAttribute("aria-activedescendant")).toBe(false);
    await user.keyboard("{ArrowDown}{Enter}");
    expect(onChoose).not.toHaveBeenCalled();
    // Both are the next stops from the box.
    await user.tab();
    const card = screen.getByRole("button", { name: "Show a figure from its API" });
    expect(document.activeElement).toBe(card);
    await user.keyboard("{Enter}");
    expect(onApiCard).toHaveBeenCalledOnce();
    await user.tab();
    const ask = screen.getByRole("link", { name: "Ask for it on GitHub (opens in a new tab)" });
    expect(document.activeElement).toBe(ask);
    expect([ask.getAttribute("href"), ask.getAttribute("target"), ask.getAttribute("rel")]).toEqual([
      "https://github.com/boostctrl/ctrlcenter/issues/new?template=feature.yml&title=Integration%3A+Grocy",
      "_blank",
      "noopener noreferrer",
    ]);
  });
});
