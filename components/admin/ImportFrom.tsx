"use client";

import { useEffect, useRef, useState, type ChangeEvent } from "react";
import Link from "next/link";
import Icon from "@/components/Icon";
import { adminPage } from "@/lib/admin-nav";
import { SERVICE_META } from "@/lib/services/ids";
import { CHANNEL_LABELS } from "@/lib/alert-channels";
import type { CheckType } from "@/lib/status";
import type { AlertType } from "@/lib/schema/alerts";
import { BINARY_IMPORT, IMPORTED_ICON, MAX_IMPORT_BINARY_BYTES, MAX_IMPORT_FILES, type ImportFile, type ImportPreview } from "@/lib/import/types";
import { MAX_INTEGRATIONS } from "@/lib/schema/integrations";
import { Button, Card, TextArea, subCardClasses } from "./ui";
import { useToast } from "./Toast";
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
// How a row names the check an app comes with, and a webhook's service.
const CHECK_WORDS: Record<CheckType, string> = {
  http: "HTTP check",
  keyword: "keyword check",
  json: "JSON query",
  tcp: "port checked",
  icmp: "ping",
  dns: "DNS check",
  push: "push",
  tls: "certificate check",
};
const FORMAT_WORDS: Record<AlertType, string> = { generic: "Webhook", discord: "Discord", slack: "Slack", ntfy: "ntfy" };

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// One line under an item's name: where it goes and what it brings.
function detail(kind: Kind, item: ImportPreview[Kind][number]): string {
  if (kind === "apps") {
    const a = item as ImportPreview["apps"][number];
    const c = a.check;
    const check = !c.monitor
      ? "not checked"
      : c.checkType === "tcp" && c.port
        ? `port ${c.port} checked`
        : c.checkType === "dns" && c.dnsName
          ? `DNS check for ${c.dnsName}`
          : CHECK_WORDS[c.checkType];
    // What the check brings with it (#779): its codes, how often, retries,
    // and a certificate watch.
    const settings = c.monitor
      ? [
          c.expectStatus ? `up on ${c.expectStatus}` : "",
          c.interval ? `every ${plural(c.interval, "min", "min")}` : "",
          c.retries ? plural(c.retries, "retry", "retries") : "",
          c.certWarnDays ? "certificate watched" : "",
        ]
      : [];
    return [host(a.url), a.group || "no group", check, ...settings, a.onBoards === false ? "not on boards" : ""].filter(Boolean).join(" · ");
  }
  if (kind === "bookmarks") {
    const b = item as ImportPreview["bookmarks"][number];
    return [host(b.url), b.group].join(" · ");
  }
  if (kind === "integrations") {
    const i = item as ImportPreview["integrations"][number];
    const signIn = i.apiKey || i.password ? "with its sign-in" : "";
    return [SERVICE_META[i.type].label, host(i.url), signIn].filter(Boolean).join(" · ");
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

const labelOf = (kind: Kind, item: ImportPreview[Kind][number]): string =>
  item.name || (kind === "integrations" ? SERVICE_META[(item as ImportPreview["integrations"][number]).type].label : "Unnamed");

// What was added, kept over the reload that follows it (#739): a toast
// went with the page.
const ADDED_KEY = "ctrlcenter:imported";
// `cards`: Applications cards put on the home board (#778).
// `layoutNote`: why the home page was left as it was, when asked (#778).
// `iconNote`: icons that came with the files and didn't fit (#756).
type AddedCounts = Record<Kind, number> & { cards?: number; layoutNote?: string; iconNote?: string };

function readAdded(): AddedCounts | null {
  try {
    const raw = sessionStorage.getItem(ADDED_KEY);
    sessionStorage.removeItem(ADDED_KEY);
    const v = raw ? (JSON.parse(raw) as Partial<AddedCounts>) : null;
    if (!v) return null;
    return { apps: v.apps ?? 0, bookmarks: v.bookmarks ?? 0, integrations: v.integrations ?? 0, channels: v.channels ?? 0, cards: v.cards ?? 0, layoutNote: v.layoutNote, iconNote: v.iconNote };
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
  ].filter(Boolean) as string[];
  return said.length < 2 ? said.join("") : `${said.slice(0, -1).join(", ")} and ${said.at(-1)}`;
};

// After the reload: what came in, where it is, and what still keeps it
// from doing anything (#739): checks and alerts are off on a new install.
function AddedNote({ counts, checksOn, alertsOn }: { counts: AddedCounts; checksOn: boolean; alertsOn: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => ref.current?.focus(), []);
  const places = [
    counts.apps > 0 && adminPage("apps"),
    counts.bookmarks > 0 && adminPage("bookmarks"),
    counts.integrations > 0 && adminPage("integrations"),
    counts.channels > 0 && adminPage("alerts"),
  ].filter((p): p is ReturnType<typeof adminPage> => !!p);
  return (
    <div ref={ref} tabIndex={-1} role="status" className={`${subCardClasses} flex flex-col gap-2 p-4 text-sm outline-none`}>
      <p className="font-medium text-ink-90">Added {addedLine(counts)}.</p>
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
      {counts.apps > 0 && !checksOn && (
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
  );
}

export default function ImportFrom({ checksOn = true, alertsOn = true }: { checksOn?: boolean; alertsOn?: boolean }) {
  const toast = useToast();
  const [done, setDone] = useState<AddedCounts | null>(null);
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
        return;
      }
      const p = body as ImportPreview;
      setPreview(p);
      // What isn't here yet starts picked.
      setLayout(false);
      setCard(true);
      setEveryone(false);
      setPicked(new Set(KINDS.flatMap(({ kind }) => p[kind].filter((i) => !i.exists).map((i) => i.ref))));
    } catch {
      toast("Couldn't read those files", "error");
    } finally {
      setReading(false);
    }
  }

  function startOver() {
    setPreview(null);
    setPicked(new Set());
    setFiles([]);
    setPasted("");
  }

  async function add() {
    if (!preview) return;
    const chosen = Object.fromEntries(KINDS.map(({ kind }) => [kind, preview[kind].filter((i) => picked.has(i.ref))]));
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
        return;
      }
      const c = data as AddedCounts;
      setAdded(true);
      try {
        sessionStorage.setItem(ADDED_KEY, JSON.stringify(c));
      } catch {
        // No storage: the toast is all there is.
      }
      toast(`Added ${addedLine(c)}. Reloading…`);
      // The admin's pages hold the lists they loaded with.
      setTimeout(() => window.location.reload(), 900);
    } catch {
      toast("Couldn't add them", "error");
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
  // More integrations picked than the config has room for (#657).
  const integrationsPicked = preview ? preview.integrations.filter((i) => picked.has(i.ref)).length : 0;
  const integrationsOver = preview ? integrationsPicked - preview.integrationRoom : 0;
  // The groups a card each would be for: those of the picked apps, in the
  // file's order (#778).
  const pickedOnBoards = preview ? preview.apps.filter((a) => picked.has(a.ref) && a.onBoards !== false) : [];
  const pickedGroups = new Set(pickedOnBoards.map((a) => a.group.trim().toLowerCase()));
  // An app picked in no group would have no card: no offer then.
  // Flame's apps' group, when picked apps are in it and the home page
  // doesn't show it (#756).
  const cardOffered = !!preview?.cardFor && pickedGroups.has(preview.cardFor.trim().toLowerCase());
  // Picked items the source showed to everyone (#756).
  const shownToAll = preview
    ? [...preview.apps, ...preview.bookmarks].filter((i) => picked.has(i.ref) && (i as { everyone?: boolean }).everyone).length
    : 0;
  const layoutGroups = pickedGroups.has("")
    ? []
    : (preview?.layoutGroups ?? []).filter((g) => pickedGroups.has(g.trim().toLowerCase()));

  return (
    <Card
      title="Bring in from another dashboard"
      intro="Homepage, Dashy, Homer, Heimdall or Flame, a browser's exported bookmarks, or an Uptime Kuma backup: their apps, bookmarks, integrations, checks and alert channels. You choose what to add before anything is saved, and nothing here is replaced."
    >
      {done && !preview && <AddedNote counts={done} checksOn={checksOn} alertsOn={alertsOn} />}
      {!preview ? (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="ghost" type="button" onClick={() => fileRef.current?.click()}>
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
            {files.map((f) => (
              <span key={f.name} className="inline-flex items-center gap-1 rounded-full border border-fg/15 py-0.5 pr-1 pl-2.5 text-xs">
                {f.name}
                <button
                  type="button"
                  aria-label={`Remove ${f.name}`}
                  onClick={() => setFiles((now) => now.filter((x) => x.name !== f.name))}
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
            <Button type="button" onClick={() => void read()} disabled={reading || (files.length === 0 && !pasted.trim())}>
              {reading ? "Reading…" : "Read"}
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-5">
          <ul aria-label="Files read" className="flex flex-col gap-1 text-sm">
            {preview.files.map((f) => (
              <li key={f.name} className={f.as ? "text-ink-70" : "text-status-down"}>
                <span className="font-medium">{f.name}</span>: {f.as ?? f.error}
                {f.notes && f.notes.length > 0 && (
                  <ul className="mt-1 flex list-disc flex-col gap-1 pl-5 text-xs text-ink-70">
                    {f.notes.map((n) => (
                      <li key={n}>{n}</li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
          {KINDS.map(({ kind, title }) => {
            const items = preview[kind];
            if (items.length === 0) return null;
            const on = items.filter((i) => picked.has(i.ref)).length;
            // Monitors come in as checks alone (#662).
            const offBoards = kind === "apps" ? (items as ImportPreview["apps"]).filter((a) => a.onBoards === false).length : 0;
            return (
              // min-w-0: a fieldset otherwise won't shrink below its widest
              // line, and a long name runs out of the card.
              <fieldset key={kind} className="flex min-w-0 flex-col gap-1">
                <legend className="mb-1 flex w-full items-center gap-3">
                  <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold">
                    <input
                      type="checkbox"
                      className="accent-focus h-4 w-4"
                      checked={on === items.length}
                      ref={(el) => {
                        if (el) el.indeterminate = on > 0 && on < items.length;
                      }}
                      onChange={(e) => toggle(items.map((i) => i.ref), e.target.checked)}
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
                    <strong>On boards</strong> switch, under Visibility, puts it on the boards.
                  </p>
                )}
                <ul className={`${subCardClasses} flex flex-col p-1`}>
                  {items.map((item) => (
                    <li key={item.ref}>
                      <label className="flex cursor-pointer items-start gap-3 rounded-lg px-2 py-1.5 hover:bg-fg/[0.04]">
                        <input
                          type="checkbox"
                          className="accent-focus mt-1 h-4 w-4 shrink-0"
                          checked={picked.has(item.ref)}
                          onChange={(e) => toggle([item.ref], e.target.checked)}
                        />
                        {kind !== "channels" && <Icon icon={iconOf(kind, item, preview.icons ?? {})} name={labelOf(kind, item)} size={20} />}
                        <span className="min-w-0 flex-1">
                          <span className="flex flex-wrap items-center gap-x-2 text-sm font-medium">
                            {labelOf(kind, item)}
                            {item.exists && <span className="text-xs font-normal text-status-warning">already here</span>}
                          </span>
                          <span className="block text-xs text-ink-55 [overflow-wrap:anywhere]">{detail(kind, item)}</span>
                          {item.note && <span className="block text-xs text-ink-70 [overflow-wrap:anywhere]">{item.note}</span>}
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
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
          {preview.skipped.length > 0 && (
            // Open, so what's left out isn't missed above Add (#779).
            <details className="text-sm" open>
              <summary className="cursor-pointer text-ink-70">Not brought in: {preview.skipped.length}</summary>
              <ul className="mt-2 flex flex-col gap-1">
                {preview.skipped.map((s, i) => (
                  <li key={i} className="text-ink-60">
                    <span className="font-medium text-ink-80">{s.what}</span>: {s.why}
                  </li>
                ))}
              </ul>
            </details>
          )}
          {integrationsOver > 0 && (
            <p role="status" className="text-sm text-status-warning">
              {preview.integrationRoom > 0
                ? `Only ${plural(preview.integrationRoom, "more integration")} ${preview.integrationRoom === 1 ? "fits" : "fit"}: CtrlCenter keeps ${MAX_INTEGRATIONS}. Unpick ${integrationsOver}.`
                : `CtrlCenter keeps ${MAX_INTEGRATIONS} integrations, and has them: unpick the integrations to add the rest.`}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" onClick={() => void add()} disabled={adding || added || count === 0 || integrationsOver > 0}>
              {adding ? "Adding…" : added ? "Added" : count === 0 ? "Nothing picked" : `Add ${plural(count, "item")}`}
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
