import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { configSchema } from "@/lib/schema";
import type { Account, Listing } from "./peopleView";

vi.mock("@/components/PrefsProvider", async (original) => ({
  ...(await original<typeof import("@/components/PrefsProvider")>()),
  useLookPrefs: () => ({ surfaceIsLight: false }),
}));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  useRouter: () => ({ push: () => {}, refresh: () => {}, replace: () => {} }),
  usePathname: () => "/admin/people",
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
let respond: (s: Sent) => Response | null;
const to = (url: string, method: string) => sent.filter((s) => s.url === url && s.method === method);
const rows = () => [...document.querySelectorAll<HTMLElement>("[data-row]")].map((r) => r.getAttribute("data-row"));
const row = (id: string) => document.querySelector<HTMLElement>(`[data-row="${id}"]`)!;
const editorOf = (name: string) => screen.getByRole("region", { name });

function mount(edit?: string) {
  return render(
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
      <PeoplePage edit={edit} />
    </AdminShell>
  );
}

beforeEach(() => {
  sent = [];
  listing = structuredClone(LISTING);
  respond = () => null;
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

  it("saves the name, role, groups and requirement as they change, and nothing else", async () => {
    const user = userEvent.setup();
    mount("sam");
    const editor = await screen.findByRole("region", { name: "Edit Sam" });
    const name = within(editor).getByRole("textbox", { name: "Display name" });
    await user.clear(name);
    await user.type(name, "Sam Patel");
    await user.click(within(within(editor).getByRole("group", { name: "Groups for Sam Patel" })).getByRole("button", { name: "ops" }));
    await waitFor(
      () => expect(to("/api/accounts/sam", "PATCH").at(-1)?.body).toEqual({ name: "Sam Patel", role: "member", groups: ["family", "ops"], requireTwoFactor: true }),
      { timeout: 2000 }
    );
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
    await groups(user);
    await user.click(within(group("ops")).getByRole("button", { name: "Rename ops" }));
    const field = within(group("ops")).getByRole("textbox", { name: /^New name for ops/ });
    await user.clear(field);
    await user.type(field, "family");
    await user.click(within(group("ops")).getByRole("button", { name: "Rename" }));
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog.textContent).toContain("Merge ops into family?");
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
});
