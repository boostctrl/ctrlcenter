import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";

const router = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
import { useRedraw } from "./useRedraw";

// A page left open keeps what's on it while CtrlCenter is out (#1488): Next
// loads the page when a redraw fails, which is the browser's error page then.
describe("useRedraw", () => {
  beforeEach(() => router.refresh.mockClear());
  afterEach(() => vi.unstubAllGlobals());
  const redrawn = async (answer: () => Promise<Partial<Response>>) => {
    const asked = vi.fn(answer);
    vi.stubGlobal("fetch", asked);
    const { result } = renderHook(() => useRedraw());
    await act(async () => result.current());
    expect(asked).toHaveBeenCalledExactlyOnceWith("/api/health", expect.objectContaining({ redirect: "manual" }));
    return router.refresh.mock.calls.length > 0;
  };

  it("draws the page again when CtrlCenter answers", async () => {
    expect(await redrawn(async () => new Response("{}"))).toBe(true);
  });

  it.each([
    ["the network is gone", async () => Promise.reject(new TypeError("Failed to fetch"))],
    ["its proxy says it's out", async () => new Response("Bad Gateway", { status: 502 })],
    ["its proxy knows no such site while it restarts", async () => new Response("404 page not found", { status: 404 })],
  ])("leaves it as it is when %s", async (_, answer) => {
    expect(await redrawn(answer)).toBe(false);
  });

  it.each([
    ["sends it to its own sign-in", async () => ({ ok: false, status: 0, type: "opaqueredirect" as const })],
    ["turns it away", async () => new Response("", { status: 401 })],
  ])("goes on to a proxy that %s, for someone to sign in again", async (_, answer) => {
    expect(await redrawn(answer)).toBe(true);
  });
});
