import type { ResolvedSets } from "@/lib/permissions";
import { signInLine } from "@/lib/sign-in-summary";

// The accounts and groups as the Accounts & groups page lists them (#590).
// Plain functions over what GET /api/accounts answers, tested without a
// browser.

export type PasskeyItem = { id: string; name: string; rpId: string; createdAt: number; lastUsedAt: number | null };
export type Account = {
  id: string;
  name: string;
  role: "admin" | "member";
  enabled: boolean;
  groups: string[];
  totp: boolean;
  mustChangePassword: boolean;
  requireTwoFactor: boolean;
  passkeys: number;
  passkeyList: PasskeyItem[];
  hasPassword: boolean;
  invite: { purpose: "invite" | "reset"; expiresAt: number } | null;
  provider?: { name: string } | null;
  createdAt: string;
  lastSignInAt: string;
  sessions: number;
};
export type GroupUsage = { id: string; members: string[]; boards: number; apps: number; bookmarks: number; only: number };
// `permissions`: what each permission set gives (#1183).
export type Listing = { accounts: Account[]; groups: string[]; groupUsage: GroupUsage[]; permissions: ResolvedSets; current: string };

// What the editor edits and saves by itself: the rest of an account is
// changed by actions that take effect at once.
export type AccountDraft = { name: string; role: "admin" | "member"; groups: string[]; requireTwoFactor: boolean };
export const draftOfAccount = (a: Account): AccountDraft => ({ name: a.name, role: a.role, groups: a.groups, requireTwoFactor: a.requireTwoFactor });

// A new account, before it is added.
export type NewAccount = AccountDraft & { id: string; access: "invite" | "password"; password: string; mustChangePassword: boolean };
export const BLANK_ACCOUNT: NewAccount = {
  id: "",
  name: "",
  role: "member",
  groups: [],
  requireTwoFactor: false,
  access: "invite",
  password: "",
  mustChangePassword: true,
};

export const USER_ID = /^[a-z0-9][a-z0-9._-]{0,63}$/;

// Why a new account can't be added yet, or null.
export function newAccountProblem(a: NewAccount, taken: readonly string[]): string | null {
  const id = a.id.trim().toLowerCase();
  if (!id) return "It needs a sign-in name.";
  if (!USER_ID.test(id)) return "A sign-in name is lowercase letters, digits, dots, dashes or underscores.";
  if (taken.includes(id)) return `There is already an account called ${id}.`;
  if (a.access === "password" && a.password.length < 12) return "A first password needs at least 12 characters.";
  return null;
}

// What POST /api/accounts takes.
export function newAccountPayload(a: NewAccount) {
  const base = { id: a.id.trim().toLowerCase(), name: a.name.trim(), role: a.role, groups: a.groups, requireTwoFactor: a.requireTwoFactor };
  return a.access === "invite" ? { ...base, invite: true } : { ...base, password: a.password, mustChangePassword: a.mustChangePassword };
}

export const accountLabel = (a: Pick<Account, "id" | "name">): string => a.name.trim() || a.id;

// Two letters for an account's avatar.
export function initials(a: Pick<Account, "id" | "name">): string {
  const words = accountLabel(a).split(/[\s._-]+/).filter(Boolean);
  const letters = words.length > 1 ? words[0][0] + words[1][0] : (words[0] ?? "?").slice(0, 2);
  return letters.toUpperCase();
}

export const plural = (n: number, one: string): string => `${n} ${one}${n === 1 ? "" : "s"}`;

// How it signs in, for its row and its editor's header.
export const accountSignIn = (a: Account) => signInLine({ ...a, invite: a.invite });

// The line under each of an account's editor sections.
export function accountSummaries(a: Account, d: AccountDraft, tokens: number | null) {
  const role = d.role === "admin" ? "Admin" : "Member";
  return {
    profile: [role, d.groups.length > 0 ? d.groups.join(", ") : "no groups"].join(" · "),
    signIn: signInLine({ ...a, requireTwoFactor: d.requireTwoFactor }).text,
    sessions: [plural(a.sessions, "session"), tokens === null ? null : plural(tokens, "token")].filter(Boolean).join(" · "),
  };
}

// And of a new account's.
export function newAccountSummaries(a: NewAccount) {
  const role = a.role === "admin" ? "Admin" : "Member";
  return {
    profile: [role, a.groups.length > 0 ? a.groups.join(", ") : "no groups"].join(" · "),
    access: [a.access === "invite" ? "Invite link" : "First password", a.requireTwoFactor ? "two-factor required" : null].filter(Boolean).join(" · "),
  };
}

// What is shared with a group, or null when nothing is.
export function sharedText(g: GroupUsage): string | null {
  const parts = [
    g.boards ? plural(g.boards, "board") : null,
    g.apps ? plural(g.apps, "app") : null,
    g.bookmarks ? plural(g.bookmarks, "bookmark") : null,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(", ") : null;
}

// What removing a group does, for its confirmation.
// `sees`: what it lets its members see that others don't (#1183).
export function groupRemovalEffects(g: GroupUsage, sees: string | null = null): string {
  // Shared with someone else besides, who go on seeing them.
  const others = g.boards + g.apps + g.bookmarks - g.only;
  const effects = [
    g.members.length ? `${plural(g.members.length, "account")} leave${g.members.length === 1 ? "s" : ""} it.` : "",
    g.only ? `${plural(g.only, "item")} shared with this group alone become${g.only === 1 ? "s" : ""} visible to admins only.` : "",
    others > 0 ? `${plural(others, "item")} shared with others too stay${others === 1 ? "s" : ""} with them.` : "",
    sees ? `What it lets its members see goes with it: ${sees}.` : "",
  ].filter(Boolean);
  return effects.length ? effects.join(" ") : "Nobody is in it and nothing is shared with it.";
}

// How long a link has left, in words.
export function expiresIn(expiresAt: number, now: number): string {
  const hours = Math.max(0, Math.ceil((expiresAt - now) / 3_600_000));
  if (hours <= 1) return "under an hour";
  return hours < 48 ? `${hours} hours` : `${Math.round(hours / 24)} days`;
}
