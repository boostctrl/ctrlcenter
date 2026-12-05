import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import type { VisitorPrefs } from "@/lib/prefs";
import { useLocationDetect } from "./useLocationDetect";

// The first-visit IP location lookup (#691): a failed one isn't asked again
// on every page load of the visit.
const noPrefs = {} as VisitorPrefs;

// One page load: mount the hook and run the lookup as PrefsProvider does.
async function pageLoad(persist = vi.fn()) {
  const { result } = renderHook(() => useLocationDetect({ prefs: noPrefs, persist, weatherEnabled: true }));
  result.current.detectFromIp(noPrefs);
  await waitFor(() => expect(result.current.detecting).toBe(false));
  return persist;
}

describe("the first-visit location lookup (#691)", () => {
  let lookups: number;
  const answer = (respond: () => Promise<Response>) => {
    lookups = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        lookups++;
        return respond();
      })
    );
  };

  beforeEach(() => sessionStorage.clear());
  afterEach(() => vi.unstubAllGlobals());

  it("isn't asked again this visit after it was blocked", async () => {
    answer(() => Promise.reject(new TypeError("Failed to fetch")));
    await pageLoad();
    await pageLoad();
    await pageLoad();
    expect(lookups).toBe(1);
  });

  it("isn't asked again this visit after it found nothing", async () => {
    answer(async () => Response.json({ success: false, message: "Too many requests" }));
    await pageLoad();
    await pageLoad();
    expect(lookups).toBe(1);
  });

  it("is asked again on the next visit", async () => {
    answer(() => Promise.reject(new TypeError("Failed to fetch")));
    await pageLoad();
    sessionStorage.clear();
    await pageLoad();
    expect(lookups).toBe(2);
  });

  it("keeps the location it finds", async () => {
    answer(async () => Response.json({ success: true, latitude: 41.85, longitude: -87.65, city: "Chicago", country_code: "US" }));
    const persist = await pageLoad();
    expect(persist).toHaveBeenCalledWith({
      location: { latitude: 41.85, longitude: -87.65, label: "Chicago, US", source: "ip" },
    });
  });
});
