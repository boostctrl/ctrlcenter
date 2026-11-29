"use client";

import { useCallback, useRef, useState } from "react";
import type { AppItem, BookmarkItem, ThemeEntryConfig } from "@/lib/schema";
import { saveThemes } from "./settingsApi";
import type { SaveState } from "./useAutosave";

// The apps and bookmarks, held once for the whole admin like the groups
// (useGroups), so a change made on one page is what every other page shows
// (#317): Apps and Bookmarks edit them, and the settings pages read them for
// the groups' usage counts, the apps filter's tags and the monitored apps.
export function useItems(initialApps: AppItem[], initialBookmarks: BookmarkItem[]) {
  const [apps, setApps] = useState(initialApps);
  const [bookmarks, setBookmarks] = useState(initialBookmarks);
  return { apps, setApps, bookmarks, setBookmarks };
}

export type ItemsState = ReturnType<typeof useItems>;

// The theme gallery (#334), edited on Themes and read by the theme pickers
// on Site look and the boards: the stored entries in order (see
// resolveThemeGallery for how they become packs).
//
// `commit` is the one way to change it (#587): the list shown changes at
// once and is stored whole, one save after another so an older list can never
// land over a newer one. It resolves when that change is stored and rejects
// with the API's message; either way `save` says how the last one went, for
// the page's heading. Held by the admin frame, so a save still finishes, and
// a failure is still on show, after the Themes page is left.
export function useThemeGallery(initial: ThemeEntryConfig[]) {
  const [entries, setEntries] = useState<ThemeEntryConfig[]>(initial);
  const [save, setSave] = useState<{ status: SaveState; error: string | null }>({ status: "idle", error: null });
  const latest = useRef(initial);
  const chain = useRef<Promise<unknown>>(Promise.resolve());

  const commit = useCallback(
    (change: (list: ThemeEntryConfig[]) => ThemeEntryConfig[], opts?: { keepalive?: boolean }): Promise<void> => {
      const next = change(latest.current);
      latest.current = next;
      setEntries(next);
      setSave({ status: "saving", error: null });
      // Whatever is latest when this save's turn comes is what goes out.
      const run = chain.current.catch(() => undefined).then(() => saveThemes(latest.current, opts));
      chain.current = run;
      return run.then(
        () => {
          if (chain.current === run) setSave({ status: "saved", error: null });
        },
        (e: unknown) => {
          const message = e instanceof Error ? e.message : "Failed to save themes";
          if (chain.current === run) setSave({ status: "error", error: message });
          throw new Error(message);
        }
      );
    },
    []
  );

  return { entries, commit, save };
}

export type ThemeGalleryState = ReturnType<typeof useThemeGallery>;
