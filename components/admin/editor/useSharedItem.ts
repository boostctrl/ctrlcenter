"use client";

import { useEffect, useRef, type Dispatch, type SetStateAction } from "react";
import type { Group } from "@/lib/schema";
import { apiErrorMessage } from "../apiError";
import { fetchWithReauth } from "../reauth";
import { useToast } from "../Toast";
import { notOurs, Unreached } from "../unreached";
import type { GroupsState } from "../useGroups";
import { ChangedElsewhere, GoneElsewhere } from "./changedElsewhere";
import { changesIn, type Base, type Shared } from "./elsewhere";
import { dropLastChange, keepLastChange, takeLastChange } from "./lastChange";

// How an app's and a bookmark's editor stores one that somebody else may be
// changing too (#1529): only what was changed here is sent, with the item as it
// was when its editor opened, so the server can say what was changed elsewhere
// since.

type Row = { id: string; name: string; group: string; pushToken?: string };

async function sendItem<T>(url: string, method: "PUT" | "POST", body: object, keepalive?: boolean): Promise<T> {
  let res: Response;
  try {
    res = await fetchWithReauth(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      keepalive,
    });
  } catch {
    throw new Unreached("the server couldn't be reached.");
  }
  const data: unknown = await res.json().catch(() => null);
  if (res.ok) return data as T;
  if (notOurs(res.status, data)) throw new Unreached("the server couldn't be reached.");
  if (method === "PUT" && res.status === 404) throw new GoneElsewhere();
  const { changed, now } = (data ?? {}) as { changed?: string[]; now?: T };
  if (res.status === 409 && changed && now) throw new ChangedElsewhere(changed, now);
  throw new Error(apiErrorMessage(data, "the server turned it down."));
}

export function useSharedItem<T extends Row, D>({
  url,
  list,
  setList,
  groupsState,
  draftOf,
  ...rest
}: {
  url: string;
  list: T[];
  setList: Dispatch<SetStateAction<T[]>>;
  groupsState: GroupsState;
  draftOf: (item: T, groups: Group[]) => D;
} & Omit<Shared<T, D>, "draftOf">) {
  const { groups, refresh } = groupsState;
  const toast = useToast();
  // The groups as last heard of, which may be since this was drawn.
  const known = useRef(groups);
  useEffect(() => {
    known.current = groups;
  }, [groups]);
  const shared: Shared<T, D> = { ...rest, draftOf: (item) => draftOf(item, known.current) };

  // An item may be in a group this page hasn't heard of. One made elsewhere is
  // waited for, as its name goes in the form; one this save made is there.
  const hearOf = async (item: T, madeHere: boolean) => {
    if (!item.group || known.current.some((g) => g.id === item.group)) return;
    const asked = refresh();
    if (!madeHere) known.current = (await asked) ?? known.current;
  };

  // A push check's token isn't in a refusal: the one this page has, or for a
  // check made one elsewhere, the one in the list.
  const withToken = async (now: T, item: T): Promise<T> => {
    if (item.pushToken === undefined) return now;
    if (item.pushToken || (now as { checkType?: string }).checkType !== "push") return { ...now, pushToken: item.pushToken };
    const all = (await fetch(url).then((r) => r.json(), () => null)) as T[] | null;
    return { ...now, pushToken: (Array.isArray(all) && all.find((x) => x.id === now.id)?.pushToken) || "" };
  };

  const stored = (item: T) => setList((prev) => prev.map((x) => (x.id === item.id ? item : x)));
  const notSaved = (name: string, why: Error) => toast(`Your last change to ${name} isn't saved. ${why.message}`, "error");

  async function put(id: string, body: Record<string, unknown>, from: Base<T, D> | undefined, how: { keepalive?: boolean; leaving?: boolean } = {}): Promise<T> {
    if (how.keepalive && from) keepLastChange({ url, id, name: from.item.name, body });
    try {
      const saved = await sendItem<T>(`${url}/${id}`, "PUT", body, how.keepalive);
      // The page has stayed, and saved again since.
      if (!how.keepalive) dropLastChange();
      await hearOf(saved, "groupName" in body);
      stored(saved);
      return saved;
    } catch (e) {
      const elsewhere = e instanceof ChangedElsewhere || e instanceof GoneElsewhere;
      // With no editor left to ask in.
      if (elsewhere && how.leaving) notSaved(from?.item.name ?? "it", e);
      if (!(e instanceof ChangedElsewhere) || !from) throw e;
      const now = await withToken(e.now as T, from.item);
      await hearOf(now, false);
      stored(now);
      throw new ChangedElsewhere(e.fields, now);
    }
  }

  // What the page before this one sent as it went, with the item as it's stored
  // now, and which of its keys that change made what they are.
  async function resume(): Promise<{ item: T; ours: string[] } | null> {
    const last = takeLastChange(url);
    if (!last) return null;
    try {
      const item = await put(last.id, last.body, undefined);
      return { item, ours: Object.keys(last.body).map((k) => (k === "groupName" ? "group" : k)) };
    } catch (e) {
      notSaved(last.name, e instanceof Unreached ? new Error("The server couldn't be reached.") : (e as Error));
      const was = list.find((x) => x.id === last.id);
      if (!(e instanceof ChangedElsewhere) || !was) return null;
      const now = await withToken(e.now as T, was);
      await hearOf(now, false);
      stored(now);
      return { item: now, ours: [] };
    }
  }

  return {
    ...shared,
    resume,
    itemOf: (id: string) => list.find((x) => x.id === id),
    add: async (body: object): Promise<T> => {
      const saved = await sendItem<T>(url, "POST", body);
      await hearOf(saved, true);
      return saved;
    },
    save: (id: string, d: D, { from, ...how }: { keepalive?: boolean; leaving?: boolean; from?: Base<T, D> } = {}): Promise<T> =>
      put(id, from ? { ...changesIn(shared, d, from.draft), was: { ...from.item, pushToken: undefined } } : shared.sent(d), from, how),
    // With its push address, as its job goes on calling that.
    again: (id: string, d: D, from: Base<T, D>): Promise<T> =>
      put(id, { ...shared.sent(d), was: from.item, restoreAt: Math.max(0, list.findIndex((x) => x.id === id)) }, from),
    onGone: (id: string) => setList((prev) => prev.filter((x) => x.id !== id)),
  };
}
