import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import Complication from "./Complication";

// A Monitor tile, as a screen reader meets it (#518): the service's name
// before its numbers, and a stale read said in words, not only by the
// dot's color.
const tile = (state: "live" | "stale") =>
  render(<Complication label="Sonarr" state={state} href="/admin/integrations/sonarr" center="14" caption="this week" lines={["Severance"]} />);

describe("Complication", () => {
  it("reads the service's name first", () => {
    tile("live");
    const link = screen.getByRole("link");
    expect(link.textContent).toBe("SonarrSeverance14this week");
  });

  it("says when it's showing stale data", () => {
    tile("stale");
    expect(screen.getByRole("link").textContent).toBe("Sonarr· StaleSeverance14this week");
  });

  // #804: amber, and said in words as stale is; red says it first.
  it("says when its trouble is worth a look", () => {
    const { container } = render(<Complication label="Sonarr" state="live" warn center="14" caption="this week" lines={["1 warning"]} />);
    expect(container.textContent).toBe("Sonarr· Worth a look1 warning14this week");
    expect(container.querySelector(".bg-status-warning")).not.toBeNull();
  });

  it("doesn't say it of a red tile, whose dot is red", () => {
    const { container } = render(<Complication label="Sonarr" state="live" warn alert center="14" caption="this week" lines={["1 error"]} />);
    expect(container.textContent).not.toContain("Worth a look");
    expect(container.querySelector(".bg-status-down")).not.toBeNull();
    expect(container.querySelector(".bg-status-warning")).toBeNull();
  });
});
