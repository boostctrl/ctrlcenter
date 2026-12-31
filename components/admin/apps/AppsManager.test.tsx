import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { appItemSchema, boardSchema, integrationSchema, widgetInstanceSchema, type AppItem, type Board, type Integration, type WidgetInstance } from "@/lib/schema";
import { ToastProvider } from "../Toast";
import { ConfirmProvider } from "../Confirm";
import { useItems } from "../useAdminData";
import { useGroups } from "../useGroups";
import { SAVE_DELAY_MS } from "../editor/useItemEditor";

vi.mock("@/components/PrefsProvider", async (original) => ({
  ...(await original<typeof import("@/components/PrefsProvider")>()),
  useLookPrefs: () => ({ surfaceIsLight: false }),
  useLocalePrefs: () => ({ timezone: "UTC" }),
}));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  useRouter: () => ({ push: () => {}, refresh: () => {}, replace: () => {} }),
}));
// The page asks the admin frame to hold a link while an editor has work in
// it; on its own there is no frame.
// Where a message's button leads, which there is the router's to follow.
const followed: string[] = [];
vi.mock("../AdminContext", () => ({ useLeaveGuard: () => {}, useFollow: () => (href: string) => void followed.push(href) }));

const { default: AppsManager } = await import("./AppsManager");

// The Apps page and its in-place editor (#585).
const app = (over: Partial<AppItem> & { id: string; name: string }) =>
  appItemSchema.parse({ url: `https://${over.id}.example.com`, ...over });
const plex = app({ id: "plex", name: "Plex" });
const nas = app({ id: "nas", name: "NAS" });
const wiki = app({ id: "wiki", name: "Wiki" });

// The integrations set up, for the services found (#543).
let integrations: Integration[] = [];
// What the integrations say, as /api/monitor gives it.
let monitor: object[] = [];
// And what the apps' own checks got, as /api/status does.
let checked: object[] = [];
// The groups there, and whether status checks are on, for a test that needs
// them.
let groupsThere: { id: string; name: string }[] = [];
let checksOn = false;
// The boards and their cards, for an app that's on none (#1521).
let site: { boards: Board[]; widgets: WidgetInstance[] } = { boards: [], widgets: [] };
function Harness({ apps, edit, section, add, checks = checksOn }: { apps: AppItem[]; edit?: string; section?: string; add?: string; checks?: boolean }) {
  const items = useItems(apps, []);
  const groupsState = useGroups(groupsThere);
  return (
    <AppsManager
      items={items}
      groupsState={groupsState}
      statusChecksEnabled={checks}
      statusInterval={5}
      confirmations={2}
      integrations={integrations}
      {...site}
      initialEdit={edit}
      initialSection={section}
      initialAdd={add}
    />
  );
}
const tree = (apps: AppItem[], edit?: string, section?: string, add?: string) => (
  <ToastProvider>
    <ConfirmProvider>
      <Harness apps={apps} edit={edit} section={section} add={add} />
    </ConfirmProvider>
  </ToastProvider>
);
const mount = (apps: AppItem[] = [plex, nas, wiki], edit?: string, section?: string, add?: string) => render(tree(apps, edit, section, add));

// What was sent, oldest first, and how the next save answers.
let sent: { url: string; method: string; body: Record<string, unknown> }[];
let respond: (url: string, method: string, body: Record<string, unknown>) => Response | Promise<Response>;

// The app the server would hand back for what was sent, over what it was sent
// from (a null clears a field).
const stored = (id: string, { was, ...body }: Record<string, unknown>) =>
  appItemSchema.parse(Object.fromEntries(Object.entries({ ...(was as object), id, ...body }).filter(([, v]) => v !== null)));
// The editor's footer Close (its header has the same, as an icon).
const close = (editor: HTMLElement) => within(editor).getAllByRole("button", { name: "Close" }).at(-1)!;

const list = () => screen.getByRole("region", { name: "Apps" });
const rowNames = () =>
  within(list())
    .getAllByRole("button", { name: /^Edit / })
    .map((b) => b.getAttribute("aria-label")!.slice(5));
const editorOf = (name: string) => screen.getByRole("region", { name });
// The whole row an app's button sits in: its name, subtitle and tags.
const rowOf = (name: string) => screen.getByRole("button", { name: `Edit ${name}` }).closest<HTMLElement>("[data-row]")!;
const puts = () => sent.filter((s) => s.method === "PUT");

// The icons the sets have, by a thing's name, and how the server answers for
// one (#1370).
let icons: Record<string, string> = {};
let iconAnswer: (names: string[]) => Response | Promise<Response>;

let broughtIntoView: string[];
beforeEach(() => {
  sent = [];
  window.sessionStorage.clear();
  // jsdom has no decode(): each icon loads.
  Object.defineProperty(HTMLImageElement.prototype, "decode", { value: () => Promise.resolve(), configurable: true });
  icons = {};
  iconAnswer = (names) => Response.json({ icons: names.map((name) => icons[name] ?? "") });
  integrations = [];
  // jsdom scrolls nothing.
  broughtIntoView = [];
  Element.prototype.scrollIntoView = function (this: Element) {
    broughtIntoView.push(this.textContent ?? "");
  };
  respond = (url, _method, body) => Response.json(stored(url.split("/").pop() === "apps" ? "new1" : url.split("/").pop()!, body));
  window.history.replaceState(null, "", "/admin/apps");
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  );
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      // The group list's refresh hasn't come back yet.
      if (url === "/api/groups") return new Promise<Response>(() => {});
      if (url === "/api/monitor") return Response.json(monitor);
      if (url === "/api/status") return Response.json({ checkedAt: 0, results: checked });
      if (method === "GET") return Response.json({});
      const body = init?.body ? JSON.parse(String(init.body)) : {};
      if (url === "/api/setup/icons") return iconAnswer(body.names);
      sent.push({ url, method, body });
      return respond(url, method, body);
    })
  );
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

// #934: the group column said "None" where the filter says "No group", and
// an app not checked was said twice.
describe("Apps: the list's words", () => {
  afterEach(() => {
    groupsThere = [];
    checksOn = false;
  });

  // #1087: each group was a Tab stop of its own, with no arrow keys.
  it("makes Show one group one Tab stop, on the group shown, with the arrows between them", async () => {
    const user = userEvent.setup();
    groupsThere = [{ id: "media", name: "Media" }];
    mount([app({ id: "plex", name: "Plex", group: "media" }), nas]);
    const row = screen.getByRole("group", { name: "Show one group" });
    const stops = () => within(row).getAllByRole("button").filter((b) => b.tabIndex === 0).map((b) => b.textContent);
    expect(stops()).toEqual(["All 2"]);
    within(row).getByRole("button", { name: "All 2" }).focus();
    await user.keyboard("{ArrowRight}");
    expect(document.activeElement).toBe(within(row).getByRole("button", { name: "Media 1" }));
    await user.keyboard("{End}");
    expect(document.activeElement).toBe(within(row).getByRole("button", { name: "No group 1" }));
    await user.keyboard("{ArrowRight}");
    expect(document.activeElement).toBe(within(row).getByRole("button", { name: "All 2" }));
    // Moving doesn't filter; Enter does, and the stop follows it.
    expect(rowNames()).toHaveLength(2);
    await user.keyboard("{ArrowLeft}{Enter}");
    expect(rowNames()).toEqual(["NAS"]);
    expect(stops()).toEqual(["No group 1"]);
  });

  it("names an app in no group as the filter does", () => {
    groupsThere = [{ id: "media", name: "Media" }];
    mount([app({ id: "plex", name: "Plex", group: "media" }), nas]);
    expect(rowOf("NAS").textContent).toContain("No group");
    expect(rowOf("NAS").textContent).not.toContain("None");
  });

  it("says an app isn't checked once where the status column says it", () => {
    checksOn = true;
    mount([app({ id: "nas", name: "NAS", monitor: false })]);
    // The chip shows only where the column's words don't.
    expect(within(rowOf("NAS")).getByText("Not monitored").parentElement?.className).toContain("@[30rem]:hidden");
    expect(within(rowOf("NAS")).getByText("Not checked")).toBeTruthy();
  });
});

describe("Apps: editing in place (#585)", () => {
  it("opens the row that was pressed into an editor, in the list, with its sections", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "Edit NAS" }));
    const editor = editorOf("Edit NAS");
    // In the list, between the rows around it.
    expect(list().contains(editor)).toBe(true);
    expect(rowNames()).toEqual(["Plex", "Wiki"]);
    expect(within(editor).getAllByRole("tab").map((t) => t.textContent)).toEqual([
      "Detailsnas.example.com",
      "VisibilityEveryone",
      "MonitoringHTTP · checks are off",
      "FiguresNone",
      "Wake-on-LANOff",
    ]);
    expect(within(editor).getByLabelText<HTMLInputElement>("Name").value).toBe("NAS");
    // The keyboard is on the editor, not in the name, which the next key
    // would change (#1386), and the address names the app (rule 9).
    expect(document.activeElement).toBe(editor);
    expect(window.location.search).toBe("?edit=nas");
  });

  it("saves a change by itself after a pause, and marks the row Saved once closed (rule 4)", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "Edit NAS" }));
    await user.type(within(editorOf("Edit NAS")).getByLabelText("Subtitle"), "TrueNAS");
    expect(puts()).toHaveLength(0);
    await waitFor(() => expect(puts()).toHaveLength(1), { timeout: 2000 });
    expect(puts()[0]).toMatchObject({ url: "/api/apps/nas", body: { subtitle: "TrueNAS", was: { name: "NAS", subtitle: "" } } });
    // What was changed, and no more (#1529).
    expect(Object.keys(puts()[0].body)).toEqual(["subtitle", "was"]);
    await within(editorOf("Edit NAS")).findByText("Saved");

    await user.click(close(editorOf("Edit NAS")));
    expect(screen.queryByRole("region", { name: "Edit NAS" })).toBeNull();
    expect(rowOf("NAS").textContent).toContain("TrueNAS");
    within(rowOf("NAS")).getByText("Saved");
    // Rule 6: the keyboard is back on the row that was open.
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Edit NAS" }));
    expect(rowNames()).toEqual(["Plex", "NAS", "Wiki"]);
  });

  // #720: every signed-in account, and no signed-out visitor.
  it("offers Members among who sees it, and says a signed-out kiosk won't show it", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "Edit NAS" }));
    const editor = editorOf("Edit NAS");
    await user.click(within(editor).getByRole("tab", { name: /^Visibility/ }));
    const radios = within(editor).getAllByRole("radio");
    expect(radios.map((r) => r.closest("label")!.firstElementChild!.nextElementSibling!.firstChild!.textContent)).toEqual([
      "Everyone",
      "Members",
      "Admins and the people you choose",
      "Admins only",
    ]);
    const members = within(editor).getByRole("radio", { name: /^Members/ });
    expect(members.closest("label")!.textContent).toContain("a wall tablet or kiosk that isn't signed in won't show it");
    await user.click(members);
    expect(within(editor).getByRole("tab", { name: /^Visibility/ }).textContent).toBe("VisibilityMembers");
    await user.click(within(editor).getByRole("button", { name: "Save now" }));
    expect(puts().at(-1)).toMatchObject({ url: "/api/apps/nas", body: { private: true, audience: { members: true } } });
  });

  it("saves at once on Save now, and on Ctrl+S", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "Edit Plex" }));
    const editor = editorOf("Edit Plex");
    expect(within(editor).getByRole<HTMLButtonElement>("button", { name: "Save now" }).disabled).toBe(true);
    await user.type(within(editor).getByLabelText("Subtitle"), "Media");
    await user.click(within(editor).getByRole("button", { name: "Save now" }));
    expect(puts()).toHaveLength(1);
    await within(editor).findByText("Saved");
    await user.type(within(editor).getByLabelText("Subtitle"), "!");
    await user.keyboard("{Control>}s{/Control}");
    expect(puts()).toHaveLength(2);
    expect(puts()[1].body.subtitle).toBe("Media!");
  });

  it("rule 2: closing saves what is pending first", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "Edit Plex" }));
    await user.type(within(editorOf("Edit Plex")).getByLabelText("Subtitle"), "Media");
    await user.keyboard("{Escape}");
    expect(puts()).toHaveLength(1);
    await waitFor(() => expect(screen.queryByRole("region", { name: "Edit Plex" })).toBeNull());
    expect(rowOf("Plex").textContent).toContain("Media");
  });

  it("rules 1 and 2: pressing another row saves this one, then opens that one", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "Edit Plex" }));
    await user.type(within(editorOf("Edit Plex")).getByLabelText("Subtitle"), "Media");
    await user.click(screen.getByRole("button", { name: "Edit Wiki" }));
    expect(puts()).toHaveLength(1);
    await screen.findByRole("region", { name: "Edit Wiki" });
    expect(screen.queryByRole("region", { name: "Edit Plex" })).toBeNull();
    expect(screen.getAllByRole("region", { name: /^Edit / })).toHaveLength(1);
    expect(window.location.search).toBe("?edit=wiki");
  });

  it("rule 3: a change that can't be saved isn't sent, and asks before it is left", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "Edit Plex" }));
    const editor = editorOf("Edit Plex");
    await user.clear(within(editor).getByLabelText("Name"));
    await within(editor).findByText("Not saved: It needs a name.");
    await new Promise((r) => setTimeout(r, 800));
    expect(puts()).toHaveLength(0);

    await user.click(screen.getByRole("button", { name: "Edit Wiki" }));
    const ask = screen.getByRole("group", { name: "Changes that can't be saved" });
    expect(ask.textContent).toContain("has changes that can't be saved. It needs a name.");
    await user.click(within(ask).getByRole("button", { name: "Keep editing" }));
    expect(screen.queryByRole("group", { name: "Changes that can't be saved" })).toBeNull();
    expect(screen.queryByRole("region", { name: "Edit Wiki" })).toBeNull();

    await user.click(screen.getByRole("button", { name: "Edit Wiki" }));
    await user.click(screen.getByRole("button", { name: "Discard changes" }));
    await screen.findByRole("region", { name: "Edit Wiki" });
    // The stored app is as it was.
    expect(rowNames()).toEqual(["Plex", "NAS"]);
    expect(puts()).toHaveLength(0);
  });

  // #794: the question took Close's place, and the keyboard fell to the
  // page with it.
  it("rule 3: the question takes the keyboard from Close, and gives it back", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "Edit Plex" }));
    const editor = editorOf("Edit Plex");
    await user.clear(within(editor).getByLabelText("Name"));
    close(editor).focus();
    await user.keyboard("{Enter}");
    const ask = screen.getByRole("group", { name: "Changes that can't be saved" });
    expect(document.activeElement).toBe(within(ask).getByRole("button", { name: "Keep editing" }));
    await user.keyboard("{Enter}");
    expect(screen.queryByRole("group", { name: "Changes that can't be saved" })).toBeNull();
    expect(document.activeElement).toBe(close(editor));
    // Escape in a field asks too, and leaves the keyboard in the field.
    const name = within(editor).getByLabelText("Name");
    await user.click(name);
    await user.keyboard("{Escape}");
    screen.getByRole("group", { name: "Changes that can't be saved" });
    expect(document.activeElement).toBe(name);
  });

  it("rule 3: a save the server turns down asks, with what it said", async () => {
    const user = userEvent.setup();
    respond = () => Response.json({ error: "That name is taken" }, { status: 400 });
    mount();
    await user.click(screen.getByRole("button", { name: "Edit Plex" }));
    await user.type(within(editorOf("Edit Plex")).getByLabelText("Subtitle"), "Media");
    await user.click(close(editorOf("Edit Plex")));
    const ask = await screen.findByRole("group", { name: "Changes that can't be saved" });
    expect(ask.textContent).toContain("That name is taken");
    expect(screen.getByRole("region", { name: "Edit Plex" })).toBeDefined();
  });

  it("rule 5: the open app stays in the list whatever the filter says", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "Edit Plex" }));
    await user.type(screen.getByRole("searchbox", { name: "Filter apps" }), "wiki");
    expect(screen.getByRole("region", { name: "Edit Plex" })).toBeDefined();
    expect(rowNames()).toEqual(["Wiki"]);
    // Select waits until the editor is closed.
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Select" }).disabled).toBe(true);
  });

  // #1101: "everyone" finds what signed-out visitors see, as the security
  // checklist's link does.
  it("filters by who sees an app, as its row says it", async () => {
    const user = userEvent.setup();
    mount([{ ...plex, private: false }, { ...nas, private: true, audience: { members: true } }, { ...wiki, private: true }]);
    const filter = screen.getByRole("searchbox", { name: "Filter apps" });
    for (const [q, names] of [["everyone", ["Plex"]], ["Members", ["NAS"]], ["admins", ["Wiki"]]] as const) {
      await user.clear(filter);
      await user.type(filter, q);
      expect(rowNames(), q).toEqual(names);
    }
  });

  it("opens on the section the address names, as the Checks page's links do (#589)", () => {
    window.history.replaceState(null, "", "/admin/apps?edit=nas&section=monitoring");
    mount([plex, nas, wiki], "nas", "monitoring");
    const editor = editorOf("Edit NAS");
    expect(within(editor).getByRole("tab", { name: /^Monitoring/ }).getAttribute("aria-selected")).toBe("true");
    expect(within(editor).getByRole("switch", { name: /^Monitor this app/ })).toBeTruthy();
  });

  // The Checks page's link is the entry the editor opened on: Close takes the
  // editor away and leaves that entry as the list, instead of going Back to
  // it and opening the editor again on Details (#613).
  it("closes for good when it opened from a link that names a section", async () => {
    const user = userEvent.setup();
    window.history.replaceState(null, "", "/admin/apps?edit=nas&section=monitoring");
    const before = window.history.length;
    mount([plex, nas, wiki], "nas", "monitoring");
    expect(window.location.search).toBe("?edit=nas");
    expect(window.history.length).toBe(before);
    await user.click(close(editorOf("Edit NAS")));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
    expect(screen.queryByRole("region", { name: "Edit NAS" })).toBeNull();
    expect(window.location.search).toBe("");
  });

  // #958: Back to another page closed the editor first, and the list showed
  // shut on the way there.
  it("leaves its editor open when Back leads to another page", async () => {
    window.history.replaceState(null, "", "/admin/view-as/sam");
    window.history.pushState(null, "", "/admin/apps?edit=plex");
    mount([plex, nas, wiki], "plex");
    await act(async () => {
      window.history.back();
      await new Promise((r) => setTimeout(r, 50));
    });
    expect(window.location.pathname).toBe("/admin/view-as/sam");
    expect(editorOf("Edit Plex")).toBeTruthy();
  });

  it("follows Back: it closes the editor the address opened", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "Edit Plex" }));
    expect(window.location.search).toBe("?edit=plex");
    await act(async () => {
      window.history.back();
      await new Promise((r) => setTimeout(r, 50));
    });
    expect(screen.queryByRole("region", { name: "Edit Plex" })).toBeNull();
    expect(window.location.search).toBe("");
  });
});

describe("Apps: adding (#585)", () => {
  // Jump to a setting's "Add an app" (#735).
  it("opens a new app's editor when the address asks, and tidies the address", () => {
    window.history.replaceState(null, "", "/admin/apps?add=1");
    const before = window.history.length;
    mount([plex, nas, wiki], undefined, undefined, "1");
    expect(editorOf("New app")).toBeTruthy();
    expect(window.location.search).toBe("");
    expect(window.history.length).toBe(before);
  });

  // #1359: from Monitors, on how it's checked, and Add then goes to the name.
  it("opens it on Monitoring for a new check, and asks for a name where one goes", async () => {
    const user = userEvent.setup();
    window.history.replaceState(null, "", "/admin/apps?add=check");
    mount([plex, nas, wiki], undefined, undefined, "check");
    const editor = within(editorOf("New app"));
    await user.selectOptions(editor.getByRole("combobox", { name: "Check method" }), "push");
    await user.click(editor.getByRole("button", { name: "Add app" }));
    expect(editor.getByText(/It needs a name/)).toBeTruthy();
    expect(document.activeElement).toBe(editor.getByRole("textbox", { name: "Name" }));
  });

  it("adds a new app from the question about leaving it, once it could be", async () => {
    const user = userEvent.setup();
    respond = (_url, _method, body) => Response.json({ ...body, id: "a1", tags: [] });
    mount();
    await user.click(screen.getByRole("button", { name: "New app" }));
    const editor = editorOf("New app");
    await user.type(within(editor).getByLabelText("Name"), "Grafana");
    await user.click(within(editor).getByRole("button", { name: "Close" }));
    // Not yet: it needs a URL.
    const asking = () => within(within(editor).getByRole("group", { name: "Not added yet" }));
    expect(asking().queryByRole("button", { name: "Add app" })).toBeNull();
    await user.click(asking().getByRole("button", { name: "Keep editing" }));
    await user.type(within(editor).getByLabelText(/^URL/), "https://grafana.lan");
    await user.click(within(editor).getByRole("button", { name: "Close" }));
    await user.click(asking().getByRole("button", { name: "Add app" }));
    expect(sent.at(-1)).toMatchObject({ url: "/api/apps", method: "POST", body: { name: "Grafana" } });
    await waitFor(() => expect(screen.queryByRole("region", { name: "New app" })).toBeNull());
    expect(rowOf("Grafana")).toBeTruthy();
  });

  it("hands the keyboard to New app when one the address opened is closed", async () => {
    const user = userEvent.setup();
    window.history.replaceState(null, "", "/admin/apps?add=check");
    mount([plex, nas, wiki], undefined, undefined, "check");
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("region", { name: "New app" })).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "New app" }));
  });

  // #1427: it said "Add your first one." with the button somewhere else.
  it("has it in the empty card with no apps, and hands the keyboard back to it", async () => {
    const user = userEvent.setup();
    mount([]);
    // One button, and it's the card's.
    const button = screen.getByRole("button", { name: "New app" });
    expect(screen.getByText(/^No apps yet/).parentElement!.contains(button)).toBe(true);
    await user.click(button);
    await user.click(close(editorOf("New app")));
    await waitFor(() => expect(screen.queryByRole("region", { name: "New app" })).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "New app" })));
  });

  it("opens it when a link on the page asks, too", () => {
    const view = mount();
    expect(screen.queryByRole("region", { name: "New app" })).toBeNull();
    window.history.pushState(null, "", "/admin/apps?add=1");
    view.rerender(tree([plex, nas, wiki], undefined, undefined, "1"));
    expect(editorOf("New app")).toBeTruthy();
  });

  // #1536: what the search opens for a group's name, and for "Groups".
  it("shows the group the address names, and what's done to the groups", () => {
    groupsThere = [
      { id: "g1", name: "Media" },
      { id: "g2", name: "Lab" },
    ];
    try {
      const apps = [{ ...plex, group: "g1" }, { ...nas, group: "g2" }, wiki];
      window.history.replaceState(null, "", "/admin/apps?group=g1");
      const view = mount(apps);
      expect(screen.getByRole("button", { name: /^Media/ }).getAttribute("aria-pressed")).toBe("true");
      expect(list().textContent).toContain("Plex");
      expect(list().textContent).not.toContain("NAS");
      expect(screen.getByRole("button", { name: "Manage groups" }).getAttribute("aria-expanded")).toBe("false");
      // Off the address, so the same one can be asked for again.
      expect(window.location.search).toBe("");
      view.unmount();
      // One that's gone since: the whole list.
      window.history.replaceState(null, "", "/admin/apps?group=gone");
      const other = mount(apps);
      expect(list().textContent).toContain("NAS");
      other.unmount();
      window.history.replaceState(null, "", "/admin/apps?groups=1");
      mount(apps);
      expect(screen.getByRole("button", { name: "Manage groups" }).getAttribute("aria-expanded")).toBe("true");
    } finally {
      groupsThere = [];
    }
  });

  it("opens the app the address names, when it names one as well", () => {
    window.history.replaceState(null, "", "/admin/apps?edit=nas&add=1");
    mount([plex, nas, wiki], "nas", undefined, "1");
    expect(editorOf("Edit NAS")).toBeTruthy();
    expect(screen.queryByRole("region", { name: "New app" })).toBeNull();
  });

  it("opens a new app's editor at the end of the list, and the app stays there once added", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "New app" }));
    const editor = editorOf("New app");
    // After every row: where the app will be.
    expect(list().lastElementChild).toBe(editor);
    expect(document.activeElement).toBe(within(editor).getByLabelText("Name"));
    await user.type(within(editor).getByLabelText("Name"), "Jellyfin");
    await user.type(within(editor).getByLabelText(/^URL/), "jf.lan:8096");
    // Nothing is stored until Add; the icon its name has is only looked up.
    await new Promise((r) => setTimeout(r, 800));
    expect(sent.filter((r) => r.url !== "/api/setup/icons")).toHaveLength(0);
    await user.click(within(editor).getByRole("button", { name: "Add app" }));
    await screen.findByText("Application added");
    expect(sent.find((r) => r.url === "/api/apps")).toMatchObject({ method: "POST", body: { name: "Jellyfin", url: "http://jf.lan:8096" } });
    expect(screen.queryByRole("region", { name: "New app" })).toBeNull();
    // The rows above it haven't moved, and it is last.
    expect(rowNames()).toEqual(["Plex", "NAS", "Wiki", "Jellyfin"]);
    within(rowOf("Jellyfin")).getByText("Saved");
  });

  // #794: Escape on a new app's editor left the focus on nothing.
  it("gives the keyboard back to New app when its editor closes unsaved", async () => {
    const user = userEvent.setup();
    mount();
    const button = screen.getByRole("button", { name: "New app" });
    await user.click(button);
    expect(document.activeElement).toBe(within(editorOf("New app")).getByLabelText("Name"));
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("region", { name: "New app" })).toBeNull();
    expect(document.activeElement).toBe(button);
  });

  it("rule 5: keeps what was just added or closed in the list, whatever the filter says", async () => {
    const user = userEvent.setup();
    mount();
    await user.type(screen.getByRole("searchbox", { name: "Filter apps" }), "wiki");
    expect(rowNames()).toEqual(["Wiki"]);
    await user.click(screen.getByRole("button", { name: "New app" }));
    const editor = editorOf("New app");
    await user.type(within(editor).getByLabelText("Name"), "Jellyfin");
    await user.type(within(editor).getByLabelText(/^URL/), "jf.lan");
    await user.click(within(editor).getByRole("button", { name: "Add app" }));
    await screen.findByText("Application added");
    expect(rowNames()).toEqual(["Wiki", "Jellyfin"]);
    // Until the filter is changed, which is asking again.
    await user.type(screen.getByRole("searchbox", { name: "Filter apps" }), "!");
    expect(screen.queryByRole("button", { name: "Edit Jellyfin" })).toBeNull();
  });

  it("says what a new app is missing instead of adding it", async () => {
    const user = userEvent.setup();
    mount([]);
    await user.click(screen.getByRole("button", { name: "New app" }));
    const editor = editorOf("New app");
    await user.type(within(editor).getByLabelText("Name"), "Jellyfin");
    await user.click(within(editor).getByRole("button", { name: "Add app" }));
    within(editor).getByText("It needs a URL, under Details. Only a push check can go without one.");
    expect(sent).toHaveLength(0);
    // Left with something in it, it asks; untouched, it would just close.
    await user.click(within(editor).getByRole("button", { name: "Cancel" }));
    // A new one isn't added yet, and says why it can't be.
    expect(screen.getByRole("group", { name: "Not added yet" }).textContent).toContain("can't be added yet. It needs a URL, under Details.");
    await user.click(screen.getByRole("button", { name: "Discard changes" }));
    expect(screen.queryByRole("region", { name: "New app" })).toBeNull();
  });

  // #775: a backup job has no page to open, so none is asked for.
  it("adds a push app without a URL, on no board until it has one", async () => {
    const user = userEvent.setup();
    mount([]);
    await user.click(screen.getByRole("button", { name: "New app" }));
    const editor = editorOf("New app");
    await user.type(within(editor).getByLabelText("Name"), "Nightly backup");
    expect(within(editor).getByLabelText(/^URL/)).toHaveProperty("required", true);
    await user.click(within(editor).getByRole("tab", { name: /^Monitoring/ }));
    await user.selectOptions(within(editor).getByLabelText("Check method"), "push");
    await user.click(within(editor).getByRole("tab", { name: /^Details/ }));
    expect(within(editor).getByLabelText(/^URL/)).toHaveProperty("required", false);
    within(editor).getByText(/^Optional for a push check\./);
    await user.click(within(editor).getByRole("tab", { name: /^Visibility/ }));
    expect(within(editor).getByRole("switch", { name: "On boards" })).toMatchObject({ disabled: true });
    within(editor).getByText(/^It has no URL to open, so no Applications card shows it/);
    await user.click(within(editor).getByRole("button", { name: "Add app" }));
    expect(sent.at(-1)).toMatchObject({ url: "/api/apps", method: "POST", body: { name: "Nightly backup", url: "", checkType: "push" } });
    await screen.findByText(/^Application added/);
    // Its editor stays open for its push URL; its row says where it stands.
    await user.click(close(editorOf("Edit Nightly backup")));
    const row = rowOf("Nightly backup");
    within(row).getByText("No URL");
    within(row).getByText("Not on boards");
  });

  it("asks for a URL when a push app without one is checked another way", async () => {
    const user = userEvent.setup();
    window.history.replaceState(null, "", "/admin/apps?edit=job&section=monitoring");
    mount([app({ id: "job", name: "Job", url: "", checkType: "push" })], "job", "monitoring");
    const editor = editorOf("Edit Job");
    await user.selectOptions(within(editor).getByLabelText("Check method"), "http");
    await user.click(within(editor).getByRole("button", { name: "Save now" }));
    within(editor).getByText(/It needs a URL, under Details\./);
    expect(puts()).toHaveLength(0);
  });

  // #473: after adding a push-check app under a new group, its editor stays
  // open for the push URL, and its Group field showed the new group's id
  // because the group list hadn't refreshed yet.
  it("keeps a just-added push app open on its push URL, under the group name that was typed", async () => {
    const user = userEvent.setup();
    respond = (_url, _method, body) => Response.json({ ...body, id: "a1", group: "g_abc123", tags: [], pushToken: "tok123" });
    mount([]);
    await user.click(screen.getByRole("button", { name: "New app" }));
    const editor = editorOf("New app");
    await user.type(within(editor).getByLabelText("Name"), "Nightly backup");
    await user.type(within(editor).getByLabelText(/^URL/), "https://backup.example.com");
    await user.selectOptions(within(editor).getByLabelText("Group"), "New group…");
    await user.type(within(editor).getByLabelText("New group's name"), "Backups");
    await user.click(within(editor).getByRole("tab", { name: /^Monitoring/ }));
    await user.selectOptions(within(editor).getByLabelText(/^Check method/), "push");
    await user.click(within(editor).getByRole("button", { name: "Add app" }));
    expect(await screen.findByText("Application added. Copy its push URL for your job to call")).toBeTruthy();
    const stored = await screen.findByRole("region", { name: "Edit Nightly backup" });
    expect(within(stored).getByLabelText<HTMLInputElement>("Push URL").value).toContain("/api/push/tok123");
    // Its address in sight, with the keyboard on it: it was under the message
    // that says to copy it.
    expect(broughtIntoView.at(-1)).toMatch(/^Push URL/);
    expect(document.activeElement).toBe(within(stored).getByLabelText("Push URL"));
    await user.click(within(stored).getByRole("tab", { name: /^Details/ }));
    expect(within(stored).getByLabelText<HTMLInputElement>("New group's name").value).toBe("Backups");
  });
});

describe("Apps: the row menu and the list", () => {
  // #1370: an app added by hand and named Ghost kept a letter, though the sets
  // have its icon, and nothing offered it once the app was there. Each name is
  // one test's: what it's told is kept while the page is open.
  describe("the icon of its name", () => {
    const adding = async (user: ReturnType<typeof userEvent.setup>, name: string) => {
      mount();
      await user.click(screen.getByRole("button", { name: "New app" }));
      const editor = editorOf("New app");
      await user.type(within(editor).getByRole("textbox", { name: "Name" }), name);
      await user.type(within(editor).getByRole("textbox", { name: "URL" }), "http://new.example.com");
      return editor;
    };
    const iconIn = (editor: HTMLElement) => within(editor).getByRole<HTMLInputElement>("textbox", { name: /^Icon/ });
    const add = (user: ReturnType<typeof userEvent.setup>, editor: HTMLElement) => user.click(within(editor).getByRole("button", { name: "Add app" }));

    it("is a new app's, following the name while it's typed", async () => {
      const user = userEvent.setup();
      icons = { Ghost: "ghost", Wireshark: "wireshark" };
      const editor = await adding(user, "Ghost");
      await waitFor(() => expect(iconIn(editor).value).toBe("ghost"));
      expect(within(editor).getByText("Ghost's own icon, by its name.").getAttribute("role")).toBe("status");
      const name = within(editor).getByRole("textbox", { name: "Name" });
      await user.clear(name);
      await user.type(name, "Wireshark");
      await waitFor(() => expect(iconIn(editor).value).toBe("wireshark"));
      await user.type(name, "ing");
      await waitFor(() => expect(iconIn(editor).value).toBe(""));
      await add(user, editor);
      await waitFor(() => expect(sent[0]?.body).toMatchObject({ name: "Wiresharking", icon: "" }));
    });

    it("is there when it's added before the name was looked up", async () => {
      const user = userEvent.setup();
      let answer = () => {};
      iconAnswer = (names) => new Promise((resolve) => (answer = () => resolve(Response.json({ icons: names.map(() => "organizr") }))));
      const editor = await adding(user, "Organizr");
      await add(user, editor);
      expect(sent).toEqual([]);
      answer();
      await waitFor(() => expect(sent[0]?.body).toMatchObject({ name: "Organizr", icon: "organizr" }));
    });

    it("isn't waited for long", async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      iconAnswer = () => new Promise(() => {});
      await add(user, await adding(user, "Far away"));
      await act(() => vi.advanceTimersByTimeAsync(3000));
      expect(sent[0]?.body).toMatchObject({ name: "Far away", icon: "" });
    });

    it("gives way to a letter that was chosen, and to an icon that was", async () => {
      const user = userEvent.setup();
      icons = { "Code Server": "code-server", "Code Server 2": "code-server", Drone: "drone" };
      const editor = await adding(user, "Code Server");
      const letter = await within(editor).findByRole("button", { name: "Use a letter instead" });
      await user.click(letter);
      expect(iconIn(editor).value).toBe("");
      // The same button puts it back, so the keyboard is still on it.
      expect(document.activeElement).toBe(within(editor).getByRole("button", { name: "Use Code Server's icon" }));
      await user.type(within(editor).getByRole("textbox", { name: "Name" }), " 2");
      await within(editor).findByRole("button", { name: "Use Code Server 2's icon" });
      await add(user, editor);
      await waitFor(() => expect(sent[0]?.body).toMatchObject({ name: "Code Server 2", icon: "" }));
    });

    it("isn't put on an app already there: its editor offers it, renamed or not", async () => {
      const user = userEvent.setup();
      icons = { Plex: "plex" };
      mount();
      await user.click(screen.getByRole("button", { name: "Edit Plex" }));
      const editor = editorOf("Edit Plex");
      const offer = await within(editor).findByRole("button", { name: "Use Plex's icon" });
      expect(iconIn(editor).value).toBe("");
      expect(sent).toEqual([]);
      await user.click(offer);
      await waitFor(() => expect(puts().at(-1)?.body).toMatchObject({ icon: "plex" }), { timeout: 3000 });
    });

    // Its editor stays open, on what was typed: a change there took the icon
    // off again.
    it("stays on a push app, whose editor is open still once it's added", async () => {
      const user = userEvent.setup();
      let answer = () => {};
      iconAnswer = (names) => new Promise((resolve) => (answer = () => resolve(Response.json({ icons: names.map(() => "duplicati") }))));
      const editor = await adding(user, "Duplicati");
      await user.click(within(editor).getByRole("tab", { name: /^Monitoring/ }));
      await user.selectOptions(within(editor).getByLabelText(/^Check method/), "push");
      await add(user, editor);
      answer();
      const open = await screen.findByRole("region", { name: "Edit Duplicati" });
      await user.click(within(open).getByRole("tab", { name: /^Details/ }));
      expect(iconIn(open).value).toBe("duplicati");
    });
  });

  it("moves a row to the top or the end without a drag", async () => {
    const user = userEvent.setup();
    respond = () => Response.json({ ok: true });
    mount();
    await user.click(screen.getByRole("button", { name: "More for Wiki" }));
    await user.click(screen.getByRole("menuitem", { name: "Move to top" }));
    expect(rowNames()).toEqual(["Wiki", "Plex", "NAS"]);
    expect(sent.at(-1)).toMatchObject({ url: "/api/apps", method: "PATCH", body: { ids: ["wiki", "plex", "nas"] } });
    await user.click(screen.getByRole("button", { name: "More for Wiki" }));
    await user.click(screen.getByRole("menuitem", { name: "Move to end" }));
    expect(rowNames()).toEqual(["Plex", "NAS", "Wiki"]);
  });

  it("ticks apps only in Select mode, where a row's press ticks it instead of opening it", async () => {
    const user = userEvent.setup();
    mount();
    expect(screen.queryByRole("button", { name: "Select NAS" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Select" }));
    const nas = screen.getByRole("button", { name: "Select NAS" });
    expect(nas.getAttribute("aria-pressed")).toBe("false");
    await user.click(nas);
    expect(nas.getAttribute("aria-pressed")).toBe("true");
    within(screen.getByRole("region", { name: "Change the selected apps" })).getByText("1 app selected");
    await user.click(screen.getByRole("button", { name: "Select Plex" }));
    screen.getByText("2 apps selected");
    expect(screen.queryByRole("region", { name: /^Edit / })).toBeNull();
    // Done leaves the mode, and the rows open again.
    await user.click(screen.getByRole("button", { name: "Done" }));
    await user.click(screen.getByRole("button", { name: "Edit Plex" }));
    screen.getByRole("region", { name: "Edit Plex" });
  });

  // #594: the bar's other two actions, in one request each.
  it("changes who sees the ticked apps, and deletes them with one confirm and one Undo", async () => {
    const user = userEvent.setup();
    const all = [plex, nas, wiki];
    respond = (url, method, body) => {
      const ids = (body.ids ?? []) as string[];
      if (url === "/api/apps/bulk" && method === "PATCH") {
        return Response.json({ apps: all.map((a) => (ids.includes(a.id) ? { ...a, private: body.private } : a)), groups: [] });
      }
      if (url === "/api/apps/bulk" && method === "DELETE") {
        return Response.json({ removed: all.flatMap((item, index) => (ids.includes(item.id) ? [{ item, index }] : [])) });
      }
      if (url === "/api/apps/restore") return Response.json(all);
      return Response.json({});
    };
    mount();
    await user.click(screen.getByRole("button", { name: "Select" }));
    const bar = screen.getByRole("region", { name: "Change the selected apps" });
    expect(within(bar).getByRole("button", { name: "Delete" })).toHaveProperty("disabled", true);
    await user.click(screen.getByRole("button", { name: "Select Plex" }));
    await user.click(screen.getByRole("button", { name: "Select Wiki" }));

    await user.click(within(bar).getByRole("button", { name: "Who sees them" }));
    await user.click(within(bar).getByRole("radio", { name: /^Admins only/ }));
    await user.click(within(bar).getByRole("button", { name: "Apply to 2 apps" }));
    expect(sent.at(-1)).toMatchObject({
      url: "/api/apps/bulk",
      method: "PATCH",
      body: { ids: ["plex", "wiki"], private: true, audience: null },
    });
    await screen.findByText("Changed who sees 2 apps");
    // The ticks clear once it's done.
    within(bar).getByText("Tick the apps to change");

    await user.click(within(bar).getByRole("button", { name: "Select all" }));
    within(bar).getByText("3 apps selected");
    await user.click(within(bar).getByRole("button", { name: "Select none" }));
    await user.click(screen.getByRole("button", { name: "Select NAS" }));
    await user.click(screen.getByRole("button", { name: "Select Wiki" }));
    await user.click(within(bar).getByRole("button", { name: "Delete" }));
    const dialog = await screen.findByRole("alertdialog");
    within(dialog).getByText("Delete 2 apps?");
    within(dialog).getByText(/^“NAS”, “Wiki”\. They're removed/);
    await user.click(within(dialog).getByRole("button", { name: "Delete 2" }));
    expect(sent.at(-1)).toMatchObject({ url: "/api/apps/bulk", method: "DELETE", body: { ids: ["nas", "wiki"] } });
    await waitFor(() => expect(screen.queryByRole("button", { name: "Select NAS" })).toBeNull());
    await screen.findByText("Deleted 2 apps");

    await user.click(screen.getByRole("button", { name: "Undo" }));
    expect(sent.at(-1)).toMatchObject({
      url: "/api/apps/restore",
      body: { items: [{ item: { id: "nas" }, index: 1 }, { item: { id: "wiki" }, index: 2 }] },
    });
    await screen.findByText("Restored 2 apps");
    screen.getByRole("button", { name: "Select NAS" });
  });

  // #495: the panel's open state was worked out from the fields on every
  // render, so clearing the last override snapped it shut under the cursor.
  it("keeps Advanced check settings open while its fields are cleared", async () => {
    const user = userEvent.setup();
    mount([app({ id: "a", name: "Plex", interval: 5 })]);
    await user.click(screen.getByRole("button", { name: "Edit Plex" }));
    await user.click(screen.getByRole("tab", { name: /^Monitoring/ }));
    const panel = screen.getByText("Advanced check settings").closest("details")!;
    expect(panel.open).toBe(true);
    await user.clear(screen.getByLabelText(/^Interval/));
    expect(panel.open).toBe(true);
  });
});

describe("Apps: found on your servers (#542)", () => {
  const found = (over: Record<string, unknown>) => ({
    source: "truenas",
    from: "TrueNAS",
    subtitle: "",
    icon: "",
    group: "",
    via: "portal",
    integration: null,
    check: { type: "http" },
    ...over,
  });
  let ignored: string[];
  let extra: ReturnType<typeof found>[];
  beforeEach(() => {
    ignored = [];
    extra = [];
    integrations = [integrationSchema.parse({ id: "truenas", type: "truenas", url: "http://nas.lan" })];
    // As from the Overview, which opens it.
    window.history.replaceState(null, "", "/admin/apps#found");
    const answer = () => ({
      sources: [{ integration: "truenas", name: "TrueNAS", type: "truenas" }],
      ignored,
      found: [
        found({ key: "truenas:truenas:immich", name: "Immich", url: "http://nas.lan:30041" }),
        // Already an app, by its name on its host (#658).
        found({ key: "truenas:truenas:plex", name: "plex", url: "http://nas.lan:32400", machine: "plex.example.com" }),
        found({ key: "truenas:truenas:vaultwarden", name: "Vaultwarden", url: "http://nas.lan:30032", via: "port", check: { type: "tcp", port: 30032 } }),
        ...extra,
      ],
    });
    const base = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (url, init) => {
      if (String(url).startsWith("/api/monitor/discovery")) {
        if (init?.method === "POST") {
          const { key, ignored: on } = JSON.parse(String(init.body)) as { key: string; ignored: boolean };
          ignored = on ? [...ignored, key] : ignored.filter((k) => k !== key);
          return Response.json({ ignored });
        }
        return Response.json(answer());
      }
      return base(url, init);
    });
  });
  const inbox = () => screen.getByRole("region", { name: /Found on your servers/ });

  // #1427: its rows came a second or two after your own apps and pushed them
  // down, as somebody reached for one.
  it("is a line of its own from the first, and lists what it found when asked", async () => {
    const user = userEvent.setup();
    window.history.replaceState(null, "", "/admin/apps");
    let answer = () => {};
    const base = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (url, init) => {
      if (String(url) === "/api/monitor/discovery") await new Promise<void>((done) => (answer = done));
      return base(url, init);
    });
    extra = ["Sonarr", "Radarr", "Gotify"].map((name) => found({ key: name, name, url: `http://nas.lan/${name}` }));
    mount();
    const lines = () => [...inbox().querySelectorAll("h2, p:not(.sr-only), li")].map((e) => e.textContent);
    expect(lines()).toEqual(["Found on your servers", "Looking\u2026"]);
    await act(async () => answer());
    expect(lines()).toEqual(["Found on your servers 5", "Immich, Vaultwarden, Sonarr and 2 more"]);
    await user.click(within(inbox()).getByRole("button", { name: "Show what was found on your servers" }));
    expect(within(inbox()).getAllByRole("listitem")).toHaveLength(5);
    await user.click(within(inbox()).getByRole("button", { name: "Hide what was found on your servers" }));
    expect(within(inbox()).queryByRole("listitem")).toBeNull();
  });

  it("is open where there are no apps yet, and isn't there with nothing to read from", async () => {
    window.history.replaceState(null, "", "/admin/apps");
    const { unmount } = mount([]);
    await within(inbox()).findByText("Immich");
    unmount();
    integrations = [];
    mount();
    expect(screen.queryByRole("region", { name: /Found on your servers/ })).toBeNull();
  });

  it("lists what isn't an app yet, saying where it was found and how it'll be checked", async () => {
    mount();
    const card = await screen.findByRole("region", { name: /Found on your servers/ });
    await within(card).findByText("Immich");
    // Its count is read apart from its name (#977).
    expect(within(card).getByRole("heading", { level: 2 }).textContent).toBe("Found on your servers 2");
    const rows = within(card).getAllByRole("listitem");
    expect(rows.map((r) => r.textContent)).toEqual([
      expect.stringContaining("Immichnas.lan:30041 · TrueNAS, by its web portal · HTTP check"),
      expect.stringContaining("Vaultwardennas.lan:30032 · TrueNAS, by a published port · port 30032 checked"),
    ]);
  });

  // #794: Skip to content landed above the found rows, two or three Tab
  // stops each, some 22 presses from New app.
  it("offers a way past its rows to your own apps", async () => {
    const user = userEvent.setup();
    mount();
    const card = await screen.findByRole("region", { name: /Found on your servers/ });
    await within(card).findByText("Immich");
    const skip = within(card).getByRole("link", { name: "Skip to your apps" });
    // The card's first Tab stop.
    expect(card.querySelector("a[href], button")).toBe(skip);
    skip.focus();
    await user.keyboard("{Enter}");
    expect(document.activeElement).toBe(screen.getByRole("heading", { level: 2, name: "Your applications" }));
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole("searchbox", { name: "Filter apps" }));
  });

  it("says when an app of yours has its name, at another address", async () => {
    extra = [found({ key: "truenas:nas2:plex", name: "Plex", url: "http://nas2.lan:32400", from: "TrueNAS 2", machine: "nas2.lan" })];
    mount();
    const card = await screen.findByRole("region", { name: /Found on your servers/ });
    const rowOf = async (name: string) => within((await within(card).findByText(name)).closest("li")!);
    (await rowOf("Plex")).getByText("you have an app of this name");
    expect((await rowOf("Immich")).queryByText("you have an app of this name")).toBeNull();
  });

  it("adds one as it was found, and it leaves the inbox for the list", async () => {
    const user = userEvent.setup();
    mount();
    const row = (await within(await screen.findByRole("region", { name: /Found on your servers/ })).findByText("Vaultwarden")).closest("li")!;
    await user.click(within(row).getByRole("button", { name: "Add" }));
    expect(sent.at(-1)).toMatchObject({
      url: "/api/apps",
      method: "POST",
      body: { name: "Vaultwarden", url: "http://nas.lan:30032", checkType: "tcp", port: 30032 },
    });
    await waitFor(() => expect(within(inbox()).queryByText("Vaultwarden")).toBeNull());
    expect(rowNames()).toContain("Vaultwarden");
  });

  it("opens one in a new app's editor to change before adding", async () => {
    const user = userEvent.setup();
    mount();
    const row = (await within(await screen.findByRole("region", { name: /Found on your servers/ })).findByText("Immich")).closest("li")!;
    await user.click(within(row).getByRole("button", { name: "Edit first" }));
    const editor = editorOf("New app");
    expect(within(editor).getByLabelText<HTMLInputElement>("Name").value).toBe("Immich");
    expect(sent.filter((s) => s.method === "POST" && s.url === "/api/apps")).toHaveLength(0);
  });

  it("ignores one, which is remembered, and brings it back", async () => {
    const user = userEvent.setup();
    mount();
    const row = (await within(await screen.findByRole("region", { name: /Found on your servers/ })).findByText("Immich")).closest("li")!;
    await user.click(within(row).getByRole("button", { name: "Ignore" }));
    await waitFor(() => expect(within(inbox()).queryByText("Immich")).toBeNull());
    expect(ignored).toEqual(["truenas:truenas:immich"]);
    await user.click(within(inbox()).getByRole("button", { name: "1 ignored" }));
    await user.click(within(screen.getByRole("list", { name: "Ignored" })).getByRole("button", { name: "Bring back" }));
    await waitFor(() => expect(within(inbox()).getByText("Immich")).toBeTruthy());
  });

  // #663: an ignored service can be acted on from the folded list, and
  // adding it takes it off that list.
  it("offers the ignored ones the same actions, and adding one takes it off the list", async () => {
    const user = userEvent.setup();
    ignored = ["truenas:truenas:vaultwarden"];
    mount();
    const card = await screen.findByRole("region", { name: /Found on your servers/ });
    await within(card).findByText("Immich");
    // Folded until asked for.
    expect(within(card).queryByText("Vaultwarden")).toBeNull();
    await user.click(within(card).getByRole("button", { name: "1 ignored" }));
    const row = within(screen.getByRole("list", { name: "Ignored" })).getByText("Vaultwarden").closest("li")!;
    expect(within(row).getAllByRole("button").map((b) => b.textContent)).toEqual(["Add", "Edit first", "Bring back"]);
    await user.click(within(row).getByRole("button", { name: "Add" }));
    expect(sent.find((s) => s.url === "/api/apps")).toMatchObject({ method: "POST", body: { name: "Vaultwarden" } });
    await waitFor(() => expect(ignored).toEqual([]));
    expect(rowNames()).toContain("Vaultwarden");
    expect(within(inbox()).queryByText("Vaultwarden")).toBeNull();
  });

  it("takes an ignored one off the list once it's edited first and added, not before", async () => {
    const user = userEvent.setup();
    ignored = ["truenas:truenas:immich"];
    mount();
    const card = await screen.findByRole("region", { name: /Found on your servers/ });
    await user.click(await within(card).findByRole("button", { name: "1 ignored" }));
    const row = within(screen.getByRole("list", { name: "Ignored" })).getByText("Immich").closest("li")!;
    await user.click(within(row).getByRole("button", { name: "Edit first" }));
    const editor = editorOf("New app");
    // Closed without adding: still ignored.
    await user.click(close(editor));
    expect(ignored).toEqual(["truenas:truenas:immich"]);
    await user.click(within(screen.getByRole("list", { name: "Ignored" })).getByRole("button", { name: "Edit first" }));
    const again = editorOf("New app");
    await user.clear(within(again).getByLabelText("Name"));
    await user.type(within(again).getByLabelText("Name"), "Photos");
    await user.click(within(again).getByRole("button", { name: "Add app" }));
    await screen.findByText("Application added");
    await waitFor(() => expect(ignored).toEqual([]));
  });

  // #658: one of an app's name on another machine is another service.
  it("offers one named as an app is, found on another machine", async () => {
    extra = [found({ key: "truenas:nas2:plex", name: "Plex", url: "http://nas2.lan:32400", from: "TrueNAS 2", machine: "nas2.lan" })];
    mount();
    const card = await screen.findByRole("region", { name: /Found on your servers/ });
    const row = (await within(card).findByText("nas2.lan:32400", { exact: false })).closest("li")!;
    expect(within(row).getByRole("button", { name: "Add" })).toBeTruthy();
  });

  it("says when looking again fails, keeping what was found before (#658)", async () => {
    const user = userEvent.setup();
    mount();
    const card = await screen.findByRole("region", { name: /Found on your servers/ });
    await within(card).findByText("Immich");
    const base = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (url, init) =>
      String(url) === "/api/monitor/discovery?fresh=1" ? new Response("down", { status: 502 }) : base(url, init)
    );
    await user.click(within(card).getByRole("button", { name: "Look again" }));
    expect(await within(card).findByRole("alert")).toHaveProperty("textContent", "Couldn't look again. This is what was found before.");
    expect(within(card).getByText("Immich")).toBeTruthy();
  });
});

describe("Apps: an integration for a service found (#543)", () => {
  const portainer = integrationSchema.parse({ id: "portainer", type: "portainer", url: "http://portainer.lan" });
  beforeEach(() => {
    integrations = [portainer];
    window.history.replaceState(null, "", "/admin/apps#found");
    const base = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (url, init) => {
      if (String(url).startsWith("/api/monitor/discovery")) {
        const row = (key: string, name: string, url: string, integration: string) => ({
          key,
          name,
          url,
          integration,
          source: "docker",
          from: "Portainer",
          subtitle: "",
          icon: "",
          group: "",
          via: "traefik",
          check: { type: "http" },
        });
        return Response.json({
          sources: [{ integration: "portainer", name: "Portainer", type: "portainer" }],
          ignored: [],
          found: [
            row("docker:p:1:sonarr", "Sonarr", "https://sonarr.lan", "sonarr"),
            // Already an app, by its name on its host (#658).
            { ...row("docker:p:1:radarr", "Plex", "https://radarr.lan", "radarr"), machine: "plex.example.com" },
          ],
        });
      }
      return base(url, init);
    });
  });

  it("offers to connect it, as an app or not, at the address it was found at", async () => {
    mount();
    const card = await screen.findByRole("region", { name: /Found on your servers/ });
    const sonarr = (await within(card).findByText("Sonarr")).closest("li")!;
    expect(within(sonarr).getByRole("button", { name: "Add" })).toBeTruthy();
    expect(within(sonarr).getByRole("link", { name: "Connect Sonarr" }).getAttribute("href")).toBe(
      "/admin/integrations?connect=sonarr&url=https%3A%2F%2Fsonarr.lan"
    );
    // First, so Add, Edit first and Ignore line up with the rows without
    // it (#916).
    expect([...sonarr.querySelectorAll("a, button")].map((b) => b.textContent)).toEqual(["Connect Sonarr", "Add", "Edit first", "Ignore"]);
    // One already an app is offered its integration alone.
    const plex = within(card).getByText("Plex").closest("li")!;
    expect(plex.textContent).toContain("already an app");
    expect(within(plex).queryByRole("button", { name: "Add" })).toBeNull();
    expect(within(plex).getByRole("link", { name: "Connect Radarr" }).getAttribute("href")).toBe(
      "/admin/integrations?connect=radarr&url=https%3A%2F%2Fradarr.lan&name=Plex"
    );
  });

  it("doesn't offer one already set up", async () => {
    integrations = [portainer, integrationSchema.parse({ id: "radarr", type: "radarr", url: "http://10.0.0.5:7878" })];
    mount();
    const card = await screen.findByRole("region", { name: /Found on your servers/ });
    await within(card).findByText("Sonarr");
    expect(within(card).queryByText("Plex")).toBeNull();
  });
});

// #662: an app can be a check alone, on no board.
describe("Apps: on boards, or a check alone (#662)", () => {
  it("turns On boards off under Visibility, and the row says so", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "Edit NAS" }));
    const editor = editorOf("Edit NAS");
    await user.click(within(editor).getByRole("tab", { name: /^Visibility/ }));
    const toggle = within(editor).getByRole<HTMLInputElement>("switch", { name: "On boards" });
    expect(toggle.checked).toBe(true);
    await user.click(toggle);
    await user.click(within(editor).getByRole("button", { name: "Save now" }));
    expect(puts()[0]).toMatchObject({ url: "/api/apps/nas", body: { onBoards: false } });
    expect(within(editor).getByRole("tab", { name: /^Visibility/ }).textContent).toBe("VisibilityEveryone · not on boards");
    await user.click(close(editor));
    within(rowOf("NAS")).getByText("Not on boards");
    expect(within(rowOf("Plex")).queryByText("Not on boards")).toBeNull();
  });

  it("takes the ticked apps off boards, or puts them on once all are off", async () => {
    const user = userEvent.setup();
    let all = [plex, nas, wiki];
    respond = (url, method, body) => {
      const ids = (body.ids ?? []) as string[];
      if (url === "/api/apps/bulk" && method === "PATCH") {
        all = all.map((a) => (ids.includes(a.id) ? { ...a, onBoards: body.onBoards as boolean } : a));
        return Response.json({ apps: all, groups: [] });
      }
      return Response.json({});
    };
    mount();
    await user.click(screen.getByRole("button", { name: "Select" }));
    const bar = screen.getByRole("region", { name: "Change the selected apps" });
    expect(within(bar).getByRole("button", { name: "Take off boards" })).toHaveProperty("disabled", true);
    await user.click(screen.getByRole("button", { name: "Select Plex" }));
    await user.click(screen.getByRole("button", { name: "Select Wiki" }));
    await user.click(within(bar).getByRole("button", { name: "Take off boards" }));
    expect(sent.at(-1)).toMatchObject({ url: "/api/apps/bulk", method: "PATCH", body: { ids: ["plex", "wiki"], onBoards: false } });
    await screen.findByText("Took 2 apps off boards");
    within(screen.getByRole("button", { name: "Select Plex" }).closest<HTMLElement>("[data-row]")!).getByText("Not on boards");
    // All ticked are off: the button puts them back.
    await user.click(screen.getByRole("button", { name: "Select Plex" }));
    await user.click(within(bar).getByRole("button", { name: "Put on boards" }));
    expect(sent.at(-1)).toMatchObject({ body: { ids: ["plex"], onBoards: true } });
    await screen.findByText("Put 1 app on boards");
    // A mix is taken off.
    await user.click(screen.getByRole("button", { name: "Select Plex" }));
    await user.click(screen.getByRole("button", { name: "Select Wiki" }));
    within(bar).getByRole("button", { name: "Take off boards" });
  });

  // #775: a board has nothing to open for one with no URL.
  it("puts the ticked apps with a URL on boards, and says which stays off", async () => {
    const user = userEvent.setup();
    const job = app({ id: "job", name: "Nightly backup", url: "", checkType: "push" });
    const off = { ...wiki, onBoards: false };
    respond = () => Response.json({ apps: [wiki, job], groups: [] });
    mount([off, job]);
    await user.click(screen.getByRole("button", { name: "Select" }));
    const bar = screen.getByRole("region", { name: "Change the selected apps" });
    await user.click(screen.getByRole("button", { name: "Select Nightly backup" }));
    await user.click(within(bar).getByRole("button", { name: "Put on boards" }));
    await screen.findByText("“Nightly backup” has no URL to open, so no board shows it");
    expect(sent).toHaveLength(0);
    await user.click(screen.getByRole("button", { name: "Select Wiki" }));
    await user.click(within(bar).getByRole("button", { name: "Put on boards" }));
    expect(sent.at(-1)).toMatchObject({ body: { ids: ["wiki"], onBoards: true } });
    await screen.findByText("Put 1 app on boards. “Nightly backup” has no URL to open, so no board shows it");
  });
});

// #895: a changed check kept showing the old check's result until the next
// poll, and the poller's next round, up to its interval.
describe("Apps: a saved change to how an app is checked", () => {
  it("drops the old check's state, says it waits for its first check, and asks again at once", async () => {
    const user = userEvent.setup();
    let polls = 0;
    let histories = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        const method = init?.method ?? "GET";
        if (url === "/api/groups") return new Promise<Response>(() => {});
        if (url.startsWith("/api/status/history/")) histories += 1;
        if (url === "/api/status") {
          polls += 1;
          // The new check's answer is on its way.
          if (polls > 1) return new Promise<Response>(() => {});
          return Response.json({ checkedAt: Date.now(), results: [{ id: "plex", up: true, status: 200, ms: 203 }] });
        }
        if (method === "GET") return Response.json({});
        const body = init?.body ? JSON.parse(String(init.body)) : {};
        sent.push({ url, method, body });
        return respond(url, method, body);
      })
    );
    window.history.replaceState(null, "", "/admin/apps?edit=plex");
    render(
      <ToastProvider>
        <ConfirmProvider>
          <Harness apps={[plex, nas]} edit="plex" section="monitoring" checks />
        </ConfirmProvider>
      </ToastProvider>
    );
    const editor = await screen.findByRole("region", { name: "Edit Plex" });
    await within(editor).findAllByText(/HTTP 200 · 203 ms/);
    const before = histories;
    await user.selectOptions(within(editor).getByLabelText(/^Check method/), "tcp");
    await waitFor(() => expect(puts()).toHaveLength(1), { timeout: 2000 });
    await waitFor(() => expect(polls).toBe(2));
    // Its history with it, which marks where the check changed (#1342).
    expect(histories).toBe(before + 1);
    expect(within(editor).queryByText(/HTTP 200 · 203 ms/)).toBeNull();
    expect(within(editor).getAllByText(/Waiting for its first check/).length).toBeGreaterThan(0);
  });

  // #1474: each pause saved and checked half an address.
  it("saves an address, or a number, once its field is left or Enter is pressed", async () => {
    const user = userEvent.setup();
    window.history.replaceState(null, "", "/admin/apps?edit=plex");
    mount([plex, nas], "plex", "monitoring");
    const editor = await screen.findByRole("region", { name: "Edit Plex" });
    await user.type(within(editor).getByLabelText(/^Address to check/), "192.168.1.2");
    await new Promise((r) => setTimeout(r, SAVE_DELAY_MS + 200));
    expect(puts()).toHaveLength(0);
    expect(within(editor).queryByText("Saves once you leave the field")).not.toBeNull();
    await user.keyboard("0");
    await user.tab();
    await waitFor(() => expect(puts()).toHaveLength(1), { timeout: 2000 });
    expect(puts()[0].body.checkUrl).toBe("http://192.168.1.20");
    await user.clear(within(editor).getByLabelText(/^Address to check/));
    await user.keyboard("{Enter}");
    await waitFor(() => expect(puts()).toHaveLength(2), { timeout: 2000 });
    expect(puts()[1].body.checkUrl).toBe("");
  });

  it("keeps the state for a change that leaves the check be", async () => {
    const user = userEvent.setup();
    let polls = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        const method = init?.method ?? "GET";
        if (url === "/api/groups") return new Promise<Response>(() => {});
        if (url === "/api/status") {
          polls += 1;
          return Response.json({ checkedAt: Date.now(), results: [{ id: "plex", up: true, status: 200, ms: 203 }] });
        }
        if (method === "GET") return Response.json({});
        const body = init?.body ? JSON.parse(String(init.body)) : {};
        sent.push({ url, method, body });
        return respond(url, method, body);
      })
    );
    window.history.replaceState(null, "", "/admin/apps?edit=plex");
    render(
      <ToastProvider>
        <ConfirmProvider>
          <Harness apps={[plex, nas]} edit="plex" checks />
        </ConfirmProvider>
      </ToastProvider>
    );
    const editor = await screen.findByRole("region", { name: "Edit Plex" });
    await waitFor(() => expect(polls).toBe(1));
    await user.type(within(editor).getByLabelText("Name"), "!");
    await waitFor(() => expect(puts()).toHaveLength(1), { timeout: 2000 });
    expect(polls).toBe(1);
  });
});

// #1231: which integration's figures an app's card shows.
describe("Apps: the figures on its card", () => {
  const sonarr = integrationSchema.parse({ id: "sonarr", type: "sonarr", url: "https://tv.example.com", apiKey: "k" });
  const pve = integrationSchema.parse({ id: "pve", type: "proxmox", name: "Rack", url: "https://pve.lan:8006" });
  const tv = app({ id: "tv", name: "TV" });
  const open = async (a: AppItem = tv) => {
    window.history.replaceState(null, "", `/admin/apps?edit=${a.id}&section=figures`);
    mount([a], a.id, "figures");
    return screen.findByRole("region", { name: `Edit ${a.name}` });
  };
  const ticked = (editor: HTMLElement) => within(editor).getAllByRole<HTMLInputElement>("checkbox").filter((c) => c.checked).map((c) => c.closest("label")!.textContent);
  // As they're stored with the last save.
  const last = () => {
    const { integration, figures, figuresFor } = stored("tv", puts().at(-1)!.body);
    return { integration, figures, figuresFor };
  };

  it("offers the one at its address, and sets nothing until it's taken", async () => {
    integrations = [sonarr, pve];
    const user = userEvent.setup();
    const editor = await open();
    expect(within(editor).getByLabelText<HTMLSelectElement>("Integration").value).toBe("");
    expect(within(editor).getByText("Sonarr looks like this app's service.")).toBeTruthy();
    expect(sent).toHaveLength(0);
    await user.click(within(editor).getByRole("button", { name: "Show its figures" }));
    // The keyboard goes on from what it set.
    expect(document.activeElement).toBe(within(editor).getByLabelText("Integration"));
    await waitFor(() => expect(puts()).toHaveLength(1));
    // The kind's own first few, which nothing is written for.
    expect(last()).toEqual({ integration: "sonarr" });
    expect(ticked(editor)).toEqual(["Imported this week", "Coming up in two weeks", "Grabbed this week"]);
    expect(within(editor).queryByRole("button", { name: "Show its figures" })).toBeNull();
  });

  it("offers nothing where none is at its address", async () => {
    integrations = [pve];
    expect(within(await open()).queryByRole("button", { name: "Show its figures" })).toBeNull();
  });

  it("keeps up to four, in the order they're ticked, and who they're for", async () => {
    integrations = [sonarr];
    checksOn = true;
    const user = userEvent.setup();
    const editor = await open({ ...tv, integration: "sonarr", figures: ["upcoming"] });
    // The last of an integration's stays.
    expect(within(editor).getByLabelText<HTMLInputElement>("Coming up in two weeks").disabled).toBe(true);
    expect(within(editor).getByText(/For none, choose None as the integration\./)).toBeTruthy();
    for (const name of ["Response time of its check", "Health errors", "Grabbed this week"]) await user.click(within(editor).getByLabelText(name));
    await waitFor(() => expect(last().figures).toEqual(["upcoming", "response", "errors", "grabbed"]));
    expect(within(editor).getByLabelText<HTMLInputElement>("Health warnings").disabled).toBe(true);
    // And in whatever order they're put after (#1486).
    const order = () => within(editor).getAllByRole("button", { name: /^Leave out / }).map((b) => b.getAttribute("aria-label")!.slice(10));
    expect(order()).toEqual(["Coming up in two weeks", "Response time of its check", "Health errors", "Grabbed this week"]);
    await user.click(within(editor).getByRole("button", { name: "Move Health errors up" }));
    await waitFor(() => expect(last().figures).toEqual(["upcoming", "errors", "response", "grabbed"]));
    await user.selectOptions(within(editor).getByLabelText("Who sees them"), "members");
    await waitFor(() => expect(last().figuresFor).toBe("members"));
    expect(within(editor).getByText("Anyone signed in who sees the app gets them.")).toBeTruthy();
    // Who gets less than all of them, beside each.
    expect(within(editor).getByLabelText("In the queue (admins only)")).toBeTruthy();
    // Members have Health unless it's taken from them, so these get all of it.
    expect(within(editor).getByLabelText("Health warnings")).toBeTruthy();
    await user.selectOptions(within(editor).getByLabelText("Who sees them"), "public");
    expect(within(editor).getByLabelText("Health warnings (not for visitors)")).toBeTruthy();
    expect(within(editor).getByLabelText("Response time of its check (not for visitors)")).toBeTruthy();
    await user.selectOptions(within(editor).getByLabelText("Who sees them"), "members");
    // None again: all three go.
    await user.selectOptions(within(editor).getByLabelText("Integration"), "");
    await waitFor(() => expect(last()).toEqual({ figures: ["response"], figuresFor: "members" }));
    await user.click(within(editor).getByLabelText("Response time of its check"));
    await waitFor(() => expect(last()).toEqual({}));
    checksOn = false;
  });

  // #1486: the editor had no values, and said nothing of one that's off.
  it("shows what each says now, or why the card has none", async () => {
    integrations = [sonarr, integrationSchema.parse({ id: "off", type: "radarr", url: "https://films.example.com", apiKey: "k", enabled: false })];
    const data = { upcoming: [{ title: "x", subtitle: "", at: null }], recent: [], health: [], downloads: { total: 7, stuck: [] } };
    monitor = [{ id: "sonarr", type: "sonarr", label: "Sonarr", configured: true, enabled: true, urlSet: true, actionsAllowed: false, data, error: null, at: null }];
    checksOn = true;
    checked = [{ id: "tv", up: true, status: 200, ms: 142 }];
    const user = userEvent.setup();
    const editor = await open({ ...tv, integration: "sonarr" });
    const beside = (name: string) => within(editor).getByLabelText(name).closest("label")!.nextElementSibling?.textContent;
    await waitFor(() => expect(beside("In the queue")).toBe("7"));
    expect([beside("Coming up in two weeks"), beside("Missing")]).toEqual(["1", "–"]);
    // And its own check's time, which had none.
    await waitFor(() => expect(beside("Response time of its check")).toBe("142 ms"));
    await user.selectOptions(within(editor).getByLabelText("Integration"), "off");
    expect(within(editor).getByText(/^It's switched off, so the card shows none of these/)).toBeTruthy();
    monitor = [];
    checked = [];
    checksOn = false;
  });

  it("keeps what another kind has too, and puts the response time beside its own", async () => {
    integrations = [sonarr, pve];
    const user = userEvent.setup();
    const editor = await open({ ...tv, figures: ["response"] });
    await user.selectOptions(within(editor).getByLabelText("Integration"), "pve");
    await waitFor(() => expect(last()).toMatchObject({ integration: "pve", figures: ["guests", "nodes", "cpu", "response"] }));
    await user.selectOptions(within(editor).getByLabelText("Integration"), "sonarr");
    await waitFor(() => expect(last()).toMatchObject({ integration: "sonarr", figures: ["imported", "upcoming", "grabbed", "response"] }));
  });
});

// #1521: "Application added", and it was on no board.
describe("Apps: one no card shows", () => {
  const cardsFor = (...groups: string[]) => {
    const widgets = groups.map((group) => widgetInstanceSchema.parse({ id: `apps-${group || "all"}`, type: "apps", filter: { group } }));
    site = { boards: [boardSchema.parse({ id: "home", layout: { sections: widgets.map((w) => ({ widget: w.id })) } })], widgets };
  };
  beforeEach(() => {
    followed.length = 0;
    groupsThere = [
      { id: "media", name: "Media" },
      { id: "lab", name: "Lab" },
    ];
    cardsFor("media");
    respond = (url, _method, body) => {
      const group = groupsThere.find((g) => g.name === body.groupName)?.id ?? (body.groupName as string);
      return Response.json(stored(url === "/api/apps" ? "new1" : url.split("/").pop()!, { ...body, group }));
    };
  });
  afterEach(() => {
    groupsThere = [];
    site = { boards: [], widgets: [] };
  });

  const start = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(screen.getByRole("button", { name: "New app" }));
    const editor = editorOf("New app");
    await user.type(within(editor).getByLabelText("Name"), "Grocy");
    await user.type(within(editor).getByLabelText(/^URL/), "https://grocy.example.com");
    return editor;
  };
  const toastOf = async (words: string) => (await screen.findByText(words)).closest<HTMLElement>("div")!;

  it("says so as it's added, with a button to its group", async () => {
    const user = userEvent.setup();
    mount([]);
    await user.click(within(await start(user)).getByRole("button", { name: "Add app" }));
    const toast = await toastOf("Application added, on no board: no card shows apps in no group");
    await user.click(within(toast).getByRole("button", { name: "Choose a group" }));
    expect(followed).toEqual(["/admin/apps?edit=new1&section=details&field=group"]);
  });

  it("leads to Boards & widgets where another group isn't what it needs", async () => {
    const user = userEvent.setup();
    mount([]);
    const editor = await start(user);
    await user.selectOptions(within(editor).getByLabelText("Group"), "Lab");
    await user.click(within(editor).getByRole("button", { name: "Add app" }));
    const toast = await toastOf("Application added, on no board: no card shows the group Lab");
    await user.click(within(toast).getByRole("button", { name: "Boards & widgets" }));
    expect(followed).toEqual(["/admin/boards"]);
  });

  it("only says it's added when a card shows it", async () => {
    const user = userEvent.setup();
    mount([]);
    const editor = await start(user);
    await user.selectOptions(within(editor).getByLabelText("Group"), "Media");
    await user.click(within(editor).getByRole("button", { name: "Add app" }));
    expect(within(await toastOf("Application added")).queryByRole("button")).toBeNull();
    expect(screen.queryByText("No card shows it")).toBeNull();
  });

  // There from the start: coming with the first letter of its address, it was
  // read out over the typing.
  it("says it in a new app's editor before anything's typed", async () => {
    const user = userEvent.setup();
    mount([]);
    await user.click(screen.getByRole("button", { name: "New app" }));
    within(editorOf("New app")).getByText("On no board: no card shows apps in no group.");
  });

  // The message goes by itself.
  it("keeps it by the group in the editor, for as long as it's so", async () => {
    const user = userEvent.setup();
    mount([app({ id: "plex", name: "Plex", group: "media" })]);
    await user.click(screen.getByRole("button", { name: "Edit Plex" }));
    const editor = editorOf("Edit Plex");
    const group = within(editor).getByLabelText("Group");
    const note = () => within(editor).queryByText(/^On no board/)?.closest("[role=status]");
    expect(note()).toBeUndefined();
    await user.selectOptions(group, "Lab");
    expect(note()?.textContent).toBe("On no board: no card shows the group Lab. Add one under Boards & widgets.");
    within(editor).getByRole("link", { name: "Boards & widgets" });
    // Told on the field itself too.
    expect(group.getAttribute("aria-describedby")?.split(" ")).toContain(note()?.id);
    await user.selectOptions(group, "None");
    expect(note()?.textContent).toBe("On no board: no card shows apps in no group. Choose a group that has one, or add a card under Boards & widgets.");
    // A group of its own, which no card can be for yet.
    await user.selectOptions(group, "New group…");
    await user.type(within(editor).getByLabelText("New group's name"), "Kitchen{Enter}");
    expect(note()?.textContent).toContain("no card shows the group Kitchen");
    await user.selectOptions(group, "Media");
    expect(note()).toBeUndefined();
  });

  it("says it on the row, to a screen reader as well", () => {
    mount([app({ id: "plex", name: "Plex", group: "media" }), nas, app({ id: "ping", name: "Router", onBoards: false })]);
    const chip = within(rowOf("NAS")).getByText("No card shows it");
    expect(chip.title).toBe("On no board: no card shows apps in no group");
    expect(screen.getByRole("button", { name: "Edit NAS" }).getAttribute("aria-describedby")).toBe(chip.id);
    // One has a card, and the other is off the boards by choice.
    for (const name of ["Plex", "Router"]) {
      expect(within(rowOf(name)).queryByText("No card shows it")).toBeNull();
      expect(screen.getByRole("button", { name: `Edit ${name}` }).hasAttribute("aria-describedby")).toBe(false);
    }
  });

  it("doesn't mark every row where no board has an Applications card", () => {
    cardsFor();
    mount([nas]);
    expect(screen.queryByText("No card shows it")).toBeNull();
  });

  it("says nothing of one that's off the boards by choice", async () => {
    const user = userEvent.setup();
    mount([app({ id: "ping", name: "Router", onBoards: false })]);
    await user.click(screen.getByRole("button", { name: "Edit Router" }));
    expect(within(editorOf("Edit Router")).queryByText(/^On no board/)).toBeNull();
  });
});

// #1529: the second of two saves put back what the first had changed.
describe("Apps: an app changed elsewhere while its editor is open", () => {
  // What the server has by now, for a save that changes the same field.
  const refuse = (changed: string[], now: AppItem) => () => Response.json({ error: "Changed elsewhere", changed, now }, { status: 409 });
  const type = async (user: ReturnType<typeof userEvent.setup>, editor: HTMLElement, label: string, value: string) => {
    await user.clear(within(editor).getByLabelText(label));
    await user.type(within(editor).getByLabelText(label), value);
  };
  const open = async (user: ReturnType<typeof userEvent.setup>, name: string) => {
    mount();
    await user.click(screen.getByRole("button", { name: `Edit ${name}` }));
    return editorOf(`Edit ${name}`);
  };

  it("takes in what was changed there with a save, and says so", async () => {
    const user = userEvent.setup();
    respond = (_url, _method, body) => Response.json(stored("nas", { ...body, name: "Storage" }));
    const editor = await open(user, "NAS");
    await user.type(within(editor).getByLabelText("Subtitle"), "TrueNAS");
    await within(editor).findByText("Saved. This was changed elsewhere too, and that change is here now", {}, { timeout: 2000 });
    expect(within(editor).getByLabelText<HTMLInputElement>("Name").value).toBe("Storage");
    expect(screen.queryByRole("alert")).toBeNull();
    // The next save is made from that.
    await user.type(within(editor).getByLabelText("Subtitle"), "!");
    await waitFor(() => expect(puts()).toHaveLength(2), { timeout: 2000 });
    expect(puts()[1].body).toMatchObject({ subtitle: "TrueNAS!", was: { name: "Storage", subtitle: "TrueNAS" } });
    expect(puts()[1].body).not.toHaveProperty("name");
  });

  it("shows both of one changed in both, waits for the answer, and shows the newer one", async () => {
    const user = userEvent.setup();
    const now = app({ ...nas, name: "Storage", subtitle: "Attic" });
    const editor = await open(user, "NAS");
    respond = refuse(["name"], now);
    await type(user, editor, "Name", "Files");
    const alert = await within(editor).findByRole("alert", {}, { timeout: 2000 });
    expect(alert.textContent).toContain("NAS was changed elsewhere meanwhile, and both changes can't be kept. Yours isn't saved yet.");
    expect(alert.textContent).not.toContain("the rest of what you changed");
    expect(alert.textContent).toContain("NameNewer:StorageYours:Files");
    // Somebody typing keeps the keyboard, and nothing goes out till it's answered.
    expect(document.activeElement).toBe(within(editor).getByLabelText("Name"));
    await user.keyboard("!");
    expect(alert.textContent).toContain("Yours:Files!");
    await new Promise((r) => setTimeout(r, SAVE_DELAY_MS + 200));
    expect(puts()).toHaveLength(1);
    const newer = within(editor).getByRole("button", { name: "Show the newer one" });
    newer.focus();
    await user.keyboard("{Enter}");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(within(editor).getByLabelText<HTMLInputElement>("Name").value).toBe("Storage");
    expect(within(editor).getByLabelText<HTMLInputElement>("Subtitle").value).toBe("Attic");
    // The keyboard is back in the field, and nothing's left to save.
    expect(document.activeElement).toBe(within(editor).getByLabelText("Name"));
    await user.keyboard("{Enter}");
    expect(editor.isConnected).toBe(true);
    await user.click(close(editor));
    expect(puts()).toHaveLength(1);
    expect(rowNames()).toContain("Storage");
  });

  it("saves yours over it when that's chosen, with the other's other changes kept", async () => {
    const user = userEvent.setup();
    const now = app({ ...nas, name: "Storage", subtitle: "Attic" });
    const editor = await open(user, "NAS");
    respond = refuse(["name"], now);
    await type(user, editor, "Name", "Files");
    const alert = await within(editor).findByRole("alert", {}, { timeout: 2000 });
    // Whichever is chosen, so is the rest of what's changed here.
    await user.type(within(editor).getByLabelText("Tags"), "disks");
    expect(alert.textContent).toContain("Yours isn't saved yet. Whichever you choose, the rest of what you changed is kept.");
    respond = (_url, _method, body) => Response.json(stored("nas", body));
    await user.click(within(editor).getByRole("button", { name: "Keep mine" }));
    await waitFor(() => expect(puts()).toHaveLength(2));
    expect(puts()[1].body).toMatchObject({ name: "Files", tags: ["disks"], was: { name: "Storage", subtitle: "Attic" } });
    expect(Object.keys(puts()[1].body).sort()).toEqual(["name", "tags", "was"]);
    await within(editor).findByText("Saved");
    expect(within(editor).getByLabelText<HTMLInputElement>("Subtitle").value).toBe("Attic");
  });

  it("asks, on Close, before the change is dropped", async () => {
    const user = userEvent.setup();
    const editor = await open(user, "NAS");
    respond = refuse(["name"], app({ ...nas, name: "Storage" }));
    await type(user, editor, "Name", "Files");
    // Close saves it first, and the question is what comes of it.
    await user.click(close(editor));
    const newer = await within(editor).findByRole("button", { name: "Show the newer one" });
    expect(document.activeElement).toBe(newer);
    await user.keyboard("{Escape}");
    expect(within(editor).getByRole("alert").textContent).toBe("Files has changes that can't be saved. It was changed elsewhere meanwhile.");
    expect(document.activeElement).toBe(within(editor).getByRole("button", { name: "Keep editing" }));
    await user.keyboard("{Enter}");
    expect(document.activeElement).toBe(within(editor).getByRole("button", { name: "Show the newer one" }));
    await user.keyboard("{Escape}");
    await user.click(within(editor).getByRole("button", { name: "Discard changes" }));
    expect(screen.queryByRole("region", { name: "Edit Files" })).toBeNull();
    expect(puts()).toHaveLength(1);
    expect(rowNames()).toEqual(["Plex", "Storage", "Wiki"]);
  });

  it("says one was deleted, and adds it again as it is here", async () => {
    const user = userEvent.setup();
    const editor = await open(user, "NAS");
    respond = () => Response.json({ error: "Not found" }, { status: 404 });
    await type(user, editor, "Name", "Files");
    const alert = await within(editor).findByRole("alert", {}, { timeout: 2000 });
    expect(alert.textContent).toBe("NAS was deleted elsewhere meanwhile, so your change isn't saved.");
    // One that can't be, it says why, and still offers it.
    respond = () => Response.json({ error: "Failed to save" }, { status: 500 });
    const again = within(editor).getByRole("button", { name: "Add it again" });
    again.focus();
    await user.keyboard("{Enter}");
    await waitFor(() => expect(within(editor).getByRole("alert").textContent).toContain("Couldn't add it: Try again in a moment."));
    respond = (_url, _method, body) => Response.json(stored("nas", body));
    await user.keyboard("{Enter}");
    await within(editor).findByText("Saved");
    expect(puts().at(-1)).toMatchObject({ url: "/api/apps/nas", body: { name: "Files", url: "https://nas.example.com", restoreAt: 1, was: { id: "nas", name: "NAS" } } });
    expect(document.activeElement).toBe(within(editor).getByLabelText("Name"));
    // And it's an app like any other again.
    await type(user, editor, "Subtitle", "x");
    await waitFor(() => expect(puts().at(-1)!.body).toMatchObject({ subtitle: "x", was: { name: "Files" } }), { timeout: 2000 });
  });

  it("takes one that's left deleted off the list", async () => {
    const user = userEvent.setup();
    const editor = await open(user, "NAS");
    respond = () => Response.json({ error: "Not found" }, { status: 404 });
    await type(user, editor, "Name", "Files");
    await user.click(await within(editor).findByRole("button", { name: "Leave it deleted" }, { timeout: 2000 }));
    expect(rowNames()).toEqual(["Plex", "Wiki"]);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "New app" }));
    expect(puts()).toHaveLength(1);
  });

  it("doesn't take its own save for somebody else's, when the page stays after all", async () => {
    const user = userEvent.setup();
    respond = (_url, _method, body) => Response.json(stored("nas", body));
    const editor = await open(user, "NAS");
    await user.type(within(editor).getByLabelText("Name"), "!");
    // A download, say.
    window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
    await within(editor).findByText("Saved");
    await user.type(within(editor).getByLabelText("Name"), "?");
    await waitFor(() => expect(puts()).toHaveLength(2), { timeout: 2000 });
    expect(puts()[1].body).toMatchObject({ name: "NAS!?", was: { name: "NAS!" } });
  });

  // The try-out's: stored, with its answer lost on the way.
  it("doesn't ask about a change of its own that it never heard back about", async () => {
    const user = userEvent.setup();
    const editor = await open(user, "NAS");
    respond = () => Promise.reject(new TypeError("Failed to fetch"));
    await type(user, editor, "Name", "Files");
    await within(editor).findByText("Couldn't save: the server can't be reached. It's saved once it answers.", {}, { timeout: 2000 });
    const there = app({ ...nas, name: "Files", subtitle: "Attic" });
    respond = (_url, _method, body) =>
      (body.was as AppItem).name === "NAS" ? refuse(["name"], there)() : Response.json(stored("nas", { ...body, was: there }));
    await user.type(within(editor).getByLabelText("Name"), "!");
    await waitFor(() => expect(puts()).toHaveLength(3), { timeout: 4000 });
    expect(puts()[2].body).toMatchObject({ name: "Files!", was: { name: "Files" } });
    expect(Object.keys(puts()[2].body).sort()).toEqual(["name", "was"]);
    await within(editor).findByText("Saved");
    expect(within(editor).queryByRole("alert")).toBeNull();
    // What somebody else changed meanwhile is here too.
    expect(within(editor).getByLabelText<HTMLInputElement>("Subtitle").value).toBe("Attic");
  });

  // #1532: it waited for the next change, or Save now.
  it("saves what never reached the server once it answers", async () => {
    const user = userEvent.setup();
    const editor = await open(user, "NAS");
    respond = () => new Response("<html>502 Bad Gateway</html>", { status: 502 });
    await type(user, editor, "Name", "Files");
    await within(editor).findByText("Couldn't save: the server can't be reached. It's saved once it answers.", {}, { timeout: 2000 });
    expect(puts()).toHaveLength(1);
    respond = (_url, _method, body) => Response.json(stored("nas", body));
    // As the Wi-Fi comes back.
    window.dispatchEvent(new Event("online"));
    await within(editor).findByText("Saved");
    expect(puts()).toHaveLength(2);
    expect(puts()[1].body).toMatchObject({ name: "Files", was: { name: "NAS" } });
  });

  // #1532: the page that comes after a reload, which may be drawn from before
  // the last change was stored.
  describe("after a reload", () => {
    const leave = async (user: ReturnType<typeof userEvent.setup>) => {
      const { unmount } = mount();
      await user.click(screen.getByRole("button", { name: "Edit NAS" }));
      respond = () => new Promise(() => {});
      await user.type(within(editorOf("Edit NAS")).getByLabelText("Name"), "!");
      window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
      await waitFor(() => expect(puts()).toHaveLength(1));
      unmount();
      sent.length = 0;
    };

    it("takes in the change sent as the page went, and doesn't take it for somebody else's", async () => {
      const user = userEvent.setup();
      await leave(user);
      const answer = (_url: string, _method: string, body: Record<string, unknown>) => Response.json(stored("nas", { ...nas, ...body, subtitle: "Attic" }));
      let reach = () => {};
      respond = (...asked) => new Promise((done) => (reach = () => done(answer(...asked))));
      const editor = await open(user, "NAS");
      respond = answer;
      reach();
      await waitFor(() => expect(within(editor).getByLabelText<HTMLInputElement>("Name").value).toBe("NAS!"));
      expect(within(editor).getByLabelText<HTMLInputElement>("Subtitle").value).toBe("Attic");
      expect(puts()[0].body).toMatchObject({ name: "NAS!", was: { name: "NAS" } });
      await user.type(within(editor).getByLabelText("Name"), "?");
      await waitFor(() => expect(puts()).toHaveLength(2), { timeout: 2000 });
      expect(puts()[1].body).toMatchObject({ name: "NAS!?", was: { name: "NAS!", subtitle: "Attic" } });
      expect(window.sessionStorage.length).toBe(0);
    });

    it("doesn't ask about it when the same field is changed before that's heard of", async () => {
      const user = userEvent.setup();
      await leave(user);
      const there = app({ ...nas, name: "NAS!" });
      let reach = () => {};
      respond = () => new Promise((done) => (reach = () => done(Response.json(there))));
      const editor = await open(user, "NAS");
      respond = (_url, _method, body) => ((body.was as AppItem).name === "NAS" ? refuse(["name"], there)() : Response.json(stored("nas", { ...there, ...body })));
      await type(user, editor, "Name", "Files");
      reach();
      await waitFor(() => expect(puts()).toHaveLength(3), { timeout: 4000 });
      expect(puts()[2].body).toMatchObject({ name: "Files", was: { name: "NAS!" } });
      await within(editor).findByText("Saved");
      expect(within(editor).queryByRole("alert")).toBeNull();
    });

    it("has the new group whose name was being typed", async () => {
      const user = userEvent.setup();
      const editor = await open(user, "NAS");
      respond = () => new Promise(() => {});
      await user.selectOptions(within(editor).getByLabelText("Group"), "New group…");
      // Not named yet, it stays in the one it's in.
      window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
      await user.type(within(editor).getByLabelText("New group's name"), "Storage");
      expect(puts()).toEqual([]);
      const leaves = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(leaves);
      expect(leaves.defaultPrevented).toBe(false);
      await waitFor(() => expect(puts()).toHaveLength(1));
      expect(puts()[0].body).toMatchObject({ groupName: "Storage", was: { name: "NAS" } });
    });

    it("says so where it was refused, once", async () => {
      const user = userEvent.setup();
      await leave(user);
      respond = refuse(["name"], app({ ...nas, name: "Storage" }));
      const { unmount } = mount();
      await screen.findByText("Your last change to NAS isn't saved. It was changed elsewhere meanwhile.");
      expect(rowNames()).toContain("Storage");
      unmount();
      sent.length = 0;
      mount();
      await new Promise((r) => setTimeout(r, 50));
      expect(puts()).toEqual([]);
    });

    it("sends nothing again once the page has stayed and saved since", async () => {
      const user = userEvent.setup();
      const { unmount } = mount();
      await user.click(screen.getByRole("button", { name: "Edit NAS" }));
      respond = (_url, _method, body) => Response.json(stored("nas", { ...nas, ...body }));
      const editor = editorOf("Edit NAS");
      await user.type(within(editor).getByLabelText("Name"), "!");
      window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
      await within(editor).findByText("Saved");
      await user.type(within(editor).getByLabelText("Name"), "?");
      await waitFor(() => expect(puts()).toHaveLength(2), { timeout: 2000 });
      await within(editor).findByText("Saved");
      unmount();
      sent.length = 0;
      mount();
      await new Promise((r) => setTimeout(r, 50));
      expect(puts()).toEqual([]);
    });
  });

  // The try-out's: Undo put back this page's own copy, from before.
  it("puts back what was deleted as it was stored, not as this page had it", async () => {
    const user = userEvent.setup();
    const there = app({ ...nas, name: "Storage", subtitle: "Attic" });
    respond = (url) => Response.json(url === "/api/apps/restore" ? [plex, wiki, there] : { ok: true, removed: { item: there, index: 2 } });
    const editor = await open(user, "NAS");
    await user.click(within(editor).getByRole("button", { name: "Delete" }));
    await user.click(within(screen.getByRole("alertdialog", { name: "Delete “NAS”?" })).getByRole("button", { name: "Delete" }));
    await screen.findByText("Deleted “Storage”");
    expect(rowNames()).toEqual(["Plex", "Wiki"]);
    await user.click(screen.getByRole("button", { name: "Undo" }));
    await screen.findByText("Restored “Storage”");
    expect(sent.at(-1)).toMatchObject({ url: "/api/apps/restore", body: { item: { name: "Storage", subtitle: "Attic" }, index: 2 } });
    expect(rowNames()).toEqual(["Plex", "Wiki", "Storage"]);
  });

  it("says so once the page is left, when there's nowhere to ask", async () => {
    const user = userEvent.setup();
    // The page goes, and the admin's frame with its messages stays.
    const { rerender } = mount();
    await user.click(screen.getByRole("button", { name: "Edit NAS" }));
    respond = refuse(["name"], app({ ...nas, name: "Storage" }));
    await user.type(within(editorOf("Edit NAS")).getByLabelText("Name"), "!");
    rerender(<ToastProvider><ConfirmProvider><p>Another page</p></ConfirmProvider></ToastProvider>);
    await screen.findByText("Your last change to NAS isn't saved. It was changed elsewhere meanwhile.");
  });
});
