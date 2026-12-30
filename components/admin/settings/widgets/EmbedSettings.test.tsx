import { useState } from "react";
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { newInstance, widgetInstancesUpdateSchema } from "@/lib/schema";
import EmbedSettings from "./EmbedSettings";

// What an embed card shows, and what the page may do in it (#1439).
function setup() {
  let latest = newInstance("embed", "embed");
  function Harness() {
    const [w, setW] = useState(latest);
    return (
      <EmbedSettings
        w={w}
        label="Embedded page"
        groups={[]}
        tags={[]}
        integrations={[]}
        onChange={(patch) => {
          latest = { ...latest, ...(typeof patch === "function" ? patch(latest) : patch) };
          setW(latest);
        }}
      />
    );
  }
  render(<Harness />);
  return { user: userEvent.setup(), stored: () => latest, address: () => screen.getByLabelText("Page address"), said: () => screen.getAllByRole("status").map((e) => e.textContent).join("") };
}
const allows = (name: RegExp) => screen.getByRole("switch", { name });

describe("EmbedSettings", () => {
  it("allows the page nothing to start with, and what's ticked in one order", async () => {
    const { user, stored } = setup();
    for (const s of screen.getAllByRole("switch")) expect(s.getAttribute("aria-checked") ?? String((s as HTMLInputElement).checked)).toBe("false");
    await user.click(allows(/Send forms/));
    await user.click(allows(/Run its scripts/));
    expect(stored().allow).toEqual(["scripts", "forms"]);
    await user.click(allows(/Send forms/));
    expect(stored().allow).toEqual(["scripts"]);
  });

  it("takes an address as it's typed, and says what's wrong with one", async () => {
    const { user, stored, address, said } = setup();
    expect(said()).toBe("");
    await user.type(address(), "grafana.lan:3000/d/solar");
    await user.tab();
    expect(stored().url).toBe("http://grafana.lan:3000/d/solar");
    expect(said()).toBe("");
    expect(widgetInstancesUpdateSchema.safeParse([stored()]).success).toBe(true);
    await user.clear(address());
    await user.type(address(), "http://me:pw@nas/");
    expect(said()).toMatch(/can't have a name and password/);
    await user.clear(address());
    await user.type(address(), "ftp://nas/");
    expect(said()).toMatch(/has to start with http/);
  });

  it("doesn't offer its storage to a page at the dashboard's own address", async () => {
    const { user, address } = setup();
    await user.type(address(), `${window.location.origin}/wiki`);
    expect((allows(/Keep its cookies/) as HTMLInputElement).disabled).toBe(true);
    expect(screen.getByText(/could act as whoever is looking/)).toBeTruthy();
  });
});
