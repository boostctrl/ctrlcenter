import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ToastProvider } from "./Toast";
import { ConfirmProvider } from "./Confirm";

// The importer and the earlier versions have their own tests.
vi.mock("./ImportFrom", () => ({ default: () => null }));
vi.mock("./EarlierVersions", () => ({ default: () => null }));
const downloaded: string[] = [];
vi.mock("@/lib/download", () => ({ downloadJson: (name: string) => downloaded.push(name) }));

const { default: Backup, backupName } = await import("./Backup");

// What the server answers: what the file would bring back, asked first, then
// the import itself.
const PREVIEW = "/api/config/restore/preview";
const answers = (imported: () => Response, brings: string[] = []) => vi.fn(async (url: string, init?: RequestInit) => (void init, url === PREVIEW ? Response.json({ brings }) : imported()));

afterEach(() => {
  vi.unstubAllGlobals();
  downloaded.length = 0;
});

// #736: the Backup page says what an export holds, that it's done, and that
// a copy of the data folder needs its key.
describe("Backup", () => {
  it("says the export is done, and what it holds", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ apps: [] })));
    render(
      <ToastProvider>
        <ConfirmProvider>
          <Backup />
        </ConfirmProvider>
      </ToastProvider>
    );
    screen.getByText(/announcements, themes, accounts and their preferences, incident notes/);
    screen.getByText(/Backing up the data folder instead\?/);
    expect(screen.queryByText(/Asks you to confirm your password/)).toBeNull();
    await user.click(screen.getByRole("button", { name: "Export" }));
    expect(downloaded).toEqual([expect.stringMatching(/^ctrlcenter-config-\d{4}-\d{2}-\d{2}\.json$/)]);
    await screen.findByText(`Exported as ${downloaded[0]}`);
  });

  // Only the server's log said it (#1386).
  it("keeps what an export or an import left out on the page", async () => {
    const user = userEvent.setup();
    const words = "One image was left out, as empty or too large: a.png.";
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ apps: [] }, { headers: { "X-Left-Out": encodeURIComponent(words) } })));
    window.sessionStorage.setItem("ctrlcenter:config-import-left", "2 images were left out, as empty or too large: b.png and c.png.");
    render(
      <ToastProvider>
        <ConfirmProvider>
          <Backup />
        </ConfirmProvider>
      </ToastProvider>
    );
    await screen.findByText(/b\.png and c\.png\.$/);
    expect(window.sessionStorage.length).toBe(0);
    await user.click(screen.getByRole("button", { name: "Export" }));
    await screen.findByText(words);
  });

  // #787: dated, so backups don't overwrite each other.
  it("dates the file in the browser's zone, or the one given", () => {
    const at = new Date("2026-12-07T03:00:00Z");
    expect(backupName(at, "UTC")).toBe("ctrlcenter-config-2026-12-07.json");
    expect(backupName(at, "America/Chicago")).toBe("ctrlcenter-config-2026-12-06.json");
    // The one to lock away says so.
    expect(backupName(at, "UTC", true)).toBe("ctrlcenter-config-2026-12-07-with-secrets.json");
  });

  // #1338: what a proxy says is a page of its own, and only "Import failed"
  // came of it.
  it("says it was the reverse proxy that refused a file as too large", async () => {
    const user = userEvent.setup();
    const sent: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        sent.push(url);
        return url === PREVIEW ? Response.json({ brings: [] }) : new Response("<html>413 Request Entity Too Large</html>", { status: 413 });
      })
    );
    render(
      <ToastProvider>
        <ConfirmProvider>
          <Backup />
        </ConfirmProvider>
      </ToastProvider>
    );
    await user.upload(screen.getByLabelText("Import configuration file"), new File([JSON.stringify({ apps: [] })], "c.json", { type: "application/json" }));
    await user.click(await screen.findByRole("button", { name: "Replace configuration" }));
    await screen.findByText(/^The reverse proxy in front of CtrlCenter refused the file as too large\./);
    expect(sent).toEqual([PREVIEW, "/api/config/restore"]);
  });

  it.each([['{"hello":"world"}'], ["[]"], ["null"], ['"apps"']])("asks nothing about a file that isn't a backup, %s", async (text) => {
    const user = userEvent.setup();
    const send = vi.fn();
    vi.stubGlobal("fetch", send);
    render(
      <ToastProvider>
        <ConfirmProvider>
          <Backup />
        </ConfirmProvider>
      </ToastProvider>
    );
    send.mockClear();
    await user.upload(screen.getByLabelText("Import configuration file"), new File([text], "c.json", { type: "application/json" }));
    await screen.findByText(/^That file isn't one of CtrlCenter's backups/);
    expect(screen.queryByRole("button", { name: "Replace configuration" })).toBeNull();
    expect(send).not.toHaveBeenCalled();
  });

  // #960: the question said the config is saved as config.yaml.bak, not that
  // it takes the place of the copy the Security checklist may be about.
  it("says an import's copy takes the place of the one there", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("fetch", answers(() => Response.json({})));
    render(
      <ToastProvider>
        <ConfirmProvider>
          <Backup />
        </ConfirmProvider>
      </ToastProvider>
    );
    await user.upload(screen.getByLabelText("Import configuration file"), new File([JSON.stringify({ apps: [] })], "c.json", { type: "application/json" }));
    expect((await screen.findByRole("alertdialog")).textContent).toContain(
      "under Earlier versions on this page, and beside the config file as config.yaml.bak, with what's on your to-do lists as todo.bak, in place of any copies kept there before"
    );
  });

  // #1438: it said "What was here before is in config.yaml.bak", which has no
  // lists, once they had been replaced.
  it("says an import replaces what's on the to-do lists, and where they were kept", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("fetch", answers(() => Response.json({ keptLists: true })));
    render(
      <ToastProvider>
        <ConfirmProvider>
          <Backup />
        </ConfirmProvider>
      </ToastProvider>
    );
    const file = { apps: [], outageNotes: [{}], todoLists: { shopping: [], chores: [] } };
    await user.upload(screen.getByLabelText("Import configuration file"), new File([JSON.stringify(file)], "c.json", { type: "application/json" }));
    expect((await screen.findByRole("alertdialog")).textContent).toContain(
      "It also brings back 1 incident note and what was on 2 to-do lists, in place of what's on them now."
    );
    await user.click(screen.getByRole("button", { name: "Replace configuration" }));
    await waitFor(() =>
      expect(window.sessionStorage.getItem("ctrlcenter:config-imported")).toMatch(/What was here before, where the file changed it, is at the top of Earlier versions, and in config\.yaml\.bak, with its to-do lists in todo\.bak\.$/)
    );
    window.sessionStorage.clear();
  });

  it("lists who'd get in and what they could do before the yes, asked without the pictures", async () => {
    const user = userEvent.setup();
    const fetched = answers(() => Response.json({}), ["An account comes back: Ana. It can sign in with the password it had.", "Actions are turned on for Sonarr."]);
    vi.stubGlobal("fetch", fetched);
    render(
      <ToastProvider>
        <ConfirmProvider>
          <Backup />
        </ConfirmProvider>
      </ToastProvider>
    );
    const file = { apps: [], uploads: { "a.png": "AAAA" }, fontFiles: { f: "BBBB" }, todoLists: { chores: [] } };
    await user.upload(screen.getByLabelText("Import configuration file"), new File([JSON.stringify(file)], "c.json", { type: "application/json" }));
    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "An account comes back: Ana. It can sign in with the password it had.",
      "Actions are turned on for Sonarr.",
    ]);
    // Read out with the question, as its description.
    const described = dialog.getAttribute("aria-describedby")!.split(" ").map((id) => document.getElementById(id)!.textContent);
    expect(described).toEqual([expect.stringContaining("config.yaml.bak"), expect.stringMatching(/Actions are turned on for Sonarr\.$/)]);
    expect(fetched.mock.calls).toHaveLength(1);
    expect(JSON.parse(String(fetched.mock.calls[0][1]?.body))).toEqual({ apps: [] });
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(fetched.mock.calls).toHaveLength(1);
  });

  it("says what's wrong with a file before asking about it", async () => {
    const user = userEvent.setup();
    const fetched = vi.fn(async (url: string) => (void url, Response.json({ error: "That doesn't look like a valid ctrlcenter config file." }, { status: 400 })));
    vi.stubGlobal("fetch", fetched);
    render(
      <ToastProvider>
        <ConfirmProvider>
          <Backup />
        </ConfirmProvider>
      </ToastProvider>
    );
    await user.upload(screen.getByLabelText("Import configuration file"), new File([JSON.stringify({ apps: 4 })], "c.json", { type: "application/json" }));
    await screen.findByText("That doesn't look like a valid ctrlcenter config file.");
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(fetched.mock.calls.map(([url]) => url)).toEqual([PREVIEW]);
  });

  // #1400: "Config imported" was gone within a second, and the page that
  // came back said nothing.
  it("says what an import brought, once, on the page that comes back", async () => {
    window.sessionStorage.setItem("ctrlcenter:config-imported", "Imported c.json: 2 apps");
    const page = (
      <ToastProvider>
        <ConfirmProvider>
          <Backup />
        </ConfirmProvider>
      </ToastProvider>
    );
    render(page).unmount();
    expect(window.sessionStorage.length).toBe(0);
    window.sessionStorage.setItem("ctrlcenter:config-imported", "Imported c.json: 2 apps");
    render(page);
    await screen.findByText("Imported c.json: 2 apps");
  });
});
