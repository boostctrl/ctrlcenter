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
          { name: "Front door", says: { value: "Locked" }, icon: "locked" },
          { name: "Back door", says: { value: "Open" }, icon: "door", tone: "warn" },
          { name: "Hall", says: { value: "21.3", unit: "°C", temperature: 21.3, also: "Heat" } },
          { name: "Bathroom", says: { value: "54", unit: "%" } },
          { name: "Shed", says: { value: "Unavailable", missing: true } },
        ],
      },
      "Around the house"
    );
    expect(screen.getByRole("heading").textContent).toBe("Around the house");
    expect(pairs()).toEqual([["Front door", "Locked"], ["Back door", "Open"], ["Hall", "21.3 °C · Heat"], ["Bathroom", "54%"], ["Shed", "Unavailable"]]);
    // What's open stands out (#1491).
    expect(screen.getAllByRole("definition").map((dd) => dd.className.includes("text-status-warning"))).toEqual([false, true, false, false, false]);
    expect(screen.queryAllByRole("button").concat(screen.queryAllByRole("link"), screen.queryAllByRole("switch"))).toEqual([]);
  });

  it("runs down each column in turn, with none left empty", () => {
    const columns = (n: number) => {
      const { unmount } = show({ rows: Array.from({ length: n }, (_, i) => ({ name: `Room ${i}`, says: { value: "1" } })) });
      const { style } = screen.getAllByRole("term")[0].closest("dl")!;
      const of = [2, 3].map((most) => [style.getPropertyValue(`--c${most}`), style.getPropertyValue(`--r${most}`)].join("x"));
      unmount();
      return of;
    };
    expect(columns(1)).toEqual(["1x1", "1x1"]);
    expect(columns(2)).toEqual(["2x1", "2x1"]);
    expect(columns(4)).toEqual(["2x2", "2x2"]);
    expect(columns(5)).toEqual(["2x3", "3x2"]);
    expect(columns(12)).toEqual(["2x6", "3x4"]);
  });

  it("leads the admin to where it's put right", () => {
    show({ rows: [], note: { says: "Home Assistant is turned off.", fix: { href: "/admin/integrations?edit=ha", label: "Open its settings" } } });
    expect(screen.getByRole("link", { name: "Open its settings" }).getAttribute("href")).toBe("/admin/integrations?edit=ha");
    const { container } = show({ rows: [], note: { says: "Can’t read Home Assistant: Connection refused", fix: { href: "/admin", label: "Settings" } } });
    expect(container.textContent).toMatch(/Connection refused\.\s*Settings/);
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
