"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { buttonClasses } from "@/lib/buttons";
import { apiErrorMessage } from "@/components/admin/apiError";
import { fetchWithReauth, refusedWords } from "@/components/admin/reauth";
import { TextField, fieldLabelClasses } from "@/components/admin/ui";
import { keepPendingName, nameSettled, readPendingName } from "@/lib/pending-name";
import { keptOnceSaved, useAutosave } from "@/components/admin/useAutosave";

// What the line under the name says when it couldn't reach the account
// (#1052), in the words the sections that save with the account use: not
// the browser's own ("Failed to fetch"). And that it's the name, for beside
// the page's own line, on a look that waits too (#1480).
export const NAME_OFFLINE = "You're offline: your name is kept in this browser, and sent when you're back.";
export const NAME_UNSENT = "Not saved to your account yet: your name is kept in this browser, and sent when it can be.";

// An account's display name, saved to it as it's typed (#581), and where
// that stands. One that can't reach the account is kept and sent once it
// can be: when the browser is back online, every half minute, or with Save
// now (#1052). Trying again in the background keeps the line as it is, so a
// screen reader isn't told "Saving…" each time. Saved, the page is rendered
// again for the name, unless `refresh` is false: the welcome, which is over
// by then and would send the page home mid-name (#1062), refreshes as it's
// left instead, once `settle` says the name is in.
export function useDisplayName(id: string, initial: string, { refresh = true }: { refresh?: boolean } = {}) {
  const router = useRouter();
  const [name, setName] = useState(initial);
  const stored = useRef(initial);
  const { status, error, saveNow, canSaveNow } = useAutosave(name, async (next, opts) => {
    keepPendingName(id, { name: next, from: stored.current });
    let res: Response;
    try {
      res = await fetchWithReauth("/api/account", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: next }),
        keepalive: opts?.keepalive,
      });
    } catch {
      nameSettled();
      throw new Error(navigator.onLine === false ? NAME_OFFLINE : NAME_UNSENT);
    }
    // An error of the server's, or a proxy's while CtrlCenter restarts, isn't
    // an answer: kept and sent again, as the settings are.
    if (res.status >= 500) {
      nameSettled();
      throw new Error(NAME_UNSENT);
    }
    // One the account refused isn't tried again by itself. One nobody's signed in
    // to save goes with their next visit.
    if (res.status !== 401) keepPendingName(id, null);
    nameSettled();
    if (!res.ok) throw new Error(res.status === 401 ? refusedWords() : apiErrorMessage(await res.json().catch(() => null), "Couldn't save your name"));
    stored.current = next.trim();
    // The page's "Signed in as" line, and the menus, are rendered on the server.
    if (refresh) router.refresh();
  });

  // A name left unsent by an earlier visit goes now, unless the account's
  // name has changed since.
  useEffect(() => {
    const pending = readPendingName(id);
    if (!pending) return;
    if (pending.from === initial && pending.name.trim() !== initial) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- read from storage after mount
      setName(pending.name);
    } else keepPendingName(id, null);
    // Once, at mount: what the server rendered is what it's checked against.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const unsent = status === "error" && (error === NAME_OFFLINE || error === NAME_UNSENT) ? error : null;
  // What the line said before a try in the background, kept while it runs.
  const [quiet, setQuiet] = useState<string | null>(null);
  const saveNowRef = useRef(saveNow);
  useEffect(() => {
    saveNowRef.current = saveNow;
  });
  useEffect(() => {
    if (!unsent) return;
    const retry = () => {
      if (navigator.onLine === false) return;
      setQuiet(unsent);
      saveNowRef.current();
    };
    window.addEventListener("online", retry);
    const every = setInterval(retry, 30_000);
    return () => {
      window.removeEventListener("online", retry);
      clearInterval(every);
    };
  }, [unsent]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the try in the background is over
    if (status !== "saving") setQuiet(null);
  }, [status]);

  // An error, or what the line said before a try in the background, kept
  // while it runs; else where the name stands.
  const shown = status === "saving" && quiet ? quiet : status === "error" ? (error ?? "Couldn't save your name") : null;
  const line =
    shown ??
    (status === "saving"
      ? "Saving to your account…"
      : status === "saved"
        ? "Saved to your account · follows you to every device"
        : "Your name saves as you type");
  // Offline, a name waiting is no trouble: it goes once the browser's back.
  const trouble = shown !== null && shown !== NAME_OFFLINE;
  const edit = (next: string) => {
    setQuiet(null);
    setName(next);
  };

  // Sends a name still waiting out the pause now, and resolves once nothing
  // is on its way, to whether the account has it.
  const statusRef = useRef(status);
  const settled = useRef<((saved: boolean) => void)[]>([]);
  useEffect(() => {
    statusRef.current = status;
    if (status !== "saving") for (const done of settled.current.splice(0)) done(status === "saved");
  }, [status]);
  const settle = useCallback((): Promise<boolean> => {
    if (statusRef.current !== "saving") return Promise.resolve(statusRef.current === "saved");
    const done = new Promise<boolean>((resolve) => settled.current.push(resolve));
    saveNowRef.current();
    return done;
  }, []);

  return {
    name,
    setName: edit,
    line,
    // Nothing has happened to the name: the line is there to read, not to be
    // read out, as it was at each load of My account (#1102).
    idle: !shown && status !== "saving" && status !== "saved",
    trouble,
    status,
    settle,
    unsent: unsent ?? (status === "saving" ? quiet : null),
    // On its way, as its line says (#1074): not a try in the background.
    saving: status === "saving" && !quiet,
    saveNow,
    canSaveNow,
  };
}

// Where the name stands, read out as it changes.
export function NameLine({ line, idle, className }: { line: string; idle: boolean; className: string }) {
  return (
    <span className={className}>
      <span role="status">{idle ? "" : line}</span>
      {idle && line}
    </span>
  );
}

// An account's own profile (#581): the name it is shown by, which is its own
// to change, and the name it signs in with, which is fixed. The display name
// saves as it is typed, with Save now beside it, like the admin's pages.
// `onUnsent` hears whether a name is waiting to reach the account, and why,
// for the badge by the name at the top of the page (#1052); `onSaving`,
// whether one is on its way (#1074).
export default function ProfileCard({
  id,
  name: initial,
  onUnsent,
  onSaving,
}: {
  id: string;
  name: string;
  onUnsent?: (why: string | null) => void;
  onSaving?: (saving: boolean) => void;
}) {
  const { name, setName, line, idle, trouble, unsent, saving, status, saveNow, canSaveNow } = useDisplayName(id, initial);
  useEffect(() => {
    onUnsent?.(unsent);
  }, [onUnsent, unsent]);
  useEffect(() => {
    onSaving?.(saving);
  }, [onSaving, saving]);
  return (
    <>
      <TextField
        label="Display name"
        placeholder="How your name appears"
        maxLength={80}
        autoComplete="name"
        value={name}
        onChange={(e) => setName(e.target.value)}
        // Saved as it's typed, and kept in this browser while it can't be
        // sent: a load loses nothing once it's saved, or waiting to go
        // (whenFree.ts). Not while its save waits out its pause or is
        // on its way, nor once the account refused it.
        data-text-kept={unsent ? "true" : keptOnceSaved(status)}
        hint="Shown in place of your sign-in name. Leave it empty to show the sign-in name."
      />
      <div className="flex flex-col gap-1.5 text-sm">
        <span className={fieldLabelClasses}>Sign-in name</span>
        <span className="font-mono text-ink-80">{id}</span>
        <span className="text-xs text-ink-40">What you type to sign in. It can&apos;t be changed.</span>
      </div>
      <div className="flex min-h-8 items-center justify-between gap-3 text-xs">
        <NameLine line={line} idle={idle} className={trouble ? "text-status-down" : "text-ink-50"} />
        <button type="button" onClick={saveNow} disabled={!canSaveNow} className={`${buttonClasses("ghost", "sm")} shrink-0`}>
          Save now
        </button>
      </div>
    </>
  );
}
