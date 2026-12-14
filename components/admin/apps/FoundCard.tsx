"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import Icon from "@/components/Icon";
import { SERVICE_META } from "@/lib/services/ids";
import { buttonClasses } from "@/lib/buttons";
import { VIA_WORDS, inboxOf, isAdded, type DiscoverySource, type FoundService } from "@/lib/discovery";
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

type Answer = { found: FoundService[]; sources: DiscoverySource[]; ignored: string[] };

// How many wait in view before "Show all".
const SHOWN = 5;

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
  integrations: { type: string; url: string }[];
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
  // The Overview links here (#663); the card shows only once it has an
  // answer, after the browser looked for the anchor.
  const scrolled = useRef(false);
  useEffect(() => {
    if (!answer || scrolled.current) return;
    scrolled.current = true;
    if (window.location.hash === "#found") document.getElementById("found")?.scrollIntoView({ block: "start" });
  }, [answer]);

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

  // Before the first answer, and with nothing to read from, there's nothing
  // to show.
  if (!answer) {
    return failed ? (
      <p role="status" className="text-sm text-ink-60">
        Couldn&apos;t look for services on your servers.{" "}
        <button type="button" onClick={lookAgain} className="underline underline-offset-2 hover:text-ink-80">
          Try again
        </button>
      </p>
    ) : null;
  }
  if (answer.sources.length === 0) return null;

  // What isn't an app yet, and what is but could be connected.
  const { offers, waiting, ignored } = inboxOf(answer.found, apps, integrations, new Set(answer.ignored));
  const shown = showAll ? waiting : waiting.slice(0, SHOWN);
  const broken = answer.sources.filter((s) => s.error);
  const where = listOf(answer.sources.map((s) => s.name));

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
    <section id="found" aria-labelledby="found-heading" data-steps-aside className="glass-card @container flex flex-col gap-1 p-2 [--surface-lift:0px]">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-2 pt-1">
        <h2 id="found-heading" className="text-sm font-semibold">
          Found on your servers
          {/* A space between, so it isn't read "Found on your servers21" (#977). */}
          {waiting.length > 0 && <span className="ml-1 font-normal text-ink-60">{" "}{waiting.length}</span>}
        </h2>
        {/* The way past the rows, each two or three Tab stops, to your own
            apps under them (#794): Skip to content landed above them, some
            22 presses from New app. Seen while it has the keyboard, as Skip
            to content is. */}
        {skipTo && (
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
        <span className="flex-1" />
        <button
          type="button"
          onClick={lookAgain}
          disabled={looking}
          className={buttonClasses("ghost", "sm")}
        >
          {looking ? "Looking…" : "Look again"}
        </button>
      </div>
      <p role="status" className="sr-only">
        {said}
      </p>
      {failed && (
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
      {waiting.length === 0 ? (
        <p className="px-2 pb-1 text-sm text-ink-60">
          Nothing new on {where}.{" "}
          {ignored.length === 0 && "Help says how to label a container so it's found."}
        </p>
      ) : (
        <ul className="flex flex-col">
          {shown.map((f) => (
            <FoundRow key={f.key} f={f} busy={busy === f.key} note={isAdded(f, apps) ? "already an app" : undefined}>
              {actions(f, false)}
            </FoundRow>
          ))}
        </ul>
      )}
      {(waiting.length > SHOWN || ignored.length > 0) && (
        <div className="flex flex-wrap gap-x-4 gap-y-1 px-2 pb-1 text-sm text-ink-60">
          {waiting.length > SHOWN && (
            <button type="button" aria-expanded={showAll} onClick={() => setShowAll((v) => !v)} className="underline underline-offset-2 hover:text-ink-80">
              {showAll ? "Show fewer" : `Show all ${waiting.length}`}
            </button>
          )}
          {ignored.length > 0 && (
            <button
              type="button"
              aria-expanded={showIgnored}
              aria-controls="found-ignored"
              onClick={() => setShowIgnored((v) => !v)}
              className="underline underline-offset-2 hover:text-ink-80"
            >
              {showIgnored ? "Hide ignored" : `${ignored.length} ignored`}
            </button>
          )}
        </div>
      )}
      {showIgnored && ignored.length > 0 && (
        <ul id="found-ignored" aria-label="Ignored" className="flex flex-col border-t border-fg/10 pt-1">
          {ignored.map((f) => (
            <FoundRow key={f.key} f={f} busy={busy === f.key} quiet note={isAdded(f, apps) ? "already an app" : undefined}>
              {actions(f, true)}
            </FoundRow>
          ))}
        </ul>
      )}
    </section>
  );
}

function FoundRow({
  f,
  busy,
  quiet = false,
  note,
  children,
}: {
  f: FoundService;
  busy: boolean;
  quiet?: boolean;
  // A word after the details ("already an app").
  note?: string;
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
          <span className="block truncate font-medium">{f.name}</span>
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
