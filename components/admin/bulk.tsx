"use client";

import { useRef, useState, type Dispatch, type SetStateAction } from "react";
import { onABoard, type Audience, type Group } from "@/lib/schema";
import { Button, controlClasses } from "./ui";
import { useToast } from "./Toast";
import { useConfirm } from "./Confirm";
import { fetchWithReauth } from "./reauth";
import { apiErrorMessage } from "./apiError";
import { VisibilityFields } from "./editor/fields";
import { NEW_ITEM_VISIBILITY, storedAudience, visibilityOf, type Visibility } from "./editor/visibility";

// Select mode on Apps (#299) and Bookmarks (#594): tick rows, then move them
// to a group, tag them (apps), change who sees them, put them on boards or
// take them off (apps, #662), or delete them, each in one request. Select
// waits for an open editor to close (#585), so nothing here has to reckon
// with one.

type Row = { id: string; name: string; private: boolean; audience?: Audience; onBoards?: boolean; url?: string };

// What a bulk change sends: the fields of PATCH /api/<kind>/bulk.
export type BulkChange = { groupName?: string; addTags?: string[]; private?: boolean; audience?: Audience | null; onBoards?: boolean };

export type Nouns = { one: string; many: string };
const count = (n: number, noun: Nouns) => (n === 1 ? `1 ${noun.one}` : `${n} ${noun.many}`);

// The visibility a group of rows shares, to start the picker from; a new
// item's (members, #720) when they differ.
function sharedVisibility(rows: Row[]): Visibility {
  const key = (r: Row) => JSON.stringify([r.private, r.audience ?? null]);
  const first = rows[0];
  if (!first || rows.some((r) => key(r) !== key(first))) return NEW_ITEM_VISIBILITY;
  return visibilityOf(first);
}

export type BulkSelect<T extends Row> = {
  selecting: boolean;
  // Into or out of Select mode, with nothing ticked either way.
  setSelecting: (on: boolean) => void;
  isSelected: (id: string) => boolean;
  toggle: (id: string) => void;
  // Tick every row given (the ones the filter shows), or clear them all.
  setAll: (shown: T[], on: boolean) => void;
  // The ticked rows that still exist.
  rows: T[];
  change: (c: BulkChange) => Promise<void>;
  remove: () => Promise<void>;
};

export function useBulkSelect<T extends Row>({
  kind,
  noun,
  items,
  setItems,
  setGroups,
  deleteMessage,
}: {
  kind: "apps" | "bookmarks";
  noun: Nouns;
  items: T[];
  setItems: Dispatch<SetStateAction<T[]>>;
  setGroups: (groups: Group[]) => void;
  // The confirmation's second line: what deleting them takes away, for one
  // or several.
  deleteMessage: (n: number) => string;
}): BulkSelect<T> {
  const toast = useToast();
  const confirm = useConfirm();
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  // Ticked rows that still exist.
  const rows = items.filter((x) => selected.has(x.id));
  const ids = rows.map((x) => x.id);

  const toggle = (id: string) =>
    setSelected((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  async function request(method: "PATCH" | "DELETE", body: object): Promise<unknown> {
    let res: Response;
    try {
      res = await fetchWithReauth(`/api/${kind}/bulk`, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
    } catch {
      throw new Error(`Couldn't change the ${noun.many}`);
    }
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new Error(apiErrorMessage(data, `Couldn't change the ${noun.many}`));
    return data;
  }

  async function change(c: BulkChange) {
    // One with no URL has nothing for a board to open (#775): it stays off,
    // and the toast says so.
    const bare = c.onBoards ? rows.filter((r) => r.url === "") : [];
    const taken = rows.filter((r) => !bare.includes(r)).map((r) => r.id);
    const stays = bare.length === 0 ? "" : `${bare.length === 1 ? `“${bare[0].name}” has` : `${bare.length} have`} no URL to open, so no board shows ${bare.length === 1 ? "it" : "them"}`;
    if (taken.length === 0) return void toast(stays, "error");
    const what = count(taken.length, noun);
    try {
      const data = (await request("PATCH", { ids: taken, ...c })) as Record<string, unknown> & { groups: Group[] };
      setItems(data[kind] as T[]);
      setGroups(data.groups);
    } catch (e) {
      toast((e as Error).message, "error");
      return;
    }
    toast(
      c.groupName !== undefined
        ? c.groupName.trim()
          ? `Moved ${what} to ${c.groupName.trim()}`
          : `Took ${what} out of their groups`
        : c.addTags
          ? `Tagged ${what}`
          : c.onBoards !== undefined
            ? c.onBoards
              ? `Put ${what} on boards${stays && `. ${stays}`}`
              : `Took ${what} off boards`
            : `Changed who sees ${what}`
    );
    setSelected(new Set());
  }

  async function remove() {
    if (rows.length === 0) return;
    const names = rows.map((r) => `“${r.name}”`);
    const ok = await confirm({
      title: rows.length === 1 ? `Delete ${names[0]}?` : `Delete ${count(rows.length, noun)}?`,
      message:
        rows.length === 1
          ? deleteMessage(1)
          : `${names.slice(0, 3).join(", ")}${rows.length > 3 ? ` and ${rows.length - 3} more` : ""}. ${deleteMessage(rows.length)}`,
      confirmLabel: rows.length === 1 ? "Delete" : `Delete ${rows.length}`,
      danger: true,
    });
    if (!ok) return;
    let removed: { item: T; index: number }[];
    try {
      ({ removed } = (await request("DELETE", { ids })) as { removed: { item: T; index: number }[] });
    } catch (e) {
      toast((e as Error).message, "error");
      return;
    }
    const gone = new Set(removed.map((r) => r.item.id));
    setItems((prev) => prev.filter((x) => !gone.has(x.id)));
    setSelected(new Set());
    if (removed.length === 0) return;
    // One Undo puts them all back, each at its old place (#307).
    toast(
      removed.length === 1 ? `Deleted “${removed[0].item.name}”` : `Deleted ${count(removed.length, noun)}`,
      "success",
      { label: "Undo", onClick: () => void undo(removed) }
    );
  }

  async function undo(removed: { item: T; index: number }[]) {
    try {
      const res = await fetch(`/api/${kind}/restore`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items: removed }),
      });
      if (!res.ok) throw new Error();
      setItems(await res.json());
      toast(removed.length === 1 ? `Restored “${removed[0].item.name}”` : `Restored ${count(removed.length, noun)}`);
    } catch {
      toast("Couldn't undo the delete", "error");
    }
  }

  return {
    selecting,
    setSelecting: (on) => {
      setSelecting(on);
      setSelected(new Set());
    },
    isSelected: (id) => selected.has(id),
    toggle,
    setAll: (shown, on) => setSelected(on ? new Set(shown.map((x) => x.id)) : new Set()),
    rows,
    change,
    remove,
  };
}

// The bar over the list in Select mode: how many are ticked, a tick-all,
// and the actions. A group is an existing one or a new name (on Apps, empty
// takes them out of their groups); a tag is added to each (Apps only).
export function BulkBar<T extends Row>({
  kind,
  noun,
  bulk,
  shown,
  groups,
  tags,
  groupRequired = false,
  boards = false,
}: {
  kind: "apps" | "bookmarks";
  noun: Nouns;
  bulk: BulkSelect<T>;
  // The rows the filter shows, for Select all.
  shown: T[];
  groups: Group[];
  // The tags in use, offered when adding one; absent where rows have none.
  tags?: string[];
  // Bookmarks always sit in a group.
  groupRequired?: boolean;
  // Apps can be put on boards or taken off them (#662).
  boards?: boolean;
}) {
  const [group, setGroup] = useState("");
  const [tag, setTag] = useState("");
  const [choosing, setChoosing] = useState(false);
  const [visibility, setVisibility] = useState<Visibility>(NEW_ITEM_VISIBILITY);
  const n = bulk.rows.length;
  const allTicked = shown.length > 0 && shown.every((r) => bulk.isSelected(r.id));
  // One button: off boards, unless every one ticked is off already.
  const allOff = n > 0 && !bulk.rows.some(onABoard);
  const panelId = `bulk-${kind}-visibility`;
  // Where the focus goes after a change (#934): the change clears what's
  // ticked, which turns its button off, and Apply's panel closes, so it fell
  // to the page. The bar holds it, the toast saying what changed.
  const barRef = useRef<HTMLDivElement>(null);
  const whoRef = useRef<HTMLButtonElement>(null);
  const settle = (done: Promise<void>) =>
    void done.then(() =>
      requestAnimationFrame(() => {
        const at = document.activeElement as HTMLButtonElement | null;
        const bar = barRef.current;
        if (bar && (!at || at === document.body || (bar.contains(at) && at.disabled))) bar.focus();
      })
    );
  return (
    <div
      ref={barRef}
      tabIndex={-1}
      role="region"
      aria-label={`Change the selected ${noun.many}`}
      className="glass-card flex flex-col gap-3 px-4 py-3 text-sm outline-none [--surface-lift:0px]"
    >
      <div className="flex flex-wrap items-end gap-3">
        <span className="self-center font-medium text-ink-80" aria-live="polite">
          {n === 0 ? `Tick the ${noun.many} to change` : `${count(n, noun)} selected`}
        </span>
        <Button
          type="button"
          variant="plain"
          size="sm"
          disabled={shown.length === 0}
          onClick={() => bulk.setAll(shown, !allTicked)}
          className="self-center"
        >
          {allTicked ? "Select none" : "Select all"}
        </Button>
        <span className="hidden flex-1 sm:block" />
        <Button type="button" variant="ghost" size="sm" onClick={() => bulk.setSelecting(false)}>
          Done
        </Button>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <form
          className="flex max-w-full items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (groupRequired && !group.trim()) return;
            settle(bulk.change({ groupName: group }));
            setGroup("");
          }}
        >
          <input
            value={group}
            onChange={(e) => setGroup(e.target.value)}
            list={`bulk-${kind}-groups`}
            placeholder={groupRequired ? "Group" : "Group, or blank"}
            aria-label={`Group to move the selected ${noun.many} to`}
            // Wide enough for its placeholder, which was cut short (#934).
            className={`${controlClasses} w-60 min-w-0 py-1.5 text-sm md:not-pointer-coarse:w-56`}
          />
          <datalist id={`bulk-${kind}-groups`}>
            {groups.map((g) => (
              <option key={g.id} value={g.name} />
            ))}
          </datalist>
          {/* With no group written, it takes them out of theirs, and says so
              before it's pressed. */}
          <Button type="submit" variant="ghost" size="sm" disabled={n === 0 || (groupRequired && !group.trim())}>
            {groupRequired || group.trim() ? "Move" : "Take out of groups"}
          </Button>
        </form>
        {tags && (
          <form
            className="flex max-w-full items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (!tag.trim()) return;
              settle(bulk.change({ addTags: [tag] }));
              setTag("");
            }}
          >
            <input
              value={tag}
              onChange={(e) => setTag(e.target.value)}
              list={`bulk-${kind}-tags`}
              placeholder="Tag"
              aria-label={`Tag to add to the selected ${noun.many}`}
              className={`${controlClasses} w-32 py-1.5 text-sm`}
            />
            <datalist id={`bulk-${kind}-tags`}>
              {tags.map((t) => (
                <option key={t} value={t} />
              ))}
            </datalist>
            <Button type="submit" variant="ghost" size="sm" disabled={n === 0 || !tag.trim()}>
              Add tag
            </Button>
          </form>
        )}
        <Button
          ref={whoRef}
          type="button"
          variant="ghost"
          size="sm"
          disabled={n === 0}
          aria-expanded={choosing}
          aria-controls={panelId}
          onClick={() => {
            if (!choosing) setVisibility(sharedVisibility(bulk.rows));
            setChoosing((o) => !o);
          }}
        >
          Who sees them
        </Button>
        {boards && (
          <Button type="button" variant="ghost" size="sm" disabled={n === 0} onClick={() => settle(bulk.change({ onBoards: allOff }))}>
            {allOff ? "Put on boards" : "Take off boards"}
          </Button>
        )}
        <Button type="button" variant="danger" size="sm" disabled={n === 0} onClick={() => void bulk.remove()}>
          Delete
        </Button>
      </div>
      {choosing && n > 0 && (
        <div id={panelId} className="flex max-w-xl flex-col gap-3 border-t border-fg/10 pt-3">
          <VisibilityFields
            idPrefix={panelId}
            noun={noun.one}
            legend="Who sees them"
            value={visibility}
            onChange={setVisibility}
            note={`Applies to ${n === 1 ? `the ${noun.one}` : `each of the ${count(n, noun)}`} selected.${kind === "apps" ? " A service’s card stays when its app is hidden: that card has its own Who sees it." : ""}`}
          />
          <div className="flex gap-2">
            <Button
              type="button"
              size="sm"
              onClick={() => {
                settle(
                  bulk.change({
                    private: visibility.private,
                    audience: storedAudience(visibility),
                  })
                );
                setChoosing(false);
                barRef.current?.focus();
              }}
            >
              Apply to {count(n, noun)}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setChoosing(false);
                whoRef.current?.focus();
              }}
            >
              Cancel
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
