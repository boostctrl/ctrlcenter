"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useViewerZone } from "@/components/PrefsProvider";
import { EmptyState, Loading } from "@/components/kit/states";
import type { CopyChanges, ListedCopy } from "@/lib/config";
import { formatInZone, normalizeIntlSpaces, timeOpts, withZone } from "@/lib/datetime";
import { Button, Card, Hint, ListPanel, subCardClasses } from "./ui";
import { apiErrorMessage } from "./apiError";
import { fetchWithReauth } from "./reauth";
import { useShowAll } from "./useShowAll";

// The dated copies of the config (#1413), and going back to one: each opens to
// what going back would change, and only from there is it done, so what was
// read is what's agreed to. `onRestored` brings the page back as it now is,
// which lands here with a word on what was done.
const KEPT_BEFORE: Record<ListedCopy["before"], string> = {
  save: "From before a change",
  import: "From before an import",
  upgrade: "From before an upgrade",
  downgrade: "From before an older CtrlCenter started",
  restore: "From before going back to an earlier version",
};
// Past this many of a kind, the rest are a press away.
const MOST = 12;
export const WENT_BACK_KEY = "ctrlcenter:config-went-back";

// What was gone back to, for the page to say once it's back: by when it was
// made, and the one kept of what was here, by name.
type WentBack = { to: number; kept: string | null; dropsUnknown: boolean };
// A new one each time, so saying the same again is said again.
type Note = { text: string };

type Look = { state: "loading" } | { state: "failed"; why: string } | { state: "ready"; changes: CopyChanges; seen: string };

export default function EarlierVersions({ onRestored }: { onRestored: () => void }) {
  const [copies, setCopies] = useState<ListedCopy[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [look, setLook] = useState<Look>({ state: "loading" });
  const [busy, setBusy] = useState(false);
  const { timezone, timeFormat, zoneTag } = useViewerZone();
  const panelId = useId();
  const [wentBack, setWentBack] = useState<WentBack | null>(null);
  // Of the open one, and of the list.
  const [problem, setProblem] = useState<Note | null>(null);
  const [gone, setGone] = useState<Note | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/config/copies").catch(() => null);
    const data = (await res?.json().catch(() => null)) as { copies?: ListedCopy[] } | null;
    setFailed(!data?.copies);
    if (data?.copies) setCopies(data.copies);
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one read after mount
    void load();
  }, [load]);

  useEffect(() => {
    try {
      const said = window.sessionStorage.getItem(WENT_BACK_KEY);
      window.sessionStorage.removeItem(WENT_BACK_KEY);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the browser's own storage, read once it's there
      if (said) setWentBack(JSON.parse(said) as WentBack);
    } catch {
      // Blocked storage: the page says nothing of it, and is as it now is.
    }
  }, []);

  // When each was made: to the minute, or to the second, or closer, where that's
  // what tells it from another of them.
  const times = new Map<number, string>();
  let same = [...new Set([...(copies ?? []).map((c) => c.at), ...(wentBack ? [wentBack.to] : [])])];
  for (const closer of [{}, { second: "2-digit" }, { second: "2-digit", fractionalSecondDigits: 3 }] as const) {
    for (const at of same)
      times.set(at, withZone(normalizeIntlSpaces(formatInZone(new Date(at), timezone, { weekday: "short", month: "short", day: "numeric", year: "numeric", ...timeOpts(timeFormat), ...closer })), zoneTag));
    same = same.filter((at) => same.some((o) => o !== at && times.get(o) === times.get(at)));
  }
  const when = (at: number) => times.get(at)!;
  const wentBackTo = ({ to, kept, dropsUnknown }: WentBack): string => {
    const had = copies?.findIndex((c) => c.name === kept) ?? -1;
    const where = had < 0 ? "couldn't be kept: the server's log says why" : `is ${had === 0 ? "the first below" : "below"}, from ${when(copies![had].at)}${dropsUnknown ? ", with the settings this version doesn't know or can't read" : ""}`;
    return `Went back to the version from ${when(to)}. The one you had ${where}.`;
  };
  const address = (name: string) => `/api/config/copies/${encodeURIComponent(name)}`;

  const read = useCallback(async (name: string) => {
    const res = await fetch(address(name)).catch(() => null);
    const data = await res?.json().catch(() => null);
    setLook(res?.ok && data?.changes ? { state: "ready", ...data } : { state: "failed", why: apiErrorMessage(data, "Couldn't read that version. Try again.") });
  }, []);
  function toggle(name: string) {
    if (busy) return;
    setProblem(null);
    if (open === name) return setOpen(null);
    setOpen(name);
    setLook({ state: "loading" });
    void read(name);
  }

  // The button pressed keeps the focus while it's busy, so that's there to come
  // back to from "Confirm it's you".
  async function goBack(copy: ListedCopy, { seen, changes }: { seen: string; changes: CopyChanges }) {
    if (busy) return;
    setBusy(true);
    setProblem(null);
    try {
      const res = await fetchWithReauth(address(copy.name), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ seen }),
      });
      const data = (await res.json().catch(() => null)) as { kept?: string | null; reauthRequired?: boolean } | null;
      if (res.ok) {
        const went: WentBack = { to: copy.at, kept: data?.kept ?? null, dropsUnknown: changes.dropsUnknown };
        try {
          window.sessionStorage.setItem(WENT_BACK_KEY, JSON.stringify(went));
        } catch {
          // As above.
        }
        onRestored();
        return;
      }
      // Cancelled at "Confirm it's you": nothing to say, and nothing done.
      if (res.status === 403 && data?.reauthRequired) return;
      const why = { text: apiErrorMessage(data, "Couldn't go back to that version. Try again.") };
      // Changed or gone meanwhile: as it is now, for another look.
      if (res.status === 409) await read(copy.name);
      if (res.status === 404) {
        await load();
        setOpen(null);
        setGone(why);
      } else setProblem(why);
    } catch {
      setProblem({ text: "Couldn't go back to that version. Try again." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card
      title="Earlier versions"
      intro="Your configuration as it was: the last ten versions, kept before a change here, an import or an upgrade. While you make changes, one is kept every five minutes at most."
    >
      {/* Once the list is there to be under it. */}
      {copies !== null && (gone ? <Said of={gone}>{gone.text}</Said> : wentBack && <Said of={wentBack}>{wentBackTo(wentBack)}</Said>)}
      {copies === null ? (
        failed ? (
          <EmptyState
            inset
            title="Couldn't load the earlier versions"
            action={
              <Button type="button" size="sm" variant="ghost" onClick={() => void load()}>
                Try again
              </Button>
            }
          />
        ) : (
          <Loading what="the earlier versions" rows={3} shape="rows" />
        )
      ) : copies.length === 0 ? (
        <EmptyState inset title="No earlier versions yet">
          <p>The next change you make keeps the configuration as it is now.</p>
        </EmptyState>
      ) : (
        <ListPanel>
          <ul className="flex flex-col gap-2">
            {copies.map((c) => {
              const at = when(c.at);
              const opened = open === c.name;
              return (
                <li key={c.name} className={`${subCardClasses} p-3`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-ink-90">{at}</p>
                      <p className="text-xs text-ink-50">{KEPT_BEFORE[c.before]}</p>
                      {c.state !== "ok" && (
                        <p className="mt-1 text-xs [overflow-wrap:anywhere] text-status-warning">
                          {c.state === "newer" ? "A newer CtrlCenter wrote it, in a format this one doesn't know." : "CtrlCenter can't read it."} It&apos;s{" "}
                          <code>config-copies/{c.name}</code> in the config folder.
                        </p>
                      )}
                    </div>
                    {c.state === "ok" && (
                      <Button type="button" size="sm" variant="ghost" aria-expanded={opened} aria-controls={opened ? panelId : undefined} aria-label={`${opened ? "Hide changes" : "See what changes"}: ${at}`} aria-disabled={busy || undefined} className={WHILE_BUSY} onClick={() => toggle(c.name)}>
                        {opened ? "Hide changes" : "See what changes"}
                      </Button>
                    )}
                  </div>
                  {opened && (
                    <div id={panelId} role="group" aria-label={`Going back to ${at}`} className="mt-3 flex flex-col gap-3 border-t border-fg/10 pt-3">
                      {problem && (
                        <Said of={problem} warns>
                          {problem.text}
                        </Said>
                      )}
                      {look.state === "loading" ? (
                        <Loading what="what would change" rows={2} />
                      ) : look.state === "failed" ? (
                        <p role="alert" className="text-sm text-status-warning">
                          {look.why}
                        </p>
                      ) : (
                        <Changes changes={look.changes}>
                          <Button type="button" size="sm" aria-disabled={busy || undefined} className={WHILE_BUSY} onClick={() => void goBack(c, look)}>
                            {busy ? "Going back…" : "Go back to this version"}
                          </Button>
                        </Changes>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </ListPanel>
      )}
      <Hint>
        Who sees each board, app, bookmark and card goes back with it. Accounts, passwords, permissions, ways to sign in and API tokens stay as
        they are now, and so do to-do lists, uploaded pictures and fonts, and uptime history.
      </Hint>
    </Card>
  );
}

const WHILE_BUSY = "aria-disabled:cursor-not-allowed aria-disabled:opacity-50";

// What came of going back, or of trying to. It takes the focus, so it's read out
// and where they go on from.
function Said({ of, warns = false, children }: { of: object; warns?: boolean; children: React.ReactNode }) {
  const ref = useRef<HTMLParagraphElement>(null);
  useEffect(() => ref.current?.focus(), [of]);
  return (
    <p ref={ref} tabIndex={-1} className={`accent-focus -m-1.5 scroll-mt-24 rounded-lg p-1.5 text-sm outline-none ${warns ? "text-status-warning" : "text-ink-80"}`}>
      {children}
    </p>
  );
}

const LISTS = [
  ["back", "Comes back"],
  ["gone", "Goes away"],
  ["changed", "Goes back to how it was"],
] as const;

// Each apart from the next, as a name can be long and have a comma in it.
function Names({ of, names }: { of: string; names: string[] }) {
  const { all, toggle, listRef, buttonRef } = useShowAll(MOST);
  const more = names.length > MOST + 1;
  return (
    <ul ref={listRef} className="mt-1 flex flex-wrap items-center gap-1.5">
      {(all || !more ? names : names.slice(0, MOST)).map((name, i) => (
        <li key={i} tabIndex={i === MOST ? -1 : undefined} className="accent-focus min-w-0 rounded-md bg-fg/[0.07] px-1.5 py-0.5 text-ink-80 outline-none">
          {name}
        </li>
      ))}
      {more && (
        <li>
          <Button ref={buttonRef} type="button" size="sm" variant="ghost" aria-expanded={all} aria-label={`${all ? "Show fewer" : `Show all ${names.length}`}: ${of}`} onClick={toggle}>
            {all ? "Show fewer" : `Show all ${names.length}`}
          </Button>
        </li>
      )}
    </ul>
  );
}

function Changes({ changes, children }: { changes: CopyChanges; children: React.ReactNode }) {
  if (changes.same) return <p className="text-sm text-ink-70">Nothing would change: it&apos;s the same as now.</p>;
  return (
    <>
      <dl className="flex flex-col gap-3 text-sm [overflow-wrap:anywhere]">
        {changes.wider.length > 0 && (
          <div>
            <dt className="text-xs font-medium text-status-warning">More people would see</dt>
            {changes.wider.map((w) => (
              <dd key={w.what + w.for} className="mt-1 text-ink-80">
                <span className="text-ink-60">
                  {w.what}, for {w.for}:
                </span>
                <Names of={`${w.what}, for ${w.for}`} names={w.names} />
              </dd>
            ))}
          </div>
        )}
        {LISTS.map(
          ([k, title]) =>
            changes[k].length > 0 && (
              <div key={k}>
                <dt className="text-xs font-medium text-ink-60">{title}</dt>
                {changes[k].map((n) => (
                  <dd key={n.what} className="mt-1 text-ink-80">
                    <span className="text-ink-60">{n.what}:</span>
                    <Names of={`${title}, ${n.what}`} names={n.names} />
                  </dd>
                ))}
              </div>
            )
        )}
        {changes.credentials.length > 0 && (
          <div>
            <dt className="text-xs font-medium text-ink-60">Passwords and keys saved then</dt>
            <dd className="mt-1 text-ink-80">
              If you&apos;ve replaced one since, enter the new one again after.
              <Names of="Passwords and keys saved then" names={changes.credentials} />
            </dd>
          </div>
        )}
        {changes.notes.length > 0 && (
          <div>
            <dt className="text-xs font-medium text-ink-60">Worth knowing</dt>
            {changes.notes.map((n) => (
              <dd key={n} className="mt-1 text-ink-80">
                {n}
              </dd>
            ))}
          </div>
        )}
      </dl>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        {children}
        <span className="text-xs text-ink-50">The version you have now is kept first, so you can come back to it.</span>
      </div>
    </>
  );
}
