import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import SensorsWidget from "./SensorsWidget";

// A card of Home Assistant's sensors (#1233), as it's drawn from what the
// server sends of them (lib/widgets/sensors.ts).
const show = (view: Parameters<typeof SensorsWidget>[0]["view"], title = "") => render(<SensorsWidget title={title} view={view} />);
const pairs = () => screen.getAllByRole("term").map((dt) => [dt.textContent, dt.nextElementSibling?.textContent]);

describe("a sensors card", () => {
  it("has each by name with what it says, and nothing to press", () => {
    show(
      {
        rows: [
          { name: "Front door", says: { value: "Locked" } },
          { name: "Hall", says: { value: "21.3", unit: "°C" } },
          { name: "Bathroom", says: { value: "54", unit: "%" } },
          { name: "Shed", says: { value: "Unavailable", missing: true } },
        ],
      },
      "Around the house"
    );
    expect(screen.getByRole("heading").textContent).toBe("Around the house");
    expect(pairs()).toEqual([["Front door", "Locked"], ["Hall", "21.3 °C"], ["Bathroom", "54%"], ["Shed", "Unavailable"]]);
    expect(screen.queryAllByRole("button").concat(screen.queryAllByRole("link"), screen.queryAllByRole("switch"))).toEqual([]);
  });

  it("says when its states are from while they can't be read, and only why when it has none", () => {
    const at = new Date();
    at.setHours(0, 5, 0, 0);
    const { container, unmount } = show({ rows: [{ name: "Front door", says: { value: "Locked" } }], note: { says: "Can’t be read right now", from: at.getTime() } });
    expect(container.textContent).toContain("Can’t be read right now. These are from 12:05 AM.");
    unmount();
    const none = show({ rows: [], note: { says: "Home Assistant is off." } });
    expect(screen.getByRole("heading").textContent).toBe("Home Assistant sensors");
    expect(none.container.textContent).toContain("Home Assistant is off.");
    expect(screen.queryAllByRole("term")).toEqual([]);
  });
});
