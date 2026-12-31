import { describe, it, expect } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { BarChart, Donut } from "./charts";

// The larger charts (stage E): each names its parts in words, in a legend
// and for a screen reader, so color is never the only cue.
describe("Donut", () => {
  it("names every part with its figure and share, and draws only the ones with something in them", () => {
    const { container } = render(
      <Donut
        label="The library's movies"
        center="4"
        caption="movies"
        parts={[
          { label: "Downloaded", value: 3, color: 3 },
          { label: "Missing", value: 1, color: 2 },
          { label: "Not out yet", value: 0, color: 1 },
        ]}
      />
    );
    expect(screen.getByRole("img").getAttribute("aria-label")).toBe(
      "The library's movies: Downloaded 3, Missing 1, Not out yet 0"
    );
    expect(screen.getAllByRole("listitem").map((li) => li.textContent)).toEqual(["Downloaded375%", "Missing125%", "Not out yet00%"]);
    // The track, and an arc for each of the two parts that have any.
    expect(container.querySelectorAll("circle")).toHaveLength(3);
  });

  // #877: "Unaired …" and "Safe Browsi…" beside the donut, with room to spare.
  it("wraps a long name in its legend rather than cutting it short", () => {
    render(<Donut label="Episodes" center="9" caption="episodes" parts={[{ label: "Unaired episodes, monitored", value: 9, color: 1 }]} />);
    const name = screen.getByText("Unaired episodes, monitored");
    expect(name.className).not.toMatch(/\btruncate\b/);
    expect(name.className).toContain("[overflow-wrap:anywhere]");
  });
});

describe("BarChart", () => {
  it("sums each series for the legend and the screen reader, and labels each column", () => {
    render(
      <BarChart
        label="This week"
        series={[
          { label: "Imported", color: 3 },
          { label: "Grabbed", color: 1 },
        ]}
        slots={[
          { label: "Sat", values: [2, 1] },
          { label: "", values: [0, 0] },
          { label: "Today", values: [0, 4] },
        ]}
      />
    );
    const chart = screen.getByRole("img");
    expect(chart.getAttribute("aria-label")).toBe("This week: 2 Imported, 5 Grabbed");
    // A day that isn't named has the line all the same, for its bars to stand
    // where the others do.
    expect(within(chart).getAllByText((_, el) => el?.className.startsWith("truncate") ?? false).map((el) => el.textContent)).toEqual(["Sat", "\u00a0", "Today"]);
    expect(within(chart).getByTitle("Today: 0 Imported, 4 Grabbed")).toBeDefined();
    expect(screen.getAllByRole("listitem").map((li) => li.textContent)).toEqual(["Imported2", "Grabbed5"]);
  });
});
