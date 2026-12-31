import { afterEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { ANSWER_MS, StatusProvider, StatusSummary, TileMark, useAppMark, useStatusHealth } from "./StatusProvider";
import { gatewayWarning } from "@/lib/status";
import { statusAnnouncementSchema } from "@/lib/schema";

function StatusDot({ id }: { id: string }) {
  const mark = useAppMark(id);
  return mark && <TileMark mark={mark} />;
}

function Said({ id }: { id: string }) {
  const mark = useAppMark(id);
  return mark && <p>{`${mark.label} | ${mark.title}`}</p>;
}

afterEach(() => vi.unstubAllGlobals());

// #917: a home tile's dot says the state in the status page's words, where
// it said "Online" and "Offline".
describe("an app tile's status dot", () => {
  it("says what the status page says, with the check's detail beside it", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          checkedAt: Date.now(),
          results: [
            { id: "plex", up: true, status: 401, ms: 20 },
            { id: "nas", up: false, status: null, ms: 5000, reason: "Timed out after 5s" },
            { id: "wiki", up: false, status: null, ms: 3, reason: "Connection refused" },
            { id: "db", up: true, status: 200, ms: 9, warning: "Certificate expires in 5 days" },
          ],
        })
      )
    );
    render(
      <StatusProvider who="member">
        {["plex", "nas", "wiki", "db"].map((id) => (
          <StatusDot key={id} id={id} />
        ))}
      </StatusProvider>
    );
    const plex = await screen.findByRole("img", { name: "Working, at its own sign-in page" });
    // The code and the reason are an admin's (#1183).
    expect(plex.getAttribute("title")).toBe("Working, at its own sign-in page · 20ms");
    expect(screen.getByRole("img", { name: "Not responding" }).getAttribute("title")).toBe("Not responding");
    expect(screen.getByRole("img", { name: "Unreachable" }).getAttribute("title")).toBe("Unreachable");
    expect(screen.getByRole("img", { name: "Working, Certificate expires in 5 days" })).toBeTruthy();
    expect(screen.queryByRole("img", { name: /Online|Offline/ })).toBeNull();
  });
});

// The try-out of #833: a tile said "Down" where its tooltip and its label said
// "Unreachable", and "Needs a look" where they said "Working".
it("any style but the dot says one word for a state, to see, to hear and to point at", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () =>
      Response.json({
        checkedAt: Date.now(),
        results: [
          { id: "plex", up: true, status: 200, ms: 20 },
          { id: "wiki", up: false, status: null, ms: 3, reason: "Connection refused" },
          { id: "nas", up: false, status: 500, ms: 3 },
          { id: "db", up: true, status: 200, ms: 9, warning: "Certificate expires in 5 days" },
          { id: "job", up: false, status: null, ms: 0, maintenance: true },
        ],
      })
    )
  );
  render(
    <StatusProvider style="border" who="admin">
      {["plex", "wiki", "nas", "db", "job"].map((id) => (
        <Said key={id} id={id} />
      ))}
    </StatusProvider>
  );
  await screen.findByText("Up | Up · HTTP 200 · 20ms");
  screen.getByText("Down: Unreachable | Down · Unreachable · Connection refused");
  screen.getByText("Down | Down · HTTP 500");
  screen.getByText("Needs a look: Certificate expires in 5 days | Needs a look · Certificate expires in 5 days");
  screen.getByText("Maintenance | Maintenance");
});

// The try-out of #1486: an app under maintenance that still answered had a
// green dot and no word of it.
describe("an app that still answers during its maintenance", () => {
  const show = async (who: "admin" | "member" | "visitor", style?: "border") => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          checkedAt: Date.now(),
          results: [
            { id: "plex", up: true, status: 200, ms: 20, planned: true },
            { id: "db", up: true, status: 200, ms: 9, planned: true, warning: "Certificate expires in 5 days" },
          ],
        })
      )
    );
    const { container, unmount } = render(
      <StatusProvider who={who} style={style}>
        <Said id="plex" />
        <Said id="db" />
      </StatusProvider>
    );
    await screen.findAllByText(/\|/);
    const said = [...container.querySelectorAll("p")].map((p) => p.textContent);
    unmount();
    return said;
  };

  it("says so as when it's down, and that it's working", async () => {
    expect(await show("admin")).toEqual([
      "Under maintenance, working | Under maintenance, working · HTTP 200 · 20ms",
      "Under maintenance, working, Certificate expires in 5 days | Under maintenance, working · Certificate expires in 5 days",
    ]);
    expect(await show("member", "border")).toEqual([
      "Maintenance: Working | Maintenance · Working · 20ms",
      "Maintenance: Working, Certificate expires in 5 days | Maintenance · Working · Certificate expires in 5 days",
    ]);
  });

  // #1527: one no check answers for had no mark at all.
  it("is said of an app that isn't monitored too, and to a visitor of neither", async () => {
    const show = (who: "member" | "visitor", style?: "border") => {
      vi.stubGlobal("fetch", vi.fn(async () => Response.json({ checkedAt: Date.now(), results: [{ id: "plex", up: true, status: 200, ms: 20 }], planned: ["notes"] })));
      return render(
        <StatusProvider who={who} style={style}>
          <Said id="plex" />
          <Said id="notes" />
        </StatusProvider>
      );
    };
    const dot = show("member");
    await screen.findByText("Under maintenance | Under maintenance");
    dot.unmount();
    const border = show("member", "border");
    await screen.findByText("Maintenance | Maintenance");
    border.unmount();
    // Under View as, which asks as the admin.
    show("visitor");
    await screen.findByText("Working | Working");
    expect(screen.queryByText(/aintenance/)).toBeNull();
  });

  // Under View as, too, which asks as the admin.
  it("says nothing of it to a visitor, who isn't told which apps a window holds", async () => {
    expect(await show("visitor")).toEqual(["Working | Working", "Working, Certificate expires in 5 days | Working · Certificate expires in 5 days"]);
  });
});

// #1071 put a keyword or JSON check's miss in the dot's tooltip, over the
// code, for everyone: what the household sees there is #1075's question.
describe("a down dot's tooltip", () => {
  const stub = () =>
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          checkedAt: Date.now(),
          results: [
            { id: "wiki", up: false, status: 200, ms: 30, reason: "Keyword not found" },
            { id: "nas", up: false, status: null, ms: 3, reason: "Connection refused" },
          ],
        })
      )
    );
  const dots = (who?: "admin" | "member") =>
    render(
      <StatusProvider who={who}>
        <StatusDot id="wiki" />
        <StatusDot id="nas" />
      </StatusProvider>
    );

  it("gives an admin the reason over the code", async () => {
    stub();
    dots("admin");
    expect((await screen.findByRole("img", { name: "Not working" })).getAttribute("title")).toBe("Not working · Keyword not found");
    expect(screen.getByRole("img", { name: "Unreachable" }).getAttribute("title")).toBe("Unreachable · Connection refused");
  });

  // #1191: the words the Status page gives them, and nothing of the check.
  it("tells a visitor of a warning without its code", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ checkedAt: Date.now(), results: [{ id: "wiki", up: true, status: 502, ms: 5, warning: gatewayWarning(502) }] }))
    );
    dots();
    const dot = await screen.findByRole("img", { name: "Working, The app behind its proxy isn't responding" });
    expect(dot.getAttribute("title")).toBe("Working · The app behind its proxy isn't responding");
  });

  // A member's too (#1183), under View as as well, which asks as the admin.
  it.each(["member", undefined] as const)("gives anyone else (%s) the plain words alone", async (who) => {
    stub();
    dots(who);
    expect((await screen.findByRole("img", { name: "Not working" })).getAttribute("title")).toBe("Not working");
    expect(screen.getByRole("img", { name: "Unreachable" }).getAttribute("title")).toBe("Unreachable");
  });
});

// The review of #819: the Status page and the wall screen said since when
// something was down, and a board's own status line, from the same poll,
// still said only "Old NAS is down".
describe("a board's status line", () => {
  const answer = (results: object[]) => vi.stubGlobal("fetch", vi.fn(async () => Response.json({ checkedAt: Date.now(), results })));
  const APPS = [
    { id: "plex", name: "Plex" },
    { id: "nas", name: "Old NAS" },
  ];

  it("says since when, in the Status page's words", async () => {
    answer([
      { id: "plex", up: true, status: 200, ms: 5 },
      { id: "nas", up: false, status: null, ms: 3, downSince: Date.now() - (2 * 60 + 3) * 60_000 },
    ]);
    render(
      <StatusProvider>
        <StatusSummary apps={APPS} />
      </StatusProvider>
    );
    const line = await screen.findByRole("link");
    // "down" once (#819's second try-out: "Old NAS is down · Down since"),
    // and a duration on one line.
    expect(line.textContent).toMatch(/^Old NAS is down\u00a0· since .+, for\u00a02h\u00a03m/);
  });

  // #1332: the header card had an empty strip.
  it("says it can't check when nothing answers, in the header card and on a card of its own", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 500 })));
    for (const variant of ["row", "card"] as const) {
      const { unmount } = render(
        <StatusProvider>
          <StatusSummary apps={APPS} variant={variant} />
        </StatusProvider>
      );
      expect((await screen.findByRole("link")).textContent, variant).toMatch(/^Can’t check the apps right now/);
      unmount();
    }
    // An incident the admin posted is said all the same, as on the Status page.
    const incident = statusAnnouncementSchema.parse({ id: "wifi", kind: "incident", title: "The Wi-Fi is down", body: "" });
    render(
      <StatusProvider incidents={[incident]}>
        <StatusSummary apps={APPS} />
      </StatusProvider>
    );
    expect((await screen.findByRole("link")).textContent).toMatch(/^The Wi-Fi is down/);
  });

  it("names the one down longest when several are, and says nothing of since when unmarked", async () => {
    answer([
      { id: "plex", up: false, status: 502, ms: 5, downSince: Date.now() - 10 * 60_000 },
      { id: "nas", up: false, status: null, ms: 3, downSince: Date.now() - 65 * 60_000 },
      { id: "wiki", up: true, status: 200, ms: 3 },
    ]);
    const { unmount } = render(
      <StatusProvider>
        <StatusSummary apps={[...APPS, { id: "wiki", name: "Wiki" }]} />
      </StatusProvider>
    );
    expect((await screen.findByRole("link")).textContent).toMatch(/^Plex and Old NAS are down\u00a0· Old NAS the longest, since .+, for\u00a01h\u00a05m/);
    unmount();
    answer([{ id: "nas", up: false, status: null, ms: 3 }]);
    render(
      <StatusProvider>
        <StatusSummary apps={APPS} />
      </StatusProvider>
    );
    expect((await screen.findByRole("link")).textContent).toMatch(/^Old NAS is down(Uptime|$)/);
  });

  // #833: a status card's line is marked as a tile is, by the styles that are
  // drawn on a card; the header card's, one part of a card, keeps its dot.
  it("takes the boards' style on a card of its own", async () => {
    answer([{ id: "nas", up: false, status: null, ms: 3 }]);
    for (const [style, variant, marked] of [
      ["border", "card", true],
      ["bar", "card", true],
      ["pill", "card", false],
      ["ring", "card", false],
      ["border", "row", false],
    ] as const) {
      const { unmount } = render(
        <StatusProvider style={style}>
          <StatusSummary apps={APPS} variant={variant} />
        </StatusProvider>
      );
      const line = await screen.findByRole("link");
      expect(line.classList.contains(`state-${style}`), `${style} ${variant}`).toBe(marked);
      expect(line.classList.contains("state-is-down"), `${style} ${variant}`).toBe(marked);
      expect(line.querySelector(":scope > .rounded-full, :scope > span")!.classList.contains("hidden"), `${style} ${variant}`).toBe(marked);
      unmount();
    }
  });

  // #819's second try-out: with only a warning, the line said "All systems
  // operational" by a green dot, while the wall named it and its tile was
  // amber.
  // The review of #819's second round: held to the wall's two lines, it
  // said "2 apps are down" of two ordinary names (#917).
  it("names what's down, as many as there's room for", async () => {
    answer([
      { id: "ha", up: false, status: null, ms: 3 },
      { id: "cloud", up: false, status: 502, ms: 5 },
      { id: "plex", up: true, status: 200, ms: 5 },
    ]);
    render(
      <StatusProvider>
        <StatusSummary apps={[{ id: "ha", name: "Home Assistant" }, { id: "cloud", name: "Nextcloud" }, { id: "plex", name: "Plex" }]} />
      </StatusProvider>
    );
    expect((await screen.findByRole("link")).textContent).toMatch(/^Home Assistant and Nextcloud are down/);
  });

  it("names a warning, by an amber dot that doesn't pulse", async () => {
    answer([
      { id: "plex", up: true, status: 200, ms: 5, warning: "Its proxy answered HTTP 502: the app behind it isn't responding" },
      { id: "nas", up: true, status: 200, ms: 3 },
    ]);
    render(
      <StatusProvider>
        <StatusSummary apps={APPS} />
      </StatusProvider>
    );
    const line = await screen.findByRole("link");
    expect(line.textContent).toMatch(/^Plex needs a look/);
    expect(line.querySelector(".bg-status-warning-mark")).toBeTruthy();
    expect(line.querySelector(".animate-ping, [class*='animate-ping']")).toBeNull();
  });

  // #916: "All systems operational", with a drive failing.
  it("says what's wrong with an integration, to an admin, and leads to it", async () => {
    const sent = (down: boolean, integrations?: object) =>
      vi.stubGlobal("fetch", vi.fn(async () => Response.json({ checkedAt: Date.now(), results: [{ id: "plex", up: true, status: 200, ms: 5 }, { id: "nas", up: !down, status: null, ms: 3 }], integrations })));
    const line = async (who: "admin" | "member" | "visitor", some = false) => {
      const { unmount } = render(
        <StatusProvider who={who}>
          <StatusSummary apps={APPS} some={some} />
        </StatusProvider>
      );
      const link = await screen.findByRole("link");
      const is = { text: link.textContent!, href: link.getAttribute("href"), amber: link.querySelector(".bg-status-warning-mark") !== null };
      unmount();
      return is;
    };
    const one = { count: 1, name: "Scrutiny", how: "broken" };
    sent(false, one);
    expect(await line("admin")).toEqual({ text: "Scrutiny needs fixingIntegrations", href: "/admin/integrations?show=problems", amber: true });
    // Under View as, which asks as the admin.
    for (const who of ["member", "visitor"] as const) expect(await line(who)).toMatchObject({ text: expect.stringMatching(/^All systems operational/), href: "/status" });
    // A card about some of the apps speaks of those.
    expect((await line("admin", true)).text).toMatch(/^Both apps are up/);
    // Beside what else there is to say, not in place of it.
    sent(true, { count: 3, how: "broken" });
    expect(await line("admin")).toEqual({ text: "Old NAS is down\u00a0· 3\u00a0integrations need fixingUptime & outages", href: "/status", amber: false });
    sent(false);
    expect((await line("admin")).text).toMatch(/^All systems operational/);
  });
});

// #819's second try-out: the wall's ring couldn't tell a slow first answer
// from none, nor an old answer from a new one.
describe("how the asking goes", () => {
  function Health() {
    const { at, failing } = useStatusHealth();
    return <p>{`${at === null ? "never" : "answered"} ${failing ? "failing" : "fine"}`}</p>;
  }
  it("says when it last had an answer, and whether the last ask failed", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 500 })));
    const { unmount } = render(
      <StatusProvider>
        <Health />
      </StatusProvider>
    );
    expect(await screen.findByText("never failing")).toBeTruthy();
    unmount();
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ checkedAt: Date.now(), results: [] })));
    render(
      <StatusProvider>
        <Health />
      </StatusProvider>
    );
    expect(await screen.findByText("answered fine")).toBeTruthy();
  });

  // The review of #819: a request that hung was only ever let go by the
  // next ask, which isn't a failure, so the wall said "Checking the apps…"
  // for good.
  it("takes an answer that doesn't come as none", async () => {
    vi.useFakeTimers();
    try {
      vi.stubGlobal(
        "fetch",
        vi.fn(
          (_url: string, init: RequestInit) =>
            new Promise((_, reject) => init.signal!.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError"))))
        )
      );
      render(
        <StatusProvider>
          <Health />
        </StatusProvider>
      );
      await act(async () => void (await vi.advanceTimersByTimeAsync(ANSWER_MS - 1)));
      expect(screen.getByText("never fine")).toBeTruthy();
      await act(async () => void (await vi.advanceTimersByTimeAsync(1)));
      expect(screen.getByText("never failing")).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });
});
