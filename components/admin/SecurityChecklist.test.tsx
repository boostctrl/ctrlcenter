import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { ToastProvider } from "./Toast";
import { ConfirmProvider } from "./Confirm";
import SecurityChecklist from "./SecurityChecklist";

afterEach(() => vi.unstubAllGlobals());

// #737: each row leads to where it's set or explained.
describe("SecurityChecklist", () => {
  it("links each row to where it's fixed", async () => {
    const row = (id: string, title: string) => ({ id, level: "warn", title, detail: "" });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          rows: [
            row("https", "HTTPS"),
            row("proxy", "Reverse proxy"),
            row("secret", "Session secret"),
            row("totp", "Two-factor authentication"),
            row("credentials", "Stored credentials"),
            row("truenas", "TrueNAS"),
            row("unraid", "Unraid"),
            row("unknown", "Something new"),
            // What it found leads to each place (#1101).
            { ...row("everyone", "Signed-out visitors"), places: [{ title: "6 bookmarks", href: "/admin/bookmarks?filter=everyone", detail: "How." }, { title: "2 boards", links: [{ title: "Home", href: "/admin/boards?board=home" }, { title: "The den", href: "/admin/boards?board=den" }], detail: "How." }] },
          ],
        })
      )
    );
    render(
      <ToastProvider>
        <SecurityChecklist version={0} />
      </ToastProvider>
    );
    expect((await screen.findByRole("link", { name: "HTTPS" })).getAttribute("href")).toBe("/help/security#deployment");
    expect(screen.getByRole("link", { name: "Reverse proxy" }).getAttribute("href")).toBe("/help/security#deployment");
    const secret = screen.getByRole("link", { name: /^Session secret/ });
    expect(secret.getAttribute("href")).toBe("https://boostctrl.github.io/ctrlcenter/reference/environment/");
    expect(secret.getAttribute("target")).toBe("_blank");
    expect(screen.getByRole("link", { name: "Two-factor authentication" }).getAttribute("href")).toBe("/account?section=sign-in");
    expect(screen.getByRole("link", { name: "Stored credentials" }).getAttribute("href")).toBe("/admin/security#settings-card-stored-credentials");
    for (const name of ["TrueNAS", "Unraid"]) expect(screen.getByRole("link", { name }).getAttribute("href")).toBe("/admin/integrations");
    expect(screen.getByRole("link", { name: "Signed-out visitors" }).getAttribute("href")).toBe("/help/apps#apps-bookmarks-and-icons");
    expect(screen.getByRole("link", { name: "6 bookmarks" }).getAttribute("href")).toBe("/admin/bookmarks?filter=everyone");
    expect(screen.getByRole("link", { name: "The den" }).getAttribute("href")).toBe("/admin/boards?board=den");
    expect(screen.queryByRole("link", { name: "2 boards" })).toBeNull();
    // A row it doesn't know stays plain text.
    expect(screen.queryByRole("link", { name: "Something new" })).toBeNull();
    screen.getByText("Something new");
  });
});

// #1427: the cards under it moved down a thousand pixels as it came.
it("shows the rows its page came with, and those it reads after", async () => {
  const row = (title: string) => ({ id: title, level: "ok" as const, title, detail: "" });
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ rows: [row("HTTPS"), row("Sessions")] })));
  render(
    <ToastProvider>
      <SecurityChecklist given={[row("HTTPS")]} version={0} />
    </ToastProvider>
  );
  expect(screen.getAllByRole("listitem").map((li) => li.textContent)).toEqual(["HTTPS: OK."]);
  await screen.findByText("Sessions");
});

// #888: an old copy holding credentials in plaintext is deleted only when
// the admin presses its row's Delete and says yes.
describe("SecurityChecklist's old copies", () => {
  it("asks before deleting one, deletes that one, and reads the rows again", async () => {
    const copy = { id: "copy:config.v2.bak.yaml", level: "warn", title: "config.v2.bak.yaml", detail: "Holds 12 stored credentials in plaintext.", file: "config.v2.bak.yaml" };
    let deleted = false;
    const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(async (url) => {
      if (url === "/api/security/old-copies") {
        deleted = true;
        return Response.json({ ok: true });
      }
      return Response.json({ rows: deleted ? [] : [copy] });
    });
    vi.stubGlobal("fetch", fetchMock);
    render(
      <ToastProvider>
        <ConfirmProvider>
          <SecurityChecklist version={0} />
        </ConfirmProvider>
      </ToastProvider>
    );
    const button = await screen.findByRole("button", { name: "Delete config.v2.bak.yaml" });
    // No: nothing is deleted.
    fireEvent.click(button);
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Cancel" }));
    expect(fetchMock.mock.calls.some(([url]) => url === "/api/security/old-copies")).toBe(false);
    // Yes.
    fireEvent.click(button);
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog.textContent).toContain("Delete config.v2.bak.yaml?");
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Delete config.v2.bak.yaml" })).toBeNull());
    const call = fetchMock.mock.calls.find(([url]) => url === "/api/security/old-copies")!;
    expect(call[1]?.method).toBe("POST");
    expect(JSON.parse(String(call[1]?.body))).toEqual({ file: "config.v2.bak.yaml" });
  });
});

// #960: a copy's name wasn't a link, where the other rows' are, and its
// question didn't say which copy it was.
describe("SecurityChecklist's old copies' rows", () => {
  it("lead to how to go back to the copy, and say which it is before it's deleted", async () => {
    const rows = [
      { id: "copy:config.v2.bak.yaml", level: "warn", title: "config.v2.bak.yaml holds credentials in plain text", detail: "", file: "config.v2.bak.yaml" },
      { id: "copy:config.yaml.bak", level: "warn", title: "config.yaml.bak holds credentials in plain text", detail: "", file: "config.yaml.bak", fileFrom: "import" },
    ];
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ rows })));
    render(
      <ToastProvider>
        <ConfirmProvider>
          <SecurityChecklist version={0} />
        </ConfirmProvider>
      </ToastProvider>
    );
    const v2 = await screen.findByRole("link", { name: /^config\.v2\.bak\.yaml holds/ });
    expect(v2.getAttribute("href")).toBe("https://boostctrl.github.io/ctrlcenter/start/upgrading/#from-2x-to-30");
    const bak = screen.getByRole("link", { name: /^config\.yaml\.bak holds/ });
    expect(bak.getAttribute("href")).toBe("https://boostctrl.github.io/ctrlcenter/reference/files/#go-back-to-an-old-copy");
    expect(bak.getAttribute("target")).toBe("_blank");
    // Each row's id, for the Overview to land on.
    expect(bak.closest("li")?.id).toBe("checklist-row-copy-config-yaml-bak");
    fireEvent.click(screen.getByRole("button", { name: "Delete config.yaml.bak" }));
    expect((await screen.findByRole("alertdialog")).textContent).toContain("from before the last import, kept to go back to");
  });

  // Every one a 2.x copy: the row led to going back to config.yaml.bak.
  it("leads a row of 2.x copies alone to going back to 2.x", async () => {
    const rows = [
      { id: "copies", level: "warn", title: "2 old copies of the config hold credentials in plain text", detail: "", files: [
        { name: "config.v2.bak.2026-01-02.yaml", detail: "" },
        { name: "config.v2.bak.yaml", detail: "" },
      ] },
    ];
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ rows })));
    render(
      <ToastProvider>
        <ConfirmProvider>
          <SecurityChecklist version={0} />
        </ConfirmProvider>
      </ToastProvider>
    );
    const title = await screen.findByRole("link", { name: /^2 old copies of the config/ });
    expect(title.getAttribute("href")).toBe("https://boostctrl.github.io/ctrlcenter/start/upgrading/#from-2x-to-30");
  });

  // A copy kept before a save that couldn't keep what wasn't read was said
  // to be an import's.
  it("says a copy was kept before a save, where that was noted", async () => {
    const rows = [
      { id: "copies", level: "warn", title: "2 old copies of the config hold credentials in plain text", detail: "", files: [
        { name: "config.yaml.bak", from: "save", detail: "" },
        { name: "config.v2.bak.yaml", detail: "" },
      ] },
    ];
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ rows })));
    render(
      <ToastProvider>
        <ConfirmProvider>
          <SecurityChecklist version={0} />
        </ConfirmProvider>
      </ToastProvider>
    );
    fireEvent.click(await screen.findByRole("button", { name: "Delete config.yaml.bak" }));
    expect((await screen.findByRole("alertdialog")).textContent).toContain(
      "from before the last save that left out what CtrlCenter couldn't read in it, kept to go back to"
    );
  });

  it("puts several in one row, a line and a Delete each", async () => {
    const copies = {
      id: "copies",
      level: "warn",
      title: "2 old copies of the config hold credentials in plain text",
      detail: "Encrypting the stored credentials covers config.yaml alone.",
      files: [
        { name: "config.v2.bak.yaml", detail: "The 2.x config, kept on 2026-01-03 from the upgrade to 3.0 to go back to: 12 stored credentials in plain text." },
        { name: "config.yaml.bak", from: "upgrade", detail: "Kept on 2026-12-01 from before an upgrade rewrote it in a newer format: 1 stored credential in plain text." },
      ],
    };
    const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(async (url) =>
      url === "/api/security/old-copies" ? Response.json({ ok: true }) : Response.json({ rows: [copies] })
    );
    vi.stubGlobal("fetch", fetchMock);
    render(
      <ToastProvider>
        <ConfirmProvider>
          <SecurityChecklist version={0} />
        </ConfirmProvider>
      </ToastProvider>
    );
    const title = await screen.findByRole("link", { name: /^2 old copies of the config/ });
    expect(title.getAttribute("href")).toBe("https://boostctrl.github.io/ctrlcenter/reference/files/#go-back-to-an-old-copy");
    expect(title.closest("li")?.id).toBe("checklist-row-copies");
    expect(screen.getByRole("link", { name: /^config\.v2\.bak\.yaml/ }).getAttribute("href")).toBe("https://boostctrl.github.io/ctrlcenter/start/upgrading/#from-2x-to-30");
    screen.getByText(/^Kept on 2026-12-01 from before an upgrade/);
    fireEvent.click(screen.getByRole("button", { name: "Delete config.yaml.bak" }));
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog.textContent).toContain("from before the last upgrade that rewrote it");
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(fetchMock.mock.calls.some(([url]) => url === "/api/security/old-copies")).toBe(true));
    const call = fetchMock.mock.calls.find(([url]) => url === "/api/security/old-copies")!;
    expect(JSON.parse(String(call[1]?.body))).toEqual({ file: "config.yaml.bak" });
  });
});

// #888's try-out: cancelling "Confirm it's you" said it as an error, and a
// copy already deleted from another tab said it wasn't there.
describe("SecurityChecklist's old copies, from the try-out", () => {
  const copy = { id: "copy:config.yaml.bak", level: "warn", title: "config.yaml.bak holds credentials in plain text", detail: "", file: "config.yaml.bak" };
  const mount = (answer: () => Response) => {
    let gone = false;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url !== "/api/security/old-copies") return Response.json({ rows: gone ? [] : [copy] });
        const res = answer();
        if (res.status === 404) gone = true;
        return res;
      })
    );
    const onChange = vi.fn();
    render(
      <ToastProvider>
        <ConfirmProvider>
          <SecurityChecklist version={0} onChange={onChange} />
        </ConfirmProvider>
      </ToastProvider>
    );
    return onChange;
  };
  const press = async () => {
    fireEvent.click(await screen.findByRole("button", { name: "Delete config.yaml.bak" }));
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Delete" }));
  };

  it("says nothing when \"Confirm it's you\" is cancelled, and keeps the row", async () => {
    const onChange = mount(() => Response.json({ error: "Confirm it's you to continue", reauthRequired: true }, { status: 403 }));
    await press();
    await waitFor(() => expect((screen.getByRole("button", { name: "Delete config.yaml.bak" }) as HTMLButtonElement).disabled).toBe(false));
    expect(screen.queryByText(/Confirm it's you to continue/)).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("takes a copy deleted from another tab as done", async () => {
    const onChange = mount(() => Response.json({ error: "That copy isn't there" }, { status: 404 }));
    await press();
    expect(await screen.findByText("config.yaml.bak is already gone")).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole("button", { name: "Delete config.yaml.bak" })).toBeNull());
    expect(onChange).toHaveBeenCalled();
  });
});

