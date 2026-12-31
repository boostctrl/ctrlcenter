"use client";

import { useEffect, useId, useRef, useState, type ChangeEvent, type RefObject } from "react";
import Link from "next/link";
import Icon from "@/components/Icon";
import { adminPage, integrationSettings } from "@/lib/admin-nav";
import { SERVICE_META } from "@/lib/services/ids";
import { namesVariable } from "@/lib/integration-open";
import { CHANNEL_LABELS } from "@/lib/alert-channels";
import type { CheckType } from "@/lib/status";
import type { AlertType } from "@/lib/schema/alerts";
import { BINARY_IMPORT, IMPORTED_ICON, IMPORT_UP_OK, MAX_IMPORT_BINARY_BYTES, MAX_IMPORT_FILES, TICK_TO_ADD, type ImportFile, type ImportPreview } from "@/lib/import/types";
import { MAX_INTEGRATIONS } from "@/lib/schema/integrations";
import { Button, Card, TextArea, subCardClasses } from "./ui";
import { CopyUrlField, useOrigin } from "./CopyUrlField";
import { useToast } from "./Toast";
import { intervalWords } from "@/lib/status";
import { checkHref } from "./checks/checksView";
import { apiErrorMessage } from "./apiError";
import { fetchWithReauth } from "./reauth";

// Bringing in another dashboard's setup (#544): its files chosen or pasted,
// read on the server and shown, and only what the admin keeps is added to
// what's here. Nothing is replaced.

type Kind = "apps" | "bookmarks" | "integrations" | "channels";
const KINDS: { kind: Kind; title: string }[] = [
  { kind: "apps", title: "Apps" },
  { kind: "bookmarks", title: "Bookmarks" },
  { kind: "integrations", title: "Integrations" },
  { kind: "channels", title: "Alert channels" },
];

const host = (url: string | undefined) => {
  try {
    return new URL(url ?? "").host;
  } catch {
    return url ?? "";
  }
};
// Where an item goes as it's saved, without its scheme (#934): the host
// alone hid a path such as /admin. A channel's address keeps to its host, as
// a webhook's path holds its token.
const place = (url: string) => {
  try {
    const u = new URL(url);
    return `${u.host}${u.pathname === "/" ? "" : u.pathname}${u.search}`;
  } catch {
    return url;
  }
};
// How a row names the check an app comes with, and a webhook's service.
const CHECK_WORDS: Record<CheckType, string> = {
  http: "HTTP check",
  keyword: "keyword check",
  json: "JSON query",
  tcp: "port checked",
  icmp: "ping",
  dns: "DNS check",
  push: "push check",
  tls: "certificate check",
};
// The checks whose answer has a status code to be up on.
const CODED = new Set<CheckType>(["http", "keyword", "json"]);
const FORMAT_WORDS: Record<AlertType, string> = { generic: "Webhook", discord: "Discord", slack: "Slack", ntfy: "ntfy" };

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// One line under an item's name: where it goes and what it brings.
function detail(kind: Kind, item: ImportPreview[Kind][number]): string {
  if (kind === "apps") {
    const a = item as ImportPreview["apps"][number];
    const c = a.check;
    // "No status check", not "not checked", beside a ticked box (#934).
    const check = !c.monitor
      ? "no status check"
      : c.checkType === "tcp" && c.port
        ? `port ${c.port} checked`
        : c.checkType === "dns" && c.dnsName
          ? `DNS check for ${c.dnsName}`
          : c.checkType === "json" && c.jsonQuery
            ? `JSON query ${c.jsonQuery}`
            : CHECK_WORDS[c.checkType];
    // What the check brings with it (#779): its codes, how often, how long
    // it waits, retries, and a certificate watch. Codes the source didn't
    // name are the ones it starts with, said too (#874).
    const settings = c.monitor
      ? [
          c.checkUrl && c.checkUrl !== a.url ? `at ${c.checkType === "icmp" ? c.checkUrl.replace(/^https?:\/\//, "") : c.checkUrl}` : "",
          c.expectStatus ? `up on ${c.expectStatus}` : CODED.has(c.checkType) ? `up on ${IMPORT_UP_OK}` : "",
          c.interval ? (c.checkType === "push" ? `expected every ${intervalWords(c.interval)}` : `every ${plural(c.interval, "min", "min")}`) : "",
          c.timeout ? `gives up after ${c.timeout} s` : "",
          c.retries ? plural(c.retries, "retry", "retries") : "",
          c.certWarnDays ? "certificate watched" : "",
        ]
      : [];
    // Its check alone goes on an app that's here, whose group and boards are
    // its own (#1396).
    if (a.onto) return [place(a.url), check, ...settings].filter(Boolean).join(" · ");
    return [place(a.url), a.group || "no group", check, ...settings, a.onBoards === false ? "not on boards" : ""].filter(Boolean).join(" · ");
  }
  if (kind === "bookmarks") {
    const b = item as ImportPreview["bookmarks"][number];
    return [place(b.url), b.group].join(" · ");
  }
  if (kind === "integrations") {
    const i = item as ImportPreview["integrations"][number];
    const signIn = i.apiKey || i.password ? "with its sign-in" : "";
    return [SERVICE_META[i.type].label, place(i.url), signIn].filter(Boolean).join(" · ");
  }
  const c = item as ImportPreview["channels"][number];
  const label = c.type === "webhook" && c.format && c.format !== "generic" ? FORMAT_WORDS[c.format] : CHANNEL_LABELS[c.type];
  return [label, (c.url ? host(c.url) : "") || c.smtp?.to || ""].filter(Boolean).join(" · ");
}

// An icon that came with the files (#756) shows from the preview's copy.
const iconOf = (kind: Kind, item: ImportPreview[Kind][number], icons: Record<string, string>): string => {
  if (kind === "integrations") return SERVICE_META[(item as ImportPreview["integrations"][number]).type].icon;
  const icon = (item as { icon?: string }).icon ?? "";
  return icon.startsWith(IMPORTED_ICON) ? (icons[icon.slice(IMPORTED_ICON.length)] ?? "") : icon;
};

// A file's bytes as base64, for a Flame database or a zip of its folder.
async function base64Of(f: File): Promise<string> {
  const bytes = new Uint8Array(await f.arrayBuffer());
  let out = "";
  for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(out);
}

// What starts picked, and what a kind's box takes: not what's here already,
// nor what won't work as it comes (#914), which are ticked on purpose.
// An app that's here and isn't checked takes the file's check; one checked
// another way keeps its own until it's ticked (#1396).
type Onto = ImportPreview["apps"][number]["onto"];
const takes = (item: { exists?: boolean; held?: boolean; onto?: Onto }) => !item.held && (item.onto ? !item.onto.instead : !item.exists);
// What's here already: not one that shares only its name with an app at
// another address (#1138), which left unpicked still isn't here.
const isHere = (item: { exists?: boolean; elsewhere?: boolean }) => !!item.exists && !item.elsewhere;
// Whether there's nothing of it to add: one here with a check to give the
// app isn't that (#1396).
const allThere = (item: { exists?: boolean; elsewhere?: boolean; onto?: Onto }) => isHere(item) && !item.onto;

// The picks a preview starts with: what isn't here already, the integrations
// no more than fit (#914): all of them were picked, past the room, and the
// admin unpicked the rest one by one.
function firstPicks(p: ImportPreview): Set<string> {
  return new Set(
    KINDS.flatMap(({ kind }) => {
      const fresh = p[kind].filter(takes);
      return (kind === "integrations" ? fresh.slice(0, p.integrationRoom) : fresh).map((i) => i.ref);
    })
  );
}

// The file's groups the layout offer leaves out, none of their apps picked,
// and why (#914).
function layoutLeftOut(p: ImportPreview, picked: Set<string>): string {
  const out = p.layoutGroups.filter((g) => !picked.has(g.trim().toLowerCase()));
  if (out.length === 0) return "";
  const named = out.length === 1 ? out[0] : out.length === 2 ? `${out[0]} and ${out[1]}` : `${out[0]}, ${out[1]} and ${out.length - 2} more`;
  const appsOf = (g: string) => p.apps.filter((a) => a.onBoards !== false && a.group.trim().toLowerCase() === g.trim().toLowerCase());
  const here = out.every((g) => appsOf(g).every(isHere));
  const one = out.length === 1;
  return `${named} ${one ? "isn't" : "aren't"} among them: ${here ? `${one ? "its" : "their"} apps are here already` : `none of ${one ? "its" : "their"} apps are picked`}.`;
}

// What was left behind, kept for the note after the reload (#914): the
// first of it, and how many more.
const LEFT_KEPT = 20;

// An admin page where what was left behind can be set up by hand (#914).
// From the preview it opens in a new tab: here, it would leave the files
// read and the picks behind without a word.
function PageLink({ page, newTab }: { page: NonNullable<ImportPreview["skipped"][number]["page"]>; newTab: boolean }) {
  const p = adminPage(page);
  const classes = "underline underline-offset-2 hover:text-ink-90";
  return newTab ? (
    <a href={p.href} target="_blank" rel="noopener noreferrer" className={classes}>
      Open {p.label} in a new tab
    </a>
  ) : (
    <Link href={p.href} className={classes}>
      Open {p.label}
    </Link>
  );
}

// A long list shows its first rows, and the rest when asked (#934): a large
// file's preview listed every row, a page some 185,000px tall with Add at
// its foot.
const FIRST_ROWS = 30;

// Shows the rest of a list, then puts the focus on the first row it shows,
// so the keyboard carries on from where it was.
function ShowRest({ left, firstId, onShow }: { left: number; firstId: string; onShow: () => void }) {
  return (
    <Button
      variant="ghost"
      size="sm"
      type="button"
      className="self-start"
      onClick={() => {
        onShow();
        requestAnimationFrame(() => document.getElementById(firstId)?.focus());
      }}
    >
      Show the other {left}
    </Button>
  );
}

// What wasn't brought in, and why: in the preview, and after the reload.
// `newTab`: its links open in a new tab, from a preview not yet added.
function Skipped({ title = "Not brought in", count, list, more = 0, open, newTab = false }: { title?: string; count?: number; list: ImportPreview["skipped"]; more?: number; open: boolean; newTab?: boolean }) {
  const id = useId();
  const [whole, setWhole] = useState(false);
  const shown = whole ? list : list.slice(0, FIRST_ROWS);
  return (
    <details className="text-sm" open={open}>
      <summary className="cursor-pointer text-ink-70">
        {title}: {count ?? list.length + more}
      </summary>
      <ul className="mt-2 flex flex-col gap-1">
        {shown.map((s, i) => (
          <li key={i} id={`${id}-${i}`} tabIndex={-1} className="text-ink-60 outline-none [overflow-wrap:anywhere]">
            <span className="font-medium text-ink-80">{s.what}</span>: {s.why}
            {s.page && (
              <>
                {" "}
                <PageLink page={s.page} newTab={newTab} />
              </>
            )}
          </li>
        ))}
        {more > 0 && <li className="text-ink-60">And {plural(more, "more thing")}.</li>}
      </ul>
      {shown.length < list.length && (
        <div className="mt-2">
          <ShowRest left={list.length - shown.length} firstId={`${id}-${shown.length}`} onShow={() => setWhole(true)} />
        </div>
      )}
    </details>
  );
}

const labelOf = (kind: Kind, item: ImportPreview[Kind][number]): string =>
  item.name || (kind === "integrations" ? SERVICE_META[(item as ImportPreview["integrations"][number]).type].label : "Unnamed");

// What was added, kept over the reload that follows it (#739): a toast
// went with the page. It stays in storage until the note has been on show a
// few seconds, so a second mount says it too: a large import's note was gone
// by the time its page came back (#934), read once by a mount that didn't
// last. Then it goes, as it does with the page, so a later visit to this page
// in the tab doesn't say it again. `at` tells one import's from the next.
const ADDED_KEY = "ctrlcenter:imported";
const ADDED_SHOWN_MS = 5000;
// How many push checks' addresses the note opens with; the rest are a press
// away.
const PUSHES_FIRST = 5;

// Forgets the note in storage, unless it's another import's by now. What's
// left to add stays, alone: the page is left for the first one's settings, and
// the rest went with it (#1419).
const forgetAdded = (raw: string | undefined) => {
  try {
    if (raw === undefined || sessionStorage.getItem(ADDED_KEY) !== raw) return;
    const { todo, kept, at } = JSON.parse(raw) as Partial<AddedCounts> & { at?: number };
    if (kept) return;
    if (todo?.length) sessionStorage.setItem(ADDED_KEY, JSON.stringify({ todo, kept: true, at }));
    else sessionStorage.removeItem(ADDED_KEY);
  } catch {
    // No storage: nothing kept.
  }
};
const forgetTodo = () => {
  try {
    sessionStorage.removeItem(ADDED_KEY);
  } catch {
    // As above.
  }
};
// `checks`: apps already here that took a check of the files' (#1396), and
// `unchecked`: the ones whose check was left behind, and whether they have
// another (#1474).
// `cards`: Applications cards put on the home board (#778).
// `layoutNote`: why the home page was left as it was, when asked (#778).
// `iconNote`: icons that came with the files and didn't fit (#756).
// `offHome`: the apps no card on the home page shows, and their groups
// (#1136).
// `pushes`: the push checks among them, whose jobs need their new addresses
// (#775).
// `left`, `leftMore`: what the files held that wasn't brought in (#914).
// `came`: what was said of the ones that were, and of how many.
// `todo`: the integrations among them that want something added yet, and what;
// `kept`: that's all that's left of the note, the rest having been said.
// `raw`: the note as stored, to forget it by.
type AddedCounts = Record<Kind, number> & {
  checks?: number;
  unchecked?: { name: string; checked: boolean }[];
  cards?: number;
  layoutNote?: string;
  iconNote?: string;
  offHome?: { apps: number; groups: string[] };
  pushes?: { id: string; name: string }[];
  left?: ImportPreview["skipped"];
  leftMore?: number;
  came?: { count: number; list: ImportPreview["skipped"] };
  todo?: Todo[];
  kept?: boolean;
  raw?: string;
};
// `had`: what its sign-in lacked, or had only by a variable's name, as it came:
// typed since, it has been added.
type Todo = { id?: string; name: string; what: string; had?: Partial<Record<Credential, string>> };
type Credential = "username" | "password" | "apiKey";
type SignIn = { id: string } & Record<Credential, string>;

// The parts of its sign-in still to add. Of a key's, a username only where the
// key has one of its own (Proxmox VE's token ID).
function lacking(i: ImportPreview["integrations"][number]): Todo["had"] {
  const parts: Credential[] = SERVICE_META[i.type].credentials === "apiKey" ? ["apiKey", ...(i.type === "proxmox" ? ["username" as const] : [])] : ["username", "password"];
  const had = parts.filter((p) => i[p] === "" || namesVariable(i[p])).map((p) => [p, i[p]]);
  return had.length > 0 ? Object.fromEntries(had) : undefined;
}

// The list less what's been added since, and what's gone (#1419: Music was on
// it with its password in and its card working).
const stillToAdd = (todo: Todo[] = [], now?: readonly SignIn[]): Todo[] =>
  todo.filter(({ id, had }) => {
    if (!now || !id) return true;
    const it = now.find((i) => i.id === id);
    return it !== undefined && (!had || (Object.entries(had) as [Credential, string][]).some(([part, was]) => it[part] === was));
  });

function readAdded(): AddedCounts | null {
  try {
    const raw = sessionStorage.getItem(ADDED_KEY);
    if (!raw) return null;
    // Not the next import's, written as this page goes.
    window.addEventListener("pagehide", () => forgetAdded(raw), { once: true });
    const v = JSON.parse(raw) as Partial<AddedCounts> | null;
    if (!v) return null;
    return {
      apps: v.apps ?? 0,
      bookmarks: v.bookmarks ?? 0,
      integrations: v.integrations ?? 0,
      channels: v.channels ?? 0,
      checks: v.checks ?? 0,
      unchecked: Array.isArray(v.unchecked) ? v.unchecked.filter((u) => typeof u?.name === "string") : [],
      cards: v.cards ?? 0,
      layoutNote: v.layoutNote,
      iconNote: v.iconNote,
      offHome: v.offHome,
      pushes: Array.isArray(v.pushes) ? v.pushes : [],
      left: Array.isArray(v.left) ? v.left : [],
      leftMore: v.leftMore ?? 0,
      came: Array.isArray(v.came?.list) ? v.came : undefined,
      todo: Array.isArray(v.todo) ? v.todo.filter((t) => typeof t?.name === "string" && typeof t.what === "string") : [],
      kept: v.kept === true,
      raw,
    };
  } catch {
    return null;
  }
}

const addedLine = (c: AddedCounts): string => {
  const said = [
    c.apps && plural(c.apps, "app"),
    c.bookmarks && plural(c.bookmarks, "bookmark"),
    c.integrations && plural(c.integrations, "integration"),
    c.channels && plural(c.channels, "alert channel"),
    c.cards && `${plural(c.cards, "Applications card")} on the home page`,
    c.checks && `checks for ${plural(c.checks, "app")} you had`,
  ].filter(Boolean) as string[];
  return said.length < 2 ? said.join("") : `${said.slice(0, -1).join(", ")} and ${said.at(-1)}`;
};

// Names in a sentence, the first three and how many more.
function named(names: string[]): string {
  const listed = [...names.slice(0, 3), ...(names.length > 3 ? [`${names.length - 3} more`] : [])];
  return listed.length < 2 ? listed.join("") : `${listed.slice(0, -1).join(", ")} and ${listed.at(-1)}`;
}

// What the preview said of the items picked, a line for each thing said: it
// went with the preview, what's to be done by hand among it. What an
// integration still wants has a list of its own.
function cameWith(chosen: Record<Kind, ImportPreview[Kind][number][]>): { count: number; list: ImportPreview["skipped"] } {
  const by = new Map<string, string[]>();
  let count = 0;
  for (const { kind } of KINDS)
    for (const item of chosen[kind]) {
      // It was ticked, so only what's said after that still counts.
      const note = item.note?.split(TICK_TO_ADD).at(-1)?.trim();
      if (!note || ("todo" in item && item.todo === note)) continue;
      by.set(note, [...(by.get(note) ?? []), labelOf(kind, item)]);
      count++;
    }
  return { count, list: [...by].map(([why, names]) => ({ what: named(names), why })) };
}

// The checks left in the files (#1396): a tick not taken goes with the
// preview, and whoever moves off Uptime Kuma next has to know which apps have
// another check and which have none.
function uncheckedLine(left: { name: string; checked: boolean }[]): string {
  const one = left.length === 1;
  const say = (checked: boolean, what: string) => {
    const names = left.filter((l) => l.checked === checked).map((l) => l.name);
    return names.length > 0 ? [`${named(names)} ${names.length === 1 ? "has" : "have"} ${what}`] : [];
  };
  return `${one ? "One check wasn't" : `${left.length} checks weren't`} brought in: ${[...say(true, "another check"), ...say(false, "none")].join(", and ")}. Read the files again to bring ${one ? "it" : "them"} in.`;
}

// The apps the home page doesn't show yet, and why: "7 of the apps aren't on
// the home page: no card there shows their groups, Media and Network."
function offHomeLine({ apps, groups }: { apps: number; groups: string[] }, added: number): string {
  const one = apps === 1;
  const who = added === apps ? (one ? "The app isn't" : "The apps aren't") : one ? "One of the apps isn't" : `${apps} of the apps aren't`;
  const known = groups.filter(Boolean);
  const list = named(known);
  const loose = known.length < groups.length ? "apps in no group" : "";
  const what = known.length === 0 ? "" : known.length === 1 ? `the group ${list}` : `their groups, ${list}`;
  return `${who} on the home page: no card there shows ${[what, loose].filter(Boolean).join(", or ")}.`;
}

// A push check hears nothing until its job calls it (#775): each one's new
// address, to copy from here. One at a time from each app's own page, the
// note was gone after the first (its try-out). They're asked for as it shows,
// never kept with it: they're as good as keys.
function PushAddresses({ pushes }: { pushes: { id: string; name: string }[] }) {
  const id = useId();
  const origin = useOrigin();
  const [all, setAll] = useState(false);
  const [tokens, setTokens] = useState<Map<string, string>>(new Map());
  useEffect(() => {
    const gone = new AbortController();
    void (async () => {
      try {
        const res = await fetch("/api/apps", { cache: "no-store", signal: gone.signal });
        const apps = res.ok ? ((await res.json()) as { id: string; pushToken?: string }[]) : [];
        if (!gone.signal.aborted) setTokens(new Map(apps.flatMap((a) => (a.pushToken ? [[a.id, a.pushToken] as const] : []))));
      } catch {
        // Each one's own page still has it.
      }
    })();
    return () => gone.abort();
  }, []);
  const shown = all ? pushes : pushes.slice(0, PUSHES_FIRST);
  return (
    <section aria-labelledby={`${id}-title`} className="flex flex-col gap-3 border-t border-fg/10 pt-3">
      <p id={`${id}-title`} className="text-ink-60">
        {pushes.length === 1 ? "A push check waits for its job to call its new address:" : `${pushes.length} push checks wait for their jobs to call their new addresses:`}
      </p>
      <ul className="flex flex-col gap-3">
        {shown.map((p, i) => (
          <li key={p.id} id={`${id}-${i}`} tabIndex={-1} className="flex flex-col gap-1 outline-none">
            {origin && tokens.has(p.id) ? (
              <CopyUrlField label={p.name} ariaLabel={`Push URL for ${p.name}`} url={`${origin}/api/push/${tokens.get(p.id)}`} />
            ) : (
              <Link href={checkHref(p.id)} className="self-start underline underline-offset-2 hover:text-ink-90">
                {p.name}
              </Link>
            )}
          </li>
        ))}
      </ul>
      {shown.length < pushes.length && <ShowRest left={pushes.length - shown.length} firstId={`${id}-${shown.length}`} onShow={() => setAll(true)} />}
    </section>
  );
}

// What the integrations brought in still want (#1419): a password Homepage
// had only a token of, a key it did without. Each leads to its own settings,
// and the list is here to come back to until it's done with.
function StillToAdd({ todo, onDone }: { todo: Todo[]; onDone: () => void }) {
  const id = useId();
  return (
    <section aria-labelledby={`${id}-title`} className="flex flex-col gap-2 text-ink-70">
      <p id={`${id}-title`} className="font-medium text-ink-90">
        Still to add to {plural(todo.length, "integration")}
      </p>
      <ul className="flex flex-col gap-1.5">
        {todo.map((t, i) => (
          <li key={i} className="[overflow-wrap:anywhere]">
            <Link href={t.id ? integrationSettings(t.id) : adminPage("integrations").href} className="font-medium text-ink-80 underline underline-offset-2 hover:text-ink-90">
              {t.name}
            </Link>
            <span>: {t.what}</span>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Button variant="ghost" size="sm" type="button" onClick={onDone}>
          Done with these
        </Button>
        <span className="text-xs text-ink-55">Each goes once it&apos;s added; the rest stay here while this tab is open.</span>
      </div>
    </section>
  );
}

// Brought into sight, and kept there while what's above it on the page is still
// being read: Earlier versions' list came in over the note and pushed it off
// the screen, and it looked as if nothing had been added. Until they scroll or
// press something, or it's had its time.
const SETTLING_MS = 4_000;
const THEIRS = ["wheel", "touchstart", "pointerdown", "keydown"] as const;
function useKeptInView(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const show = () => ref.current?.scrollIntoView?.({ block: "start" });
    show();
    if (typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(show);
    // What it's in, not the body, which is as tall as the window whatever is on
    // the page.
    for (let box = ref.current?.parentElement; box; box = box.parentElement) watch.observe(box);
    const stop = () => {
      watch.disconnect();
      clearTimeout(timer);
      for (const e of THEIRS) window.removeEventListener(e, stop, true);
    };
    const timer = setTimeout(stop, SETTLING_MS);
    for (const e of THEIRS) window.addEventListener(e, stop, { capture: true, passive: true });
    return stop;
  }, [ref]);
}

// After the reload: what came in, where it is, and what still keeps it
// from doing anything (#739): checks and alerts are off on a new install.
function AddedNote({ counts, checksOn, alertsOn, onDone }: { counts: AddedCounts; checksOn: boolean; alertsOn: boolean; onDone: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => ref.current?.focus({ preventScroll: true }), []);
  useKeptInView(ref);
  // Seen a few seconds, it's said (#934): admin pages change without a
  // reload, and it came back on each visit to this one.
  useEffect(() => {
    const t = setTimeout(() => forgetAdded(counts.raw), ADDED_SHOWN_MS);
    return () => clearTimeout(t);
  }, [counts.raw]);
  const places = [
    counts.apps > 0 && adminPage("apps"),
    !!counts.checks && adminPage("checks"),
    counts.bookmarks > 0 && adminPage("bookmarks"),
    counts.integrations > 0 && adminPage("integrations"),
    counts.channels > 0 && adminPage("alerts"),
  ].filter((p): p is ReturnType<typeof adminPage> => !!p);
  return (
    // What was left behind sits in the box, outside the status: showing
    // more of it would have a screen reader read the whole note again.
    <div className={`${subCardClasses} flex flex-col gap-2 p-4 text-sm`}>
      <div ref={ref} tabIndex={-1} role="status" className="flex scroll-mt-24 flex-col gap-2 outline-none">
        <p className="font-medium text-ink-90">Added {addedLine(counts)}.</p>
        {!!counts.unchecked?.length && <p className="text-ink-70">{uncheckedLine(counts.unchecked)}</p>}
        {counts.layoutNote && <p className="text-ink-70">{counts.layoutNote}</p>}
        {counts.iconNote && <p className="text-ink-70">{counts.iconNote}</p>}
        {(places.length > 0 || !!counts.cards) && (
          <p className="flex flex-wrap gap-x-4 gap-y-1">
            {!!counts.cards && (
              <Link href="/" className="underline underline-offset-2 hover:text-ink-90">
                Open the home page
              </Link>
            )}
            {places.map((p) => (
              <Link key={p.id} href={p.href} className="underline underline-offset-2 hover:text-ink-90">
                Open {p.label}
              </Link>
            ))}
          </p>
        )}
        {/* What came in and can't be seen there (#1136): Homepage's groups
            had no card, and only the integrations were spoken of. */}
        {!!counts.offHome?.apps && (
          <p className="text-ink-60">
            {offHomeLine(counts.offHome, counts.apps)} Add an Applications card for {counts.offHome.apps === 1 ? "it" : "them"} under{" "}
            <Link href={adminPage("boards").href} className="underline underline-offset-2 hover:text-ink-90">
              {adminPage("boards").label}
            </Link>
            .
          </p>
        )}
        {/* Where an integration's numbers go on a board (#934): Homepage
            showed them on each service's card, and nothing said how to get
            them back. */}
        {counts.integrations > 0 && (
          <p className="text-ink-60">
            To show an integration&apos;s numbers on the home page, add an Integration card for it to a board under{" "}
            <Link href={adminPage("boards").href} className="underline underline-offset-2 hover:text-ink-90">
              {adminPage("boards").label}
            </Link>
            .
          </p>
        )}
        {(counts.apps > 0 || !!counts.checks) && !checksOn && (
          <p className="text-ink-60">
            Status checks are off, so the apps aren&apos;t checked yet. Turn them on under{" "}
            <Link href={adminPage("checks").href} className="underline underline-offset-2 hover:text-ink-90">
              {adminPage("checks").label}
            </Link>
            .
          </p>
        )}
        {counts.channels > 0 && !alertsOn && (
          <p className="text-ink-60">
            Alerts are off, so the channels don&apos;t send anything yet. Turn them on under{" "}
            <Link href={adminPage("alerts").href} className="underline underline-offset-2 hover:text-ink-90">
              {adminPage("alerts").label}
            </Link>
            .
          </p>
        )}
      </div>
      {!!counts.todo?.length && (
        <div className="border-t border-fg/10 pt-3">
          <StillToAdd todo={counts.todo} onDone={onDone} />
        </div>
      )}
      {!!counts.pushes?.length && <PushAddresses pushes={counts.pushes} />}
      {!!counts.came?.list.length && <Skipped title="Came in with a note" count={counts.came.count} list={counts.came.list} open={counts.came.list.length <= 5} />}
      {/* What was left behind, such as a Docker socket, said again: the
          reload took the preview's list with it (#914). */}
      {!!counts.left?.length && <Skipped list={counts.left} more={counts.leftMore} open={counts.left.length <= 5} />}
    </div>
  );
}

export default function ImportFrom({ checksOn = true, alertsOn = true, integrations }: { checksOn?: boolean; alertsOn?: boolean; integrations?: readonly SignIn[] }) {
  const toast = useToast();
  const [done, setDone] = useState<AddedCounts | null>(null);
  const todo = stillToAdd(done?.todo, integrations);
  useEffect(() => {
    // Read once, after hydration: sessionStorage isn't there on the server.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setDone(readAdded());
  }, []);
  const fileRef = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<ImportFile[]>([]);
  const [pasted, setPasted] = useState("");
  const [reading, setReading] = useState(false);
  const [adding, setAdding] = useState(false);
  // Added, the page about to reload: Add stays off, so a second press in
  // the meantime can't bring everything in twice (#657).
  const [added, setAdded] = useState(false);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  // The refs of the items to add.
  const [picked, setPicked] = useState<Set<string>>(new Set());
  // Homepage's layout on the home board, a card per group (#778).
  const [layout, setLayout] = useState(false);
  // A card on the home page for Flame's apps (#756), and keeping what Flame
  // showed to everyone so.
  const [card, setCard] = useState(true);
  const [everyone, setEveryone] = useState(false);
  // The kinds whose every row shows, past the first (#934).
  const [whole, setWhole] = useState<Set<Kind>>(new Set());
  const rowId = useId();
  // Where the focus goes once the page has changed under it (#934, #874):
  // after Read, removing a file and Start over it fell to the page, and a
  // keyboard or screen-reader user lost their place.
  const chooseRef = useRef<HTMLButtonElement>(null);
  const readRef = useRef<HTMLButtonElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const filesRead = useRef<HTMLUListElement>(null);
  const focusNext = useRef<(() => HTMLElement | null) | null>(null);
  useEffect(() => {
    const el = focusNext.current?.();
    // A button still held (Reading…, Adding…) takes it once it's free.
    if (el && (el as HTMLButtonElement).disabled) return;
    focusNext.current = null;
    el?.focus();
  });
  // The list of what's left to add is done with, and its button gone.
  function todoDone() {
    focusNext.current = () => chooseRef.current;
    forgetTodo();
    setDone((d) => d && { ...d, todo: [] });
  }
  const fileId = (i: number) => `${rowId}-file-${i}`;
  function removeFile(i: number) {
    // The next file's ×, else the one before, else Choose files.
    focusNext.current = () => document.getElementById(fileId(i < files.length - 1 ? i : i - 1)) ?? chooseRef.current;
    setFiles((now) => now.filter((_, j) => j !== i));
  }

  async function choose(e: ChangeEvent<HTMLInputElement>) {
    const chosen = [...(e.target.files ?? [])];
    e.target.value = "";
    // A database or a zip goes as its bytes (#756), one at a time.
    const binary = chosen.filter((f) => BINARY_IMPORT.test(f.name));
    const big = binary.filter((f) => f.size > MAX_IMPORT_BINARY_BYTES);
    if (big.length > 0) toast(`${big[0].name} is too big to import: ${MAX_IMPORT_BINARY_BYTES / 1024 / 1024} MB at most.`, "error");
    const keep = binary.filter((f) => !big.includes(f)).at(-1);
    if (binary.length - big.length > 1 || (keep && files.some((f) => f.data !== undefined && f.name !== keep.name))) {
      toast(`One database or zip at a time: reading ${keep?.name} in its place.`, "error");
    }
    const read: ImportFile[] = await Promise.all(
      chosen
        .filter((f) => !BINARY_IMPORT.test(f.name) || f === keep)
        .map(async (f) => (f === keep ? { name: f.name, text: "", data: await base64Of(f) } : { name: f.name, text: await f.text() }))
    );
    setFiles((now) =>
      [...now.filter((f) => !read.some((r) => r.name === f.name) && !(keep && f.data !== undefined)), ...read].slice(0, MAX_IMPORT_FILES)
    );
  }

  async function read() {
    const all = [...files, ...(pasted.trim() ? [{ name: "Pasted text", text: pasted }] : [])];
    if (all.length === 0) return;
    // The pasted text counts as a file (#657).
    if (all.length > MAX_IMPORT_FILES) {
      toast(`${MAX_IMPORT_FILES} files at most, pasted text counting as one: remove a file first.`, "error");
      return;
    }
    setReading(true);
    try {
      const res = await fetch("/api/config/import/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ files: all }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        toast(apiErrorMessage(body, "Couldn't read those files"), "error");
        focusNext.current = () => readRef.current;
        return;
      }
      const p = body as ImportPreview;
      focusNext.current = () => filesRead.current;
      setPreview(p);
      // What isn't here yet starts picked.
      setLayout(false);
      setCard(true);
      setEveryone(false);
      setWhole(new Set());
      setPicked(firstPicks(p));
    } catch {
      toast("Couldn't read those files", "error");
      focusNext.current = () => readRef.current;
    } finally {
      setReading(false);
    }
  }

  function startOver() {
    focusNext.current = () => chooseRef.current;
    setPreview(null);
    setPicked(new Set());
    setFiles([]);
    setPasted("");
  }

  async function add() {
    if (!preview) return;
    const chosen = Object.fromEntries(KINDS.map(({ kind }) => [kind, preview[kind].filter((i) => picked.has(i.ref))])) as Record<Kind, ImportPreview[Kind][number][]>;
    // The icons that came with the files, for the picked items using them.
    const used = new Set(
      [...chosen.apps, ...chosen.bookmarks]
        .map((i) => (i as { icon: string }).icon)
        .filter((icon) => icon.startsWith(IMPORTED_ICON))
        .map((icon) => icon.slice(IMPORTED_ICON.length))
    );
    const body = {
      ...chosen,
      layout: layout && layoutGroups.length > 1,
      ...(card && cardOffered ? { card: preview.cardFor } : {}),
      everyone: everyone && shownToAll > 0,
      icons: Object.fromEntries(Object.entries(preview.icons ?? {}).filter(([k]) => used.has(k))),
    };
    setAdding(true);
    try {
      const res = await fetchWithReauth("/api/config/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        toast(apiErrorMessage(data, "Couldn't add them"), "error");
        focusNext.current = () => addRef.current;
        return;
      }
      const { integrationIds, ...c } = data as AddedCounts & { integrationIds?: string[] };
      setAdded(true);
      try {
        const unchecked = preview.apps.flatMap((a) => (a.onto && !picked.has(a.ref) ? [{ name: a.onto.name, checked: Boolean(a.onto.instead) }] : []));
        // And what an import before this one left to add.
        const all = [
          ...todo,
          ...(chosen.integrations as ImportPreview["integrations"]).flatMap((i, at) => (i.todo ? [{ id: integrationIds?.[at], name: labelOf("integrations", i), what: i.todo, had: lacking(i) }] : [])),
        ];
        const came = cameWith(chosen);
        const left = {
          left: preview.skipped.slice(0, LEFT_KEPT),
          leftMore: Math.max(0, preview.skipped.length - LEFT_KEPT),
          ...(came.count > 0 ? { came: { ...came, list: came.list.slice(0, FIRST_ROWS) } } : {}),
          ...(unchecked.length > 0 ? { unchecked } : {}),
          ...(all.length > 0 ? { todo: all } : {}),
        };
        sessionStorage.setItem(ADDED_KEY, JSON.stringify({ ...c, ...left, at: Date.now() }));
      } catch {
        // No storage: the toast is all there is.
      }
      toast(`Added ${addedLine(c)}. Reloading…`);
      // The admin's pages hold the lists they loaded with.
      setTimeout(() => window.location.reload(), 900);
    } catch {
      toast("Couldn't add them", "error");
      focusNext.current = () => addRef.current;
    } finally {
      setAdding(false);
    }
  }

  const toggle = (refs: string[], on: boolean) =>
    setPicked((now) => {
      const next = new Set(now);
      for (const r of refs) {
        if (on) next.add(r);
        else next.delete(r);
      }
      return next;
    });
  const count = picked.size;
  // What the file holds, and how much of it isn't here already: the button
  // says which of them left nothing to add (#934).
  const inFile = preview ? KINDS.reduce((n, { kind }) => n + preview[kind].length, 0) : 0;
  const fresh = preview ? KINDS.reduce((n, { kind }) => n + preview[kind].filter((i) => !allThere(i)).length, 0) : 0;
  // Read, and every item in it here already (#934).
  const allHere = inFile > 0 && fresh === 0;
  // More integrations picked than the config has room for (#657).
  const integrationsPicked = preview ? preview.integrations.filter((i) => picked.has(i.ref)).length : 0;
  const integrationsOver = preview ? integrationsPicked - preview.integrationRoom : 0;
  // More in the file than fit: no more than fit start picked (#914).
  const integrationsBeyond = preview ? preview.integrations.filter(takes).length - preview.integrationRoom : 0;
  // The groups a card each would be for: those of the picked apps, in the
  // file's order (#778).
  const pickedOnBoards = preview ? preview.apps.filter((a) => picked.has(a.ref) && a.onBoards !== false && !a.onto) : [];
  const pickedGroups = new Set(pickedOnBoards.map((a) => a.group.trim().toLowerCase()));
  // An app picked in no group would have no card: no offer then.
  // Flame's apps' group, when picked apps are in it and the home page
  // doesn't show it (#756).
  const cardOffered = !!preview?.cardFor && pickedGroups.has(preview.cardFor.trim().toLowerCase());
  // Picked items the source showed to everyone (#756).
  const shownToAll = preview
    ? [...preview.apps, ...preview.bookmarks].filter((i) => picked.has(i.ref) && (i as { everyone?: boolean }).everyone && !(i as { onto?: Onto }).onto).length
    : 0;
  const layoutGroups = pickedGroups.has("")
    ? []
    : (preview?.layoutGroups ?? []).filter((g) => pickedGroups.has(g.trim().toLowerCase()));
  // The file's groups the offer leaves out, and why (#914): it dropped one
  // without a word when its apps were all here already.
  const layoutLeft = layoutGroups.length > 1 ? layoutLeftOut(preview!, pickedGroups) : "";

  return (
    <Card
      title="Bring in from another dashboard"
      intro="Homepage, Dashy, Homer, Heimdall or Flame, a browser's exported bookmarks, or an Uptime Kuma backup: their apps, bookmarks, integrations, checks and alert channels. You choose what to add before anything is saved, and nothing here is replaced."
    >
      {done && !preview && !done.kept && <AddedNote counts={{ ...done, todo }} checksOn={checksOn} alertsOn={alertsOn} onDone={todoDone} />}
      {done?.kept && !preview && todo.length > 0 && (
        <div className={`${subCardClasses} p-4 text-sm`}>
          <StillToAdd todo={todo} onDone={todoDone} />
        </div>
      )}
      {!preview ? (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-2">
            <Button ref={chooseRef} variant="ghost" type="button" onClick={() => fileRef.current?.click()}>
              Choose files
            </Button>
            <input
              ref={fileRef}
              type="file"
              multiple
              accept=".yaml,.yml,.json,.html,.htm,.txt,.sqlite,.sqlite3,.db,.zip"
              onChange={choose}
              aria-label="Files to bring in"
              className="hidden"
            />
            {files.map((f, i) => (
              <span key={f.name} className="inline-flex items-center gap-1 rounded-full border border-fg/15 py-0.5 pr-1 pl-2.5 text-xs">
                {f.name}
                <button
                  id={fileId(i)}
                  type="button"
                  aria-label={`Remove ${f.name}`}
                  onClick={() => removeFile(i)}
                  className="grid h-5 w-5 place-items-center rounded-full text-ink-60 hover:bg-fg/10 hover:text-fg"
                >
                  ×
                </button>
              </span>
            ))}
          </div>
          <p className="-mt-2 text-xs text-ink-55">
            From Flame, choose its <code>db.sqlite</code>, or a zip of its whole <code>data</code> folder to bring its uploaded icons too.
          </p>
          <TextArea
            label="Or paste a file"
            mono
            rows={5}
            value={pasted}
            onChange={(e) => setPasted(e.target.value)}
            placeholder={"- Media:\n    - Plex:\n        href: http://plex.lan:32400\n        icon: plex.png"}
          />
          <div>
            <Button ref={readRef} type="button" onClick={() => void read()} disabled={reading || (files.length === 0 && !pasted.trim())}>
              {reading ? "Reading…" : "Read"}
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-5">
          <ul ref={filesRead} tabIndex={-1} aria-label="Files read" className="flex flex-col gap-1 text-sm outline-none">
            {preview.files.map((f) => (
              <li key={f.name} className={f.as ? "text-ink-70" : "text-status-down"}>
                <span className="font-medium">{f.name}</span>: {f.as ?? f.error}
                {/* Its notes are of how things come in: none will (#934). */}
                {!allHere && f.notes && f.notes.length > 0 && (
                  <ul className="mt-1 flex list-disc flex-col gap-1 pl-5 text-xs text-ink-70">
                    {f.notes.map((n) => (
                      <li key={n}>{n}</li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
          {allHere && (
            <p className="-mt-3 text-sm text-ink-70">
              Everything in {preview.files.filter((f) => f.as).length === 1 ? "it" : "them"} is here already.
            </p>
          )}
          {KINDS.map(({ kind, title }) => {
            const items = preview[kind];
            if (items.length === 0) return null;
            const on = items.filter((i) => picked.has(i.ref)).length;
            // The kind's box takes what isn't here already, and leaves the
            // rest to be ticked on purpose: it took those too, without a
            // word, and adding made second copies (#934). Unticked, it
            // clears them all.
            const fresh = items.filter(takes);
            const all = fresh.length > 0 ? fresh.every((i) => picked.has(i.ref)) : on === items.length;
            // Monitors come in as checks alone (#662): those that would come
            // in, not the ones here already in a file read again (#1474), nor
            // a paused one, which isn't checked and says so itself.
            const asChecks = kind === "apps" ? (items as ImportPreview["apps"]).filter((a) => a.onBoards === false && a.check.monitor && !a.onto && (!isHere(a) || picked.has(a.ref))) : [];
            const offBoards = asChecks.length;
            return (
              // min-w-0: a fieldset otherwise won't shrink below its widest
              // line, and a long name runs out of the card.
              <fieldset key={kind} className="flex min-w-0 flex-col gap-1">
                <legend className="mb-1 flex w-full items-center gap-3">
                  <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold">
                    <input
                      type="checkbox"
                      className="accent-focus h-4 w-4"
                      checked={all}
                      ref={(el) => {
                        if (el) el.indeterminate = on > 0 && !all;
                      }}
                      onChange={(e) =>
                        toggle((e.target.checked && fresh.length > 0 ? fresh : items).map((i) => i.ref), e.target.checked)
                      }
                    />
                    {title}
                  </label>
                  <span className="text-xs text-ink-55">
                    {on} of {items.length}
                  </span>
                </legend>
                {offBoards > 0 && (
                  <p className="mb-1 text-xs text-ink-55">
                    {offBoards === items.length
                      ? "These come in as checks"
                      : offBoards === 1
                        ? "One of these comes in as a check"
                        : `${offBoards} of these come in as checks`}
                    , on no board: checked, alerted on and listed on the status page. An app&apos;s{" "}
                    <strong>On boards</strong> switch, under Visibility, puts it on the boards
                    {asChecks.some((a) => a.url === "") ? "; a push check needs a URL as well, to open." : "."}
                  </p>
                )}
                <ul className={`${subCardClasses} flex flex-col p-1`}>
                  {(whole.has(kind) ? items : items.slice(0, FIRST_ROWS)).map((item) => (
                    <li key={item.ref}>
                      <label className="flex cursor-pointer items-start gap-3 rounded-lg px-2 py-1.5 hover:bg-fg/[0.04]">
                        <input
                          id={`${rowId}-${item.ref}`}
                          type="checkbox"
                          className="accent-focus mt-1 h-4 w-4 shrink-0"
                          checked={picked.has(item.ref)}
                          onChange={(e) => toggle([item.ref], e.target.checked)}
                        />
                        {kind !== "channels" && <Icon icon={iconOf(kind, item, preview.icons ?? {})} name={labelOf(kind, item)} size={20} />}
                        <span className="min-w-0 flex-1">
                          <span className="flex flex-wrap items-center gap-x-2 text-sm font-medium">
                            {labelOf(kind, item)}{" "}
                            {item.exists && (
                              <span className={`text-xs font-normal ${allThere(item) || !isHere(item) ? "text-status-warning" : "text-ink-60"}`}>
                                {allThere(item) ? "already here" : isHere(item) ? "its check only" : "same name here"}
                              </span>
                            )}
                          </span>
                          <span className="block text-xs text-ink-55 [overflow-wrap:anywhere]">{detail(kind, item)}</span>
                          {item.note && <span className="block text-xs text-ink-70 [overflow-wrap:anywhere]">{item.note}</span>}
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
                {!whole.has(kind) && items.length > FIRST_ROWS && (
                  <ShowRest
                    left={items.length - FIRST_ROWS}
                    firstId={`${rowId}-${items[FIRST_ROWS].ref}`}
                    onShow={() => setWhole((now) => new Set(now).add(kind))}
                  />
                )}
              </fieldset>
            );
          })}
          {layoutGroups.length > 1 && (
            <label className="flex cursor-pointer items-start gap-3 text-sm">
              <input
                type="checkbox"
                className="accent-focus mt-1 h-4 w-4 shrink-0"
                checked={layout}
                onChange={(e) => setLayout(e.target.checked)}
              />
              <span className="min-w-0 flex-1">
                <span className="block font-medium">Lay out the home page as Homepage had it</span>
                <span className="block text-xs text-ink-55 [overflow-wrap:anywhere]">
                  An Applications card for each group ({layoutGroups.slice(0, 5).join(", ")}
                  {layoutGroups.length > 5 ? ` and ${layoutGroups.length - 5} more` : ""}), where the card showing every group is, or at the
                  end. Your other groups get a card too. The rest of the page stays as it is.
                  {layoutLeft && ` ${layoutLeft}`}
                </span>
              </span>
            </label>
          )}
          {cardOffered && (
            <label className="flex cursor-pointer items-start gap-3 text-sm">
              <input type="checkbox" className="accent-focus mt-1 h-4 w-4 shrink-0" checked={card} onChange={(e) => setCard(e.target.checked)} />
              <span className="min-w-0 flex-1">
                <span className="block font-medium">Put a card for the apps on the home page</span>
                <span className="block text-xs text-ink-55 [overflow-wrap:anywhere]">
                  An Applications card for {preview.cardFor}, at the end of the home page. The home page doesn&apos;t show that group yet, so
                  without it the apps are on no board.
                </span>
              </span>
            </label>
          )}
          {shownToAll > 0 && (
            <label className="flex cursor-pointer items-start gap-3 text-sm">
              <input type="checkbox" className="accent-focus mt-1 h-4 w-4 shrink-0" checked={everyone} onChange={(e) => setEveryone(e.target.checked)} />
              <span className="min-w-0 flex-1">
                <span className="block font-medium">Show them to everyone</span>
                <span className="block text-xs text-ink-55 [overflow-wrap:anywhere]">
                  The {plural(shownToAll, "item")} picked that Flame showed to everyone come in for everyone, signed-out visitors too, as in
                  Flame. Otherwise everything comes in for members.
                </span>
              </span>
            </label>
          )}
          {/* Open, so what's left out isn't missed above Add (#779). */}
          {preview.skipped.length > 0 && <Skipped list={preview.skipped} open newTab />}
          {integrationsOver > 0 ? (
            <p role="status" className="text-sm text-status-warning">
              {preview.integrationRoom > 0
                ? `Only ${plural(preview.integrationRoom, "more integration")} ${preview.integrationRoom === 1 ? "fits" : "fit"}: CtrlCenter keeps ${MAX_INTEGRATIONS}. Unpick ${integrationsOver}.`
                : `CtrlCenter keeps ${MAX_INTEGRATIONS} integrations, and has them: unpick the integrations to add the rest.`}
            </p>
          ) : (
            integrationsBeyond > 0 && (
              <p className="text-sm text-ink-70">
                {preview.integrationRoom > 0
                  ? `Only ${plural(preview.integrationRoom, "more integration")} ${preview.integrationRoom === 1 ? "fits" : "fit"}, as CtrlCenter keeps ${MAX_INTEGRATIONS}: ${preview.integrationRoom === 1 ? "the first starts" : `the first ${preview.integrationRoom} start`} picked.`
                  : `CtrlCenter keeps ${MAX_INTEGRATIONS} integrations, and has them, so none start picked.`}
              </p>
            )
          )}
          <div className="flex flex-wrap items-center gap-2">
            <Button ref={addRef} type="button" onClick={() => void add()} disabled={adding || added || count === 0 || integrationsOver > 0}>
              {/* Held, it says why rather than offering what it won't do
                  (#914, #934). */}
              {adding
                ? "Adding…"
                : added
                  ? "Added"
                  : count === 0
                    ? inFile === 0
                      ? "Nothing to add"
                      : fresh === 0
                        ? "All of it is here already"
                        : "Nothing picked"
                    : integrationsOver > 0
                      ? `Unpick ${plural(integrationsOver, "integration")}`
                      : `Add ${plural(count, "item")}`}
            </Button>
            <Button variant="ghost" type="button" onClick={startOver} disabled={adding || added}>
              Start over
            </Button>
          </div>
        </div>
      )}
    </Card>
  );
}
