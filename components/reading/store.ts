"use client";

import { useCallback, useSyncExternalStore } from "react";
import { parsePlaces, placeOf, rememberPlace, type StoryPlace } from "@/lib/story-place";
import { forgetRead, lookAgain, parseLook, parseRead, rememberRead, type ReadingFeed, type ReadingItem, type ReadingLook } from "@/lib/reading";

// What the reading page keeps on this device (#841, #1147), in
// localStorage: the stories read, the stories it has shown here before (so
// it can say what's new), the feeds picked, and how far into a story its
// reader got (#1433). None of it reaches the server. A browser that blocks site data reads as nothing kept, and keeps
// what it's given for as long as the page is open.

export const READ_KEY = "ctrlcenter:reading:read";
export const LOOK_KEY = "ctrlcenter:reading:look";
export const FEEDS_KEY = "ctrlcenter:reading:feeds";
export const PLACES_KEY = "ctrlcenter:reading:places";

// One key as an external store: the device's value, the same in every tab
// (the storage event), and nothing on the server's render.
function deviceStore(key: string) {
  const listeners = new Set<() => void>();
  let unsaved: string | null = null;
  const read = (): string | null => {
    if (unsaved !== null) return unsaved;
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  };
  const write = (raw: string): void => {
    try {
      window.localStorage.setItem(key, raw);
      unsaved = null;
    } catch {
      unsaved = raw;
    }
    for (const l of listeners) l();
  };
  const subscribe = (listener: () => void): (() => void) => {
    listeners.add(listener);
    const onStorage = (e: StorageEvent) => {
      if (e.key === key || e.key === null) listener();
    };
    window.addEventListener("storage", onStorage);
    return () => {
      listeners.delete(listener);
      window.removeEventListener("storage", onStorage);
    };
  };
  return { read, write, subscribe };
}

// A store's value parsed, the same list back for the same text, as
// useSyncExternalStore needs.
function parsed<T>(store: { read: () => string | null }, parse: (raw: string | null) => T): () => T {
  let cached: { raw: string | null; value: T } | null = null;
  return () => {
    const raw = store.read();
    if (!cached || cached.raw !== raw) cached = { raw, value: parse(raw) };
    return cached.value;
  };
}

const NONE: string[] = [];
const never = () => () => {};

// ---- What's read ------------------------------------------------------------

const readStore = deviceStore(READ_KEY);
const readNow = parsed(readStore, parseRead);

// The keys of the stories read on this device.
export function useReadKeys(): string[] {
  return useSyncExternalStore(readStore.subscribe, readNow, () => NONE);
}

export const readKeys = (): string[] => readNow();

// Marks stories read, or unread.
export function markRead(keys: readonly string[], on: boolean): void {
  readStore.write(JSON.stringify(on ? rememberRead(readNow(), keys) : forgetRead(readNow(), keys)));
}

// Puts back a list of read stories as it was (Undo).
export function restoreRead(keys: readonly string[]): void {
  readStore.write(JSON.stringify(keys));
}

// ---- Where a reader got to in a story ---------------------------------------

const placesStore = deviceStore(PLACES_KEY);
const placesNow = parsed(placesStore, parsePlaces);

export const keptPlace = (key: string): StoryPlace | null => placeOf(placesNow(), key);

// Null for a story read to its end, or one that begins at its top again.
export function keepPlace(key: string, place: StoryPlace | null): void {
  if (place || keptPlace(key)) placesStore.write(JSON.stringify(rememberPlace(placesNow(), key, place)));
}

// ---- The feeds picked -------------------------------------------------------

const feedsStore = deviceStore(FEEDS_KEY);
// The same shape as what's read: a list of strings.
const feedsNow = parsed(feedsStore, parseRead);

// The feeds picked with the chips, remembered here so a reload keeps them
// (#1147), and how to pick others.
export function usePickedFeeds(): [string[], (next: string[]) => void] {
  const picked = useSyncExternalStore(feedsStore.subscribe, feedsNow, () => NONE);
  const pick = useCallback((next: string[]) => feedsStore.write(JSON.stringify(next)), []);
  return [picked, pick];
}

// ---- What's new since the last look -----------------------------------------

const lookStore = deviceStore(LOOK_KEY);
// What was already read as each list of stories was opened, for its leads.
const readBefore = new WeakMap<readonly ReadingItem[], ReadonlySet<string>>();
const NONE_READ: ReadonlySet<string> = new Set();

export function useReadBefore(items: readonly ReadingItem[], off: boolean): ReadonlySet<string> {
  const take = useCallback((): ReadonlySet<string> => {
    if (off) return NONE_READ;
    let had = readBefore.get(items);
    if (!had) readBefore.set(items, (had = new Set(readNow())));
    return had;
  }, [items, off]);
  return useSyncExternalStore(never, take, () => NONE_READ);
}

// One look for each list of stories the page is given: the same list drawn
// again is the same look.
const looks = new WeakMap<readonly ReadingItem[], ReadingLook>();

// This opening of the page as a look (lib/reading.ts): what's new on it and
// since when. Null on the server, as the page first draws, and when `off`
// (under View as, where nothing of the admin's is read or kept).
export function useLook(items: readonly ReadingItem[], feeds: readonly ReadingFeed[], off: boolean): ReadingLook | null {
  const take = useCallback((): ReadingLook | null => {
    if (off) return null;
    let look = looks.get(items);
    if (!look) {
      const names = new Map(feeds.map((f) => [f.id, f.twin ? f.id : f.name]));
      const about = new Map(items.map((i) => [i.key, { feeds: i.feeds.map((f) => names.get(f) ?? f), at: i.at }]));
      look = lookAgain(parseLook(lookStore.read()), items.map((i) => i.key), Date.now(), (key) => about.get(key)!);
      looks.set(items, look);
    }
    return look;
  }, [items, feeds, off]);
  // Kept once the page is up, not as it draws.
  const subscribe = useCallback(() => {
    const look = take();
    if (look) lookStore.write(JSON.stringify(look));
    return () => {};
  }, [take]);
  return useSyncExternalStore(subscribe, take, () => null);
}

// Whether the page is up in the browser: false on the server and as the
// page first draws from what the server sent.
export function useMounted(): boolean {
  return useSyncExternalStore(never, () => true, () => false);
}
