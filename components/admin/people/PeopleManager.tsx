"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Loading } from "@/components/kit/states";
import { useRovingFocus } from "@/components/useRovingFocus";
import { buttonClasses } from "@/lib/buttons";
import { ChipGroup, ChipToggles } from "@/components/ChipGroup";
import { relativeTime, timeUntil } from "@/components/StatusTimeline";
import { apiErrorMessage } from "../apiError";
import { forgetAccounts } from "../AudiencePicker";
import { useConfirm } from "../Confirm";
import { CopyUrlField, useOrigin } from "../CopyUrlField";
import { fetchWithReauth } from "../reauth";
import { describeUserAgent } from "../Sessions";
import { useToast } from "../Toast";
import { useAsked } from "../useAsked";
import { Hint, SelectField, TextField, ToggleRow, fieldLabelClasses } from "../ui";
import InPlaceEditor from "../editor/InPlaceEditor";
import RowMenu from "../editor/RowMenu";
import { editInAddress, useItemEditor } from "../editor/useItemEditor";
import type { Target } from "../editor/editorMachine";
import GroupsPanel from "./GroupsPanel";
import PermissionsPanel, { Held } from "./PermissionsPanel";
import { changeOf, comesTo, rebased, withChange, type SetsDraft, type SetsEdit } from "./permissionsView";
import { useAdmin, useFollow } from "../AdminContext";
import WhatTheySeeSection, { seesSummary, useSeenSource } from "./WhatTheySee";
import { replaceAddress } from "@/lib/replace-address";
import { accountGroupId } from "@/lib/nav";
import { landOn } from "@/components/landOn";
import {
  LOOKED_AS_PARAM,
  UNSAVED_PARAM,
  VISITOR_ID,
  forgetViewAsFrom,
  permissionsHref,
  rememberViewAsFrom,
  viewAsFromAt,
  viewAsHref,
  whatTheySee,
  withUnsaved,
} from "@/lib/what-they-see";
import { accessOf } from "@/lib/permissions";
import { inOrder, type Permission, type PermissionsUpdate } from "@/lib/schema/permissions";
import {
  BLANK_ACCOUNT,
  accountLabel,
  accountSignIn,
  accountSummaries,
  draftOfAccount,
  expiresIn,
  initials,
  newAccountPayload,
  newAccountProblem,
  newAccountSummaries,
  plural,
  type Account,
  type Listing,
  type NewAccount,
} from "./peopleView";

// The Accounts & groups page (#590): who can sign in, as rows that open
// into the shared in-place editor. It was one long page of accounts, groups
// and an Add form that was always open, each account under a row of seven
// buttons.
//
// An account's name and two-factor requirement save as they are changed. Its
// role and groups say what it sees, so choosing one shows that first, and a
// Save makes it theirs (#1195). Everything else about it takes effect at once, and each
// keeps its own confirmation: a reset link, a removed passkey, signing it
// out, a revoked token. A new account is added with an invite link the
// person uses to choose their own password (#579), or with a first password
// to hand over.

type SessionRow = { id: string; account?: string; ip: string | null; userAgent: string; createdAt: number; lastSeenAt: number };
type TokenRow = { id: string; account: string; name: string; scope: "read" | "actions"; expiresAt: number | null; lastUsedAt: number | null };
// A one-time link just made: shown once, here.
type FreshLink = { account: string; label: string; token: string; purpose: "invite" | "reset"; expiresAt: number };

const json = (body: unknown) => ({ headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
// ?at= names a group to land on (useAsked).
const ASKED = ["at"];
export const VIEWS = ["accounts", "groups", "permissions"] as const;
export type View = (typeof VIEWS)[number];
const BASE = "/admin/people";
const PREVIEW = "/api/permissions/preview";
const draftFor = (a: Account): NewAccount => ({ ...BLANK_ACCOUNT, ...draftOfAccount(a), id: a.id });

export default function PeopleManager({
  initialEdit,
  initialSection,
  initialAdd,
  initialView,
}: {
  initialEdit?: string;
  initialSection?: string;
  // ?add= (#735): the editor of a new one opens.
  initialAdd?: string;
  // ?view=, for a link to the groups or the permissions.
  initialView?: View;
}) {
  const toast = useToast();
  const confirm = useConfirm();
  const router = useRouter();
  const seenSource = useSeenSource();
  const { adoptPermissions, readPermissions, readAccountGroups, draft: site } = useAdmin();
  // View as from a row's menu (#786): away from the page as a link would
  // go, past the open editor's leave guard (#585).
  const follow = useFollow();
  const viewAs = (id: string) => {
    forgetViewAsFrom();
    follow(viewAsHref(id));
  };
  const origin = useOrigin();
  const [listing, setListing] = useState<Listing | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [view, setView] = useState<View>(initialView ?? "accounts");
  // The address went to another of them with the page still open: a link
  // followed here, such as Jump to a setting's Permissions, or Back. Not one
  // that has changed again since, by a tab pressed meanwhile.
  const linked = useSearchParams()?.get("view") ?? null;
  const lastLinked = useRef(linked);
  useEffect(() => {
    if (lastLinked.current === linked) return;
    lastLinked.current = linked;
    if (new URLSearchParams(window.location.search).get("view") !== linked) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the address changed under the page
    setView(VIEWS.find((v) => v === linked) ?? "accounts");
  }, [linked]);
  // One of the groups, found by its name in the search (#1536).
  useAsked(ASKED, (asked) => landOn(accountGroupId(asked.get("at")!)));
  // The permission sets as they're being changed (#1183), and what they were
  // changed from, kept while the page is: a look at the accounts or the
  // groups leaves them be.
  const [setsEdit, setSetsEdit] = useState<SetsEdit | null>(null);
  // Whom Permissions looks at the site as (#1404); and, back from a look, how
  // far down the page it was opened from.
  const [lookAs, setLookAs] = useState(VISITOR_ID);
  const [backAt, setBackAt] = useState<number | null>(null);
  useLayoutEffect(() => {
    if (backAt === null) return;
    window.scrollTo(0, backAt);
    document.querySelector<HTMLElement>("[data-look]")?.focus({ preventScroll: true });
  }, [backAt]);
  // An account's role and groups as they're being tried (#1195).
  const [trying, setTrying] = useState<{ id: string; role: Account["role"]; groups: string[] } | null>(null);
  const [addingGroup, setAddingGroup] = useState(false);
  const [link, setLink] = useState<FreshLink | null>(null);
  // Every account's sessions and tokens, read when an editor opens.
  const [detail, setDetail] = useState<{ sessions: SessionRow[]; tokens: TokenRow[] } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch("/api/accounts").catch(() => null);
    if (!res?.ok) {
      toast("Couldn't load the accounts", "error");
      return null;
    }
    const read = (await res.json()) as Listing;
    setListing(read);
    readPermissions(read.permissions);
    readAccountGroups(read.groups);
    setNow(Date.now());
    // The audience pickers elsewhere read the same list.
    forgetAccounts();
    return read;
  }, [toast, readPermissions, readAccountGroups]);
  const loadDetail = useCallback(async () => {
    const [s, t] = await Promise.all([fetch("/api/sessions").catch(() => null), fetch("/api/tokens?all=1").catch(() => null)]);
    const sessions = s?.ok ? (((await s.json().catch(() => null)) as { sessions?: SessionRow[] } | null)?.sessions ?? []) : [];
    const tokens = t?.ok ? (((await t.json().catch(() => null)) as { tokens?: TokenRow[] } | null)?.tokens ?? []) : [];
    setDetail({ sessions, tokens });
  }, []);
  // The server has the changes of a look at the site with permissions that
  // aren't saved (#1404), or may: they go once there's nothing left to save.
  const held = useRef(false);
  const forget = useCallback(() => {
    if (!held.current) return;
    held.current = false;
    void fetch(PREVIEW, { method: "DELETE", keepalive: true }).catch(() => {});
  }, []);
  // Back from that look, the ticks as they were: by its Done, or by Back in
  // the browser or a link, which the address knows nothing of. Done's says so,
  // for a word when they weren't kept.
  const [restored, setRestored] = useState(false);
  const comeBack = useCallback(async () => {
    const from = new URLSearchParams(window.location.search);
    const as = from.get(LOOKED_AS_PARAM);
    const [read, kept] = await Promise.all([
      load(),
      fetch(PREVIEW)
        .then((r) => (r.ok ? (r.json() as Promise<{ change: PermissionsUpdate | null }>) : null))
        .catch(() => null),
    ]);
    if (!read) return;
    if (as !== null) {
      setLookAs(as);
      setBackAt(viewAsFromAt());
    }
    if (!kept?.change) return from.has(UNSAVED_PARAM) ? toast("The permissions you were trying weren't kept: that's for half an hour", "error") : undefined;
    const draft = withChange(read.permissions, kept.change, read.groupUsage.map((g) => g.id));
    // Saved by another admin meanwhile, say: there's nothing to go on with.
    if (!changeOf(read.permissions, draft)) return;
    held.current = true;
    setRestored(true);
    setSetsEdit((edit) => edit ?? { from: read.permissions, draft });
  }, [load, toast]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one read of the list after mount
    void comeBack();
  }, [comeBack]);
  // The address says it until something's done here, and no longer, or a reload
  // after a Save would ask for them again. Not as they come: Back in the
  // browser draws the page from before, and once more as it's read again.
  useEffect(() => {
    const tidy = () => {
      const at = new URL(window.location.href);
      const said = [UNSAVED_PARAM, LOOKED_AS_PARAM].filter((p) => at.searchParams.has(p));
      if (said.length === 0) return;
      for (const p of said) at.searchParams.delete(p);
      replaceAddress(at.pathname + at.search);
    };
    const on = ["pointerdown", "keydown"] as const;
    for (const e of on) window.addEventListener(e, tidy, true);
    return () => {
      for (const e of on) window.removeEventListener(e, tidy, true);
    };
  }, []);

  const accounts = listing?.accounts ?? [];
  const self = listing?.current ?? "";

  const stored = listing?.permissions ?? null;
  const sets = stored && setsEdit ? rebased(setsEdit, stored, listing?.groupUsage.map((g) => g.id) ?? []) : stored;
  const setsChange = stored && sets ? changeOf(stored, sets) : null;
  // Put back, or ticked back to how they were.
  const someTried = setsChange !== null;
  useEffect(() => {
    if (!someTried) forget();
  }, [someTried, forget]);
  const triedOn = trying ? accounts.find((a) => a.id === trying.id) : undefined;
  const unsavedRole = trying !== null && triedOn !== undefined && !asStored(triedOn, trying);
  const unsaved = setsChange !== null || unsavedRole;
  // Those two wait for a Save, so a link away asks before it drops them.
  const letGo = useRef(false);
  const mayLeave = (href: string) => {
    const to = new URL(href, window.location.href);
    if (to.pathname === BASE) {
      // A link to another tab with an editor open is that tab pressed: the
      // editor closes first, which takes its own address back.
      const linkedTo = VIEWS.find((v) => v === to.searchParams.get("view"));
      if (!target || !linkedTo) return true;
      show(linkedTo);
      return false;
    }
    if (!unsaved || letGo.current) return true;
    void confirm({
      title: "Leave without saving?",
      message:
        setsChange === null
          ? `${accountLabel(triedOn!)}'s role and groups stay as they were.`
          : unsavedRole
            ? "The permissions stay as they were, and so does the role you're trying."
            : "The permissions stay as they were.",
      confirmLabel: "Leave",
    }).then((ok) => {
      if (!ok) return;
      forget();
      // The open editor still has its say.
      letGo.current = true;
      follow(href);
      letGo.current = false;
    });
    return false;
  };
  useEffect(() => {
    if (!unsaved) return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [unsaved]);

  const editor = useItemEditor<NewAccount>({
    basePath: BASE,
    mayLeave,
    initialEdit,
    initialSection,
    initialAdd: initialAdd ? {} : undefined,
    draftOf: (target) => {
      if (target.kind === "new") return BLANK_ACCOUNT;
      const found = accounts.find((a) => a.id === target.id);
      return found ? draftFor(found) : null;
    },
    stored: (d) => d,
    validate: (d, target) =>
      target.kind === "new"
        ? newAccountProblem(
            d,
            accounts.map((a) => a.id)
          )
        : null,
    save: async (id, d, opts) => {
      // Not the role and groups, which wait for their own Save (#1195).
      const patch = { name: d.name.trim(), requireTwoFactor: d.requireTwoFactor };
      const res = await fetchWithReauth(`/api/accounts/${encodeURIComponent(id)}`, { method: "PATCH", ...json(patch), keepalive: opts?.keepalive });
      if (!res.ok) throw new Error(apiErrorMessage(await res.json().catch(() => null), "Couldn't save the account"));
      setListing((l) => (l ? { ...l, accounts: l.accounts.map((a) => (a.id === id ? { ...a, ...patch } : a)) } : l));
      forgetAccounts();
    },
    add: async (d) => {
      const res = await fetchWithReauth("/api/accounts", { method: "POST", ...json(newAccountPayload(d)) });
      const body = (await res.json().catch(() => null)) as (Account & { invite: { token: string; purpose: "invite" | "reset"; expiresAt: number } | null }) | null;
      if (!res.ok || !body) throw new Error(apiErrorMessage(body, "Couldn't add the account"));
      if (body.invite) setLink({ account: body.id, label: accountLabel(body), ...body.invite });
      toast(`Added ${accountLabel(body)}`);
      await load();
      return { id: body.id };
    },
  });
  const { target, draft, state } = editor;
  const openId = target?.kind === "item" ? target.id : null;
  const isNew = target?.kind === "new";
  function show(v: View) {
    if (v === view) return;
    // Leaving the accounts closes an open editor first, saving it.
    if (target) editor.requestClose();
    // With none open the address says which, for a reload, and so a link to
    // another is one. An editor's own closing sees to it.
    else replaceAddress(v === "accounts" ? BASE : `${BASE}?view=${v}`);
    setView(v);
  }
  // An editor opens among the accounts, whichever tab a link found.
  const openKey = isNew ? "new" : openId;
  const [lastOpen, setLastOpen] = useState(openKey);
  if (openKey !== lastOpen) {
    setLastOpen(openKey);
    if (openKey !== null) setView("accounts");
  }
  const open = (next: Target, anchor?: Element | null) => editor.requestOpen(next, { anchor });

  // The address named an account before the list had loaded: open it once
  // it has. Read before the editor's own effect, which finds no such account
  // yet and tidies it away; Back to a page whose editor was closed names none
  // (#1374).
  const asked = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (initialEdit) asked.current ??= editInAddress();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- as the page opens
  }, []);
  useEffect(() => {
    const id = asked.current;
    if (!id || !listing) return;
    asked.current = null;
    if (!target) editor.requestOpen({ kind: "item", id }, { section: id === initialEdit ? initialSection : undefined });
  }, [initialEdit, initialSection, listing, target, editor]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- a read of the sessions and tokens when an editor opens
    if (openId) void loadDetail();
  }, [openId, loadDetail]);

  // The editor closed on a role or a group that was only being tried: said,
  // as it's the one thing here that a close doesn't keep. Not while its Save
  // is out, which says how that went.
  useEffect(() => {
    if (!trying || trying.id === openId || busy) return;
    const left = listing?.accounts.find((a) => a.id === trying.id);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the editor's own state says when it closed
    setTrying(null);
    if (left && !asStored(left, trying)) toast(`${accountLabel(left)}'s role and groups are as they were: the change wasn't saved`, "error");
  }, [trying, openId, listing, toast, busy]);

  // One request that takes effect at once, then the list again.
  async function act(label: string, go: () => Promise<Response>, done?: string): Promise<Response | null> {
    setBusy(true);
    try {
      const res = await go();
      if (!res.ok) {
        toast(apiErrorMessage(await res.json().catch(() => null), `Couldn't ${label}`), "error");
        return null;
      }
      if (done) toast(done);
      await Promise.all([load(), openId ? loadDetail() : Promise.resolve()]);
      return res;
    } catch {
      toast(`Couldn't ${label}`, "error");
      return null;
    } finally {
      setBusy(false);
    }
  }
  const path = (a: Account, rest = "") => `/api/accounts/${encodeURIComponent(a.id)}${rest}`;

  async function sendLink(a: Account) {
    const res = await fetchWithReauth(path(a, "/invite"), { method: "POST" }).catch(() => null);
    const body = (await res?.json().catch(() => null)) as { token: string; purpose: "invite" | "reset"; expiresAt: number } | null;
    if (!res?.ok || !body?.token) {
      toast(apiErrorMessage(body, "Couldn't make the link"), "error");
      return;
    }
    setLink({ account: a.id, label: accountLabel(a), ...body });
    await load();
  }
  async function saveTried(a: Account) {
    if (!trying) return;
    const { role, groups } = trying;
    // Theirs from the moment it's stored, whatever is chosen or closed while
    // the list is read again.
    const save = async () => {
      // Making someone an admin asks to confirm it's you first.
      const res = await fetchWithReauth(path(a), { method: "PATCH", ...json({ role, groups }) });
      if (res.ok) {
        setListing((l) => (l ? { ...l, accounts: l.accounts.map((x) => (x.id === a.id ? { ...x, role, groups } : x)) } : l));
        setTrying((t) => (t === trying ? null : t));
      }
      return res;
    };
    await act("save the role and groups", save, role === a.role ? `Saved what ${accountLabel(a)} sees` : `${accountLabel(a)} is ${role === "admin" ? "an admin" : "a member"} now`);
  }
  async function saveSets() {
    if (!setsChange) return;
    const res = await act("save the permissions", () => fetchWithReauth("/api/permissions", { method: "PATCH", ...json(setsChange) }), "Saved what people see");
    // Refused, perhaps for a group another admin removed: read again, so the
    // next Save goes by what's there.
    if (!res) return void load();
    // A save ends them there.
    held.current = false;
    setSetsEdit((s) => (s === setsEdit ? null : s));
    const saved = ((await res.json().catch(() => null)) as { permissions?: SetsDraft } | null)?.permissions;
    if (saved) adoptPermissions(saved);
  }
  // The site as someone would have it with the ticks as they are (#1404),
  // which the server keeps for this admin meanwhile, so leaving needs no word
  // about those.
  async function trySets(account: string) {
    if (!setsChange) return;
    const other = unsavedRole ? triedOn : undefined;
    if (other && !(await confirm({ title: "Leave without saving?", message: `${accountLabel(other)}'s role and groups stay as they were.`, confirmLabel: "Leave" }))) return;
    setBusy(true);
    const res = await fetch(PREVIEW, { method: "POST", ...json(setsChange) }).catch(() => null);
    setBusy(false);
    if (!res?.ok) {
      toast(apiErrorMessage(await res?.json().catch(() => null), "Couldn't show the site with these permissions"), "error");
      return void load();
    }
    held.current = true;
    const back = permissionsHref({ account, unsaved: true });
    rememberViewAsFrom(back, withUnsaved(account));
    // Back in the browser finds whom it was as there too.
    replaceAddress(back);
    router.push(viewAsHref(withUnsaved(account)));
  }
  const takeBackLink = (a: Account) => act("take the link back", () => fetch(path(a, "/invite"), { method: "DELETE" }), "The link no longer works");
  const endSessions = (a: Account) => act("sign them out", () => fetch(path(a, "/sessions/end"), { method: "POST" }), `${accountLabel(a)} signed out everywhere`);
  async function setEnabled(a: Account, enabled: boolean) {
    if (!enabled) {
      const ok = await confirm({
        title: `Disable ${accountLabel(a)}?`,
        message: "They are signed out everywhere and can't sign in until enabled again. What they see is kept.",
        confirmLabel: "Disable",
        danger: true,
      });
      if (!ok) return;
    }
    await act(enabled ? "enable the account" : "disable the account", () => fetch(path(a), { method: "PATCH", ...json({ enabled }) }));
  }
  async function setPassword(a: Account, password: string): Promise<boolean> {
    const res = await act(
      "set the password",
      () => fetchWithReauth(path(a, "/password"), { method: "POST", ...json({ password }) }),
      "Password set; they choose their own at the next sign-in"
    );
    return res !== null;
  }
  async function dropTotp(a: Account) {
    const ok = await confirm({
      title: `Turn off the authenticator for ${accountLabel(a)}?`,
      message: "For someone who lost their authenticator and recovery codes. They can set it up again after signing in.",
      confirmLabel: "Turn off",
    });
    if (ok) await act("turn their authenticator off", () => fetchWithReauth(path(a, "/totp"), { method: "DELETE" }), "Authenticator turned off");
  }
  async function unlinkProvider(a: Account) {
    const ok = await confirm({
      title: `Disconnect ${accountLabel(a)} from the sign-in provider?`,
      message: "Signing in through the provider stops reaching this account until they connect it again from their account page.",
      confirmLabel: "Disconnect",
    });
    if (ok) await act("disconnect the provider", () => fetchWithReauth(path(a, "/provider"), { method: "DELETE" }), "Disconnected");
  }
  async function removePasskey(a: Account, p: { id: string; name: string }) {
    const ok = await confirm({
      title: `Remove ${p.name || "this passkey"} from ${accountLabel(a)}?`,
      message: "For a phone or a security key that was lost. It stops signing them in at once; they can add another from their account page.",
      confirmLabel: "Remove passkey",
      danger: true,
    });
    if (ok) await act("remove the passkey", () => fetchWithReauth(path(a, `/passkeys/${encodeURIComponent(p.id)}`), { method: "DELETE" }), "Passkey removed");
  }
  async function revokeToken(t: TokenRow) {
    const ok = await confirm({ title: `Revoke ${t.name}?`, message: "Anything using it stops working at once.", confirmLabel: "Revoke", danger: true });
    if (ok) await act("revoke the token", () => fetch(`/api/tokens/${encodeURIComponent(t.id)}`, { method: "DELETE" }), "Token revoked");
  }
  async function remove(a: Account) {
    const ok = await confirm({
      title: `Remove ${accountLabel(a)}?`,
      message: "The account, its sessions and its API tokens go. Boards, apps and bookmarks shared with it stay as they are.",
      confirmLabel: "Remove account",
      danger: true,
    });
    if (!ok) return;
    const res = await fetchWithReauth(path(a), { method: "DELETE" }).catch(() => null);
    if (!res?.ok) {
      toast(apiErrorMessage(await res?.json().catch(() => null), "Couldn't remove the account"), "error");
      return;
    }
    editor.dropIfOpen(a.id);
    if (link?.account === a.id) setLink(null);
    toast(`Removed ${accountLabel(a)}`);
    await load();
  }

  const groupOptions = [...(listing?.groups ?? [])].sort().map((g) => ({ value: g, label: g }));
  const set = (patch: Partial<NewAccount>) => editor.update((prev) => ({ ...prev, ...patch }));
  // What an account's permission sets give it, in the order the table has.
  const seesOf = (a: { id: string; role: Account["role"]; groups: string[] }): Permission[] =>
    stored ? comesTo(inOrder(accessOf({ auth: { permissions: stored }, settings: { media: { who: "members" } } }, { account: a, isAdmin: a.role === "admin" }).can)) : [];

  // The fields an existing account and a new one share. `choose`: its role
  // or groups, which a new one keeps with the rest and an existing one tries
  // first (#1195).
  const profile = (d: NewAccount, label: string, own: boolean, choose: (patch: Partial<Pick<NewAccount, "role" | "groups">>) => void) => (
    <>
      <TextField label="Display name" placeholder="Sam Patel" maxLength={80} value={d.name} onChange={(e) => set({ name: e.target.value })} />
      <SelectField
        label="Role"
        value={d.role}
        disabled={own}
        onChange={(e) => choose({ role: e.target.value === "admin" ? "admin" : "member" })}
        hint={
          own
            ? "You can't change your own role."
            : d.role === "admin"
              ? "Admins see everything and run the admin portal."
              : "Members see the boards, apps and bookmarks shared with them or their groups."
        }
      >
        <option value="member">Member</option>
        <option value="admin">Admin</option>
      </SelectField>
      <div className="flex flex-col gap-1.5">
        <span className={fieldLabelClasses}>Groups</span>
        {groupOptions.length > 0 ? (
          <ChipToggles label={`Groups for ${label}`} options={groupOptions} selected={d.groups} onChange={(next) => choose({ groups: [...next].sort() })} />
        ) : (
          <Hint>No groups yet. Add them under Groups, then pick them here.</Hint>
        )}
      </div>
    </>
  );

  function renderNew(d: NewAccount) {
    const summaries = newAccountSummaries(d);
    const newSeen = whatTheySee(seenSource, { id: d.id.trim().toLowerCase(), role: d.role, groups: d.groups });
    return (
      <InPlaceEditor
        label="New account"
        icon={<Avatar text="+" />}
        title={d.name.trim() || d.id.trim() || "New account"}
        statusLine="A sign-in name can't be changed later."
        listName="Accounts"
        noun="account"
        state={state}
        adding={editor.adding}
        section={editor.section || "profile"}
        onSection={editor.setSection}
        onClose={editor.requestClose}
        onSaveNow={editor.saveNow}
        onAdd={editor.addNow}
        onKeepEditing={editor.keepEditing}
        onDiscard={editor.discard}
        sections={[
          {
            id: "profile",
            label: "Profile",
            summary: summaries.profile,
            content: (
              <>
                <TextField
                  label="Sign-in name"
                  placeholder="sam"
                  autoCapitalize="off"
                  autoComplete="off"
                  spellCheck={false}
                  value={d.id}
                  onChange={(e) => set({ id: e.target.value })}
                  hint="What they type to sign in. Lowercase letters, digits, dots, dashes or underscores; it can't be changed later."
                />
                {profile(d, "the new account", false, set)}
              </>
            ),
          },
          // Before they're added too (#786's try-out), from the role and
          // groups chosen.
          {
            id: "sees",
            label: "What they see",
            summary: seesSummary(newSeen),
            summaryWraps: true,
            content: <WhatTheySeeSection account={null} seen={newSeen} enabled heldForTwoFactor={false} saved={false} sees={seesOf(d)} />,
          },
          {
            id: "access",
            label: "Access",
            summary: summaries.access,
            content: (
              <>
                <div className="flex flex-col gap-2">
                  <span className={fieldLabelClasses}>How they get in</span>
                  <ChipGroup
                    label="How they get in"
                    equal
                    options={[
                      { value: "invite", label: "Send an invite link" },
                      { value: "password", label: "Set a first password" },
                    ]}
                    value={d.access}
                    onChange={(access) => set({ access })}
                  />
                  <Hint>
                    {d.access === "invite"
                      ? "You get a link to pass on. They choose their own password, and can add a passkey straight away. It works once, for 72 hours."
                      : "You make up a password and hand it over."}
                  </Hint>
                </div>
                {d.access === "password" && (
                  <>
                    <TextField
                      label="First password"
                      type="password"
                      autoComplete="new-password"
                      value={d.password}
                      onChange={(e) => set({ password: e.target.value })}
                      hint="At least 12 characters."
                    />
                    <ToggleRow
                      label="Ask for a new password at the first sign-in"
                      hint="Off only when you've agreed the password with them already."
                      checked={d.mustChangePassword}
                      onChange={(mustChangePassword) => set({ mustChangePassword })}
                    />
                  </>
                )}
                <ToggleRow
                  label="Require two-factor authentication"
                  hint="An authenticator app or a passkey, set up at their first sign-in, before they can reach anything else."
                  checked={d.requireTwoFactor}
                  onChange={(requireTwoFactor) => set({ requireTwoFactor })}
                />
              </>
            ),
          },
        ]}
      />
    );
  }

  function renderAccount(a: Account, edited: NewAccount) {
    // The role and groups as they're being tried, or as they're stored.
    const { role, groups } = trying?.id === a.id ? trying : a;
    const d: NewAccount = { ...edited, role, groups };
    const tried = !asStored(a, d);
    const tryOut = tried && <TriedBar a={a} role={role} groups={groups} busy={busy} onSave={() => void saveTried(a)} onPutBack={() => setTrying(null)} />;
    const label = accountLabel({ id: a.id, name: d.name });
    const own = a.id === self;
    const sessions = detail?.sessions.filter((s) => (s.account ?? "admin") === a.id) ?? null;
    const tokens = detail?.tokens.filter((t) => t.account === a.id) ?? null;
    const summaries = accountSummaries(a, d, tokens ? tokens.length : null);
    const signIn = accountSignIn({ ...a, requireTwoFactor: d.requireTwoFactor });
    const seen = whatTheySee(seenSource, { id: a.id, role: d.role, groups: d.groups });
    const lastSeen = a.lastSignInAt ? `last signed in ${relativeTime(Date.parse(a.lastSignInAt), now)}` : "never signed in";
    return (
      <InPlaceEditor
        label={`Edit ${label}`}
        icon={<Avatar text={initials({ id: a.id, name: d.name })} />}
        title={label}
        statusLine={
          <span className="truncate">
            <span className="font-mono">{a.id}</span>
            {" · "}
            {lastSeen}
          </span>
        }
        listName="Accounts"
        noun="account"
        deleteLabel="Remove account"
        state={state}
        adding={false}
        section={editor.section || "profile"}
        onSection={editor.setSection}
        onClose={editor.requestClose}
        onSaveNow={editor.saveNow}
        onAdd={editor.addNow}
        onDelete={own || a.id === "admin" ? undefined : () => void remove(a)}
        onKeepEditing={editor.keepEditing}
        onDiscard={editor.discard}
        note={tried ? "The role and groups aren't saved" : undefined}
        footerActions={
          own ? (
            <Link href="/account" className={buttonClasses("ghost", "sm")}>
              My account
            </Link>
          ) : (
            <button type="button" disabled={busy} onClick={() => void setEnabled(a, !a.enabled)} className={buttonClasses("ghost", "sm")}>
              {a.enabled ? "Disable" : "Enable"}
            </button>
          )
        }
        sections={[
          {
            id: "profile",
            label: "Profile",
            summary: summaries.profile,
            content: (
              <>
                <div className="flex flex-col gap-1.5 text-sm">
                  <span className={fieldLabelClasses}>Sign-in name</span>
                  <span className="font-mono text-ink-80">{a.id}</span>
                </div>
                {profile(d, label, own, (patch) => setTrying({ id: a.id, role, groups, ...patch }))}
                {tryOut}
              </>
            ),
          },
          {
            id: "sees",
            label: "What they see",
            summary: seesSummary(seen),
            summaryWraps: true,
            content: (
              <WhatTheySeeSection
                account={{ id: a.id, label }}
                seen={seen}
                enabled={a.enabled}
                heldForTwoFactor={d.requireTwoFactor && !a.totp && a.passkeys === 0}
                saved={!tried}
                sees={seesOf(d)}
                tryOut={tryOut}
              />
            ),
          },
          {
            id: "sign-in",
            label: "Sign-in",
            summary: summaries.signIn,
            dot: signIn.warn ? "bg-status-warning-mark" : undefined,
            content: own ? (
              <>
                <p className="text-sm text-ink-80">
                  Your own password, authenticator app and passkeys are under{" "}
                  <Link href="/account?section=sign-in" className="underline underline-offset-2 hover:text-fg">
                    My account
                  </Link>
                  , like everyone&apos;s.
                </p>
                <ToggleRow
                  label="Require two-factor authentication"
                  hint="While this is on, your second factor can't be turned off."
                  checked={d.requireTwoFactor}
                  onChange={(requireTwoFactor) => set({ requireTwoFactor })}
                />
              </>
            ) : (
              <>
                <Item
                  title="Password"
                  line={
                    a.invite
                      ? `${a.invite.purpose === "invite" ? "An invite" : "A reset"} link is waiting to be used; it works for another ${expiresIn(a.invite.expiresAt, now)}.`
                      : a.hasPassword
                        ? a.mustChangePassword
                          ? "Set for them; they choose their own at the next sign-in."
                          : "They have chosen their own."
                        : "None yet: they need an invite link to choose one."
                  }
                >
                  {a.invite && (
                    <button type="button" disabled={busy} onClick={() => void takeBackLink(a)} className={buttonClasses("ghost", "sm")}>
                      Take the link back
                    </button>
                  )}
                  <button type="button" disabled={busy || !a.enabled} onClick={() => void sendLink(a)} className={buttonClasses("ghost", "sm")}>
                    {a.hasPassword ? (a.invite ? "New reset link" : "Send reset link") : a.invite ? "New invite link" : "Send invite link"}
                  </button>
                </Item>
                <SetPassword key={a.id} busy={busy} onSet={(password) => setPassword(a, password)} />
                <Item
                  title="Two-factor"
                  line={
                    a.totp
                      ? "Authenticator app on."
                      : a.passkeys > 0
                        ? "No authenticator app; a passkey counts as two-factor."
                        : d.requireTwoFactor
                          ? "Required, not set up yet: signing in takes them to their account page and nowhere else."
                          : "Off."
                  }
                >
                  {a.totp && (
                    <button type="button" disabled={busy} onClick={() => void dropTotp(a)} className={buttonClasses("ghost", "sm")}>
                      Turn authenticator off
                    </button>
                  )}
                </Item>
                <ToggleRow
                  label="Require two-factor authentication"
                  hint={
                    a.totp || a.passkeys > 0
                      ? "They can't turn their second factor off while this is on."
                      : "Until they set up an authenticator app or add a passkey, signing in takes them to their account page and nowhere else."
                  }
                  checked={d.requireTwoFactor}
                  onChange={(requireTwoFactor) => set({ requireTwoFactor })}
                />
                <div className="flex flex-col gap-2">
                  <span className={fieldLabelClasses}>Passkeys</span>
                  {a.passkeyList.length === 0 && <p className="text-sm text-ink-70">No passkeys.</p>}
                  {a.passkeyList.map((p) => (
                    <Item
                      key={p.id}
                      title={p.name || "Passkey"}
                      line={`Works at ${p.rpId} · ${p.lastUsedAt ? `last used ${relativeTime(p.lastUsedAt, now)}` : "never used"}`}
                    >
                      <button type="button" disabled={busy} onClick={() => void removePasskey(a, p)} className={buttonClasses("danger", "sm")}>
                        Remove <span className="sr-only">{p.name || "passkey"}</span>
                      </button>
                    </Item>
                  ))}
                </div>
                {a.provider && (
                  <Item title="Sign-in provider" line={a.provider.name ? `Connected as ${a.provider.name}.` : "Connected."}>
                    <button type="button" disabled={busy} onClick={() => void unlinkProvider(a)} className={buttonClasses("ghost", "sm")}>
                      Disconnect
                    </button>
                  </Item>
                )}
                <Hint>Links, a removed passkey and turning an authenticator off happen straight away, after you confirm it&apos;s you.</Hint>
              </>
            ),
          },
          {
            id: "sessions",
            label: "Sessions & tokens",
            summary: summaries.sessions,
            content: (
              <>
                <Item
                  title={plural(a.sessions, "session")}
                  line={
                    sessions === null
                      ? "Loading…"
                      : sessions.length === 0
                        ? "Not signed in anywhere."
                        : [...new Set(sessions.map((s) => describeUserAgent(s.userAgent)))].join(", ")
                  }
                >
                  <button type="button" disabled={busy || a.sessions === 0} onClick={() => void endSessions(a)} className={buttonClasses("ghost", "sm")}>
                    {own ? "Sign out everywhere else" : "Sign out everywhere"}
                  </button>
                </Item>
                <div className="flex flex-col gap-2">
                  <span className={fieldLabelClasses}>API tokens</span>
                  {tokens === null ? (
                    <Loading what="the tokens" rows={1} shape="rows" />
                  ) : tokens.length === 0 ? (
                    <p className="text-sm text-ink-70">No tokens.</p>
                  ) : (
                    tokens.map((t) => (
                      <Item
                        key={t.id}
                        title={t.name}
                        line={[
                          t.scope === "actions" ? "Read and act" : "Read",
                          t.expiresAt === null ? "doesn't expire" : t.expiresAt <= now ? "expired" : `expires ${timeUntil(t.expiresAt, now)}`,
                          t.lastUsedAt ? `last used ${relativeTime(t.lastUsedAt, now)}` : "never used",
                        ].join(" · ")}
                      >
                        <button type="button" disabled={busy} onClick={() => void revokeToken(t)} className={buttonClasses("danger", "sm")}>
                          Revoke <span className="sr-only">{t.name}</span>
                        </button>
                      </Item>
                    ))
                  )}
                </div>
                <Hint>An account makes its own tokens on its account page. Signing out and revoking happen straight away.</Hint>
              </>
            ),
          },
        ]}
      />
    );
  }

  const tabs = useRovingFocus({ hint: false });
  const openAccount = openId ? accounts.find((a) => a.id === openId) : undefined;
  const newGroup = (
    <button type="button" onClick={() => setAddingGroup(true)} className={buttonClasses("primary", "sm")}>
      New group
    </button>
  );
  const editorNode = target && draft ? (isNew ? renderNew(draft) : openAccount ? renderAccount(openAccount, draft) : null) : null;

  return (
    <div className="flex flex-col gap-4">
      <div data-steps-aside className="flex flex-wrap items-center gap-2">
        <div role="tablist" aria-label="Accounts, groups or permissions" {...tabs.props} className="flex flex-wrap gap-1">
          {VIEWS.map((v) => (
            <button
              key={v}
              type="button"
              role="tab"
              data-rove-item
              aria-selected={view === v}
              onClick={() => show(v)}
              className={`marks-chosen rounded-lg px-3 py-1.5 text-sm transition-colors max-md:min-h-11 pointer-coarse:min-h-11 ${
                view === v ? "bg-fg/10 font-semibold text-fg" : "text-ink-70 hover:bg-fg/5 hover:text-fg"
              }`}
            >
              {v === "accounts" ? `Accounts${listing ? ` (${accounts.length})` : ""}` : v === "groups" ? `Groups${listing ? ` (${listing.groupUsage.length})` : ""}` : `Permissions${setsChange ? " · not saved" : ""}`}
            </button>
          ))}
        </div>
        <span className="flex-1" />
        {view === "accounts" ? (
          <button type="button" data-new-item="" onClick={(e) => open({ kind: "new" }, e.currentTarget)} className={buttonClasses("primary", "sm")}>
            New account
          </button>
        ) : view === "groups" && listing?.groupUsage.length !== 0 ? (
          newGroup
        ) : null}
      </div>

      {link && (
        <div role="status" data-steps-aside className="glass-card flex flex-col gap-2 border border-status-up/40 p-4 [--surface-lift:0px]">
          <CopyUrlField
            label={`${link.purpose === "invite" ? "Invite" : "Reset"} link for ${link.label}`}
            ariaLabel={`${link.purpose === "invite" ? "Invite" : "Reset"} link for ${link.label}`}
            url={origin ? `${origin}/invite/${link.token}` : ""}
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-ink-70">
              Shown once: copy it now and send it to them. It works once, for 72 hours, and lets whoever opens it choose the password
              {link.purpose === "reset" ? "; their current one keeps working until then." : "."}
            </p>
            <button type="button" onClick={() => setLink(null)} className={buttonClasses("ghost", "sm")}>
              Done
            </button>
          </div>
        </div>
      )}

      {view === "permissions" ? (
        <section aria-label="Permissions" className="glass-card flex flex-col gap-1 p-2 [--surface-lift:0px]">
          {listing && stored && sets ? (
            <PermissionsPanel
              draft={sets}
              groups={listing.groupUsage}
              members={accounts.filter((a) => a.role !== "admin").map((a) => ({ id: a.id, label: accountLabel(a), groups: a.groups }))}
              mediaOff={!site.settings.media.enabled}
              changed={setsChange !== null}
              restored={restored}
              saving={busy}
              onChange={(draft) => {
                setRestored(false);
                setSetsEdit({ from: stored, draft });
              }}
              onSave={() => void saveSets()}
              onPutBack={() => setSetsEdit(null)}
              onGroups={() => show("groups")}
              lookAs={lookAs}
              onLookAs={setLookAs}
              onTry={(account) => void trySets(account)}
            />
          ) : (
            <Loading what="the permissions" rows={5} shape="rows" className="p-2" />
          )}
        </section>
      ) : view === "groups" ? (
        <section aria-label="Groups" className="glass-card flex flex-col gap-1 p-2 [--surface-lift:0px]">
          {listing ? (
            <GroupsPanel listing={listing} add={newGroup} adding={addingGroup} onAdded={() => setAddingGroup(false)} reload={load} />
          ) : (
            <Loading what="the groups" shape="rows" className="p-2" />
          )}
        </section>
      ) : (
        <section aria-label="Accounts" data-editor-host className="glass-card @container flex flex-col gap-1 p-2 [--surface-lift:0px]">
          {!listing && <Loading what="the accounts" shape="rows" className="p-2" />}
          {accounts.map((a) => {
            if (a.id === openId) return <div key={a.id}>{editorNode}</div>;
            const label = accountLabel(a);
            const signIn = accountSignIn(a);
            const own = a.id === self;
            return (
              <div
                key={a.id}
                data-row={a.id}
                data-steps-aside
                className={`flex items-center gap-3 rounded-xl px-3 py-1.5 transition-colors hover:bg-fg/[0.04] ${a.enabled ? "" : "opacity-70"}`}
              >
                <Avatar text={initials(a)} />
                <div className="relative flex min-w-0 flex-1 items-center gap-3 py-1">
                  <span className="min-w-0">
                    <span className="flex items-center gap-2 font-medium">
                      <button
                        type="button"
                        data-row-open
                        aria-label={`Edit ${label}`}
                        onClick={(e) => open({ kind: "item", id: a.id }, e.currentTarget.closest("[data-row]"))}
                        className="row-open min-w-0 truncate text-left font-medium"
                      >
                        {label}
                      </button>
                      {own && <span className="shrink-0 text-xs font-normal text-ink-50">(you)</span>}
                      {editor.flashId === a.id && (
                        <span role="status" className="saved-tag shrink-0 text-xs font-semibold text-status-up">
                          Saved
                        </span>
                      )}
                    </span>
                    <span className="block truncate text-xs text-ink-50">
                      <span className="font-mono">{a.id}</span>
                      {a.groups.length > 0 ? ` · ${a.groups.join(", ")}` : ""}
                      <span className="@[44rem]:hidden">
                        {" · "}
                        {a.role === "admin" ? "Admin" : "Member"} · {signIn.text}
                      </span>
                    </span>
                  </span>
                </div>
                <span className="hidden w-20 shrink-0 text-xs text-ink-70 @[44rem]:block">{a.role === "admin" ? "Admin" : "Member"}</span>
                <span className={`hidden w-56 shrink-0 truncate text-xs @[44rem]:block ${signIn.warn ? "text-status-warning" : "text-ink-70"}`}>
                  {signIn.text}
                </span>
                <span className="hidden w-28 shrink-0 truncate text-right text-xs text-ink-50 @[56rem]:block">
                  {a.sessions > 0 ? "Signed in now" : a.lastSignInAt ? relativeTime(Date.parse(a.lastSignInAt), now) : "Never"}
                </span>
                <RowMenu
                  label={`More for ${label}`}
                  actions={[
                    { label: "Edit", onSelect: () => open({ kind: "item", id: a.id }) },
                    // What they see (#786); an admin sees everything.
                    ...(a.role === "admin" ? [] : [{ label: "View as", onSelect: () => viewAs(a.id) }]),
                    ...(own
                      ? []
                      : [
                          {
                            label: a.hasPassword ? "Send reset link" : "Send invite link",
                            onSelect: () => void sendLink(a),
                            disabled: !a.enabled,
                          },
                        ]),
                    { label: own ? "Sign out everywhere else" : "Sign out everywhere", onSelect: () => void endSessions(a), disabled: a.sessions === 0 },
                    ...(own ? [] : [{ label: a.enabled ? "Disable" : "Enable", onSelect: () => void setEnabled(a, !a.enabled) }]),
                    ...(own || a.id === "admin" ? [] : [{ label: "Remove account", onSelect: () => void remove(a), danger: true }]),
                  ]}
                />
              </div>
            );
          })}
          {isNew && editorNode}
          {listing && (
            <p data-steps-aside className="px-3 pt-2 pb-1 text-xs text-ink-50">
              An admin runs the admin portal; a member signs in to see the boards, apps and bookmarks shared with them. Everyone keeps their own password,
              second factor and passkeys on their account page.
            </p>
          )}
        </section>
      )}
    </div>
  );
}

const Avatar = ({ text }: { text: string }) => (
  <span aria-hidden className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-fg/10 text-xs font-bold text-ink-80">
    {text}
  </span>
);

const asStored = (a: Account, d: Pick<Account, "role" | "groups">) => d.role === a.role && [...d.groups].sort().join() === [...a.groups].sort().join();

// A role or groups being tried (#1195): what would change, and the way to
// keep it or not.
export function triedWords(a: Pick<Account, "role" | "groups">, role: Account["role"], groups: readonly string[]): string {
  const joins = groups.filter((g) => !a.groups.includes(g));
  const leaves = a.groups.filter((g) => !groups.includes(g));
  return [role === a.role ? null : role === "admin" ? "as an admin" : "as a member", joins.length > 0 ? `in ${joins.join(", ")}` : null, leaves.length > 0 ? `out of ${leaves.join(", ")}` : null]
    .filter(Boolean)
    .join(", ");
}
function TriedBar({ a, role, groups, busy, onSave, onPutBack }: { a: Account; role: Account["role"]; groups: string[]; busy: boolean; onSave: () => void; onPutBack: () => void }) {
  // Gone once it's pressed: the keyboard stays in the section it was in.
  const bar = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = bar.current;
    const pane = el?.closest<HTMLElement>("[data-editor-pane]");
    return () => {
      if (!pane || !el?.contains(document.activeElement)) return;
      pane.tabIndex = -1;
      pane.focus({ preventScroll: true });
    };
  }, []);
  return (
    <div ref={bar} role="status" className="flex flex-wrap items-center gap-2 rounded-xl border border-fg/15 bg-fg/[0.04] px-3 py-2">
      <span className="min-w-0 flex-1 basis-56 text-xs text-ink-80 [overflow-wrap:anywhere]">
        Shown {triedWords(a, role, groups)}. Nothing changes for {accountLabel(a)} until you save.
      </span>
      <Held off={busy} onPress={onSave} primary>
        Save role and groups
      </Held>
      <Held off={busy} onPress={onPutBack}>
        Put back
      </Held>
    </div>
  );
}

// One thing about an account, with what can be done to it at once.
function Item({ title, line, children }: { title: string; line: string; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <span className="min-w-0 flex-1 basis-56">
        <span className="block text-sm text-ink-90">{title}</span>
        <span className="block text-xs text-ink-50">{line}</span>
      </span>
      {children}
    </div>
  );
}

// The handed-over password (#423), for those who would rather not send a
// link: folded away under the link, which is the better way.
function SetPassword({ busy, onSet }: { busy: boolean; onSet: (password: string) => Promise<boolean> }) {
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="self-start text-xs text-ink-70 underline underline-offset-2 hover:text-fg">
        Or set a password for them yourself
      </button>
    );
  }
  return (
    <form
      className="flex flex-wrap items-end gap-2"
      onSubmit={async (e) => {
        e.preventDefault();
        if (await onSet(password)) {
          setPassword("");
          setOpen(false);
        }
      }}
    >
      <div className="min-w-0 flex-1 basis-56">
        <TextField
          label="New password"
          type="password"
          autoComplete="new-password"
          autoFocus
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          hint="At least 12 characters. Hand it over; they'll be asked to choose their own at the next sign-in, and are signed out everywhere now."
        />
      </div>
      <button type="submit" disabled={busy || password.length < 12} className={`${buttonClasses("primary", "sm")} mb-10`}>
        Set password
      </button>
      <button
        type="button"
        onClick={() => {
          setPassword("");
          setOpen(false);
        }}
        className={`${buttonClasses("ghost", "sm")} mb-10`}
      >
        Cancel
      </button>
    </form>
  );
}
