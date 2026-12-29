import { useState } from "react";
import { describe, it, expect } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { newInstance } from "@/lib/schema";
import CalendarSettings from "./CalendarSettings";

// What a calendar's card shows beside its calendar (#1224).
function setup(site: { holidaysOn?: boolean; mediaOn?: boolean } = {}) {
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
    const said = () => within(screen.getByRole("group", { name: "Shown beside its events" })).getByRole("status").textContent;
    expect(said()).toBe("The holidays wait for a country.");
    await user.click(screen.getByRole("switch", { name: /Films from Radarr/ }));
    expect(said()).toBe("The holidays wait for a country. The films wait for the Media page, which is off.");
    await user.click(screen.getByRole("switch", { name: /Episodes from Sonarr/ }));
    await user.click(screen.getByRole("switch", { name: /Public holidays/ }));
    expect(said()).toBe("The episodes and films wait for the Media page, which is off.");
  });
});
