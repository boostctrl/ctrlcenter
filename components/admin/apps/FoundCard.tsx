"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import Icon from "@/components/Icon";
import { Loading } from "@/components/kit/states";
import { SERVICE_META } from "@/lib/services/ids";
import { buttonClasses } from "@/lib/buttons";
import { VIA_WORDS, inboxOf, isAdded, isDiscoverySource, sharesName, type DiscoverySource, type FoundService } from "@/lib/discovery";
import type { Integration } from "@/lib/schema";
import { host } from "./appDraft";

// The inbox of services found on the admin's servers (#542), above the Apps
// list: what TrueNAS, the Docker environments Portainer manages and the
// Docker hosts read through a socket proxy (#650) run that isn't an app
// yet. Each is added as it was found, opened in a new app's editor first,
// or ignored, which is remembered. One running the image of a service
// CtrlCenter has an integration for is offered that integration too (#543),
// and stays here while it isn't set up, even once it's an app. Shows only
// when one of those, or an Nginx Proxy Manager, is connected. The ignored ones fold
// behind a link, and can be added from there as well (#663), which takes
// them off the list; the Overview and the sidebar count only the rest.
//
// A line that opens (#1427), as tall before the servers have answered as
// after: the rows came a second or two in and pushed the apps under them down
// as somebody reached for one. It says what was found, and is open from the
// start where that's what one came for (the Overview's link), or where there
// are no apps under it yet.

type Answer = { found: FoundService[]; sources: DiscoverySource[]; ignored: string[] };

// How many wait in view before "Show all", and how many the line names.
const SHOWN = 5;
const NAMED = 3;

const LINK = "underline underline-offset-2 hover:text-ink-80 disabled:opacity-50";

const atFound = () => window.location.hash === "#found";
const onHash = (changed: () => void) => {
  window.addEventListener("hashchange", changed);
  return () => window.removeEventListener("hashchange", changed);
};

// A host CtrlCenter can likely reach: an address, or a name with a dot in
// it, not a container's bare name on some Docker network.
const reachable = (url: string | undefined): url is string => {
  try {
    const host = new URL(url ?? "").hostname;
    return host.includes(".") || host.includes(":");
  } catch {
    return false;
  }
};

// The integrations editor, opened on a new one for the service found: at
// the address it answers at without its proxy (#653), where an API isn't
// stopped by the proxy's sign-in, else at its own.
function connectHref(f: FoundService): string {
  const type = f.integration!;
  // Named for the service only when that says more than the type does.
  const named = f.name.trim().toLowerCase() !== SERVICE_META[type].label.toLowerCase();
  const url = reachable(f.direct) ? f.direct : f.url;
  return `/admin/integrations?${new URLSearchParams({ connect: type, url, ...(named ? { name: f.name } : {}) })}`;
}

export default function FoundCard({
  apps,
  integrations,
  onAdd,
  onEdit,
  skipTo,
}: {
  apps: { name: string; url: string }[];
  // The integrations set up, so one isn't offered twice (#543).
  integrations: Integration[];
  // Add one as found; rejects with what went wrong.
  onAdd: (f: FoundService) => Promise<void>;
  // Open a new app's editor on it; `added` is called once it's saved.
  onEdit: (f: FoundService, anchor: Element | null, added?: () => void) => void;
  // The id of what comes after the card, your own apps, for the way past
  // its rows.
  skipTo?: string;
}) {
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [looking, setLooking] = useState(true);
  const [failed, setFailed] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [showIgnored, setShowIgnored] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [said, setSaid] = useState("");
  // The Overview links here (#663).
  const cameFor = useSyncExternalStore(onHash, atFound, () => false);
  const [first] = useState(apps.length === 0);
  const [chosen, setChosen] = useState<boolean | null>(null);
  const open = chosen ?? (cameFor || first);
  useEffect(() => {
    if (cameFor) document.getElementById("found")?.scrollIntoView({ block: "start" });
  }, [cameFor]);

  // Starts out looking; "Look again" says so before it asks. What comes
  // back is taken in the promise's callbacks, never in the effect itself.
  const load = useCallback(
    (fresh: boolean, signal?: AbortSignal) =>
      fetch(`/api/monitor/discovery${fresh ? "?fresh=1" : ""}`, { cache: "no-store", signal })
        .then(async (res) => {
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          return (await res.json()) as Partial<Answer> | null;
        })
        .then(
          (body) => {
            if (signal?.aborted) return;
            setAnswer({
              found: Array.isArray(body?.found) ? body.found : [],
              sources: Array.isArray(body?.sources) ? body.sources : [],
              ignored: Array.isArray(body?.ignored) ? body.ignored : [],
            });
            setFailed(false);
          },
          () => {
            if (!signal?.aborted) setFailed(true);
          }
        )
        .finally(() => {
          if (!signal?.aborted) setLooking(false);
        }),
    []
  );
  useEffect(() => {
    const controller = new AbortController();
    void load(false, controller.signal);
    return () => controller.abort();
  }, [load]);

  function lookAgain() {
    setLooking(true);
    setFailed(false);
    void load(true);
  }

  // `quietly`: no word of its own, for one taken off the list by adding it.
  async function ignore(f: FoundService, ignored: boolean, quietly = false) {
    setBusy(f.key);
    try {
      const res = await fetch("/api/monitor/discovery", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key: f.key, ignored }),
      });
      if (!res.ok) throw new Error();
      const body = (await res.json()) as { ignored: string[] };
      setAnswer((a) => (a ? { ...a, ignored: body.ignored } : a));
      if (!quietly) setSaid(ignored ? `Ignored ${f.name}.` : `${f.name} is back in the list.`);
    } catch {
      if (!quietly) setSaid(`Couldn't ${ignored ? "ignore" : "bring back"} ${f.name}.`);
    } finally {
      setBusy(null);
    }
  }

  async function add(f: FoundService, wasIgnored: boolean) {
    setBusy(f.key);
    try {
      await onAdd(f);
      setSaid(`Added ${f.name}.`);
    } catch {
      // onAdd said what went wrong.
      return;
    } finally {
      setBusy(null);
    }
    if (wasIgnored) await ignore(f, false, true);
  }

  // Nothing to read from, nothing to show.
  if (!integrations.some(isDiscoverySource) || answer?.sources.length === 0) return null;

  // What isn't an app yet, and what is but could be connected.
  const { offers, waiting, ignored } = inboxOf(answer?.found ?? [], apps, integrations, new Set(answer?.ignored));
  const shown = showAll ? waiting : waiting.slice(0, SHOWN);
  const broken = answer?.sources.filter((s) => s.error) ?? [];
  const where = listOf(answer?.sources.map((s) => s.name) ?? []);
  // Nothing can be said of what's on one that couldn't be read.
  const answered = answer?.sources.filter((s) => !s.error).map((s) => s.name) ?? [];
  const names = waiting.map((f) => f.name);
  const unread = broken.length > 0 && `Couldn't read ${listOf(broken.map((s) => s.name))}`;
  const line = !answer
    ? failed
      ? "Couldn't look for services there"
      : "Looking\u2026"
    : open
      ? `On ${where}`
      : names.length > 0
        ? listOf(names.length > NAMED + 1 ? [...names.slice(0, NAMED), `${names.length - NAMED} more`] : names)
        : answered.length > 0
          ? `Nothing new on ${listOf(answered)}`
          : "";

  // A row's actions; the ignored list's are quieter, and Bring back ends
  // them.
  const actions = (f: FoundService, wasIgnored: boolean) => {
    const app = isAdded(f, apps);
    const connect = offers.has(f.key) && f.integration;
    const lead = wasIgnored ? "ghost" : "primary";
    return (
      <>
        {/* First, at the group's far end from the row's edge: after Edit
            first it pushed Add and Edit first out of line with the rows
            above and below (#916). */}
        {connect && (
          <Link href={connectHref(f)} className={buttonClasses(app ? lead : "ghost", "sm")}>
            Connect {SERVICE_META[connect].label}
          </Link>
        )}
        {!app && (
          <>
            <button type="button" disabled={busy !== null} onClick={() => void add(f, wasIgnored)} className={buttonClasses(lead, "sm")}>
              Add
            </button>
            <button
              type="button"
              disabled={busy !== null}
              onClick={(e) => onEdit(f, e.currentTarget.closest("li"), wasIgnored ? () => void ignore(f, false, true) : undefined)}
              className={buttonClasses("ghost", "sm")}
            >
              Edit first
            </button>
          </>
        )}
        <button type="button" disabled={busy !== null} onClick={() => void ignore(f, !wasIgnored)} className={buttonClasses("ghost", "sm")}>
          {wasIgnored ? "Bring back" : "Ignore"}
        </button>
      </>
    );
  };

  return (
    <section id="found" aria-labelledby="found-heading" data-steps-aside className="glass-card @container flex scroll-mt-20 flex-col gap-1 p-2 [--surface-lift:0px]">
      <div className="flex items-center gap-3 px-2 py-1">
        <div className="min-w-0 flex-1">
          <h2 id="found-heading" className="text-sm font-semibold">
            Found on your servers
            {/* A space between, so it isn't read "Found on your servers21" (#977). */}
            {waiting.length > 0 && <span className="ml-1 font-normal text-ink-60">{" "}{waiting.length}</span>}
          </h2>
          {/* One line until it's opened, so what comes in moves nothing. */}
          <p className={`text-xs text-ink-60 ${open ? "" : "truncate"}`}>
            {unread && !open && (
              <span className="text-status-down">
                {unread}
                {line && " · "}
              </span>
            )}
            {line}
          </p>
        </div>
        {/* The way past the rows, each two or three Tab stops, to your own
            apps under them (#794): Skip to content landed above them, some
            22 presses from New app. Seen while it has the keyboard, as Skip
            to content is. */}
        {open && skipTo && (
          <a
            href={`#${skipTo}`}
            onClick={(e) => {
              e.preventDefault();
              document.getElementById(skipTo)?.focus();
            }}
            className="sr-only text-sm text-ink-70 underline underline-offset-2 focus:not-sr-only"
          >
            Skip to your apps
          </a>
        )}
        {!answer && failed ? (
          <button type="button" onClick={lookAgain} className={buttonClasses("ghost", "sm")}>
            Try again
          </button>
        ) : (
          <button type="button" aria-expanded={open} aria-controls="found-rows" onClick={() => setChosen(!open)} className={buttonClasses("ghost", "sm")}>
            {open ? "Hide" : "Show"} <span className="sr-only">what was found on your servers</span>
          </button>
        )}
      </div>
      <p role="status" className="sr-only">
        {said}
      </p>
      {open && (
        <div id="found-rows" className="flex flex-col gap-1">
          {failed && answer && (
            // Looking again failed after a good read: the list stays, said to
            // be the earlier one (#658).
            <p role="alert" className="px-2 text-sm text-status-down">
              Couldn&apos;t look again. This is what was found before.
            </p>
          )}
          {broken.map((s) => (
            <p key={s.integration} className="px-2 text-sm text-status-down">
              Couldn&apos;t read {s.name}: {s.error}
            </p>
          ))}
          {!answer ? (
            !failed && <Loading what="what your servers run" shape="rows" rows={SHOWN} className="px-2 pb-1" />
          ) : waiting.length === 0 ? (
            <p className="px-2 pb-1 text-sm text-ink-60">
              Nothing new.{" "}
              {ignored.length === 0 && "Help says how to label a container so it's found."}
            </p>
          ) : (
            <ul className="flex flex-col">
              {shown.map((f) => (
                <FoundRow key={f.key} f={f} busy={busy === f.key} note={isAdded(f, apps) ? "already an app" : undefined} twin={sharesName(f, apps) && !isAdded(f, apps)}>
                  {actions(f, false)}
                </FoundRow>
              ))}
            </ul>
          )}
          {answer && (
            <div className="flex flex-wrap gap-x-4 gap-y-1 px-2 pb-1 text-sm text-ink-60">
              {waiting.length > SHOWN && (
                <button type="button" aria-expanded={showAll} onClick={() => setShowAll((v) => !v)} className={LINK}>
                  {showAll ? "Show fewer" : `Show all ${waiting.length}`}
                </button>
              )}
              {ignored.length > 0 && (
                <button type="button" aria-expanded={showIgnored} aria-controls="found-ignored" onClick={() => setShowIgnored((v) => !v)} className={LINK}>
                  {showIgnored ? "Hide ignored" : `${ignored.length} ignored`}
                </button>
              )}
              <button type="button" onClick={lookAgain} disabled={looking} className={LINK}>
                {looking ? "Looking\u2026" : "Look again"}
              </button>
            </div>
          )}
          {showIgnored && ignored.length > 0 && (
            <ul id="found-ignored" aria-label="Ignored" className="flex flex-col border-t border-fg/10 pt-1">
              {ignored.map((f) => (
                <FoundRow key={f.key} f={f} busy={busy === f.key} quiet note={isAdded(f, apps) ? "already an app" : undefined} twin={sharesName(f, apps) && !isAdded(f, apps)}>
                  {actions(f, true)}
                </FoundRow>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}

function FoundRow({
  f,
  busy,
  quiet = false,
  note,
  twin,
  children,
}: {
  f: FoundService;
  busy: boolean;
  quiet?: boolean;
  // A word after the details ("already an app").
  note?: string;
  // An app of yours has its name already.
  twin: boolean;
  children: React.ReactNode;
}) {
  const check = f.check.type === "tcp" ? `port ${f.check.port} checked` : f.check.signIn ? "HTTP check, its sign-in counting as up" : "HTTP check";
  return (
    <li
      aria-busy={busy || undefined}
      className={`flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl px-2 py-1.5 hover:bg-fg/[0.04] ${quiet ? "opacity-75" : ""}`}
    >
      <span className="flex min-w-0 flex-1 basis-64 items-center gap-3">
        <Icon icon={f.icon} name={f.name} size={24} />
        <span className="min-w-0">
          <span className="flex flex-wrap items-baseline gap-x-2">
            <span className="max-w-full truncate font-medium">{f.name}</span>
            {twin && <span className="text-xs text-status-warning">you have an app of this name</span>}
          </span>
          <span className="block truncate text-xs text-ink-55">
            {host(f.url)} · {f.source === "npm" ? `a proxy host on ${f.from}` : `${f.from}, by ${VIA_WORDS[f.via]}`} · {note ?? check}
          </span>
        </span>
      </span>
      <span className="ml-auto flex max-w-full flex-wrap justify-end gap-1">{children}</span>
    </li>
  );
}

// "TrueNAS", "TrueNAS and Portainer", "A, B and C".
function listOf(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}
