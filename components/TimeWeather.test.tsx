import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import TimeWeather from "./TimeWeather";

// The header card's place (#642): the weather's location, whole and once,
// heading both the weather and the clock.
vi.mock("./usePolling", () => ({ usePolling: () => {} }));
vi.mock("./PrefsProvider", () => ({
  useLocalePrefs: () => ({
    timezone: "America/Chicago",
    units: "fahrenheit",
    location: { latitude: 41.88, longitude: -87.63, label: "Chicago, Illinois, US" },
  }),
}));

const weather = { temperature: 44, humidity: 85, code: 0, isDay: true };

describe("TimeWeather place", () => {
  it("shows the whole place once, over both the weather and the clock", () => {
    const { container } = render(<TimeWeather initialDate="Wed, Dec 2" weatherEnabled initial={weather} />);
    const place = screen.getByTitle("Chicago, Illinois, US");
    expect(place.textContent).toBe("Chicago, Illinois, US");
    expect(container.textContent!.match(/Chicago/g)).toHaveLength(1);
    // First in the row, so it heads both halves rather than either one.
    expect(place.parentElement!.firstElementChild).toBe(place);
  });

  it("heads the weather alone when the clock is hidden", () => {
    render(<TimeWeather initialDate="Wed, Dec 2" weatherEnabled showClock={false} initial={weather} />);
    expect(screen.getByTitle("Chicago, Illinois, US").textContent).toBe("Chicago, Illinois, US");
  });

  it("has no place without the weather", () => {
    const { container } = render(<TimeWeather initialDate="Wed, Dec 2" weatherEnabled={false} initial={null} />);
    expect(container.textContent).not.toContain("Chicago");
  });

  it("has no place while the weather hasn't loaded", () => {
    const { container } = render(<TimeWeather initialDate="Wed, Dec 2" weatherEnabled initial={null} />);
    expect(container.textContent).not.toContain("Chicago");
  });
});
