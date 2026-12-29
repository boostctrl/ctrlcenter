import { useState } from "react";
import { describe, it, expect } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { newInstance, type MediaSource } from "@/lib/schema";
import CalendarSettings from "./CalendarSettings";

// What a calendar's card shows beside its calendar (#1224).
function setup(site: { holidaysOn?: boolean; mediaOn?: boolean; mediaFrom?: MediaSource[] } = {}) {
  let latest = newInstance("calendar", "cal");
  function Harness() {
    const [w, setW] = useState(latest);
    return (
      <CalendarSettings
        w={w}
        label="Calendar"
        groups={[]}
        tags={[]}
        integrations={[]}
        {...site}
        onChange={(patch) => {
          latest = { ...latest, ...(typeof patch === "function" ? patch(latest) : patch) };
          setW(latest);
        }}
      />
    );
  }
  render(<Harness />);
  return { user: userEvent.setup(), stored: () => latest.sources };
}

describe("CalendarSettings: what's shown beside its events", () => {
  // Beside its own switch.
  const said = (name: string) => within(screen.getByRole("switch", { name }).closest("label")!).getByRole("status").textContent;
  it("starts with the holidays and the announcements, and turns each on and off", async () => {
    const { user, stored } = setup();
    const group = screen.getByRole("group", { name: "Shown beside its events" });
    expect(group).toBeTruthy();
    expect(stored()).toEqual(["holidays", "notices"]);
    await user.click(screen.getByRole("switch", { name: /Episodes from Sonarr/ }));
    // In one order, whatever order they're pressed in.
    await user.click(screen.getByRole("switch", { name: /Countdowns/ }));
    expect(stored()).toEqual(["holidays", "notices", "countdowns", "episodes"]);
    await user.click(screen.getByRole("switch", { name: /Public holidays/ }));
    expect(stored()).toEqual(["notices", "countdowns", "episodes"]);
  });

  // #1248: a switch was on, and nothing said why it showed nothing.
  it("says what the holidays, the episodes and the films wait for", async () => {
    const { user } = setup({ holidaysOn: false, mediaOn: false });
    expect(said("Public holidays")).toBe("Nothing shows yet: no country is chosen.");
    expect(said("Films from Radarr")).toBe("");
    await user.click(screen.getByRole("switch", { name: /Films from Radarr/ }));
    expect(said("Films from Radarr")).toBe("Nothing shows yet: the Media page is off.");
    await user.click(screen.getByRole("switch", { name: /Public holidays/ }));
    expect(said("Public holidays")).toBe("");
  });

  // #1476: a month with no name is headed Calendar, and its settings said Upcoming.
  it("says what the card is headed with no name, by its view", async () => {
    const { user } = setup();
    expect(screen.getByText(/Left blank, the card says Upcoming/)).toBeTruthy();
    await user.selectOptions(screen.getByLabelText(/^Home widget view/), "Month");
    expect(screen.getByText(/Left blank, the card says Calendar/)).toBeTruthy();
  });

  it("says when no Sonarr or Radarr feeds the Media page", async () => {
    const { user } = setup({ mediaFrom: ["plex", "radarr"] });
    await user.click(screen.getByRole("switch", { name: /Episodes from Sonarr/ }));
    await user.click(screen.getByRole("switch", { name: /Films from Radarr/ }));
    expect(said("Episodes from Sonarr")).toBe("Nothing shows yet: no Sonarr feeds the Media page.");
    expect(said("Films from Radarr")).toBe("");
  });
});
