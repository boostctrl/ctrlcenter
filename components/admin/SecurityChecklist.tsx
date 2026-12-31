"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Loading } from "@/components/kit/states";
import { Button } from "./ui";
import { DOCS_PLACES } from "@/lib/docs-site";
import { helpHref } from "@/lib/help-topics";
import { checklistRowId, settingsCardId } from "@/lib/nav";
import { useToast } from "./Toast";
import { useConfirm } from "./Confirm";
import { apiErrorMessage } from "./apiError";
import { fetchWithReauth } from "./reauth";
import type { ChecklistLevel, ChecklistRow } from "@/lib/security-checklist";
import type { KeptBefore } from "@/lib/config/kept-before";

// The security checklist card's body (#367): one row per fact, with a
// coloured dot for its state. Re-reads when `version` changes (the 2FA card
// beside it turns the factor on or off). A row for an old copy of the config
// that still holds credentials in plaintext has a Delete, which asks first
// and deletes only that file (#888).

const DOT: Record<ChecklistLevel, string> = {
  ok: "bg-status-up",
  warn: "bg-status-warning-mark",
  bad: "bg-status-down",
};
const LABEL: Record<ChecklistLevel, string> = {
  ok: "OK",
  warn: "Worth a look",
  bad: "Fix before exposing",
};

// Where each row is set or explained (#737): the account's own sign-in, the
// Sign-in page, the Help's deployment notes, and the documentation's
// environment variables for the session secret.
const ROW_LINK: Record<string, { href: string; external?: boolean }> = {
  totp: { href: "/account?section=sign-in" },
  password: { href: "/account?section=sign-in" },
  https: { href: helpHref("security", "deployment") },
  proxy: { href: helpHref("security", "deployment") },
  "trusted-proxies": { href: helpHref("security", "deployment") },
  addresses: { href: DOCS_PLACES.reverseProxy, external: true },
  secret: { href: DOCS_PLACES.environment, external: true },
  provider: { href: "/admin/sign-in" },
  forward: { href: "/admin/sign-in" },
  fallback: { href: "/admin/sign-in" },
  actions: { href: "/admin/integrations" },
  truenas: { href: "/admin/integrations" },
  unraid: { href: "/admin/integrations" },
  credentials: { href: `/admin/security#${settingsCardId("Stored credentials")}` },
  sessions: { href: `/admin/security#${settingsCardId("Sessions")}` },
  idle: { href: `/admin/security#${settingsCardId("Sessions")}` },
  "search-engines": { href: `/admin/general#${settingsCardId("Site")}` },
  // Who sees what, explained; its places lead to each list (#1101).
  everyone: { href: helpHref("apps", "apps-bookmarks-and-icons") },
};
const LINK = "font-medium text-ink-90 underline decoration-fg/30 underline-offset-2 hover:decoration-fg/70";

const PLACE_LINK = `${LINK} min-w-0 [overflow-wrap:anywhere] max-md:inline-flex max-md:min-h-11 max-md:items-center`;

// Which of the old copies one is, by its name.
const isV2 = (file: string) => file.startsWith("config.v2.bak");
const isDated = (file: string) => file.startsWith("config-copies/");

// What config.yaml.bak was kept before, where that was noted (#960).
const KEPT_BEFORE: Record<KeptBefore | "either", string> = {
  import: "import",
  upgrade: "upgrade that rewrote it",
  save: "save that left out what CtrlCenter couldn't read in it",
  either: "import, upgrade or save",
};

// What each old copy is, for the question before it's deleted (#888), and
// which config.yaml.bak is, where that's known (#960).
const copyMessage = (file: string, from?: ChecklistRow["fileFrom"]): string => {
  const is = isDated(file)
    ? "It's one of the earlier versions of config.yaml listed under Backup. Once it's deleted, there's no going back to it."
    : isV2(file)
      ? "It's the 2.x config, kept from the upgrade to go back to 2.x with. Once it's deleted, going back to 2.x needs a backup of your own."
      : `It's the copy of config.yaml from before the last ${KEPT_BEFORE[from && from in KEPT_BEFORE ? (from as KeptBefore) : "either"]}, kept to go back to. The next import makes a new one, with the credentials encrypted.`;
  return `${is} CtrlCenter goes on reading config.yaml as before.`;
};

// Where an old copy's row leads (#960): how to go back to it, as the other
// rows lead to where they're fixed. Several in one row lead to going back
// to 2.x when that's what they all are.
const copyLink = (file: string) => ({ href: isV2(file) ? DOCS_PLACES.upgradeTo3 : DOCS_PLACES.oldCopies, external: true });
const copiesLink = (files: readonly { name: string }[]) => ({
  href: files.every((f) => isV2(f.name)) ? DOCS_PLACES.upgradeTo3 : DOCS_PLACES.oldCopies,
  external: true,
});

// `given`: the rows as the page was drawn with them, till they're read again.
// `onChange`: a copy was deleted, for the page to read what follows from it
// again (Recent activity, the sidebar's counts).
export default function SecurityChecklist({ given = null, version, onChange }: { given?: ChecklistRow[] | null; version: number; onChange?: () => void }) {
  const [rows, setRows] = useState<ChecklistRow[] | null>(given);
  // Bumped after a copy is deleted, to read the rows again.
  const [reread, setReread] = useState(0);
  const [deleting, setDeleting] = useState<string | null>(null);
  const toast = useToast();
  const confirm = useConfirm();
  // Where the focus goes once a row it was on has gone (#888's try-out).
  const summaryRef = useRef<HTMLParagraphElement>(null);
  const gone = () => {
    setReread((n) => n + 1);
    onChange?.();
    requestAnimationFrame(() => summaryRef.current?.focus());
  };

  async function deleteCopy(file: string, from?: ChecklistRow["fileFrom"]) {
    const ok = await confirm({ title: `Delete ${file}?`, message: copyMessage(file, from), confirmLabel: "Delete", danger: true });
    if (!ok) return;
    setDeleting(file);
    try {
      const res = await fetchWithReauth("/api/security/old-copies", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ file }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { reauthRequired?: boolean } | null;
        // Cancelled at "Confirm it's you": nothing to say, and nothing done.
        if (res.status === 403 && body?.reauthRequired) return;
        // Deleted meanwhile, from another tab: what was asked has happened.
        if (res.status === 404) {
          toast(`${file} is already gone`);
          gone();
          return;
        }
        toast(apiErrorMessage(body, `Couldn't delete ${file}`), "error");
        return;
      }
      toast(`${file} deleted`);
      gone();
    } catch {
      toast(`Couldn't delete ${file}`, "error");
    } finally {
      setDeleting(null);
    }
  }

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/security");
        const data = await res.json().catch(() => null);
        if (cancelled) return;
        if (!res.ok) {
          toast(apiErrorMessage(data, "Couldn't load the checklist"), "error");
          return;
        }
        setRows(data.rows);
      } catch {
        if (!cancelled) toast("Couldn't load the checklist", "error");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [version, reread, toast]);

  if (rows === null) return <Loading what="the checklist" rows={5} shape="rows" />;
  const bad = rows.filter((r) => r.level === "bad").length;
  const warn = rows.filter((r) => r.level === "warn").length;
  return (
    <div className="flex flex-col gap-3">
      <p ref={summaryRef} tabIndex={-1} className="text-sm text-ink-70 outline-none">
        {bad === 0 && warn === 0
          ? "Nothing to fix."
          : [
              bad > 0 && `${bad} to fix before exposing the portal`,
              warn > 0 && `${warn} worth a look`,
            ]
              .filter(Boolean)
              .join(", ") + "."}
      </p>
      <ul className="flex flex-col gap-2">
        {rows.map((r) => {
          const link = (r.href ? { href: r.href, external: false } : ROW_LINK[r.id]) ?? (r.file ? copyLink(r.file) : r.files?.length ? copiesLink(r.files) : undefined);
          return (
          // Its id is where the Overview's item for it lands (#960).
          <li key={r.id} id={checklistRowId(r.id)} className="flex items-start gap-3 text-sm">
            <span
              aria-hidden
              className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${DOT[r.level]}`}
            />
            <div className="min-w-0">
              {!link ? (
                <span className="font-medium text-ink-90">{r.title}</span>
              ) : link.external ? (
                <a href={link.href} target="_blank" rel="noopener noreferrer" className={LINK}>
                  {r.title}
                  <span className="sr-only"> (opens in a new tab)</span>
                </a>
              ) : (
                <Link href={link.href} className={LINK}>
                  {r.title}
                </Link>
              )}
              <span className="sr-only">: {LABEL[r.level]}.</span>
              <p className="text-xs text-ink-50">{r.detail}</p>
              {r.file && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  // A finger's 44px on a touch screen.
                  className="mt-2 pointer-coarse:min-h-11"
                  // Only the one pressed waits: "Deleting…" read as done
                  // while "Confirm it's you" was still asking.
                  disabled={deleting === r.file}
                  aria-label={`Delete ${r.file}`}
                  onClick={() => void deleteCopy(r.file!, r.fileFrom)}
                >
                  Delete
                </Button>
              )}
              {r.places && (
                <ul className="mt-2 flex flex-col gap-2">
                  {r.places.map((p) => (
                    <li key={p.title} className="border-l-2 border-fg/10 pl-3 text-xs">
                      {/* A finger's height each on a phone. */}
                      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 max-md:-my-2 max-md:items-center max-md:gap-y-0">
                        {p.href ? (
                          <Link href={p.href} className={PLACE_LINK}>
                            {p.title}
                          </Link>
                        ) : (
                          <span className="font-medium text-ink-90">{p.title}</span>
                        )}
                        {p.links?.map((l) => (
                          <Link key={l.href} href={l.href} className={PLACE_LINK}>
                            {l.title}
                          </Link>
                        ))}
                      </div>
                      <p className="text-ink-50 [overflow-wrap:anywhere]">{p.detail}</p>
                    </li>
                  ))}
                </ul>
              )}
              {/* Several copies: a line each, its Delete beside it (#960),
                  where each took a paragraph of its own. */}
              {r.files && (
                <ul className="mt-2 flex flex-col gap-2">
                  {r.files.map((c) => (
                    <li key={c.name} className="flex items-start justify-between gap-3 border-l-2 border-fg/10 pl-3">
                      <div className="min-w-0 text-xs">
                        <a href={copyLink(c.name).href} target="_blank" rel="noopener noreferrer" className={`${LINK} [overflow-wrap:anywhere]`}>
                          {c.name}
                          <span className="sr-only"> (opens in a new tab)</span>
                        </a>
                        <p className="text-ink-50">{c.detail}</p>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="shrink-0 pointer-coarse:min-h-11"
                        disabled={deleting === c.name}
                        aria-label={`Delete ${c.name}`}
                        onClick={() => void deleteCopy(c.name, c.from)}
                      >
                        Delete
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </li>
          );
        })}
      </ul>
    </div>
  );
}
