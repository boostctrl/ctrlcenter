import { describe, it, expect, vi, afterEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { SeerrDetail as SeerrDetailData } from "@/lib/services/seerr";
import { ConfirmProvider } from "@/components/admin/Confirm";
import { MonitorIntegrationContext } from "../actions";
import { ToastProvider } from "@/components/admin/Toast";
import SeerrDetail, { seasonsLabel } from "./SeerrDetail";

// Seerr's page (#511): what's waiting for approval, and Approve and Deny on
// it only when actions are on.
const data: SeerrDetailData = {
  pending: 1,
  processing: 2,
  available: 40,
  totalRequests: 52,
  waiting: [{ id: 7, title: "Dune: Part Two", requester: "Alex", type: "movie", status: "pending", at: null }],
  requests: [
    { id: 7, title: "Dune: Part Two", requester: "Alex", type: "movie", status: "pending", at: null },
    { id: 8, title: "Silo", requester: "Sam", type: "tv", status: "available", at: null },
  ],
};

afterEach(() => vi.unstubAllGlobals());

const mount = (actionsAllowed: boolean, d: SeerrDetailData = data) =>
  render(
    <ToastProvider>
      <ConfirmProvider>
        <MonitorIntegrationContext.Provider value="seerr">
          <SeerrDetail data={d} actionsAllowed={actionsAllowed} onActed={() => {}} />
        </MonitorIntegrationContext.Provider>
      </ConfirmProvider>
    </ToastProvider>
  );

describe("SeerrDetail", () => {
  it("marks what's waiting as pending when actions are off", () => {
    mount(false);
    const waiting = screen.getByRole("region", { name: /Waiting for approval/ });
    expect(within(waiting).getByText("Pending")).toBeDefined();
    expect(within(waiting).queryByRole("button", { name: /^Approve/ })).toBeNull();
    const recent = screen.getByRole("region", { name: /Recent requests/ });
    // The waiting request isn't listed twice.
    expect(within(recent).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["SiloSeries · SamAvailable"]);
  });

  it("approves a waiting request when actions are on", async () => {
    const fetchMock = vi.fn(async () => Response.json({ ok: true }));
    vi.stubGlobal("fetch", fetchMock);
    mount(true);
    // Each button names its request, for a screen reader going button to
    // button (#518).
    fireEvent.click(screen.getByRole("button", { name: "Approve Dune: Part Two" }));
    // The page also fetches its history (#530); the approve is the action call.
    const action = () => (fetchMock.mock.calls as unknown as [string, RequestInit][]).find(([u]) => u === "/api/monitor/action");
    await waitFor(() => expect(action()).toBeDefined());
    const [url, init] = action()!;
    expect(url).toBe("/api/monitor/action");
    expect(JSON.parse(String(init.body))).toEqual({ service: "seerr", action: "approve", id: 7, integration: "seerr" });
  });

  // #800: an approval is said, with focus on the next; a request says 4K
  // and its seasons; read-only, the admin is told how to approve here.
  it("says an approval, and moves focus to the next waiting request", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ ok: true })));
    const two = { ...data, pending: 2, waiting: [...data.waiting, { id: 9, title: "Andor", requester: "Sam", type: "tv" as const, status: "pending" as const, at: null }] };
    mount(true, two);
    fireEvent.click(screen.getByRole("button", { name: "Approve Dune: Part Two" }));
    await screen.findByText("Approved Dune: Part Two");
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Approve Andor" })));
  });

  it("says 4K and the seasons asked for, and how to turn actions on", () => {
    const d = { ...data, waiting: [{ ...data.waiting[0], id: 3, title: "The Expanse", type: "tv" as const, is4k: true as const, seasons: [1, 2, 3] }] };
    mount(false, d);
    const waiting = screen.getByRole("region", { name: /Waiting for approval/ });
    expect(within(waiting).getByText("Series · Seasons 1–3 · 4K · Alex")).toBeDefined();
    expect(screen.getByRole("link", { name: "Turn on actions to approve here" }).getAttribute("href")).toBe("/admin/integrations?edit=seerr&section=dashboard");
  });

  it("words seasons briefly", () => {
    expect(seasonsLabel([2])).toBe("Season 2");
    expect(seasonsLabel([1, 2])).toBe("Seasons 1 and 2");
    expect(seasonsLabel([1, 3, 5])).toBe("Seasons 1, 3 and 5");
    expect(seasonsLabel([1, 2, 3, 5])).toBe("Seasons 1–3 and 5");
  });
});
