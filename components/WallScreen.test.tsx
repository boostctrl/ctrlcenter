import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { LEFT_WALL_KEY, RETURN_MS, WALL_KEY, wallBoardId } from "@/lib/kiosk";

// #819: once a family member had left the wall screen, nothing brought it
// back but the address retyped with ?kiosk.
const pins = vi.hoisted(() => ({ favorites: [] as string[] }));
vi.mock("./PrefsProvider", () => ({
  useFavorites: () => ({ favorites: pins.favorites, loaded: true }),
  useMyDashboard: () => ({ hiddenApps: new Set<string>() }),
}));
const { default: WallScreen } = await import("./WallScreen");
const { EditModeProvider } = await import("./EditMode");

const BOARDS = [
  { id: "home", name: "Home", offered: [] },
  { id: "kitchen", name: "Kitchen", offered: ["plex", "immich"] },
];

let assigned: string[];
beforeEach(() => {
  vi.useFakeTimers();
  assigned = [];
  vi.stubGlobal("location", { ...window.location, assign: (to: string) => assigned.push(to) });
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ started: 1 })));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  localStorage.removeItem(WALL_KEY);
  sessionStorage.removeItem(LEFT_WALL_KEY);
  pins.favorites = [];
  document.body.innerHTML = "";
});

describe("the way back to the wall screen (#819)", () => {
  it("is offered on a browser with a wall screen, naming its board, and nowhere else", () => {
    const none = render(<WallScreen boards={BOARDS} signedOut />);
    expect(screen.queryByRole("region", { name: "Wall screen" })).toBeNull();
    none.unmount();
    localStorage.setItem(WALL_KEY, "kitchen");
    render(<WallScreen boards={BOARDS} signedOut />);
    expect(screen.getByText("This tablet's wall screen is Kitchen.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Back to the wall screen" }).getAttribute("href")).toBe("/b/kitchen?kiosk");
  });

  // The second try-out of #819: left for another board, Home, which the
  // pinning line itself sends them to, the way back wasn't there.
  it("is on every board, going back to the wall's own", async () => {
    localStorage.setItem(WALL_KEY, "kitchen");
    render(<WallScreen boards={BOARDS} signedOut />);
    await act(() => vi.advanceTimersByTimeAsync(RETURN_MS));
    expect(assigned).toEqual(["/b/kitchen?kiosk"]);
  });

  // #1534: a tap on a calendar's entry opened its day, further down the
  // calendar, with the way back off the top of the screen.
  it("keeps the way back at the foot of a signed-out tablet's screen once the notice is scrolled away", () => {
    let seen: (entries: { isIntersecting: boolean }[]) => void = () => {};
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        constructor(tell: typeof seen) {
          seen = tell;
        }
        observe() {}
        disconnect() {}
      }
    );
    localStorage.setItem(WALL_KEY, "kitchen");
    const links = () => screen.getAllByRole("link", { name: "Back to the wall screen" });
    const tablet = render(<WallScreen boards={BOARDS} signedOut />);
    expect(links()).toHaveLength(1);
    act(() => seen([{ isIntersecting: false }]));
    expect(links().map((a) => a.getAttribute("href"))).toEqual(["/b/kitchen?kiosk", "/b/kitchen?kiosk"]);
    act(() => seen([{ isIntersecting: true }]));
    expect(links()).toHaveLength(1);
    // Gone with the notice.
    act(() => seen([{ isIntersecting: false }]));
    fireEvent.click(screen.getByRole("button", { name: "Forget the wall screen" }));
    expect(screen.queryByRole("link", { name: "Back to the wall screen" })).toBeNull();
    tablet.unmount();
    // Whoever's signed in tried a kiosk out, and isn't followed down the page.
    localStorage.setItem(WALL_KEY, "kitchen");
    seen = () => {};
    render(<WallScreen boards={BOARDS} signedOut={false} />);
    act(() => seen([{ isIntersecting: false }]));
    expect(links()).toHaveLength(1);
  });

  it("says nothing of a wall screen whose board is gone", () => {
    localStorage.setItem(WALL_KEY, "garage");
    const gone = render(<WallScreen boards={BOARDS} signedOut />);
    expect(screen.queryByRole("region", { name: "Wall screen" })).toBeNull();
    gone.unmount();
    expect([wallBoardId("/b/kitchen"), wallBoardId("/"), wallBoardId(null), wallBoardId("kitchen"), wallBoardId("/b/a%20b")]).toEqual([
      "kitchen",
      null,
      null,
      "kitchen",
      "a b",
    ]);
  });

  // The review of #819: a `/` kept by a nightly, the Help's first wall
  // address (`/?kiosk`), was let go. It's the visitor's home board.
  it("takes a home address kept before for the home board", () => {
    expect(wallBoardId("/", "home")).toBe("home");
    localStorage.setItem(WALL_KEY, "/");
    render(<WallScreen boards={BOARDS} signedOut />);
    expect(screen.getByText("This tablet's wall screen is Home.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Back to the wall screen" }).getAttribute("href")).toBe("/b/home?kiosk");
  });

  it("goes back by itself after a while untouched, waiting again at a touch", async () => {
    localStorage.setItem(WALL_KEY, "kitchen");
    render(<WallScreen boards={BOARDS} signedOut />);
    await act(() => vi.advanceTimersByTimeAsync(RETURN_MS - 1000));
    fireEvent.pointerDown(window);
    await act(() => vi.advanceTimersByTimeAsync(RETURN_MS - 1000));
    expect(assigned).toEqual([]);
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(assigned).toEqual(["/b/kitchen?kiosk"]);
  });

  // It left for the browser's error page, where nobody would bring it back
  // from (#1488).
  it("stays where it is while CtrlCenter is out, and goes back once it answers", async () => {
    localStorage.setItem(WALL_KEY, "kitchen");
    vi.mocked(fetch).mockRejectedValueOnce(new TypeError("Failed to fetch"));
    render(<WallScreen boards={BOARDS} signedOut />);
    await act(() => vi.advanceTimersByTimeAsync(RETURN_MS));
    expect(assigned).toEqual([]);
    await act(() => vi.advanceTimersByTimeAsync(RETURN_MS));
    expect(assigned).toEqual(["/b/kitchen?kiosk"]);
  });

  it("leaves the page to someone who touches it as it asks", async () => {
    localStorage.setItem(WALL_KEY, "kitchen");
    const { promise, resolve } = Promise.withResolvers<Response>();
    vi.mocked(fetch).mockReturnValueOnce(promise);
    render(<WallScreen boards={BOARDS} signedOut />);
    await act(() => vi.advanceTimersByTimeAsync(RETURN_MS));
    fireEvent.pointerDown(window);
    await act(async () => resolve(Response.json({ started: 1 })));
    expect(assigned).toEqual([]);
  });

  it("goes back by itself only where nobody is signed in", async () => {
    localStorage.setItem(WALL_KEY, "kitchen");
    render(<WallScreen boards={BOARDS} signedOut={false} />);
    expect(screen.getByRole("link", { name: "Back to the wall screen" })).toBeTruthy();
    expect(screen.queryByText(/minutes untouched/)).toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(3 * RETURN_MS));
    expect(assigned).toEqual([]);
  });

  it("doesn't take the board away while it's being edited", async () => {
    localStorage.setItem(WALL_KEY, "kitchen");
    render(
      <EditModeProvider isAdmin initialEditing>
        <WallScreen boards={BOARDS} signedOut />
      </EditModeProvider>
    );
    await act(() => vi.advanceTimersByTimeAsync(3 * RETURN_MS));
    expect(assigned).toEqual([]);
  });

  // The second try-out of #819: Forget said nothing, and the focus fell to
  // the page's body.
  it("is forgotten when asked, says so, and gives the keyboard to the board's heading", async () => {
    localStorage.setItem(WALL_KEY, "kitchen");
    render(
      <main id="main-content">
        <WallScreen boards={BOARDS} signedOut />
        <h1>Good afternoon!</h1>
      </main>
    );
    expect(screen.getByText(/pin them on this screen/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Forget the wall screen" }));
    expect(screen.queryByRole("link", { name: "Back to the wall screen" })).toBeNull();
    expect(screen.getByRole("status").textContent).toBe("This tablet no longer goes back to a wall screen.");
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Good afternoon!" }));
    expect(localStorage.getItem(WALL_KEY)).toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(2 * RETURN_MS));
    expect(assigned).toEqual([]);
  });

  // The wall tablet persona (#1402): one tap, beside the way back, and only
  // the address that first made it the wall screen would bring it back.
  it("is the wall screen again with Undo", async () => {
    localStorage.setItem(WALL_KEY, "kitchen");
    render(<WallScreen boards={BOARDS} signedOut />);
    fireEvent.click(screen.getByRole("button", { name: "Forget the wall screen" }));
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(screen.getByRole("link", { name: "Back to the wall screen" }).getAttribute("href")).toBe("/b/kitchen?kiosk");
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
    expect(screen.getByRole("status").textContent).toBe("");
    expect(localStorage.getItem(WALL_KEY)).toBe("kitchen");
    await act(() => vi.advanceTimersByTimeAsync(2 * RETURN_MS));
    expect(assigned[0]).toBe("/b/kitchen?kiosk");
  });

  // The second try-out of #819: after leaving the wall, the focus was on
  // the page's body.
  it("takes the keyboard when the wall screen was just left, once", () => {
    localStorage.setItem(WALL_KEY, "kitchen");
    sessionStorage.setItem(LEFT_WALL_KEY, "1");
    const first = render(<WallScreen boards={BOARDS} signedOut />);
    expect(document.activeElement).toBe(screen.getByRole("region", { name: "Wall screen" }));
    first.unmount();
    expect(sessionStorage.getItem(LEFT_WALL_KEY)).toBeNull();
    render(<WallScreen boards={BOARDS} signedOut />);
    expect(document.activeElement).toBe(document.body);
  });

  // The review of #819: it said nothing on a tablet with another board's
  // apps pinned and none of this one's, whose wall screen showed none.
  it("says how to pin by what the wall screen offers, not by any pin", () => {
    localStorage.setItem(WALL_KEY, "kitchen");
    pins.favorites = ["grafana"];
    const other = render(<WallScreen boards={BOARDS} signedOut />);
    expect(screen.getByText(/pin them on this screen/)).toBeTruthy();
    other.unmount();
    pins.favorites = ["grafana", "immich"];
    const some = render(<WallScreen boards={BOARDS} signedOut />);
    expect(screen.queryByText(/pin them on this screen/)).toBeNull();
    some.unmount();
    // A wall laid out as on its board offers none, and says nothing of it.
    pins.favorites = [];
    localStorage.setItem(WALL_KEY, "home");
    render(<WallScreen boards={BOARDS} signedOut />);
    expect(screen.queryByText(/pin them on this screen/)).toBeNull();
  });
});
