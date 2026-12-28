import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { PrefsProvider, useOpenApps } from "@/components/PrefsProvider";
import { WALL_KEY, forgetWall } from "@/lib/kiosk";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));

const Probe = () => <p data-testid="open">{useOpenApps()}</p>;
const mount = (account?: { id: string; name: string }) =>
  render(
    <PrefsProvider
      defaults={{ timezone: "UTC", latitude: 0, longitude: 0, units: "metric", openApps: "same-tab" }}
      weatherEnabled={false}
      defaultTheme={{ mode: "dark", design: "glass", scene: "aurora", font: "jakarta" } as never}
      account={account ?? null}
    >
      <Probe />
    </PrefsProvider>
  );
const open = () => screen.getByTestId("open").textContent;

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
});

// #1407's try-out: a tablet that goes back to its wall screen by itself lost
// the page that takes it there to the first app opened from a board.
describe("a tablet that goes back to its wall screen", () => {
  it("opens apps in a new tab, until the wall screen is forgotten", () => {
    localStorage.setItem(WALL_KEY, "kitchen");
    mount();
    expect(open()).toBe("new-tab");
    act(() => forgetWall());
    expect(open()).toBe("same-tab");
  });

  it("follows the site on any other browser, and where someone is signed in", () => {
    const { unmount } = mount();
    expect(open()).toBe("same-tab");
    unmount();
    localStorage.setItem(WALL_KEY, "kitchen");
    mount({ id: "sam", name: "Sam" });
    expect(open()).toBe("same-tab");
  });
});
