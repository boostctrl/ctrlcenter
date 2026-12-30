"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useAccountSyncStatus, useFavorites, useLocalePrefs, useLookPrefs, useMyDashboard } from "@/components/PrefsProvider";
import type { AccountSyncState } from "@/components/prefs/useAccountSync";
import { useClearOfFocus } from "@/components/useClearOfFocus";
import { buttonClasses } from "@/lib/buttons";
import { flushAccountPrefs, readLocalPrefs } from "@/lib/account-prefs-client";
import { DASHBOARD_KEYS, MODE_KEY, type ReplacedChoices } from "@/lib/account-prefs-keys";
import { DASHBOARD_KEY, DENSITY_KEY, FAVORITES_KEY, MOTION_KEY, PREFS_KEY, SCHEDULE_KEY, TEXT_SIZE_KEY, THEMES_KEY, loadPrefs } from "@/lib/prefs";
import type { AccountSection } from "@/lib/account-page";

// Where a change made on My account stands, said on one line (#1022, #1043).

// The section of My account a kept key is changed in (#1043).
type SyncedSection = "look" | "preferences" | "dashboard";
const SYNCED_ORDER: SyncedSection[] = ["look", "preferences", "dashboard"];
const sectionOf = (key: string): SyncedSection =>
  key === PREFS_KEY ? "preferences" : (DASHBOARD_KEYS as readonly string[]).includes(key) ? "dashboard" : "look";
const sectionsOf = (keys: readonly string[]): SyncedSection[] => SYNCED_ORDER.filter((id) => keys.some((k) => sectionOf(k) === id));
const SECTION_WORDS: Record<SyncedSection, string> = { look: "Look", preferences: "Preferences", dashboard: "your dashboard" };

// The sections with a change that hasn't reached the account: one waiting
// to be sent while it can't be, or kept here as too big; and Profile, with a
// display name that hasn't (#1102).
export function unsavedSections({ state, waiting, nameUnsent }: ReturnType<typeof useAccountSyncStatus>): Set<AccountSection> {
  const out = new Set<AccountSection>(sectionsOf(waiting.kept));
  if (state === "unsent" || state === "signed-out") for (const id of sectionsOf(waiting.keys)) out.add(id);
  if (nameUnsent) out.add("profile");
  return out;
}

// What a change made here that wasn't kept was to (#1024, #1055, #1056): a
// setting by its name, else the part of the page, in the page's order. The
// rest of the look's keys are the theme's.
const THEME_NAME = "your theme";
const REPLACED_NAMES: [string | null, string][] = [
  [MODE_KEY, "Mode"],
  [MOTION_KEY, "Motion"],
  [TEXT_SIZE_KEY, "Text size"],
  [SCHEDULE_KEY, "Day and night"],
  [DENSITY_KEY, "Density"],
  [null, THEME_NAME],
  [THEMES_KEY, "your saved themes"],
  [PREFS_KEY, "Preferences"],
  [FAVORITES_KEY, "your favorites"],
  [DASHBOARD_KEY, "your dashboard"],
];
const replacedName = (key: string) => REPLACED_NAMES.find(([k]) => k === key)?.[1] ?? THEME_NAME;
// The preferences are one value (#1110), named as the page labels them.
const PREF_NAMES: Record<string, string> = { timezone: "Time zone", timeFormat: "Clock", weekStart: "Weeks start on", openApps: "Open apps in", openStories: "Open stories", units: "Units", location: "Weather location" };

const listed = (names: readonly string[]) => (names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

// The account can't know when a change made offline was made, as a
// device's clock isn't trusted: one saved from another device while this
// one waited is kept, even when this one was made later. So the line says
// the other got there first, not that it's newer. A start board is named
// with the one kept (#1056): "your start board (Kitchen)".
export function replacedWords(
  keys: readonly string[],
  choices: ReplacedChoices | null = null,
  boardName: (id: string) => string | undefined = () => undefined
): string {
  const names = REPLACED_NAMES.map(([, name]) => name)
    .filter((name) => keys.some((k) => replacedName(k) === name))
    .flatMap((name) => {
      if (name === "Preferences" && choices?.prefs?.length) return choices.prefs.map((p) => PREF_NAMES[p] ?? name);
      if (name !== "your dashboard" || !choices || (!("start" in choices) && !choices.mine)) return [name];
      const kept = choices.start ? boardName(choices.start) : undefined;
      return [...("start" in choices ? [kept ? `your start board (${kept})` : "your start board"] : []), ...(choices.mine ? ["My board"] : [])];
    });
  const what = names.length > 0 ? ` to ${listed(names)}` : "";
  return names.length > 1
    ? `Another device's changes${what} reached your account first, so they were kept.`
    : `Another device's change${what} reached your account first, so it was kept.`;
}
const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

// The badge by the name says the same, shorter.
export const SYNC_BADGE: Record<Exclude<AccountSyncState, "saved" | "checking"> | "offline", string> = {
  saving: "Saving…",
  unsent: "Not saved to your account yet",
  offline: "Offline · kept here for now",
  "too-large": "Partly kept in this browser",
  off: "Not syncing on this page",
  "signed-out": "Signed out",
  replaced: "Another device's change was kept",
};
// Offline, a change waiting is no trouble: it goes once the browser's back.
export const offline = () => typeof navigator !== "undefined" && navigator.onLine === false;
export const troubled = (state: AccountSyncState) =>
  (state === "unsent" && !offline()) || state === "too-large" || state === "off" || state === "signed-out";

const KEPT_HERE = "Saved in this browser";

// How long "Saved" stays in sight once a change has reached the account,
// and Save now's word on what it did.
const SETTLED_MS = 4000;

// What the line says, in pieces: words, a section to go to, or the way to
// sign in again.
type Piece = string | { section: SyncedSection } | { signIn: string };
const textOf = (p: Piece) => (typeof p === "string" ? p : "section" in p ? SECTION_WORDS[p.section] : p.signIn);

// "a change to Look", "changes to Look and your dashboard".
function changeTo(ids: SyncedSection[]): { words: Piece[]; many: boolean } {
  const names: Piece[] = ids.flatMap((section, i): Piece[] => [...(i === 0 ? [] : [i === ids.length - 1 ? " and " : ", "]), { section }]);
  return ids.length <= 1 ? { words: ["a change to ", ...(ids.length ? names : ["your settings"])], many: false } : { words: ["changes to ", ...names], many: true };
}

// Whether the line says what wasn't kept, for good: beside a change on its
// way it's said too, and is there to read once that's gone.
export const saysWhatWasntKept = (state: AccountSyncState, replaced: readonly string[] | null): boolean =>
  replaced !== null && (state === "replaced" || state === "too-large");

export type SaveLine = {
  state: AccountSyncState;
  words: Piece[];
  // Something the person should see to, in the error's color.
  trouble: boolean;
  // Something to see at all: a change on its way, kept here or not kept, or
  // one just saved. The line stays in sight for it.
  shows: boolean;
  // One to see from any section, not only the ones it can be about.
  anywhere: boolean;
  // Nothing to do about it: a change on its way, or saved without being asked.
  routine: boolean;
  save: (() => void) | null;
  dismiss: (() => void) | null;
};

// What a visitor's browser keeps of theirs, all but a place the site found by
// itself (useLocationDetect).
function heldHere(): string {
  const { location, ...prefs } = loadPrefs();
  return JSON.stringify({ ...readLocalPrefs(), [PREFS_KEY]: JSON.stringify(location?.source === "ip" ? prefs : { ...prefs, location }) });
}

// Whether a visitor's change has just been kept in this browser, for as long
// as "Saved" is said of an account's. Nothing sends it, so nothing said so
// where the section's foot is out of sight, or on a phone at all (#1480).
function useJustKept(visitor: boolean): boolean {
  const look = useLookPrefs();
  const locale = useLocalePrefs();
  const favorites = useFavorites();
  const dashboard = useMyDashboard();
  const held = useRef<string | null>(null);
  // How many changes there have been, so each is said for as long.
  const [kept, setKept] = useState(0);
  useEffect(() => {
    if (!visitor) return;
    const now = heldHere();
    const changed = held.current !== null && held.current !== now;
    held.current = now;
    if (changed) setKept((n) => n + 1);
  }, [visitor, look, locale, favorites, dashboard]);
  useEffect(() => {
    if (!kept) return;
    const t = setTimeout(() => setKept(0), SETTLED_MS);
    return () => clearTimeout(t);
  }, [kept]);
  return visitor && kept > 0;
}

// Where the account's own settings stand, for the page's one line: it was
// worked out in each section, and one opened just after a change had
// forgotten it. A visitor's stay in this browser.
export function useSaveLine(boardName: (id: string) => string | undefined, visitor = false): SaveLine {
  const justKept = useJustKept(visitor);
  const { state, tooLarge, waiting: left, replaced, replacedChoices, dismissNotKept } = useAccountSyncStatus();
  // A moment's word on what Save now did: saved, or not just now (it said
  // nothing when the account answered with an error).
  const [said, setSaid] = useState<"saved" | "failed" | null>(null);
  const clear = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(clear.current), []);
  // A change just saved: the line says so a moment before it goes back to
  // the section's foot. Worked out as it's drawn, not after: the line went
  // for a moment each time a change was saved, the page showing in its place.
  const [settled, setSettled] = useState(false);
  const [was, setWas] = useState(state);
  if (was !== state) {
    setWas(state);
    setSettled(state === "saved" && (was === "saving" || was === "unsent"));
  }
  useEffect(() => {
    if (!settled) return;
    const t = setTimeout(() => setSettled(false), SETTLED_MS);
    return () => clearTimeout(t);
  }, [settled]);
  const failed = said === "failed" && state === "unsent";
  const pending = changeTo(sectionsOf(left.keys.filter((k) => !left.kept.includes(k))));
  const kept = changeTo(sectionsOf(left.kept));
  const isAre = pending.many ? "are" : "is";
  const notKept = replacedWords(replaced ?? [], replacedChoices, boardName);
  // Said on the line, and there to put away: in step, or with something
  // too big to keep, which can last (#1110).
  const saysNotKept = saysWhatWasntKept(state, replaced);
  const words = ((): Piece[] => {
    switch (state) {
      case "checking":
        return [];
      case "saved":
        return [said === "saved" ? "Saved to your account just now" : "Saved to your account · follows you to every device"];
      case "saving":
        // On its way, and what wasn't kept still said with it.
        return [replaced ? `Saving to your account… · ${lowerFirst(notKept)}` : "Saving to your account…"];
      case "unsent": {
        const what: Piece[] = left.keys.length ? [...pending.words, ` ${isAre} `] : ["it's "];
        if (failed) return offline() ? ["Couldn't save just now, as you're offline: ", ...what, "kept in this browser, and sent when you're back."] : ["Couldn't save just now: ", ...what, "kept in this browser, and sent when it can be."];
        if (offline()) return ["You're offline: ", ...(left.keys.length ? what : []), "kept in this browser, and sent when you're back."];
        return ["Not saved to your account yet: ", ...(left.keys.length ? [...pending.words, ", "] : []), "kept in this browser, and sent when it can be."];
      }
      case "too-large":
        return [
          ...(saysNotKept ? [`${notKept} `] : []),
          ...(!tooLarge
            ? ["Some of it is more than an account keeps, so it stays in this browser."]
            : left.kept.length
              ? ["Saved to your account, all but ", ...kept.words, `, which ${kept.many ? "are" : "is"} too big and ${kept.many ? "stay" : "stays"} in this browser. ${tooLarge}`]
              : [`Saved to your account, all but what's too big, which stays in this browser. ${tooLarge}`]),
        ];
      case "off":
        return ["Not syncing with your account on this page: load it again to try once more."];
      case "signed-out":
        return ["Not saved: you've been signed out here. ", { signIn: "Sign in again" }, ", and it's sent."];
      case "replaced":
        return [notKept];
    }
  })();
  if (visitor) return { state: "saved", words: [KEPT_HERE], trouble: false, shows: justKept, anywhere: justKept, routine: true, save: null, dismiss: null };
  return {
    state,
    words,
    trouble: troubled(state) || (failed && !offline()),
    shows: (state !== "saved" && state !== "checking") || said !== null || settled,
    routine: (state === "saving" || state === "saved") && said === null && !replaced,
    anywhere: state === "unsent" || state === "signed-out" || saysNotKept || said !== null || settled,
    // Offered only with a change to send (#1049).
    save:
      state === "unsent" || state === "saving"
        ? async () => {
            const done = await flushAccountPrefs();
            clearTimeout(clear.current);
            setSaid(done === "ok" ? "saved" : done === "failed" ? "failed" : null);
            clear.current = setTimeout(() => setSaid(null), SETTLED_MS);
          }
        : null,
    // With Save now's word, which was about sending it.
    dismiss: saysNotKept
      ? () => {
          setSaid(null);
          dismissNotKept();
        }
      : null,
  };
}

function Words({ line, section, onSection }: { line: SaveLine; section: AccountSection; onSection: (id: AccountSection) => void }) {
  return line.words.map((p, i) => {
    if (typeof p === "string") return <span key={i}>{p}</span>;
    if ("signIn" in p) {
      return (
        <a key={i} href="/login" className="underline underline-offset-2">
          {p.signIn}
        </a>
      );
    }
    // The section it's in, a press away from any other (#1110).
    return p.section === section ? (
      <span key={i}>{textOf(p)}</span>
    ) : (
      <button key={i} type="button" onClick={() => onSection(p.section)} className="underline underline-offset-2">
        {textOf(p)}
      </button>
    );
  });
}

function Buttons({ line }: { line: SaveLine }) {
  if (line.dismiss) {
    return (
      // Its own button, not Save now's with other words on it: a second Enter
      // there put away what it had just said, unread.
      <button key="dismiss" type="button" onClick={line.dismiss} className={`${buttonClasses("ghost", "sm")} shrink-0`}>
        Got it
      </button>
    );
  }
  return (
    <button
      key="save"
      type="button"
      // Held with aria-disabled, not disabled, so focus stays on it once
      // what it sent is saved.
      aria-disabled={!line.save}
      onClick={() => line.save?.()}
      className={`${buttonClasses("ghost", "sm")} shrink-0 aria-disabled:cursor-not-allowed aria-disabled:opacity-50`}
    >
      Save now
    </button>
  );
}

// Whether a section's line has something to see. `here`: whose choices this
// browser keeps itself (#1020), or a visitor's, null where the account
// keeps them.
export const lineShows = (line: SaveLine, saves: boolean, here: "own" | "visitor" | null): boolean =>
  saves && here === null ? line.shows : line.anywhere;

// The line at the foot of a section. In sight wherever the section is
// scrolled to while there's something to see (#1043): it was at the foot of
// each, some 1,300px down Look. In step, it sits at the section's foot,
// where it covers nothing. On a phone, what there is to see is on the strip
// above the bottom bar instead (SaveStrip), and this keeps the room for it.
export function SaveBar({
  line,
  section,
  // The section saves with the account as it's changed.
  saves,
  here,
  onSection,
}: {
  line: SaveLine;
  section: AccountSection;
  saves: boolean;
  here: "own" | "visitor" | null;
  onSection: (id: AccountSection) => void;
}) {
  const bar = useRef<HTMLDivElement>(null);
  const shows = lineShows(line, saves, here);
  // Where there's nothing to see to, it gives way to the theme builder's own
  // bar, as the strip does on a phone, and is at the section's foot (#1371):
  // the two said "Not saved" and "Saved" at once.
  useClearOfFocus(bar, shows, true, line.routine);
  // Held at the foot of the window, there's more of the card under it: the
  // card's edge (Poster's dots, Corners' marks) isn't drawn on it there. Its
  // clip counts as out of sight, some 1% of it, so all of it never is in.
  useEffect(() => {
    const el = bar.current;
    if (!el || !shows || typeof IntersectionObserver === "undefined") return;
    const watch = new IntersectionObserver(([entry]) => el.toggleAttribute("data-held", entry.intersectionRatio < 0.95), { rootMargin: "0px 0px -8px", threshold: 0.95 });
    watch.observe(el);
    return () => {
      watch.disconnect();
      el.removeAttribute("data-held");
    };
  }, [shows]);
  if (!saves && !shows) return null;
  return (
    <div
      ref={bar}
      data-save-bar
      className={`-mx-5 flex min-h-14 items-center justify-between gap-3 rounded-b-[inherit] border-t border-fg/10 px-5 py-3 text-sm sm:-mx-7 sm:px-7 ${
        // Opaque, the card's own surface over the page's color: what's under
        // it showed through, its text over the line's.
        // The class before the brace needs the space: Tailwind doesn't read one
        // written against it, and a phone had this and the strip (#1393).
        shows ? `glass-card-solid sticky bottom-0 z-10 max-md:invisible ${line.routine ? "[body:has(section:not([hidden])_[data-changed-bar])_&]:static" : ""}` : ""
      }`}
    >
      {/* Wrapped evenly: the error's line left "be" alone on a second line. */}
      <span data-save-words tabIndex={-1} className={`min-w-0 text-balance outline-none ${shows && line.trouble ? "text-status-down" : "text-ink-60"}`}>
        {here === "visitor" ? (
          KEPT_HERE
        ) : here === "own" && !shows ? (
          "Saved in this browser only · it keeps its own settings"
        ) : (
          <Words line={line} section={section} onSection={onSection} />
        )}
      </span>
      {(here === null || (shows && here === "own")) && <Buttons line={line} />}
    </div>
  );
}

// On a phone, the same as a strip across the screen, on the bottom bar
// (#1110): as part of the card it was a box set in from its edges over what
// was under it, which showed between it and the bar. Its foot is just under
// the bar's top edge, whose height follows the density. While the theme
// builder's own bar says a look isn't saved as a theme, there's no strip only
// to say the change is on its way (#1347): the two and the menu bar were 44%
// of the screen.
export function SaveStrip({ line, section, onSection }: { line: SaveLine; section: AccountSection; onSection: (id: AccountSection) => void }) {
  const strip = useRef<HTMLDivElement>(null);
  useClearOfFocus(strip, true, true);
  return (
    <div
      ref={strip}
      data-save-strip
      className={`${line.routine ? "[body:has(section:not([hidden])_[data-changed-bar])_&]:hidden " : ""}fixed inset-x-0 bottom-[calc(var(--spacing)*14+max(0.375rem,env(safe-area-inset-bottom)))] z-30 flex min-h-14 items-center justify-between gap-3 border-t border-fg/15 bg-[var(--background)] px-4 pt-2 pb-2.5 text-[0.8125rem] leading-snug md:hidden`}
    >
      <span data-save-words tabIndex={-1} className={`min-w-0 text-balance outline-none ${line.trouble ? "text-status-down" : "text-ink-60"}`}>
        <Words line={line} section={section} onSection={onSection} />
      </span>
      {!(line.routine && !line.save) && <Buttons line={line} />}
    </div>
  );
}

// The keyboard's place when what held it on the line goes: Save now once it's
// saved, Got it, or the strip itself, which left it at the top of the page.
// It goes to the line's words, where there still is one, else to `heading`,
// without the page moving. Returns what forgets it, for a press that says
// where it goes itself.
export function useLineFocus(heading: () => HTMLElement | undefined): () => void {
  const on = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const onFocus = (e: FocusEvent) => {
      const el = e.target;
      on.current = el instanceof HTMLElement && el.closest("[data-save-bar], [data-save-strip]") ? el : null;
    };
    document.addEventListener("focusin", onFocus);
    return () => document.removeEventListener("focusin", onFocus);
  }, []);
  // After each drawing: whatever took it away.
  useEffect(() => {
    const was = on.current;
    if (!was || was.isConnected) return;
    on.current = null;
    if (document.activeElement && document.activeElement !== document.body) return;
    // The one in sight takes it: the strip on a phone, the bar elsewhere.
    for (const el of [...document.querySelectorAll<HTMLElement>("[data-save-strip] [data-save-words], [data-save-bar] [data-save-words]"), heading()]) {
      el?.focus({ preventScroll: true });
      if (el && document.activeElement === el) return;
    }
  });
  return useCallback(() => {
    on.current = null;
  }, []);
}

// What a screen reader is told as it changes, once, whichever section is
// open: the bars come and go, and a line that arrives with its words in it
// isn't read out.
export function SaveWords({ line }: { line: SaveLine }) {
  return (
    <p role="status" className="sr-only">
      {line.shows ? line.words.map(textOf).join("") : ""}
    </p>
  );
}

// A cloud with an arrow up: a change still to reach the account (#1102). Its
// dot was the same as Sign-in's warning.
export function WaitingIcon() {
  return (
    <svg data-waiting width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="shrink-0 text-status-warning-text">
      <path d="M7 18.5a4 4 0 0 1-.6-7.95A6 6 0 0 1 18 11.6a3.5 3.5 0 0 1-.5 6.9" />
      <path d="M12 20.5v-7M9.3 16 12 13.3l2.7 2.7" />
    </svg>
  );
}
