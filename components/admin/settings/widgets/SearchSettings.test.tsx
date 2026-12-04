import { useState } from "react";
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { settingsSchema, type Settings } from "@/lib/schema";
import type { SettingsDraft } from "../useSettingsDraft";
import SearchSettings from "./SearchSettings";
import SiteBarSettings from "../SiteBarSettings";

// Search is a fixture of the site bar (#640): its card on General, and the
// bar's backdrop on Site look.
function setup(Card: typeof SearchSettings) {
  let latest: Settings = settingsSchema.parse({});
  function Harness() {
    const [settings, setSettings] = useState(latest);
    const d = {
      settings,
      setSettings: (next: Settings) => {
        latest = next;
        setSettings(next);
      },
      bangs: settings.search.bangs,
      bangRows: { keys: [] },
      updateBang: () => {},
    } as unknown as SettingsDraft;
    return <Card d={d} />;
  }
  render(<Harness />);
  return { user: userEvent.setup(), stored: () => latest };
}

describe("the Search card (#640)", () => {
  it("chooses the engine, and hides the site bar's field with its switch", async () => {
    const { user, stored } = setup(SearchSettings);
    screen.getByRole("heading", { name: "Search" });
    await user.selectOptions(screen.getByRole("combobox", { name: "Search engine" }), "google");
    expect(stored().search.engine).toBe("google");
    const field = screen.getByRole("switch", { name: "Search field in the site bar" });
    expect((field as HTMLInputElement).checked).toBe(true);
    await user.click(field);
    expect(stored().search.field).toBe(false);
  });
});

describe("the Site bar card (#640)", () => {
  it("fades by default, and switches to a toolbar", async () => {
    const { user, stored } = setup(SiteBarSettings);
    expect(stored().siteBar.backdrop).toBe("fade");
    screen.getByText(/A soft darkening at the top edge/);
    await user.click(screen.getByRole("button", { name: "Toolbar" }));
    expect(stored().siteBar.backdrop).toBe("toolbar");
    screen.getByText(/tinted and blurred/);
  });

  it("puts the search field left, center or right, or turns it off (#672)", async () => {
    const { user, stored } = setup(SiteBarSettings);
    const pressed = () => screen.getAllByRole("button", { pressed: true }).map((b) => b.textContent);
    expect(stored().siteBar.searchAlign).toBe("center");
    expect(pressed()).toContain("Center");
    await user.click(screen.getByRole("button", { name: "Right" }));
    expect(stored().siteBar.searchAlign).toBe("right");
    screen.getByText(/next to the menu/);
    // Off is the search's own switch, and keeps where the field sat.
    await user.click(screen.getByRole("button", { name: "Off" }));
    expect(stored().search.field).toBe(false);
    expect(stored().siteBar.searchAlign).toBe("right");
    expect(pressed()).toContain("Off");
    // A place turns it back on there.
    await user.click(screen.getByRole("button", { name: "Left" }));
    expect(stored().search.field).toBe(true);
    expect(stored().siteBar.searchAlign).toBe("left");
  });
});
