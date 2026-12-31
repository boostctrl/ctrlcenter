"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { buttonClasses } from "@/lib/buttons";
import { accountGroupId } from "@/lib/nav";
import { EmptyState } from "@/components/kit/states";
import { apiErrorMessage } from "../apiError";
import { useConfirm } from "../Confirm";
import { useToast } from "../Toast";
import { fetchWithReauth } from "../reauth";
import { TextField } from "../ui";
import { alsoSees } from "./permissionsView";
import { groupRemovalEffects, plural, sharedText, type GroupUsage, type Listing } from "./peopleView";

// The groups (#505): who is in each and what is shared with it, with
// rename (onto a taken name: merge) and remove. Sharing a board, an app or a
// bookmark with a group saves naming each account.
const json = (body: unknown) => ({ headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

// `add`: the button that starts one, for when there are none.
export default function GroupsPanel({ listing, add: newOne, adding, onAdded, reload }: { listing: Listing; add: ReactNode; adding: boolean; onAdded: () => void; reload: () => Promise<unknown> }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [busy, setBusy] = useState(false);
  const [newGroup, setNewGroup] = useState("");
  const [renaming, setRenaming] = useState<string | null>(null);
  const [groupName, setGroupName] = useState("");
  const names = new Map(listing.accounts.map((a) => [a.id, a.name.trim() || a.id]));

  // One request, then the list again; the message names what went wrong.
  async function act(label: string, go: () => Promise<Response>, done: string): Promise<boolean> {
    setBusy(true);
    try {
      const res = await go();
      if (!res.ok) {
        toast(apiErrorMessage(await res.json().catch(() => null), `Couldn't ${label}`), "error");
        return false;
      }
      toast(done);
      await reload();
      return true;
    } catch {
      toast(`Couldn't ${label}`, "error");
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function add(e: FormEvent) {
    e.preventDefault();
    const id = newGroup.trim().toLowerCase();
    if (await act("add the group", () => fetch("/api/account-groups", { method: "POST", ...json({ id }) }), `Added the group ${id}`)) {
      setNewGroup("");
      onAdded();
    }
  }

  // A rename onto a name that's taken asks before merging the two.
  async function rename(e: FormEvent) {
    e.preventDefault();
    if (!renaming) return;
    const from = renaming;
    const to = groupName.trim().toLowerCase();
    const send = (merge: boolean) => fetchWithReauth(`/api/account-groups/${from}`, { method: "PATCH", ...json({ id: to, merge }) });
    setBusy(true);
    let res: Response;
    try {
      res = await send(false);
    } catch {
      toast("Couldn't rename the group", "error");
      setBusy(false);
      return;
    }
    setBusy(false);
    if (res.status === 409) {
      const sees = alsoSees(listing.permissions, from);
      const merge = await confirm({
        title: `Merge ${from} into ${to}?`,
        // Not what it sees besides (#1183), which would give the others in
        // `to` what nobody chose for them.
        message: `There's already a group called ${to}. Everyone in ${from} joins it, and everything shared with ${from} is shared with ${to}.${
          sees ? ` It doesn't give ${to} what ${from} also sees (${sees}): tick that under Permissions if they should have it.` : ""
        }`,
        confirmLabel: "Merge",
      });
      if (!merge) return;
      if (await act("merge the groups", () => send(true), `Merged ${from} into ${to}`)) setRenaming(null);
      return;
    }
    if (!res.ok) {
      toast(apiErrorMessage(await res.json().catch(() => null), "Couldn't rename the group"), "error");
      return;
    }
    toast(`Renamed ${from} to ${to}`);
    setRenaming(null);
    await reload();
  }

  async function remove(g: GroupUsage) {
    const ok = await confirm({ title: `Remove the group ${g.id}?`, message: groupRemovalEffects(g, alsoSees(listing.permissions, g.id)), confirmLabel: "Remove", danger: true });
    if (!ok) return;
    await act("remove the group", () => fetchWithReauth(`/api/account-groups/${g.id}`, { method: "DELETE" }), `Removed the group ${g.id}`);
  }

  return (
    <>
      {adding && (
        <form onSubmit={add} className="flex flex-wrap items-end gap-2 px-2 py-2">
          <div className="min-w-0 flex-1 basis-56">
            <TextField
              label="New group"
              autoFocus
              autoCapitalize="off"
              spellCheck={false}
              value={newGroup}
              onChange={(e) => setNewGroup(e.target.value)}
              hint="e.g. family or ops. Lowercase letters, digits, dots, dashes or underscores."
            />
          </div>
          <button type="submit" disabled={busy || !newGroup.trim()} className={`${buttonClasses("primary", "sm")} mb-6`}>
            Add group
          </button>
          <button type="button" onClick={onAdded} className={`${buttonClasses("ghost", "sm")} mb-6`}>
            Cancel
          </button>
        </form>
      )}
      {listing.groupUsage.length === 0 && !adding && (
        <EmptyState inset title="No groups yet" action={newOne}>
          Share a board, an app or a bookmark with a group instead of naming each account: add one, then put accounts in it.
        </EmptyState>
      )}
      {listing.groupUsage.map((g) => {
        const shared = sharedText(g);
        const sees = alsoSees(listing.permissions, g.id);
        return (
          <div key={g.id} id={accountGroupId(g.id)} data-group={g.id} className="outline-none flex flex-col gap-2 rounded-xl px-3 py-2.5 hover:bg-fg/[0.04]">
            <div className="flex flex-wrap items-center gap-3">
              <span className="min-w-0 flex-1 basis-56">
                <span className="block font-mono font-medium [overflow-wrap:anywhere]">{g.id}</span>
                <span className="block text-xs text-ink-50">
                  {g.members.length > 0 ? `${plural(g.members.length, "member")}: ${g.members.map((m) => names.get(m) ?? m).join(", ")}` : "No members"}
                  {" · "}
                  {shared ? `Shared with it: ${shared}` : "Nothing shared with it yet"}
                  {sees && ` · Also sees: ${sees}`}
                </span>
              </span>
              <span className="flex shrink-0 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setRenaming(g.id);
                    setGroupName(g.id);
                  }}
                  className={buttonClasses("ghost", "sm")}
                >
                  Rename <span className="sr-only">{g.id}</span>
                </button>
                <button type="button" disabled={busy} onClick={() => void remove(g)} className={buttonClasses("danger", "sm")}>
                  Remove <span className="sr-only">{g.id}</span>
                </button>
              </span>
            </div>
            {renaming === g.id && (
              <form onSubmit={rename} className="flex flex-wrap items-end gap-2">
                <div className="min-w-0 flex-1 basis-56">
                  <TextField
                    label={`New name for ${g.id}`}
                    autoFocus
                    autoCapitalize="off"
                    spellCheck={false}
                    value={groupName}
                    onChange={(e) => setGroupName(e.target.value)}
                    hint="Lowercase letters, digits, dots, dashes or underscores. A name that's taken merges the two."
                  />
                </div>
                <button
                  type="submit"
                  disabled={busy || !groupName.trim() || groupName.trim().toLowerCase() === g.id}
                  className={`${buttonClasses("primary", "sm")} mb-6`}
                >
                  Rename
                </button>
                <button type="button" onClick={() => setRenaming(null)} className={`${buttonClasses("ghost", "sm")} mb-6`}>
                  Cancel
                </button>
              </form>
            )}
          </div>
        );
      })}
      {listing.groupUsage.length > 0 && (
        <p className="px-3 pt-2 pb-1 text-xs text-ink-50">
          Renaming or removing a group changes it on every account and everything shared with it. Renaming one to a name that exists merges the two.
        </p>
      )}
    </>
  );
}
