import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import CitySearch from "./CitySearch";

// The city search (setup, Admin → General's Weather, My account): a
// combobox a keyboard and a screen reader can use (#683), and the time zone
// of the city picked (#684).
const CHICAGO = { id: 1, name: "Chicago", admin1: "Illinois", country_code: "US", latitude: 41.85, longitude: -87.65, timezone: "America/Chicago" };
const CHICO = { id: 2, name: "Chico", admin1: "California", country_code: "US", latitude: 39.73, longitude: -121.84, timezone: "America/Los_Angeles" };

let searches: string[];
let reply: () => Promise<Response>;
beforeEach(() => {
  searches = [];
  reply = async () => Response.json({ results: [CHICAGO, CHICO] });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      searches.push(new URL(url).searchParams.get("name") ?? "");
      return reply();
    })
  );
});
afterEach(() => vi.unstubAllGlobals());

const box = () => screen.getByRole("combobox", { name: "Where you are" });
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("CitySearch (#683)", () => {
  it("is a combobox named by its label, its results a listbox the arrows move through and Enter picks from", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(<CitySearch label="Where you are" onSelect={onSelect} />);
    expect(box().getAttribute("aria-expanded")).toBe("false");
    await user.type(box(), "chi");
    const list = await screen.findByRole("listbox");
    expect(box().getAttribute("aria-expanded")).toBe("true");
    expect(box().getAttribute("aria-controls")).toBe(list.id);
    const options = screen.getAllByRole("option");
    expect(options.map((o) => o.textContent)).toEqual(["Chicago, Illinois, US", "Chico, California, US"]);
    expect(screen.getByRole("status").textContent).toBe("2 cities found. Enter picks Chicago, Illinois, US");

    await user.keyboard("{ArrowDown}");
    expect(box().getAttribute("aria-activedescendant")).toBe(options[0].id);
    expect(options[0].getAttribute("aria-selected")).toBe("true");
    await user.keyboard("{ArrowDown}");
    expect(box().getAttribute("aria-activedescendant")).toBe(options[1].id);
    await user.keyboard("{ArrowUp}");
    expect(box().getAttribute("aria-activedescendant")).toBe(options[0].id);
    expect(document.activeElement).toBe(box());

    await user.keyboard("{Enter}");
    expect(onSelect).toHaveBeenCalledWith(41.85, -87.65, "Chicago, Illinois, US", "America/Chicago");
    expect(screen.queryByRole("listbox")).toBeNull();
    expect((box() as HTMLInputElement).value).toBe("Chicago, Illinois, US");
  });

  // The keyboard-only persona (#1402): Enter did nothing until an arrow had
  // been pressed, and nothing said so.
  it("picks the first with Enter alone, once the list is for what's typed", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    const onSubmit = vi.fn((e: React.FormEvent) => e.preventDefault());
    render(
      <form onSubmit={onSubmit}>
        <CitySearch label="Where you are" onSelect={onSelect} />
      </form>
    );
    await user.type(box(), "chi");
    await screen.findByRole("listbox");
    // The list still there is for "chi", not for this.
    await user.type(box(), "ldress{Enter}");
    expect(onSelect).not.toHaveBeenCalled();
    onSubmit.mockClear();
    await vi.waitFor(() => expect(searches.at(-1)).toBe("childress"));
    await screen.findByText(/Enter picks/);
    await user.keyboard("{Enter}");
    expect(onSelect).toHaveBeenCalledWith(41.85, -87.65, "Chicago, Illinois, US", "America/Chicago");
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("doesn't open again once a city is picked", async () => {
    const user = userEvent.setup();
    render(<CitySearch label="Where you are" onSelect={() => {}} />);
    await user.type(box(), "chi");
    await user.click(await screen.findByRole("option", { name: "Chicago, Illinois, US" }));
    const before = searches.length;
    await wait(500);
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(searches.length).toBe(before);
    expect(box().getAttribute("aria-expanded")).toBe("false");
  });

  // A review of the try-out's fixes: on My account, where a pick is saved as
  // it's made, the picked city held every load of the page to show another
  // device's change (whenFree.ts), as text still to be kept.
  it("says what's in the box is kept once a pick is saved, where it is, and not while it holds what was typed", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<CitySearch label="Where you are" onSelect={() => {}} savedOnPick />);
    await user.type(box(), "chi");
    expect(box().hasAttribute("data-text-kept")).toBe(false);
    await user.click(await screen.findByRole("option", { name: "Chicago, Illinois, US" }));
    expect(box().getAttribute("data-text-kept")).toBe("true");
    await user.type(box(), "x");
    expect(box().hasAttribute("data-text-kept")).toBe(false);
    // In a form saved later, a pick is still to be kept.
    rerender(<CitySearch label="Where you are" onSelect={() => {}} />);
    await user.clear(box());
    await user.type(box(), "chi");
    await user.click(await screen.findByRole("option", { name: "Chicago, Illinois, US" }));
    expect(box().hasAttribute("data-text-kept")).toBe(false);
  });

  it("closes on Escape, keeping what was typed", async () => {
    const user = userEvent.setup();
    render(<CitySearch label="Where you are" onSelect={() => {}} />);
    await user.type(box(), "chi");
    await screen.findByRole("listbox");
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("listbox")).toBeNull();
    expect((box() as HTMLInputElement).value).toBe("chi");
    // The arrows open it again.
    await user.keyboard("{ArrowDown}");
    expect(screen.getByRole("listbox")).toBeTruthy();
  });

  it("says when nothing matches, and when the search couldn't be reached", async () => {
    const user = userEvent.setup();
    reply = async () => Response.json({});
    render(<CitySearch label="Where you are" onSelect={() => {}} />);
    await user.type(box(), "zzqx");
    expect(await screen.findByText("No city matches “zzqx”.")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("No city matches “zzqx”.");
    expect(screen.queryAllByRole("option")).toEqual([]);

    reply = async () => {
      throw new TypeError("Failed to fetch");
    };
    await user.type(box(), "z");
    expect(await screen.findByText("Couldn't reach the city search.")).toBeTruthy();
  });
});

describe("CitySearch's time zone (#684)", () => {
  it("offers the picked city's time zone when it isn't the one set", async () => {
    const user = userEvent.setup();
    const onUse = vi.fn();
    const { rerender } = render(<CitySearch label="Where you are" onSelect={() => {}} zone={{ current: "Europe/London", onUse }} />);
    await user.type(box(), "chi");
    await user.click(await screen.findByRole("option", { name: "Chicago, Illinois, US" }));
    expect(screen.getByText(/Chicago is in America\/Chicago/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Use America/Chicago" }));
    expect(onUse).toHaveBeenCalledWith("America/Chicago");
    rerender(<CitySearch label="Where you are" onSelect={() => {}} zone={{ current: "America/Chicago", onUse }} />);
    expect(screen.queryByRole("button", { name: "Use America/Chicago" })).toBeNull();
  });
});
