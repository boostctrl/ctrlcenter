import { describe, it, expect, vi, afterEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { SeerrDetail as SeerrDetailData } from "@/lib/services/seerr";
import { ConfirmProvider } from "@/components/admin/Confirm";
import { MonitorIntegrationContext } from "../actions";
import { ToastProvider } from "@/components/admin/Toast";
import SeerrDetail, { seasonsLabel } from "./SeerrDetail";

// Seerr's page (#511): what's waiting for approval, and Approve and Decline
// on it only when actions are on.
const data: SeerrDetailData = {
  pending: 1,
  processing: 2,
  available: 40,
  declined: 2,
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

  // #868: a decline said nothing, and declining the last one with the
  // keyboard dropped the focus to the page; the button said Deny, where
  // Seerr, the rows and the Help say decline.
  it("says a decline in the list, and moves focus to the list after the last", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ ok: true })));
    const { rerender } = mount(true);
    expect(screen.queryByRole("button", { name: /^Deny/ })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Decline Dune: Part Two" }));
    await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Decline" }));
    const waiting = screen.getByRole("region", { name: /Waiting for approval/ });
    await waitFor(() => expect(within(waiting).getByRole("status").textContent).toBe("Declined Dune: Part Two"));
    // The refetch comes back without it.
    rerender(
      <ToastProvider>
        <ConfirmProvider>
          <MonitorIntegrationContext.Provider value="seerr">
            <SeerrDetail data={{ ...data, pending: 0, waiting: [] }} actionsAllowed onActed={() => {}} />
          </MonitorIntegrationContext.Provider>
        </ConfirmProvider>
      </ToastProvider>
    );
    await waitFor(() => expect(document.activeElement?.contains(waiting)).toBe(true));
  });

  it("says 4K and the seasons asked for, and how to turn actions on", () => {
    const d = { ...data, waiting: [{ ...data.waiting[0], id: 3, title: "The Expanse", type: "tv" as const, is4k: true as const, seasons: [1, 2, 3] }] };
    mount(false, d);
    const waiting = screen.getByRole("region", { name: /Waiting for approval/ });
    expect(within(waiting).getByText("Series · Seasons 1–3 · 4K · Alex")).toBeDefined();
    expect(screen.getByRole("link", { name: "Turn on actions to approve here" }).getAttribute("href")).toBe("/admin/integrations?edit=seerr&section=dashboard");
  });

  // #985: where each goes, and choosing another place for it.
  describe("where a request goes", () => {
    const here = { ...data.waiting[0], server: "Radarr", choose: true as const };
    const sent = { ...data.requests[1], server: "Sonarr", profile: "HD-1080p" };
    const placed: SeerrDetailData = { ...data, waiting: [here, { ...here, id: 9, title: "Andor", is4k: true as const, server: "Radarr 4K" }], requests: [here, sent] };
    const choices = (server: number) => ({
      servers: [{ id: 0, name: "Radarr", usual: true }, { id: 1, name: "Radarr 2" }],
      server,
      profiles: [{ id: 3 + server, name: `HD-720p of ${server}` }, { id: 5 + server, name: `Any of ${server}`, usual: true }],
      profile: 5 + server,
    });
    const answers = (over: { choices?: (url: URL) => Response | Promise<Response>; action?: () => Response } = {}) => {
      const fetchMock = vi.fn<typeof fetch>(async (input) => {
        const url = new URL(String(input), "http://x");
        if (url.pathname === "/api/monitor/action") return over.action?.() ?? Response.json({ ok: true });
        return over.choices?.(url) ?? Response.json(choices(Number(url.searchParams.get("server") ?? 0)));
      });
      vi.stubGlobal("fetch", fetchMock);
      return () => fetchMock.mock.calls.filter(([url]) => url === "/api/monitor/action").map(([, init]) => JSON.parse(String(init!.body)));
    };

    it("is said before it's approved and after, and as it is", async () => {
      const acted = answers();
      mount(true, placed);
      expect(screen.getByText("Radarr").parentElement!.textContent).toBe("Goes to Radarr");
      expect(screen.getByText("Series · Sam · went to Sonarr (HD-1080p)")).toBeDefined();
      // One press, as ever, and nothing of a server in it.
      fireEvent.click(screen.getByRole("button", { name: "Approve Dune: Part Two" }));
      await screen.findByText("Approved Dune: Part Two. It goes to Radarr.");
      expect(acted()).toEqual([{ service: "seerr", action: "approve", id: 7, integration: "seerr" }]);
      expect(screen.queryByRole("dialog")).toBeNull();
    });

    it("can be chosen by keyboard: a server, one of its profiles, and Approve", async () => {
      const user = userEvent.setup();
      // The second server's profiles come when they're let.
      let answer = () => {};
      const second = new Promise<void>((resolve) => (answer = resolve));
      const acted = answers({ choices: async (url) => (url.searchParams.get("server") === "1" ? (await second, Response.json(choices(1))) : Response.json(choices(0))) });
      mount(true, placed);
      screen.getByRole("button", { name: "Change where Dune: Part Two goes" }).focus();
      await user.keyboard("{Enter}");
      const dialog = await screen.findByRole("dialog", { name: "Approve request" });
      const profile = await within(dialog).findByRole("combobox", { name: "Quality profile" });
      await within(dialog).findByRole("option", { name: "Any of 0 (default)" });
      expect((profile as HTMLSelectElement).value).toBe("5");
      await user.selectOptions(within(dialog).getByRole("combobox", { name: "Server" }), "Radarr 2");
      // Not with the first server's profile while the second's are read.
      expect(within(dialog).getByRole("button", { name: "Approve" }).getAttribute("aria-disabled")).toBe("true");
      answer();
      await within(dialog).findByRole("option", { name: "Any of 1 (default)" });
      await user.selectOptions(within(dialog).getByRole("combobox", { name: "Quality profile" }), "HD-720p of 1");
      within(dialog).getByRole("button", { name: "Approve" }).focus();
      await user.keyboard("{Enter}");
      await screen.findByText("Approved Dune: Part Two. It goes to Radarr 2 (HD-720p of 1).");
      expect(acted()).toEqual([{ service: "seerr", action: "approve", id: 7, server: 1, profile: 4, integration: "seerr" }]);
      expect(screen.queryByRole("dialog")).toBeNull();
      await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Approve Andor" })));
    });

    it("goes back to its row on Escape, and approves nothing", async () => {
      const user = userEvent.setup();
      const acted = answers();
      mount(true, placed);
      await user.click(screen.getByRole("button", { name: "Change where Andor goes" }));
      await screen.findByRole("dialog");
      await user.keyboard("{Escape}");
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(document.activeElement).toBe(screen.getByRole("button", { name: "Change where Andor goes" }));
      expect(acted()).toEqual([]);
    });

    it("says a server that doesn't answer, with another still to pick, and why an approval failed", async () => {
      const user = userEvent.setup();
      answers({
        choices: (url) => Response.json(url.searchParams.get("server") === "1" ? choices(1) : { ...choices(0), profiles: null, profile: null }),
        action: () => Response.json({ error: "that server has no such quality profile" }, { status: 502 }),
      });
      mount(true, placed);
      await user.click(screen.getByRole("button", { name: "Change where Dune: Part Two goes" }));
      const dialog = await screen.findByRole("dialog");
      await waitFor(() => expect(within(dialog).getByRole("alert").textContent).toBe("Seerr couldn't read the quality profiles of Radarr. Is it running?"));
      expect(within(dialog).getByRole("button", { name: "Approve" }).getAttribute("aria-disabled")).toBe("true");
      await user.selectOptions(within(dialog).getByRole("combobox", { name: "Server" }), "Radarr 2");
      await within(dialog).findByRole("option", { name: "Any of 1 (default)" });
      expect(within(dialog).getByRole("alert").textContent).toBe("");
      await user.click(within(dialog).getByRole("button", { name: "Approve" }));
      await waitFor(() => expect(within(dialog).getByRole("alert").textContent).toBe("Seerr didn't approve Dune: Part Two: that server has no such quality profile"));
    });

    it("says one that goes nowhere, and nothing where Seerr doesn't", () => {
      mount(true, { ...data, waiting: [{ ...data.waiting[0], is4k: true, nowhere: true, choose: true }] });
      expect(screen.getByText("Goes nowhere: Seerr has no default 4K server for movies")).toBeDefined();
      expect(screen.getByRole("button", { name: "Choose where Dune: Part Two goes" })).toBeDefined();
    });
  });

  it("words seasons briefly", () => {
    expect(seasonsLabel([2])).toBe("Season 2");
    expect(seasonsLabel([1, 2])).toBe("Seasons 1 and 2");
    expect(seasonsLabel([1, 3, 5])).toBe("Seasons 1, 3 and 5");
    expect(seasonsLabel([1, 2, 3, 5])).toBe("Seasons 1–3 and 5");
  });
});
