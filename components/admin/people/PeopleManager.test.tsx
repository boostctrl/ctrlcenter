import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { configSchema } from "@/lib/schema";
import type { Account, Listing } from "./peopleView";
import { viewAsFrom } from "@/lib/what-they-see";

vi.mock("@/components/PrefsProvider", async (original) => ({
  ...(await original<typeof import("@/components/PrefsProvider")>()),
  useLookPrefs: () => ({ surfaceIsLight: false }),
}));
// Where links went, and what the address is asked for as the page is drawn.
const pushed: string[] = [];
let address: string | null = null;
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  useRouter: () => ({ push: (href: string) => pushed.push(href), refresh: () => {}, replace: () => {} }),
  usePathname: () => "/admin/people",
  useSearchParams: () => (address === null ? null : new URLSearchParams(address)),
}));

const { default: AdminShell } = await import("../AdminShell");
const { default: PeoplePage } = await import("../pages/PeoplePage");

// The Accounts & groups page (#590): accounts as rows that edit in place,
// what an admin can do to each, and the groups.
const config = configSchema.parse({});
const account = (over: Partial<Account> & { id: string }): Account => ({
  name: "",
  role: "member",
  enabled: true,
  groups: [],
  totp: false,
  mustChangePassword: false,
  requireTwoFactor: false,
  passkeys: 0,
  passkeyList: [],
  hasPassword: true,
  invite: null,
  provider: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  lastSignInAt: "",
  sessions: 0,
  ...over,
});
const phone = { id: "p1", name: "Phone", rpId: "home.example.com", createdAt: 1, lastUsedAt: null };
const LISTING: Listing = {
  current: "admin",
  permissions: { everyone: ["counts", "calendarPage", "readingPage"], members: ["counts", "calendarPage", "readingPage", "mediaPage", "playing", "health"], groups: {} },
  groups: ["family", "ops"],
  groupUsage: [
    { id: "family", members: ["sam"], boards: 1, apps: 2, bookmarks: 0, only: 1 },
    { id: "ops", members: [], boards: 0, apps: 0, bookmarks: 0, only: 0 },
  ],
  accounts: [
    account({ id: "admin", name: "Jordan", role: "admin", totp: true, sessions: 1 }),
    account({ id: "sam", name: "Sam", groups: ["family"], requireTwoFactor: true, passkeys: 1, passkeyList: [phone], sessions: 2 }),
    account({ id: "kim", requireTwoFactor: true, mustChangePassword: true }),
    account({ id: "lee", hasPassword: false, invite: { purpose: "invite", expiresAt: Date.now() + 70 * 3_600_000 } }),
    account({ id: "old", enabled: false }),
  ],
};

type Sent = { url: string; method: string; body: Record<string, unknown> | null };
let sent: Sent[];
let listing: Listing;
// The permissions kept for a look at the site with them (#1404).
let kept: unknown;
let respond: (s: Sent) => Response | Promise<Response> | null;
const to = (url: string, method: string) => sent.filter((s) => s.url === url && s.method === method);
const rows = () => [...document.querySelectorAll<HTMLElement>("[data-row]")].map((r) => r.getAttribute("data-row"));
const row = (id: string) => document.querySelector<HTMLElement>(`[data-row="${id}"]`)!;
const editorOf = (name: string) => screen.getByRole("region", { name });

function mount(edit?: string, at = edit ? `/admin/people?edit=${edit}` : "/admin/people") {
  window.history.replaceState(null, "", at);
  return render(page(edit));
}
const page = (edit?: string, view?: "permissions") => (
    <AdminShell
      initial={{
        apps: [],
        bookmarks: [],
        settings: config.settings,
        widgets: config.widgets,
        boards: config.boards,
        groups: [],
        integrations: [],
        themes: [],
        twoFactorEnabled: true,
      }}
      account={{ id: "admin", name: "Jordan" }}
    >
      <PeoplePage edit={edit} view={view} />
    </AdminShell>
);

beforeEach(() => {
  sent = [];
  pushed.length = 0;
  address = null;
  listing = structuredClone(LISTING);
  respond = () => null;
  kept = null;
  window.sessionStorage.clear();
  window.history.replaceState(null, "", "/admin/people");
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
      if (method === "GET") {
        if (url === "/api/accounts") return Response.json(listing);
        if (url === "/api/permissions/preview") return Response.json({ change: kept });
        if (url === "/api/sessions") {
          return Response.json({ sessions: [{ id: "s1", account: "sam", ip: "10.0.0.2", userAgent: "Mozilla/5.0 (iPhone) Safari/605", createdAt: 1, lastSeenAt: 2 }] });
        }
        if (url === "/api/tokens?all=1") {
          return Response.json({ tokens: [{ id: "t1", account: "sam", name: "Home Assistant", scope: "read", expiresAt: null, lastUsedAt: null }] });
        }
        return Response.json({});
      }
      const s = { url, method, body: init?.body ? JSON.parse(String(init.body)) : null };
      sent.push(s);
      return respond(s) ?? Response.json({ ok: true });
    })
  );
});
afterEach(() => vi.unstubAllGlobals());

describe("Accounts: the list (#590)", () => {
  it("lists each account with how it signs in, and counts a passkey as two-factor (#575)", async () => {
    mount();
    await screen.findByRole("button", { name: "Edit Sam" });
    expect(rows()).toEqual(["admin", "sam", "kim", "lee", "old"]);
    expect(row("admin").textContent).toContain("(you)");
    expect(row("admin").textContent).toContain("Authenticator");
    // Required, and satisfied by the passkey: no "must set up 2FA".
    expect(row("sam").textContent).toContain("1 passkey · required");
    expect(row("sam").textContent).toContain("family");
    expect(row("kim").textContent).toContain("Two-factor required, not set up");
    expect(row("lee").textContent).toContain("Invite not used yet");
    expect(row("old").textContent).toContain("Disabled");
    expect(screen.getByRole("tab", { name: "Accounts (5)" }).getAttribute("aria-selected")).toBe("true");
  });

  it("keeps what can't be done to yourself or the founding admin out of the menu", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(await screen.findByRole("button", { name: "More for Jordan" }));
    expect(screen.getAllByRole("menuitem").map((m) => m.textContent)).toEqual(["Edit", "Sign out everywhere else"]);
    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("button", { name: "More for Sam" }));
    expect(screen.getAllByRole("menuitem").map((m) => m.textContent)).toEqual([
      "Edit",
      "View as",
      "Send reset link",
      "Sign out everywhere",
      "Disable",
      "Remove account",
    ]);
  });

  it("disables an account from its menu, after saying what that does", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(await screen.findByRole("button", { name: "More for Sam" }));
    await user.click(screen.getByRole("menuitem", { name: "Disable" }));
    const dialog = screen.getByRole("alertdialog");
    expect(dialog.textContent).toContain("They are signed out everywhere and can't sign in until enabled again.");
    await user.click(within(dialog).getByRole("button", { name: "Disable" }));
    await waitFor(() => expect(to("/api/accounts/sam", "PATCH")).toHaveLength(1));
    expect(to("/api/accounts/sam", "PATCH")[0].body).toEqual({ enabled: false });
  });

  it("uses the display name in the removal toast", async () => {
    const user = userEvent.setup();
    listing.accounts.push(account({ id: "riley", name: "Riley" }));
    mount();
    await user.click(await screen.findByRole("button", { name: "More for Riley" }));
    await user.click(screen.getByRole("menuitem", { name: "Remove account" }));
    await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Remove account" }));
    await waitFor(() => expect(to("/api/accounts/riley", "DELETE")).toHaveLength(1));
    expect(await screen.findByText("Removed Riley")).toBeTruthy();
  });
});

describe("Accounts: an account's editor (#590)", () => {
  it("opens where its row was, with its four sections", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(await screen.findByRole("button", { name: "Edit Sam" }));
    const editor = editorOf("Edit Sam");
    expect(rows()).toEqual(["admin", "kim", "lee", "old"]);
    await waitFor(() =>
      expect(within(editor).getAllByRole("tab").map((t) => t.textContent)).toEqual([
        "ProfileMember · family",
        "What they see1/1 board",
        "Sign-in1 passkey · required",
        "Sessions & tokens2 sessions · 1 token",
      ])
    );
    expect(window.location.search).toBe("?edit=sam");
  });

  // #1374: Back brings the page as it was first asked for.
  it("stays closed on Back to a page a link opened it on, once it's been closed", async () => {
    const user = userEvent.setup();
    const { unmount } = mount("sam");
    const editor = await screen.findByRole("region", { name: "Edit Sam" });
    await user.click(within(editor).getAllByRole("button", { name: "Close" }).at(-1)!);
    await waitFor(() => expect(screen.queryByRole("region", { name: "Edit Sam" })).toBeNull());
    unmount();
    window.history.replaceState(null, "", "/admin/people");
    mount("sam", "/admin/people");
    await screen.findByRole("button", { name: "Edit Sam" });
    expect(screen.queryByRole("region", { name: "Edit Sam" })).toBeNull();
  });

  it("says what they see, and offers to view it as them (#786)", async () => {
    const user = userEvent.setup();
    mount("sam");
    const editor = await screen.findByRole("region", { name: "Edit Sam" });
    await user.click(within(editor).getByRole("tab", { name: /What they see/ }));
    expect(within(editor).getByText("Boards they can open (1 of 1)")).toBeTruthy();
    expect(within(editor).getByRole("link", { name: "View as Sam" }).getAttribute("href")).toBe("/admin/view-as/sam");
    // An admin sees everything, and has no View as.
    await user.click(within(editor).getByRole("tab", { name: /Profile/ }));
    await user.selectOptions(within(editor).getByRole("combobox", { name: /^Role/ }), "admin");
    await user.click(within(editor).getByRole("tab", { name: /What they see/ }));
    await waitFor(() => expect(within(editor).getByText(/Admins see every board/)).toBeTruthy());
    expect(within(editor).queryByRole("link", { name: "View as Sam" })).toBeNull();
  });

  // #1195: choosing Admin to see what they'd see made them one.
  it("shows what a role or a group would give them, and keeps it only when it's saved", async () => {
    const user = userEvent.setup();
    listing.permissions = { everyone: ["counts"], members: ["counts"], groups: {} };
    listing.permissions.groups = { ops: ["playing"] };
    mount("sam");
    const editor = await screen.findByRole("region", { name: "Edit Sam" });
    const tab = (name: RegExp) => user.click(within(editor).getByRole("tab", { name }));
    const role = () => within(editor).getByRole("combobox", { name: /^Role/ }) as HTMLSelectElement;
    await tab(/What they see/);
    expect(within(editor).getByText("Permissions (1 of 6)")).toBeTruthy();
    await tab(/Profile/);
    await user.click(within(editor).getByRole("button", { name: "ops" }));
    expect(within(editor).getByText("Shown in ops. Nothing changes for Sam until you save.")).toBeTruthy();
    expect(within(editor).queryByText("Changes save as you make them")).toBeNull();
    await tab(/What they see/);
    expect(within(editor).getByText("Counts and states, What’s playing")).toBeTruthy();
    // Put back, and as it was.
    await user.click(within(editor).getByRole("button", { name: "Put back" }));
    expect(within(editor).getByText("Permissions (1 of 6)")).toBeTruthy();
    // Tried again and left: nothing was sent, and it says so.
    await tab(/Profile/);
    await user.selectOptions(role(), "admin");
    await user.click(within(editor).getAllByRole("button", { name: /Close/ })[0]);
    expect(await screen.findByText("Sam's role and groups are as they were: the change wasn't saved")).toBeTruthy();
    expect(sent).toEqual([]);
    await user.click(screen.getByRole("button", { name: "Edit Sam" }));
    const again = editorOf("Edit Sam");
    expect((within(again).getByRole("combobox", { name: /^Role/ }) as HTMLSelectElement).value).toBe("member");
    // Saved, it's theirs, with nothing else sent.
    await user.selectOptions(within(again).getByRole("combobox", { name: /^Role/ }), "admin");
    await user.click(within(again).getByRole("button", { name: "Save role and groups" }));
    await waitFor(() => expect(to("/api/accounts/sam", "PATCH").map((s) => s.body)).toEqual([{ role: "admin", groups: ["family"] }]));
  });

  it("says nothing of a change not saved when the editor closes on its save", async () => {
    const user = userEvent.setup();
    mount("sam");
    const editor = await screen.findByRole("region", { name: "Edit Sam" });
    let answer: (r: Response) => void = () => {};
    respond = () => new Promise<Response>((resolve) => (answer = resolve));
    await user.click(within(editor).getByRole("button", { name: "ops" }));
    await user.click(within(editor).getByRole("button", { name: "Save role and groups" }));
    await user.click(within(editor).getAllByRole("button", { name: /Close/ })[0]);
    await waitFor(() => expect(screen.queryByRole("region", { name: "Edit Sam" })).toBeNull());
    listing.accounts[1].groups = ["family", "ops"];
    answer(Response.json({ ok: true }));
    expect(await screen.findByText("Saved what Sam sees")).toBeTruthy();
    expect(screen.queryByText(/the change wasn't saved/)).toBeNull();
    expect(row("sam").textContent).toContain("family, ops");
  });

  it("saves the name and requirement as they change, and nothing else", async () => {
    const user = userEvent.setup();
    mount("sam");
    const editor = await screen.findByRole("region", { name: "Edit Sam" });
    const name = within(editor).getByRole("textbox", { name: "Display name" });
    await user.clear(name);
    await user.type(name, "Sam Patel");
    await waitFor(() => expect(to("/api/accounts/sam", "PATCH").at(-1)?.body).toEqual({ name: "Sam Patel", requireTwoFactor: true }), { timeout: 2000 });
    await user.click(within(editor).getByRole("tab", { name: /^Sign-in/ }));
    await user.click(within(editor).getByRole("switch", { name: /^Require two-factor authentication/ }));
    await waitFor(() => expect(to("/api/accounts/sam", "PATCH").at(-1)?.body).toMatchObject({ requireTwoFactor: false }), { timeout: 2000 });
    expect(within(editor).getByRole("tab", { name: /^Sign-in/ }).textContent).toBe("Sign-in1 passkey");
  });

  it("lists the account's passkeys and removes a lost one, after asking (#577)", async () => {
    const user = userEvent.setup();
    mount("sam");
    const editor = await screen.findByRole("region", { name: "Edit Sam" });
    await user.click(within(editor).getByRole("tab", { name: /^Sign-in/ }));
    expect(within(editor).getAllByText("Phone").length).toBeGreaterThan(0);
    within(editor).getByText(/Works at home\.example\.com · never used/);
    within(editor).getByText("No authenticator app; a passkey counts as two-factor.");
    await user.click(within(editor).getByRole("button", { name: "Remove Phone" }));
    const dialog = screen.getByRole("alertdialog");
    expect(dialog.textContent).toContain("Remove Phone from Sam?");
    await user.click(within(dialog).getByRole("button", { name: "Remove passkey" }));
    await waitFor(() => expect(to("/api/accounts/sam/passkeys/p1", "DELETE")).toHaveLength(1));
  });

  it("makes a reset link and shows it once (#579)", async () => {
    const user = userEvent.setup();
    respond = (s) => (s.url === "/api/accounts/sam/invite" ? Response.json({ token: "cci_aaaaaaaa_" + "b".repeat(40), purpose: "reset", expiresAt: Date.now() + 72 * 3_600_000 }, { status: 201 }) : null);
    mount("sam");
    const editor = await screen.findByRole("region", { name: "Edit Sam" });
    await user.click(within(editor).getByRole("tab", { name: /^Sign-in/ }));
    await user.click(within(editor).getByRole("button", { name: "Send reset link" }));
    const field = (await screen.findByRole("textbox", { name: "Reset link for Sam" })) as HTMLInputElement;
    expect(field.value).toBe(`${window.location.origin}/invite/cci_aaaaaaaa_${"b".repeat(40)}`);
    screen.getByText(/Shown once: copy it now.*their current one keeps working until then/);
    await user.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.queryByRole("textbox", { name: "Reset link for Sam" })).toBeNull();
  });

  it("can still set a password by hand, folded away under the link", async () => {
    const user = userEvent.setup();
    mount("kim");
    const editor = await screen.findByRole("region", { name: "Edit kim" });
    await user.click(within(editor).getByRole("tab", { name: /^Sign-in/ }));
    within(editor).getByText("Set for them; they choose their own at the next sign-in.");
    await user.click(within(editor).getByRole("button", { name: "Or set a password for them yourself" }));
    const set = within(editor).getByRole("button", { name: "Set password" }) as HTMLButtonElement;
    await user.type(within(editor).getByLabelText(/^New password/), "short");
    expect(set.disabled).toBe(true);
    await user.type(within(editor).getByLabelText(/^New password/), "-but-long-enough");
    await user.click(set);
    await waitFor(() => expect(to("/api/accounts/kim/password", "POST")[0]?.body).toEqual({ password: "short-but-long-enough" }));
  });

  it("shows its sessions and tokens, to sign out and to revoke", async () => {
    const user = userEvent.setup();
    mount("sam");
    const editor = await screen.findByRole("region", { name: "Edit Sam" });
    await user.click(within(editor).getByRole("tab", { name: /^Sessions/ }));
    await within(editor).findByText("Safari on iOS");
    within(editor).getByText(/Read · doesn't expire · never used/);
    await user.click(within(editor).getByRole("button", { name: "Sign out everywhere" }));
    await waitFor(() => expect(to("/api/accounts/sam/sessions/end", "POST")).toHaveLength(1));
    await user.click(within(editor).getByRole("button", { name: "Revoke Home Assistant" }));
    await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Revoke" }));
    await waitFor(() => expect(to("/api/tokens/t1", "DELETE")).toHaveLength(1));
  });

  it("sends your own sign-in to your account page, and offers no way to remove or disable yourself", async () => {
    mount("admin");
    const editor = await screen.findByRole("region", { name: "Edit Jordan" });
    expect(within(editor).queryByRole("button", { name: /Remove account|Disable/ })).toBeNull();
    expect(within(editor).getByRole("link", { name: "My account" }).getAttribute("href")).toBe("/account");
    expect((within(editor).getByRole("combobox", { name: /^Role/ }) as HTMLSelectElement).disabled).toBe(true);
  });
});

describe("Accounts: adding one (#579, #590)", () => {
  it("adds with an invite link by default, and shows the link once", async () => {
    const user = userEvent.setup();
    respond = (s) =>
      s.url === "/api/accounts" && s.method === "POST"
        ? Response.json({ ...account({ id: "ned", name: "Ned" }), invite: { token: "cci_cccccccc_" + "d".repeat(40), purpose: "invite", expiresAt: Date.now() + 72 * 3_600_000 } }, { status: 201 })
        : null;
    mount();
    await user.click(await screen.findByRole("button", { name: "New account" }));
    const editor = editorOf("New account");
    expect(within(editor).getAllByRole("tab").map((t) => t.textContent)).toEqual(["ProfileMember · no groups", "What they see1/1 board", "AccessInvite link"]);
    // Nothing is sent until it has a sign-in name that can be one.
    await user.click(within(editor).getByRole("button", { name: "Add account" }));
    within(editor).getByText("It needs a sign-in name.");
    await user.type(within(editor).getByRole("textbox", { name: /^Sign-in name/ }), "Sam");
    await user.click(within(editor).getByRole("button", { name: "Add account" }));
    within(editor).getByText("There is already an account called sam.");
    expect(to("/api/accounts", "POST")).toHaveLength(0);
    await user.clear(within(editor).getByRole("textbox", { name: /^Sign-in name/ }));
    await user.type(within(editor).getByRole("textbox", { name: /^Sign-in name/ }), "ned");
    await user.type(within(editor).getByRole("textbox", { name: "Display name" }), "Ned");
    await user.click(within(editor).getByRole("button", { name: "family" }));
    await user.click(within(editor).getByRole("button", { name: "Add account" }));
    await waitFor(() => expect(to("/api/accounts", "POST")).toHaveLength(1));
    expect(to("/api/accounts", "POST")[0].body).toEqual({ id: "ned", name: "Ned", role: "member", groups: ["family"], requireTwoFactor: false, invite: true });
    const field = (await screen.findByRole("textbox", { name: "Invite link for Ned" })) as HTMLInputElement;
    expect(field.value).toContain("/invite/cci_cccccccc_");
  });

  it("adds with a first password to hand over, when that is chosen", async () => {
    const user = userEvent.setup();
    respond = (s) => (s.url === "/api/accounts" && s.method === "POST" ? Response.json({ ...account({ id: "ned" }), invite: null }, { status: 201 }) : null);
    mount();
    await user.click(await screen.findByRole("button", { name: "New account" }));
    const editor = editorOf("New account");
    await user.type(within(editor).getByRole("textbox", { name: /^Sign-in name/ }), "ned");
    await user.click(within(editor).getByRole("tab", { name: /^Access/ }));
    await user.click(within(editor).getByRole("button", { name: "Set a first password" }));
    await user.click(within(editor).getByRole("button", { name: "Add account" }));
    within(editor).getByText("A first password needs at least 12 characters.");
    await user.type(within(editor).getByLabelText(/^First password/), "ned-first-pass-12");
    await user.click(within(editor).getByRole("switch", { name: /^Require two-factor authentication/ }));
    await user.click(within(editor).getByRole("button", { name: "Add account" }));
    await waitFor(() => expect(to("/api/accounts", "POST")).toHaveLength(1));
    expect(to("/api/accounts", "POST")[0].body).toEqual({
      id: "ned",
      name: "",
      role: "member",
      groups: [],
      requireTwoFactor: true,
      password: "ned-first-pass-12",
      mustChangePassword: true,
    });
    // No link to show for it.
    await waitFor(() => expect(screen.queryByRole("region", { name: "New account" })).toBeNull());
    expect(screen.queryByRole("textbox", { name: /link for/ })).toBeNull();
  });
});

describe("Groups (#505)", () => {
  const groups = async (user: ReturnType<typeof userEvent.setup>) => {
    mount();
    await user.click(await screen.findByRole("tab", { name: "Groups (2)" }));
    return within(screen.getByRole("region", { name: "Groups" }));
  };
  const group = (id: string) => document.querySelector<HTMLElement>(`[data-group="${id}"]`)!;

  it("lists each group with who is in it and what is shared with it", async () => {
    const user = userEvent.setup();
    await groups(user);
    expect(group("family").textContent).toContain("1 member: Sam · Shared with it: 1 board, 2 apps");
    expect(group("ops").textContent).toContain("No members · Nothing shared with it yet");
  });

  it("adds a group", async () => {
    const user = userEvent.setup();
    const view = await groups(user);
    await user.click(screen.getByRole("button", { name: "New group" }));
    await user.type(view.getByRole("textbox", { name: /^New group/ }), " Guests ");
    await user.click(view.getByRole("button", { name: "Add group" }));
    await waitFor(() => expect(to("/api/account-groups", "POST")[0]?.body).toEqual({ id: "guests" }));
  });

  it("asks before a rename merges two groups", async () => {
    const user = userEvent.setup();
    respond = (s) => (s.url === "/api/account-groups/ops" && s.body?.merge === false ? Response.json({ error: "taken" }, { status: 409 }) : null);
    listing.permissions = { everyone: ["counts"], members: ["counts"], groups: { ops: ["health"] } };
    await groups(user);
    await user.click(within(group("ops")).getByRole("button", { name: "Rename ops" }));
    const field = within(group("ops")).getByRole("textbox", { name: /^New name for ops/ });
    await user.clear(field);
    await user.type(field, "family");
    await user.click(within(group("ops")).getByRole("button", { name: "Rename" }));
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog.textContent).toContain("Merge ops into family?");
    // Which isn't handed on (#1183): the others in family weren't chosen for it.
    expect(dialog.textContent).toContain("It doesn't give family what ops also sees (Health)");
    await user.click(within(dialog).getByRole("button", { name: "Merge" }));
    await waitFor(() => expect(to("/api/account-groups/ops", "PATCH").map((s) => s.body)).toEqual([{ id: "family", merge: false }, { id: "family", merge: true }]));
  });

  it("says what removing a group does before it goes", async () => {
    const user = userEvent.setup();
    await groups(user);
    await user.click(within(group("family")).getByRole("button", { name: "Remove family" }));
    const dialog = screen.getByRole("alertdialog");
    expect(dialog.textContent).toContain("1 account leaves it. 1 item shared with this group alone becomes visible to admins only.");
    await user.click(within(dialog).getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(to("/api/account-groups/family", "DELETE")).toHaveLength(1));
  });

  // #1183: what only the group had goes with it.
  it("says what a group's members no longer see", async () => {
    const user = userEvent.setup();
    listing.permissions = { everyone: ["counts"], members: ["counts"], groups: { family: ["playing"] } };
    await groups(user);
    await user.click(within(group("family")).getByRole("button", { name: "Remove family" }));
    expect(screen.getByRole("alertdialog").textContent).toContain("What it lets its members see goes with it: What’s playing.");
  });
});

// #1183: what everyone, members and each group see.
describe("Permissions", () => {
  const permissions = async (user: ReturnType<typeof userEvent.setup>) => {
    mount();
    await screen.findByRole("button", { name: "Edit Sam" });
    await user.click(screen.getByRole("tab", { name: "Permissions" }));
    return within(screen.getByRole("region", { name: "Permissions" }));
  };
  const box = (view: ReturnType<typeof within>, name: string) => view.getByRole("checkbox", { name }) as HTMLInputElement;
  const groupBox = (view: ReturnType<typeof within>, group: string, name: string) => box(within(view.getByRole("group", { name: `What ${group} gets on top` })), name);
  // Off, and still there for the keyboard.
  const off = (view: ReturnType<typeof within>) => view.getByRole("button", { name: "Save" }).getAttribute("aria-disabled") === "true";

  it("shows each set, and what everyone has is members' without a choice", async () => {
    const view = await permissions(userEvent.setup());
    expect(box(view, "Counts and states, for everyone").checked).toBe(true);
    expect(box(view, "Counts and states, for members (everyone has it)")).toMatchObject({ checked: true, disabled: true });
    expect(box(view, "What’s playing, for everyone").checked).toBe(false);
    expect(box(view, "What’s playing, for members")).toMatchObject({ checked: true, disabled: false });
    expect(view.getByText(/a group has nothing to add/)).toBeTruthy();
    expect(off(view)).toBe(true);
    expect(view.queryByRole("button", { name: "Use the defaults" })).toBeNull();
    expect(view.getByRole("link", { name: "View as a visitor" }).getAttribute("href")).toBe("/admin/view-as/~visitor");
  });

  it("sends the sets and a group's on Save, and not before", async () => {
    const user = userEvent.setup();
    const view = await permissions(user);
    await user.click(box(view, "What’s playing, for members"));
    await user.click(groupBox(view, "ops", "What’s playing"));
    await user.click(box(view, "Calendar page, for everyone"));
    expect(view.getByText("Not saved yet: everyone sees what they did before.")).toBeTruthy();
    // Kept while the accounts are looked at.
    await user.click(screen.getByRole("tab", { name: /^Accounts/ }));
    await user.click(screen.getByRole("tab", { name: "Permissions · not saved" }));
    const back = within(screen.getByRole("region", { name: "Permissions" }));
    expect(sent).toEqual([]);
    const now = { everyone: ["counts", "readingPage"], members: ["counts", "calendarPage", "readingPage", "mediaPage", "health"], groups: { ops: ["playing"] } } as Listing["permissions"];
    respond = (s) => {
      if (s.url !== "/api/permissions") return null;
      listing.permissions = now;
      return Response.json({ permissions: now });
    };
    await user.click(back.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(to("/api/permissions", "PATCH").map((s) => s.body)).toEqual([{ everyone: { take: ["calendarPage"] }, members: { take: ["playing"] }, groups: { ops: { give: ["playing"] } } }]));
    await waitFor(() => expect(off(back)).toBe(true));
    // The keyboard is where it was, on a button that's off now.
    expect(document.activeElement).toBe(back.getByRole("button", { name: "Save" }));
    await user.click(back.getByRole("button", { name: "Save" }));
    expect(to("/api/permissions", "PATCH")).toHaveLength(1);
    await user.click(screen.getByRole("tab", { name: /^Groups/ }));
    expect(document.querySelector('[data-group="ops"]')!.textContent).toContain("Also sees: What’s playing");
  });

  it("puts back what was changed, and keeps it when a save is refused", async () => {
    const user = userEvent.setup();
    const view = await permissions(user);
    respond = () => Response.json({ error: "Not now" }, { status: 400 });
    await user.click(box(view, "Health, for everyone"));
    await user.click(view.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Not now")).toBeTruthy();
    expect(box(view, "Health, for everyone").checked).toBe(true);
    await user.click(view.getByRole("button", { name: "Put back" }));
    expect(box(view, "Health, for everyone").checked).toBe(false);
  });

  it("goes on with what's left when a group changed since was renamed or removed", async () => {
    const user = userEvent.setup();
    listing.permissions.members = ["counts", "calendarPage", "readingPage"];
    const view = await permissions(user);
    await user.click(groupBox(view, "ops", "Health"));
    await user.click(groupBox(view, "family", "Health"));
    // Renamed under Groups meanwhile, and the list read again.
    await user.click(screen.getByRole("tab", { name: /^Groups/ }));
    respond = () => {
      listing.groupUsage = listing.groupUsage.map((g) => (g.id === "ops" ? { ...g, id: "crew" } : g));
      return null;
    };
    await user.click(within(document.querySelector<HTMLElement>('[data-group="ops"]')!).getByRole("button", { name: "Remove ops" }));
    await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(document.querySelector('[data-group="crew"]')).toBeTruthy());
    await user.click(screen.getByRole("tab", { name: /^Permissions/ }));
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(to("/api/permissions", "PATCH").map((s) => s.body)).toEqual([{ groups: { family: { give: ["health"] } } }]));
  });

  it("says when What's playing or Health does nothing, and goes back to the defaults", async () => {
    const user = userEvent.setup();
    const view = await permissions(user);
    const note = () => view.queryByText(/there they do nothing/)?.textContent;
    expect(note()).toBeUndefined();
    await user.click(box(view, "Counts and states, for everyone"));
    await user.click(box(view, "Counts and states, for members"));
    expect(note()).toContain("get: members don’t have it");
    await user.click(view.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(to("/api/permissions", "PATCH")).toHaveLength(1));
    await user.click(view.getByRole("button", { name: "Put back" }));
    expect(note()).toBeUndefined();
  });

  it("asks before a link leaves what isn't saved, and goes there on Leave", async () => {
    const user = userEvent.setup();
    const view = await permissions(user);
    const link = document.createElement("a");
    link.href = "/admin/apps";
    link.textContent = "Apps";
    document.body.append(link);
    await user.click(box(view, "Health, for everyone"));
    await user.click(link);
    const ask = () => within(screen.getByRole("alertdialog", { name: "Leave without saving?" }));
    await user.click(ask().getByRole("button", { name: "Cancel" }));
    expect(pushed).toEqual([]);
    expect(box(view, "Health, for everyone").checked).toBe(true);
    const leaving = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(leaving);
    expect(leaving.defaultPrevented).toBe(true);
    await user.click(link);
    await user.click(ask().getByRole("button", { name: "Leave" }));
    await waitFor(() => expect(pushed).toEqual(["/admin/apps"]));
    link.remove();
  });

  // #1404
  it("looks at the site as someone with what isn't saved, without asking to leave it", async () => {
    const user = userEvent.setup();
    const view = await permissions(user);
    const who = view.getByRole("combobox", { name: "See the site as" }) as HTMLSelectElement;
    // An admin has everything whatever is ticked.
    expect([...who.options].map((o) => o.text)).toEqual(["A visitor", "Sam (family)", "kim", "lee", "old"]);
    await user.selectOptions(who, "sam");
    expect(view.getByRole("link", { name: "View as Sam" }).getAttribute("href")).toBe("/admin/view-as/sam");
    await user.click(box(view, "Health, for everyone"));
    await user.click(view.getByRole("button", { name: "View as Sam" }));
    await waitFor(() => expect(pushed).toEqual(["/admin/view-as/~unsaved-sam"]));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(to("/api/permissions/preview", "POST").map((s) => s.body)).toEqual([{ everyone: { give: ["health"] } }]);
    expect(to("/api/permissions", "PATCH")).toEqual([]);
    expect(viewAsFrom("~unsaved-sam")).toBe("/admin/people?view=permissions&as=sam&unsaved=1");
  });

  it("has whom it was as, back from the look, where it was opened", async () => {
    vi.stubGlobal("scrollTo", vi.fn());
    vi.stubGlobal("scrollY", 420);
    const user = userEvent.setup();
    const view = await permissions(user);
    await user.selectOptions(view.getByRole("combobox", { name: "See the site as" }), "sam");
    await user.click(box(view, "Health, for everyone"));
    await user.click(view.getByRole("button", { name: "View as Sam" }));
    await waitFor(() => expect(pushed).toHaveLength(1));
    const back = viewAsFrom("~unsaved-sam")!;
    cleanup();
    window.history.replaceState(null, "", back);
    kept = { everyone: { give: ["health"] } };
    render(page(undefined, "permissions"));
    const look = await screen.findByRole("button", { name: "View as Sam" });
    await waitFor(() => expect(document.activeElement).toBe(look));
    expect(window.scrollTo).toHaveBeenCalledWith(0, 420);
    await user.keyboard("{Shift}");
    expect(window.location.search).toBe("?view=permissions");
  });

  it("goes back to it from a member's pages it opened, and to their account from ones opened there", async () => {
    const user = userEvent.setup();
    const view = await permissions(user);
    await user.selectOptions(view.getByRole("combobox", { name: "See the site as" }), "sam");
    const look = view.getByRole("link", { name: "View as Sam" });
    look.addEventListener("click", (e) => e.preventDefault());
    await user.click(look);
    expect(viewAsFrom("sam")).toBe("/admin/people?view=permissions&as=sam");
    expect(viewAsFrom("kim")).toBeNull();
    await user.click(screen.getByRole("tab", { name: /^Accounts/ }));
    await user.click(screen.getByRole("button", { name: "More for Sam" }));
    await user.click(screen.getByRole("menuitem", { name: "View as" }));
    expect(viewAsFrom("sam")).toBeNull();
  });

  it("stays, and says why, when they can't be tried", async () => {
    const user = userEvent.setup();
    const view = await permissions(user);
    await user.click(box(view, "Health, for everyone"));
    respond = (s) => (s.url === "/api/permissions/preview" ? Response.json({ error: "There's no group called ops now" }, { status: 404 }) : null);
    await user.click(view.getByRole("button", { name: "View as a visitor" }));
    expect(await screen.findByText("There's no group called ops now")).toBeTruthy();
    expect(pushed).toEqual([]);
    expect(box(view, "Health, for everyone").checked).toBe(true);
  });

  it("has the ticks as they were, back from the look", async () => {
    window.history.replaceState(null, "", "/admin/people?view=permissions&unsaved=1");
    kept = { everyone: { give: ["health"], take: ["counts"] } };
    render(page(undefined, "permissions"));
    expect(await screen.findByRole("tab", { name: "Permissions · not saved" })).toBeTruthy();
    const view = within(screen.getByRole("region", { name: "Permissions" }));
    expect([box(view, "Health, for everyone").checked, box(view, "Counts and states, for everyone").checked]).toEqual([true, false]);
    expect(view.getByText(/^Here again as you left them\. Not saved yet/)).toBeTruthy();
    // Until something's done here: a reload after a Save has what's stored.
    expect(window.location.search).toBe("?view=permissions&unsaved=1");
    await userEvent.setup().click(box(view, "Health, for members (everyone has it)").closest("td")!);
    expect(window.location.search).toBe("?view=permissions");
    await userEvent.setup().click(box(view, "Health, for everyone"));
    expect(view.getByText(/^Not saved yet/)).toBeTruthy();
  });

  // The page promised they'd be there, and Back in the browser had them as
  // last saved, without a word.
  it("has them however someone comes back to it, until they're put back", async () => {
    const user = userEvent.setup();
    kept = { everyone: { give: ["health"] } };
    mount();
    await user.click(await screen.findByRole("tab", { name: "Permissions · not saved" }));
    const view = within(screen.getByRole("region", { name: "Permissions" }));
    expect(view.getByText(/^Here again/)).toBeTruthy();
    expect(box(view, "Health, for everyone").checked).toBe(true);
    const ended = () => to("/api/permissions/preview", "DELETE").length;
    expect(ended()).toBe(0);
    await user.click(view.getByRole("button", { name: "Put back" }));
    expect([box(view, "Health, for everyone").checked, ended()]).toEqual([false, 1]);
    // Nothing the server knows of now: there's nothing to end.
    await user.click(box(view, "Health, for everyone"));
    await user.click(box(view, "Health, for everyone"));
    expect(ended()).toBe(1);
  });

  it("doesn't bring back what someone left without saving", async () => {
    const user = userEvent.setup();
    kept = { everyone: { give: ["health"] } };
    mount();
    await screen.findByRole("tab", { name: "Permissions · not saved" });
    const link = document.createElement("a");
    link.href = "/admin/apps";
    document.body.append(link);
    await user.click(link);
    link.remove();
    expect(to("/api/permissions/preview", "DELETE")).toEqual([]);
    await user.click(within(screen.getByRole("alertdialog", { name: "Leave without saving?" })).getByRole("button", { name: "Leave" }));
    await waitFor(() => expect(pushed).toEqual(["/admin/apps"]));
    expect(to("/api/permissions/preview", "DELETE")).toHaveLength(1);
  });

  // Back in the browser draws the page from before, and again as it's read.
  it("has them when the page is drawn again after they came", async () => {
    kept = { everyone: { give: ["health"] } };
    window.history.replaceState(null, "", "/admin/people?view=permissions&unsaved=1");
    const { unmount } = render(page(undefined, "permissions"));
    await screen.findByRole("tab", { name: "Permissions · not saved" });
    unmount();
    render(page(undefined, "permissions"));
    expect(await screen.findByRole("tab", { name: "Permissions · not saved" })).toBeTruthy();
    expect(window.location.search).toBe("?view=permissions&unsaved=1");
  });

  it("says nothing of kept ones that are as saved by now", async () => {
    kept = { members: { give: [listing.permissions.members[0]] } };
    mount();
    await screen.findByRole("button", { name: "Edit Sam" });
    expect(screen.getByRole("tab", { name: "Permissions" })).toBeTruthy();
  });

  it("says when they weren't kept", async () => {
    window.history.replaceState(null, "", "/admin/people?view=permissions&unsaved=1");
    render(page(undefined, "permissions"));
    expect(await screen.findByText(/weren't kept/)).toBeTruthy();
    expect(await screen.findByRole("tab", { name: "Permissions" })).toBeTruthy();
  });

  it("closes an open editor for a link to it, as its tab does", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(await screen.findByRole("button", { name: "Edit Sam" }));
    expect(window.location.search).toBe("?edit=sam");
    const link = document.createElement("a");
    link.href = "/admin/people?view=permissions";
    link.textContent = "Permissions, from the search";
    document.body.append(link);
    await user.click(link);
    link.remove();
    expect(await screen.findByRole("region", { name: "Permissions" })).toBeTruthy();
    await waitFor(() => expect(window.location.search).toBe(""));
    await user.click(screen.getByRole("tab", { name: /^Accounts/ }));
    expect(screen.queryByRole("region", { name: "Edit Sam" })).toBeNull();
  });

  it("opens from a link followed on the page, whichever tab is open", async () => {
    const user = userEvent.setup();
    address = "";
    const { rerender } = mount();
    await screen.findByRole("button", { name: "Edit Sam" });
    const tab = (name: string | RegExp) => screen.getByRole("tab", { name }).getAttribute("aria-selected");
    // What Next does as a link is followed, or the address replaced.
    const go = (to?: string) => {
      if (to) window.history.pushState(null, "", to);
      address = window.location.search.slice(1);
      rerender(page());
    };
    go("/admin/people?view=permissions");
    expect(tab("Permissions")).toBe("true");
    await user.click(screen.getByRole("tab", { name: /^Accounts/ }));
    expect(window.location.search).toBe("");
    go();
    expect(tab(/^Accounts/)).toBe("true");
    go("/admin/people?view=permissions");
    expect(tab("Permissions")).toBe("true");
    await user.click(screen.getByRole("tab", { name: /^Groups/ }));
    expect(window.location.search).toBe("?view=groups");
    // Back to where the page has no view, or its own link in the sidebar.
    go("/admin/people");
    expect(tab(/^Accounts/)).toBe("true");
    go("/admin/people?view=groups");
    // Found by its name in Jump to a setting, it's that one (#1536).
    const [group] = listing.groupUsage;
    go(`/admin/people?view=groups&at=${group.id}`);
    await waitFor(() => expect(document.activeElement).toBe(document.querySelector(`[data-group="${group.id}"]`)));
    expect(window.location.search).toBe("?view=groups");
    go("/admin/people?edit=sam");
    await waitFor(() => expect(editorOf("Edit Sam")).toBeTruthy());
  });
});
