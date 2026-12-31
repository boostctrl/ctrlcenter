import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import IntegrationList from "./IntegrationList";
import type { ListContent } from "./lists";

const zone = vi.hoisted(() => ({ timezone: "UTC", zoneTag: "", timeFormat: "12h" as const }));
vi.mock("@/components/PrefsProvider", async (importOriginal) => ({ ...(await importOriginal<object>()), useViewerZone: () => zone }));

const NOW = Date.UTC(2026, 11, 29, 12);
beforeEach(() => {
  zone.timezone = "UTC";
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  return () => void vi.useRealTimers();
});
const show = (list: ListContent, over: Partial<Parameters<typeof IntegrationList>[0]> = {}) => render(<IntegrationList label="Den" list={list} now={NOW} {...over} />);

// An integration's card as a list (#1232).
describe("IntegrationList", () => {
  it("draws a row with its facts, its word, how far and its bars", () => {
    show({
      rows: [
        { key: "a", title: "A film with a long name", facts: ["sam", "Playing"], lead: { glyph: "play", tone: "up" }, pill: { tone: "info", label: "Transcode" }, end: "45%", bars: [{ ratio: 0.45 }] },
        { key: "b", title: "pve1", facts: [], lead: { glyph: "server", tone: "muted" }, bars: [{ ratio: 0.1, label: "CPU 10%" }, { ratio: 0.2, label: "Memory 20%" }] },
      ],
      foot: "and 2 more",
    });
    const [film, node] = screen.getAllByRole("listitem");
    expect(film.textContent).toBe("A film with a long namesam · PlayingTranscode45%");
    // Three lines of a long name, at any width.
    expect(screen.getByText("A film with a long name").className).toContain("line-clamp-3");
    expect(node.textContent).toBe("pve1CPU 10%Memory 20%");
    expect(screen.getByText("and 2 more")).toBeTruthy();
  });
  it("says when it's out, a film by its day alone, and opens it from the whole row", () => {
    show({
      rows: [
        { key: "a", title: "A series", facts: ["S01E02"], lead: "day", at: NOW + 3600_000, href: "http://s/a" },
        { key: "b", title: "A film", facts: ["In cinemas"], lead: "day", at: Date.UTC(2026, 11, 30), whole: true },
      ],
    });
    const [series, film] = screen.getAllByRole("listitem");
    expect(series.textContent).toMatch(/Today · 1:00.PM$/);
    expect(film.textContent).toContain("Dec30");
    expect(film.textContent).toMatch(/Tomorrow$/);
    const link = screen.getByRole("link", { name: "A series" });
    expect([link.getAttribute("href"), link.getAttribute("target")]).toEqual(["http://s/a", "_blank"]);
    expect(link.className).toContain("after:inset-0");
  });
  // #1487: "Jan 6" stood at both ends of the row.
  it("says a date once, with its weekday past the week", () => {
    show({
      rows: [
        { key: "a", title: "A film", facts: [], lead: "day", at: Date.UTC(2027, 0, 6), whole: true },
        { key: "b", title: "A series", facts: [], lead: "day", at: Date.UTC(2027, 0, 7, 21) },
      ],
    });
    const [film, series] = screen.getAllByRole("listitem");
    expect(film.textContent).toBe("Jan6A filmWednesday");
    expect(series.textContent).toMatch(/^Jan7A seriesThursday · 9:00.PM$/);
  });
  // In the evening of the 28th in Chicago it's the 29th in UTC, a film's day.
  it("counts a film's day from today where the viewer is", () => {
    zone.timezone = "America/Chicago";
    vi.setSystemTime(Date.UTC(2026, 11, 29, 5));
    show({ rows: [{ key: "a", title: "A film", facts: [], lead: "day", at: Date.UTC(2026, 11, 29), whole: true }] }, { now: Date.UTC(2026, 11, 29, 5) });
    expect(screen.getByRole("listitem").textContent).toBe("Dec29A filmTomorrow");
  });
  it("says a line in place of rows, and what's wrong over it", () => {
    const { rerender } = show({ rows: [], empty: "Nothing playing" });
    expect(screen.queryByRole("list")).toBeNull();
    expect(screen.getByText("Nothing playing")).toBeTruthy();
    rerender(<IntegrationList label="Den" list={{ rows: [], notice: { tone: "down", text: "Can’t reach it" } }} now={NOW} />);
    expect(screen.getByRole("region", { name: "Den" }).textContent).toBe("DenCan’t reach it");
  });
  it("leads where its tile does, its page", () => {
    const { container, unmount } = show({ of: "Coming up", rows: [], empty: "x" }, { href: "/admin/integrations/den" });
    expect(screen.getByRole("heading", { name: "Den · Coming up" })).toBeTruthy();
    // From anywhere on it, for a pointer (#1487).
    expect([...container.querySelectorAll("a")].map((a) => [a.getAttribute("href"), a.tabIndex])).toEqual([["/admin/integrations/den", 0], ["/admin/integrations/den", -1]]);
    expect(screen.getByRole("link", { name: "Details of Den" }).getAttribute("target")).toBeNull();
    unmount();
    // A member's leads nowhere.
    show({ rows: [], empty: "x" });
    expect(screen.queryByRole("link")).toBeNull();
  });
});
