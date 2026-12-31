"use client";

import { useEffect, useRef, useState, type ChangeEvent, type ComponentProps, type FormEvent } from "react";
import { isBackup, NOT_A_BACKUP } from "@/lib/backup-file";
import { downloadJson } from "@/lib/download";
import { Button, Card, Hint } from "./ui";
import { useToast } from "./Toast";
import { useConfirm } from "./Confirm";
import { apiErrorMessage } from "./apiError";
import { fetchWithReauth } from "./reauth";
import EarlierVersions from "./EarlierVersions";
import ImportFrom from "./ImportFrom";

// A backup's file name, dated in the given zone (the browser's by default):
// ctrlcenter-config-2026-12-06.json. One with secrets says so, as it's the one
// to lock away.
export function backupName(at: Date, timeZone?: string, secrets = false): string {
  let day: string;
  try {
    day = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
  } catch {
    day = at.toISOString().slice(0, 10);
  }
  return `ctrlcenter-config-${day}${secrets ? "-with-secrets" : ""}.json`;
}

// What an import brought, for the page that comes back after it (#1400): the
// word before the reload was gone within a second.
const IMPORTED_KEY = "ctrlcenter:config-imported";
// And what it left out, which stays on the page (#1386).
const LEFT_KEY = "ctrlcenter:config-import-left";

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

// The images a backup or a restore went without. It stays, where a message
// over the page is gone before their names are read.
const LeftOut = ({ words }: { words: string }) => (
  <p role="status" className={words ? "text-sm text-ink-80" : "sr-only"}>
    {words}
  </p>
);

// Export and import of the whole configuration, on a page of their own
// (#584); they were two buttons in the old portal's header, the export
// behind a dialog. A backup leaves secrets out unless asked (#366), and an
// import replaces everything, so it shows what the file holds and asks first.
// Going back to an earlier version is apart from both (#1413), and another
// dashboard's setup is brought in beside what's here (#544).
export default function Backup({ checksOn = true, alertsOn = true, integrations }: ComponentProps<typeof ImportFrom>) {
  const fileRef = useRef<HTMLInputElement>(null);
  const toast = useToast();
  const confirm = useConfirm();
  const [exportSecrets, setExportSecrets] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportLeft, setExportLeft] = useState("");
  const [importLeft, setImportLeft] = useState("");
  useEffect(() => {
    try {
      const left = window.sessionStorage.getItem(LEFT_KEY);
      window.sessionStorage.removeItem(LEFT_KEY);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the browser's own storage, read once it's there
      if (left) setImportLeft(left);
      const said = window.sessionStorage.getItem(IMPORTED_KEY);
      if (!said) return;
      window.sessionStorage.removeItem(IMPORTED_KEY);
      toast(said);
    } catch {
      // Blocked storage: the word before the reload was all.
    }
  }, [toast]);

  async function handleExport(e: FormEvent) {
    e.preventDefault();
    setExporting(true);
    try {
      // With secrets takes a recent confirmation (#366); fetchWithReauth
      // collects it and retries.
      const res = await fetchWithReauth(exportSecrets ? "/api/config?secrets=1" : "/api/config");
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        toast(apiErrorMessage(data, "Export failed"), "error");
        return;
      }
      // Dated, on the browser's clock, so one week's backup doesn't
      // overwrite the last (#787).
      const name = backupName(new Date(), undefined, exportSecrets);
      downloadJson(name, await res.json());
      setExportLeft(decodeURIComponent(res.headers.get("X-Left-Out") ?? ""));
      // Said, since a download can land with no sign of it (#736).
      toast(exportSecrets ? `Exported, with secrets, as ${name}` : `Exported as ${name}`);
      setExportSecrets(false);
    } catch {
      toast("Export failed", "error");
    } finally {
      setExporting(false);
    }
  }

  async function handleImportFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ""; // let the same file be picked again later
    if (!file) return;
    let config: unknown;
    try {
      config = JSON.parse(await file.text());
    } catch {
      toast("Couldn't read that file", "error");
      return;
    }
    if (!isBackup(config)) {
      toast(NOT_A_BACKUP, "error");
      return;
    }

    // Import swaps everything at once, so confirm first with a lenient summary
    // of the picked file. The server does the real validation; this only reads
    // the file defensively to preview it, falling back gracefully on anything
    // odd (bad JSON never reaches here — it was caught above).
    const c = config as Record<string, unknown>;
    const appCount = Array.isArray(c.apps) ? c.apps.length : 0;
    const bookmarkCount = Array.isArray(c.bookmarks) ? c.bookmarks.length : 0;
    const settings = (c.settings ?? {}) as Record<string, unknown>;
    const title = typeof settings.title === "string" ? settings.title.trim() : "";
    const titleClause = title ? ` and sets the title to “${title}”` : "";
    const noteCount = Array.isArray(c.outageNotes) ? c.outageNotes.length : 0;
    const listCount = c.todoLists && typeof c.todoLists === "object" ? Object.keys(c.todoLists).length : 0;
    const back = [
      ...(noteCount > 0 ? [plural(noteCount, "incident note")] : []),
      ...(listCount > 0 ? [`what was on ${plural(listCount, "to-do list")}, in place of what's on ${listCount === 1 ? "it" : "them"} now`] : []),
    ];
    const backClause = back.length > 0 ? ` It also brings back ${back.join(" and ")}.` : "";
    // A file from before 3.10 doesn't say.
    const secretsClause =
      c.withSecrets === true
        ? " It has its passwords and keys in it."
        : c.withSecrets === false
          ? " It was exported without its passwords and keys: the ones stored here are kept for what's at the same address, and anything else will need its own entered again."
          : "";
    // Who'd get in and what they could do after it, which the server knows,
    // asked without the pictures and fonts, which can be large.
    let brings: string[] = [];
    try {
      const { uploads: _u, fontFiles: _f, outageNotes: _o, accountPrefs: _a, memberNotifications: _m, discoveryIgnored: _d, todoLists: _t, ...rest } = c;
      void [_u, _f, _o, _a, _m, _d, _t];
      const res = await fetch("/api/config/restore/preview", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(rest) });
      const data = (await res.json().catch(() => null)) as { brings?: string[] } | null;
      if (!res.ok || !data?.brings) return void toast(apiErrorMessage(data, "Couldn't check what that file changes, so nothing was imported. Try again."), "error");
      brings = data.brings;
    } catch {
      return void toast("Couldn't reach CtrlCenter to import the file", "error");
    }
    const ok = await confirm({
      title: "Replace the entire configuration?",
      message:
        `This file has ${plural(appCount, "app")} and ` +
        `${plural(bookmarkCount, "bookmark")}${titleClause}.${secretsClause} Importing it ` +
        "replaces your entire configuration: apps, bookmarks, boards, " +
        "settings, announcements and themes. The accounts here stay as they are, and any it has that " +
        "aren't here are added. The configuration as it is now is kept first: under Earlier versions on this page, and beside " +
        // It replaces the copy the Security checklist may be warning about
        // (#960), which the question didn't say.
        "the config file as config.yaml.bak, with what's on your to-do lists as todo.bak, in place of any copies kept there before." +
        backClause,
      points: brings,
      confirmLabel: "Replace configuration",
      danger: true,
    });
    if (!ok) return;

    try {
      const res = await fetchWithReauth("/api/config/restore", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(config),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        // CtrlCenter has no limit of its own on a backup (#1338), so this is
        // the server in front of it, whose answer is a page of its own.
        const tooLarge = "The reverse proxy in front of CtrlCenter refused the file as too large. Raise the size it allows (client_max_body_size in nginx), then import it again.";
        toast(apiErrorMessage(data, res.status === 413 ? tooLarge : "Import failed"), "error");
        return;
      }
      toast("Config imported — reloading…");
      const { leftOut, keptLists } = (await res.json().catch(() => ({}))) as { leftOut?: string; keptLists?: boolean };
      try {
        if (leftOut) window.sessionStorage.setItem(LEFT_KEY, leftOut);
        window.sessionStorage.setItem(
          IMPORTED_KEY,
          `Imported ${file.name}: ${plural(appCount, "app")}, ${plural(bookmarkCount, "bookmark")} and the rest of its configuration. What was here before, where the file changed it, is at the top of Earlier versions, and in config.yaml.bak${keptLists ? ", with its to-do lists in todo.bak" : ""}.`
        );
      } catch {
        // As above.
      }
      setTimeout(() => window.location.reload(), 700);
    } catch {
      // Read already, so it's the way there that failed.
      toast("Couldn't reach CtrlCenter to import the file", "error");
    }
  }

  return (
    <>
      <Card
        title="Export"
        intro="Apps, bookmarks, boards, settings, announcements, themes, accounts and their preferences, incident notes, what’s on to-do lists, and uploaded icons, wallpapers and fonts, as one JSON file."
      >
        <form onSubmit={handleExport} className="flex flex-col gap-4">
          <Hint>
            Passwords and keys are left out unless you include them; a file without them restores onto this instance
            with its stored credentials kept, for whatever is still at the same address. An API widget&apos;s address and request body go in as written either
            way, so keep a token there in a header or a {"${NAME}"} reference.
          </Hint>
          <label className="flex cursor-pointer items-start gap-3 text-sm">
            <input
              type="checkbox"
              className="accent-focus mt-0.5"
              checked={exportSecrets}
              onChange={(ev) => setExportSecrets(ev.target.checked)}
            />
            <span className="text-ink-70">
              Include secrets
              <span className="block text-xs text-ink-45">
                Integration passwords and keys, calendar addresses and credentials, feed addresses, email credentials, webhook
                tokens, push checks&apos; addresses, and the accounts&apos; sign-in details. You may be asked to confirm it&apos;s you first. Store
                the file as you would any secret.
              </span>
            </span>
          </label>
          <div>
            <Button type="submit" disabled={exporting}>
              {exporting ? "Exporting…" : "Export"}
            </Button>
          </div>
          <LeftOut words={exportLeft} />
          {/* A copy of the data folder is the other kind of backup, and
              it needs the key beside it (#736). */}
          <p className="text-xs text-ink-60">
            Backing up the data folder instead? Keep <code>config.key</code> with <code>config.yaml</code>, unless{" "}
            <code>CONFIG_KEY</code> is set: the stored credentials can&apos;t be read without it.
          </p>
        </form>
      </Card>

      <Card
        title="Import"
        intro="Replace the whole configuration with an exported file. The configuration as it is now is kept first: under Earlier versions, and beside the config file as config.yaml.bak, with what's on your to-do lists as todo.bak, in place of any copies kept there before."
      >
        <div>
          <Button variant="ghost" type="button" onClick={() => fileRef.current?.click()}>
            Import a file
          </Button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            onChange={handleImportFile}
            aria-label="Import configuration file"
            className="hidden"
          />
        </div>
        <LeftOut words={importLeft} />
      </Card>

      {/* The page comes back as it now is, as after an import. */}
      <EarlierVersions onRestored={() => window.location.reload()} />

      {/* Its preview lists a whole dashboard: it spans the grid. */}
      <div className="@5xl:col-span-2">
        <ImportFrom checksOn={checksOn} alertsOn={alertsOn} integrations={integrations} />
      </div>
    </>
  );
}
