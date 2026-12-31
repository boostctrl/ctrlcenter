import { describe, it, expect, vi, afterEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { SeerrDetail as SeerrDetailData } from "@/lib/services/seerr";
import { ConfirmProvider } from "@/components/admin/Confirm";
import { MonitorIntegrationContext, NeedsTwoFactorContext } from "../actions";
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

const page = (actionsAllowed: boolean, d: SeerrDetailData, needs2fa = false) => (
  <ToastProvider>
    <ConfirmProvider>
      <MonitorIntegrationContext.Provider value="seerr">
        <NeedsTwoFactorContext.Provider value={needs2fa}>
          <SeerrDetail data={d} actionsAllowed={actionsAllowed} onActed={() => {}} />
        </NeedsTwoFactorContext.Provider>
      </MonitorIntegrationContext.Provider>
    </ConfirmProvider>
  </ToastProvider>
);
const mount = (actionsAllowed: boolean, d: SeerrDetailData = data) => {
  const { rerender } = render(page(actionsAllowed, d));
  // What the next read of Seerr brings.
  return { then: (next: SeerrDetailData) => rerender(page(actionsAllowed, next)) };
};
// The answers to a press, and what was sent for it.
const acts = (answer: (body: { id: number }) => Response | Promise<Response> = () => Response.json({ ok: true })) => {
  const fetchMock = vi.fn<typeof fetch>(async (url, init) => (url === "/api/monitor/action" ? answer(JSON.parse(String(init!.body))) : Response.json({})));
  vi.stubGlobal("fetch", fetchMock);
  return () => fetchMock.mock.calls.filter(([url]) => url === "/api/monitor/action").map(([, init]) => JSON.parse(String(init!.body)));
};
const waitingRow = (title: string) => within(screen.getByRole("region", { name: /Waiting for approval/ })).getByText(title).closest("li")!;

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

  // One press, one request: the next row used to slide up under the pointer,
  // and take the focus, so a second press approved that one too.
  describe("one press", () => {
    const andor = { id: 9, title: "Andor", requester: "Sam", type: "tv" as const, status: "pending" as const, at: null };
    const two: SeerrDetailData = { ...data, pending: 2, waiting: [...data.waiting, andor] };
    const less: SeerrDetailData = { ...two, pending: 1, waiting: [andor], requests: [{ ...data.requests[0], status: "processing" }] };

    it("leaves its row where it was, says there how it went, and has the focus", async () => {
      const user = userEvent.setup();
      acts();
      const { then } = mount(true, two);
      screen.getByRole("button", { name: "Approve Dune: Part Two" }).focus();
      await user.keyboard("{Enter}");
      const said = await screen.findByText("Approved.");
      expect(waitingRow("Dune: Part Two").contains(said)).toBe(true);
      expect(within(waitingRow("Dune: Part Two")).queryByRole("button")).toBeNull();
      await waitFor(() => expect(document.activeElement).toBe(said));
      then(less);
      const rows = within(screen.getByRole("region", { name: /Waiting for approval/ })).getAllByRole("listitem");
      expect(rows.map((li) => li.textContent)).toEqual([expect.stringContaining("Dune: Part Two"), expect.stringContaining("Andor")]);
      expect(document.activeElement).toBe(said);
      // A new one goes last.
      then({ ...less, pending: 2, waiting: [{ ...andor, id: 12, title: "Severance" }, andor] });
      expect(waitingRow("Andor").nextElementSibling).toBe(waitingRow("Severance"));
    });

    it("is one, with Enter held or pressed again", async () => {
      const user = userEvent.setup();
      let answer = () => {};
      const sent = acts(() => new Promise((resolve) => (answer = () => resolve(Response.json({ ok: true })))));
      const { then } = mount(true, two);
      screen.getByRole("button", { name: "Approve Dune: Part Two" }).focus();
      await user.keyboard("{Enter>5}");
      answer();
      await screen.findByText("Approved.");
      then(less);
      await user.keyboard("{Enter>5/}{Enter}");
      expect(sent().map((b) => b.id)).toEqual([7]);
      // Held on the way to the next one, it's still the first.
      const next = screen.getByRole("button", { name: "Approve Andor" });
      next.focus();
      fireEvent.keyDown(next, { key: "Enter", repeat: true });
      fireEvent.click(next, { detail: 0 });
      expect(sent()).toHaveLength(1);
      await user.keyboard("{Enter}");
      expect(sent().map((b) => b.id)).toEqual([7, 9]);
    });

    it("is one, clicked or tapped twice, whatever is there by the second", async () => {
      const sent = acts();
      const { then } = mount(true, two);
      const at = { clientX: 300, clientY: 200 };
      fireEvent.click(screen.getByRole("button", { name: "Approve Dune: Part Two" }), { ...at, detail: 1 });
      await screen.findByText("Approved.");
      then(less);
      const next = screen.getByRole("button", { name: "Approve Andor" });
      fireEvent.click(next, { clientX: 303, clientY: 202, detail: 2 });
      expect(sent().map((b) => b.id)).toEqual([7]);
      // Another row's, further off, is its own at once.
      fireEvent.click(next, { clientX: 300, clientY: 270, detail: 1 });
      expect(sent().map((b) => b.id)).toEqual([7, 9]);
    });

    // #868: a decline said nothing, and the button said Deny, where Seerr, the
    // rows and the Help say decline.
    it("says a decline in the row too", async () => {
      const user = userEvent.setup();
      const sent = acts();
      const { then } = mount(true);
      expect(screen.queryByRole("button", { name: /^Deny/ })).toBeNull();
      await user.click(screen.getByRole("button", { name: "Decline Dune: Part Two" }));
      await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Decline" }));
      const said = await screen.findByText("Declined.");
      await waitFor(() => expect(document.activeElement).toBe(said));
      then({ ...data, pending: 0, waiting: [], requests: [] });
      expect(waitingRow("Dune: Part Two").contains(document.activeElement)).toBe(true);
      expect(sent()).toEqual([{ service: "seerr", action: "decline", id: 7, integration: "seerr" }]);
    });

    it("goes unsaid aloud by the row where the focus has left it", async () => {
      let answer = () => {};
      acts(() => new Promise((resolve) => (answer = () => resolve(Response.json({ ok: true })))));
      mount(true, two);
      fireEvent.click(screen.getByRole("button", { name: "Approve Dune: Part Two" }));
      const other = screen.getByRole("button", { name: "Decline Andor" });
      other.focus();
      answer();
      await waitFor(() => expect(within(screen.getByRole("region", { name: /Waiting for approval/ })).getByRole("status").textContent).toBe("Approved Dune: Part Two."));
      expect(document.activeElement).toBe(other);
    });

    it("says one decided elsewhere, and where that sent it", () => {
      const { then } = mount(true, two);
      then({ ...less, requests: [{ ...data.requests[0], status: "processing", server: "Radarr 2" }] });
      expect(within(waitingRow("Dune: Part Two")).getByText("Approved in Seerr. It went to Radarr 2.")).toBeDefined();
      expect(within(waitingRow("Dune: Part Two")).queryByRole("button")).toBeNull();
      then({ ...data, pending: 0, waiting: [], requests: [{ ...data.requests[0], status: "declined" }] });
      expect(within(waitingRow("Dune: Part Two")).getByText("Declined in Seerr.")).toBeDefined();
      expect(within(waitingRow("Andor")).getByText("No longer waiting in Seerr.")).toBeDefined();
    });

    it("keeps why it failed once the row says what became of it", async () => {
      acts(() => Response.json({ error: "Sam has already declined it" }, { status: 502 }));
      const { then } = mount(true, two);
      fireEvent.click(screen.getByRole("button", { name: "Approve Dune: Part Two" }));
      const why = "Seerr didn't approve Dune: Part Two: Sam has already declined it";
      expect((await screen.findByRole("alert")).textContent).toBe(why);
      then({ ...less, requests: [{ ...data.requests[0], status: "declined" }] });
      expect(waitingRow("Dune: Part Two").textContent).toContain(why);
      expect(waitingRow("Dune: Part Two").textContent).toContain("Declined");
    });

    it("may have been done where Seerr didn't answer in time", async () => {
      acts(() => Response.json({ error: "No answer in time, and it may have been done" }, { status: 502 }));
      mount(true, two);
      fireEvent.click(screen.getByRole("button", { name: "Approve Dune: Part Two" }));
      expect((await screen.findByRole("alert")).textContent).toBe("Seerr didn't answer in time, but may have approved Dune: Part Two.");
    });

    it("says how many more wait than are listed", () => {
      const { then } = mount(true, { ...two, pending: 25 });
      expect(screen.getByText("23 more are waiting in Seerr. They come up here as you decide on these.")).toBeDefined();
      then({ ...two, pending: 3 });
      expect(screen.getByText(/^1 more is waiting in Seerr\./)).toBeDefined();
      then({ ...two, pending: 1_137, totalRequests: 3_803 });
      screen.getByText("2 of 1,137");
      expect(screen.getAllByText("Waiting for approval")[0].parentElement!.textContent).toContain("1,137Approve");
      expect(screen.getByText("All requests").parentElement!.textContent).toContain("3,803");
    });
  });

  it("asks for the admin's own second factor where that's what is missing", () => {
    render(page(false, data, true));
    expect(screen.getByRole("link", { name: "Set up two-factor to approve here" }).getAttribute("href")).toBe("/account?section=sign-in");
    expect(screen.queryByRole("link", { name: /Turn on actions/ })).toBeNull();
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
    const here = { ...data.waiting[0], server: "Radarr", to: "0:", choose: true as const };
    const sent = { ...data.requests[1], server: "Sonarr", profile: "HD-1080p" };
    const placed: SeerrDetailData = { ...data, waiting: [here, { ...here, id: 9, title: "Andor", is4k: true as const, server: "Radarr 4K", to: "2:" }], requests: [here, sent] };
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
      const acted = answers({ action: () => Response.json({ ok: true, went: { server: "Radarr", profile: "Any" } }) });
      mount(true, placed);
      expect(screen.getByText("Radarr").parentElement!.textContent).toBe("Goes to Radarr");
      expect(screen.getByText("Series · Sam · went to Sonarr (HD-1080p)")).toBeDefined();
      // One press, held to where the row says. Where it went is Seerr's to say.
      fireEvent.click(screen.getByRole("button", { name: "Approve Dune: Part Two" }));
      await screen.findByText("Approved. It goes to Radarr (Any).");
      expect(acted()).toEqual([{ service: "seerr", action: "approve", id: 7, to: "0:", integration: "seerr" }]);
      expect(screen.queryByRole("dialog")).toBeNull();
    });

    it("can be chosen by keyboard: a server, one of its profiles, and Approve", async () => {
      const user = userEvent.setup();
      // The second server's profiles come when they're let.
      let answer = () => {};
      const second = new Promise<void>((resolve) => (answer = resolve));
      const acted = answers({ choices: async (url) => (url.searchParams.get("server") === "1" ? (await second, Response.json(choices(1))) : Response.json(choices(0))), action: () => Response.json({ ok: true, went: { server: "Radarr 2", profile: "HD-720p of 1" } }) });
      mount(true, placed);
      screen.getByRole("button", { name: "Change where Dune: Part Two goes" }).focus();
      await user.keyboard("{Enter}");
      const dialog = await screen.findByRole("dialog", { name: "Approve, and choose where it goes" });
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
      const said = await screen.findByText("Approved. It goes to Radarr 2 (HD-720p of 1).");
      expect(acted()).toEqual([{ service: "seerr", action: "approve", id: 7, server: 1, profile: 4, integration: "seerr" }]);
      expect(screen.queryByRole("dialog")).toBeNull();
      await waitFor(() => expect(document.activeElement).toBe(said));
    });

    it("goes back to its row on Escape, and approves nothing", async () => {
      const user = userEvent.setup();
      const acted = answers();
      mount(true, placed);
      await user.click(screen.getByRole("button", { name: "Change where Andor in 4K goes" }));
      await screen.findByRole("dialog");
      await user.keyboard("{Escape}");
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(document.activeElement).toBe(screen.getByRole("button", { name: "Change where Andor in 4K goes" }));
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

    it("has nothing left to approve once the request is decided elsewhere", async () => {
      const user = userEvent.setup();
      const acted = answers({ action: () => Response.json({ error: "Sam has already approved it, and it went to Radarr" }, { status: 502 }) });
      const { then } = mount(true, placed);
      await user.click(screen.getByRole("button", { name: "Change where Dune: Part Two goes" }));
      const dialog = await screen.findByRole("dialog");
      await within(dialog).findByRole("option", { name: "Any of 0 (default)" });
      await user.click(within(dialog).getByRole("button", { name: "Approve" }));
      const why = "Seerr didn't approve Dune: Part Two: Sam has already approved it, and it went to Radarr";
      await waitFor(() => expect(within(dialog).getByRole("alert").textContent).toBe(why));
      then({ ...placed, pending: 1, waiting: placed.waiting.slice(1), requests: [{ ...placed.waiting[0], status: "processing", server: "Radarr" }] });
      expect(within(dialog).getByRole("alert").textContent).toBe(why);
      expect(within(dialog).queryByRole("combobox")).toBeNull();
      expect(within(dialog).getAllByRole("button").map((b) => b.textContent)).toEqual(["Close"]);
      expect(document.activeElement?.textContent).toBe("Close");
      await user.keyboard("{Enter}");
      expect(screen.queryByRole("dialog")).toBeNull();
      await waitFor(() => expect(document.activeElement).toBe(screen.getByText(why)));
      expect(acted()).toHaveLength(1);
    });

    it("says one that goes nowhere, and nothing where Seerr doesn't", () => {
      mount(true, { ...data, waiting: [{ ...data.waiting[0], is4k: true, nowhere: true, choose: true }] });
      expect(screen.getByText("Goes nowhere: Seerr has no default 4K server for movies")).toBeDefined();
      expect(screen.getByRole("button", { name: "Approve Dune: Part Two in 4K" })).toBeDefined();
      expect(screen.getByRole("button", { name: "Choose where Dune: Part Two in 4K goes" })).toBeDefined();
      // With no server of its kind to choose, what to do.
      mount(true, { ...data, waiting: [{ ...data.waiting[0], id: 71, title: "Heat", is4k: true, nowhere: true }] });
      expect(screen.getByText("Goes nowhere: Seerr has no default 4K server for movies. Add one in Seerr's settings, under Services")).toBeDefined();
    });
  });

  it("says why it doesn't say where they go, and what's become of a server that was chosen", async () => {
    acts(() => Response.json({ ok: true, went: { nowhere: true } }));
    const { then } = mount(true, { ...data, serversUnread: true });
    expect(screen.getByText("Seerr didn't list its servers just now, so nothing here says where a request goes. Approve still sends it where Seerr would.")).toBeDefined();
    then({ ...data, waiting: [{ ...data.waiting[0], to: "", gone: true, choose: true }] });
    expect(screen.getByText("The server chosen for it isn't one Seerr has for movies now")).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Approve Dune: Part Two" }));
    await screen.findByText("Approved, but it went nowhere: Seerr has no default server for movies.");
    // Seerr's versions differ on where that goes.
    acts(() => Response.json({ ok: true, went: {} }));
    mount(true, { ...data, waiting: [{ ...data.waiting[0], id: 70, title: "Heat", to: "", gone: true, choose: true }] });
    fireEvent.click(screen.getByRole("button", { name: "Approve Heat" }));
    await screen.findByText("Approved, but see in Seerr where it went. The server chosen for it isn't one Seerr has for movies now.");
  });

  it("words seasons briefly", () => {
    expect(seasonsLabel([2])).toBe("Season 2");
    expect(seasonsLabel([1, 2])).toBe("Seasons 1 and 2");
    expect(seasonsLabel([1, 3, 5])).toBe("Seasons 1, 3 and 5");
    expect(seasonsLabel([1, 2, 3, 5])).toBe("Seasons 1–3 and 5");
  });
});
