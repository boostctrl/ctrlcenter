import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import TimeWeather from "./TimeWeather";

// The header card's place (#642): the weather's location, whole and once,
// heading both the weather and the clock.
vi.mock("./usePolling", () => ({ usePolling: () => {} }));
const place = vi.hoisted(() => {
  const chicago = { latitude: 41.88, longitude: -87.63, label: "Chicago, Illinois, US" } as { latitude: number; longitude: number; label?: string; guessed?: boolean };
  return { chicago, value: chicago, units: "imperial" };
});
vi.mock("./PrefsProvider", () => ({
  useLocalePrefs: () => ({
    timezone: "America/Chicago",
    units: place.units,
    siteUnits: "imperial",
    location: place.value,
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

// #741: a place guessed from the visitor's IP address read as if they'd
// picked it.
describe("TimeWeather's guessed place", () => {
  it("says a guess is near, and from the connection on hover", () => {
    place.value = { latitude: 32.7, longitude: -97.1, label: "Arlington, US", guessed: true };
    try {
      render(<TimeWeather initialDate="Wed, Dec 2" weatherEnabled initial={weather} />);
      expect(screen.getByTitle("Near Arlington, US, from your connection").textContent).toBe("Near Arlington, US");
    } finally {
      place.value = place.chicago;
    }
  });

  it("names no place for one without a name", () => {
    place.value = { latitude: 32.7, longitude: -97.1 };
    try {
      const { container } = render(<TimeWeather initialDate="Wed, Dec 2" weatherEnabled initial={weather} />);
      // The row starts with the weather, no place over it.
      expect(container.querySelector("p[title]")).toBeNull();
      expect(container.textContent).not.toMatch(/Near|Chicago/);
    } finally {
      place.value = place.chicago;
    }
  });
});

// #1030: a signed-in account's own units are there from the first paint,
// and the server's reading, in the site's units, was shown with them: "54°C".
describe("TimeWeather's units", () => {
  it("shows the server's reading in the viewer's units until their own comes", () => {
    place.units = "metric";
    try {
      const { container } = render(<TimeWeather initialDate="Wed, Dec 2" weatherEnabled initial={{ ...weather, temperature: 54 }} />);
      expect(container.textContent).toContain("12°C");
      expect(container.textContent).not.toContain("54");
    } finally {
      place.units = "imperial";
    }
    const { container } = render(<TimeWeather initialDate="Wed, Dec 2" weatherEnabled initial={{ ...weather, temperature: 54 }} />);
    expect(container.textContent).toContain("54°F");
  });
});
