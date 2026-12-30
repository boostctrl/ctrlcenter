import { useState } from "react";
import { describe, it, expect } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { newInstance, widgetInstanceUpdateSchema } from "@/lib/schema";
import SkySettings from "./SkySettings";

// What a card for the sky and the days has on it (#1229).
function setup(holidaysOn = true, placeOn?: boolean) {
  let latest = newInstance("sky", "sky");
  function Harness() {
    const [w, setW] = useState(latest);
    return (
      <SkySettings
        w={w}
        label="Sun, moon & holidays"
        groups={[]}
        tags={[]}
        integrations={[]}
        holidaysOn={holidaysOn}
        placeOn={placeOn}
        onChange={(patch) => {
          latest = { ...latest, ...(typeof patch === "function" ? patch(latest) : patch) };
          setW(latest);
        }}
      />
    );
  }
  render(<Harness />);
  return { user: userEvent.setup(), stored: () => latest };
}

describe("SkySettings", () => {
  it("has all three to start with, and offers the heading they make", async () => {
    const { user, stored } = setup();
    const title = screen.getByLabelText("Card title") as HTMLInputElement;
    expect(title.placeholder).toBe("Sun, moon & holidays");
    await user.click(screen.getByRole("switch", { name: /The moon/ }));
    expect(stored().parts).toEqual(["sun", "holidays"]);
    expect(title.placeholder).toBe("Sun & holidays");
    await user.click(screen.getByRole("switch", { name: /The moon/ }));
    expect(stored().parts).toEqual(["sun", "moon", "holidays"]);
    expect(widgetInstanceUpdateSchema.safeParse(stored()).success).toBe(true);
    expect(screen.queryByText(/wait for a country/)).toBeNull();
  });

  it("says when the card won't show, and what the holidays wait for", async () => {
    const { user } = setup(false);
    const said = () => screen.getByText(/^(The card|The holidays|Nothing)/);
    expect(screen.getByText(/The holidays wait for a country/)).toBeTruthy();
    await user.click(screen.getByRole("switch", { name: /Sunrise and sunset/ }));
    await user.click(screen.getByRole("switch", { name: /The moon/ }));
    expect(said().textContent).toBe("The card doesn’t show until its holidays have a country. Choose one under Calendar page on General.");
    expect(within(said()).getByRole("link", { name: "Calendar page" }).getAttribute("href")).toBe("/admin/general#settings-card-calendar-page");
    await user.click(screen.getByRole("switch", { name: /Public holidays/ }));
    expect(screen.getByText("Nothing is on, so the card doesn’t show.")).toBeTruthy();
  });

  it("says whose sun it is while no place is chosen (#1261)", async () => {
    const { user } = setup(true, false);
    const said = () => screen.queryByText(/^No place is chosen/);
    expect(said()?.textContent).toBe("No place is chosen, so the sun is Washington's. Choose yours under Weather on General.");
    await user.click(screen.getByRole("switch", { name: /Sunrise and sunset/ }));
    expect(said()).toBeNull();
    cleanup();
    setup();
    expect(said()).toBeNull();
  });
});
