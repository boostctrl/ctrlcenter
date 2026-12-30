"use client";

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import Link from "next/link";
import { flushSync } from "react-dom";
import { useRouter } from "next/navigation";
import { fontVar, type FontId } from "@/lib/fonts";
import { fontUsers, nameFromFile } from "@/lib/font-use";
import { formatDecimalBytes } from "@/lib/format";
import { MAX_FONT_NAME, MAX_UPLOADED_FONTS, type UploadedFontConfig } from "@/lib/schema";
import { listed } from "@/lib/reading";
import { MAX_FONT_BYTES, NOT_WOFF2_NAME, uploadSizeProblem } from "@/lib/upload-limits";
import type { ThemePack } from "@/lib/theme";
import { Loading } from "@/components/kit/states";
import { useConfirm } from "../Confirm";
import { useToast } from "../Toast";
import { apiErrorMessage } from "../apiError";
import { Button, Hint, TextField, subCardClasses } from "../ui";
import type { SettingsDraft } from "./useSettingsDraft";

// The fonts uploaded to this site (#825): adding one, and each one here with
// what uses it, to rename or delete. What's chosen for the site is the Fonts
// card's; one added here is in that card's lists at once.

type Item = UploadedFontConfig & { size: number | null; accounts?: number };
type Chosen = { file: File; preview: boolean };

// What the file is called while it's only being looked at, in this browser.
const PREVIEW_FAMILY = "Font to upload";

async function read(res: Response, fallback: string): Promise<unknown> {
  const data: unknown = await res.json().catch(() => null);
  if (!res.ok) throw new Error(apiErrorMessage(data, fallback));
  return data;
}
const said = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback);
// A change to the page, then the focus on something that's there, or on
// again, only once it's made. Pressed, a button is off until the server has
// answered, which drops the focus to the page.
const thenFocus = (to: RefObject<HTMLElement | null>, change: () => void) => {
  flushSync(change);
  to.current?.focus();
};

export function FontLibrary({ theme, themePacks }: { theme: SettingsDraft["theme"]; themePacks: ThemePack[] }) {
  const [items, setItems] = useState<Item[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const upload = useRef<HTMLButtonElement>(null);
  const router = useRouter();

  const load = useCallback(async (): Promise<{ list: Item[] } | { error: string }> => {
    try {
      const list = await read(await fetch("/api/fonts"), "Couldn't read the uploaded fonts.");
      if (!Array.isArray(list)) throw new Error();
      return { list };
    } catch (e) {
      return { error: said(e, "Couldn't read the uploaded fonts.") };
    }
  }, []);
  const apply = useCallback((r: Awaited<ReturnType<typeof load>>) => {
    if ("error" in r) return setError(r.error);
    // By name, as the lists that offer them are.
    setItems([...r.list].sort((a, b) => a.name.localeCompare(b.name)));
    setError(null);
  }, []);
  useEffect(() => {
    let active = true;
    void load().then((r) => {
      if (active) apply(r);
    });
    return () => {
      active = false;
    };
  }, [load, apply]);

  // The list again, and the page around it: the layout has each font's
  // styles, and its name for the fields that offer it.
  const changed = async () => {
    apply(await load());
    router.refresh();
  };

  return (
    <div className="space-y-4">
      <AddFont choose={upload} here={items ?? []} onAdded={changed} />
      {error && (
        <p role="alert" className="text-xs text-status-down">
          {error}
        </p>
      )}
      {items === null && !error && <Loading what="the fonts" rows={2} shape="rows" />}
      {items && items.length > 0 && (
        <ul aria-label="Uploaded fonts" className="space-y-2">
          {items.map((f) => (
            <FontRow key={f.id} font={f} users={fontUsers(f.id, theme, themePacks, f.accounts)} onChanged={changed} onDeleted={() => upload.current?.focus()} />
          ))}
        </ul>
      )}
    </div>
  );
}

// A file, then its name: nothing is sent until both are there.
function AddFont({ choose, here, onAdded }: { choose: RefObject<HTMLButtonElement | null>; here: Item[]; onAdded: () => Promise<void> }) {
  const [chosen, setChosen] = useState<Chosen | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const nameField = useRef<HTMLInputElement>(null);
  const face = useRef<FontFace | null>(null);
  const toast = useToast();

  const dropPreview = () => {
    if (face.current) document.fonts.delete(face.current);
    face.current = null;
  };
  useEffect(() => dropPreview, []);

  const close = () => {
    dropPreview();
    setChosen(null);
    setName("");
    setError(null);
  };

  const cancel = () => thenFocus(choose, close);

  async function pick(file: File) {
    close();
    if (!/\.woff2$/i.test(file.name)) return setError(NOT_WOFF2_NAME);
    const problem = uploadSizeProblem(file.size, MAX_FONT_BYTES, "a font", "font");
    if (problem) return setError(problem);
    // Whether this browser can draw with it, before it's sent, and how it
    // looks. The server checks the file for itself.
    let preview = false;
    if (typeof FontFace !== "undefined" && document.fonts) {
      try {
        const f = new FontFace(PREVIEW_FAMILY, await file.arrayBuffer());
        await f.load();
        dropPreview();
        document.fonts.add(f);
        face.current = f;
        preview = true;
      } catch {
        return setError("This browser can't read that file as a font. It may be damaged, or not a font at all.");
      }
    }
    // Its name is what's left to say, in the form that opens.
    thenFocus(nameField, () => {
      setName(nameFromFile(file.name, here));
      setChosen({ file, preview });
    });
  }

  async function add() {
    if (!chosen) return;
    if (!name.trim()) {
      setError("Give the font a name.");
      return nameField.current?.focus();
    }
    setBusy(true);
    setError(null);
    try {
      const body = new FormData();
      body.append("file", chosen.file);
      body.append("name", name.trim());
      const font = (await read(await fetch("/api/fonts", { method: "POST", body }), "Couldn't upload the font.")) as Item;
      await onAdded();
      toast(`${font.name} is in the font lists`);
      thenFocus(choose, () => {
        close();
        setBusy(false);
      });
    } catch (e) {
      thenFocus(nameField, () => {
        setError(said(e, "Couldn't upload the font."));
        setBusy(false);
      });
    }
  }

  const problem = error && (
    <p role="alert" className="text-xs text-status-down">
      {error}
    </p>
  );
  return (
    <div className="space-y-3">
      <input
        ref={input}
        type="file"
        accept=".woff2,font/woff2"
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        data-testid="font-file"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void pick(file);
        }}
      />
      <Button ref={choose} type="button" variant="ghost" size="sm" disabled={busy} onClick={() => input.current?.click()}>
        {chosen ? "Choose another file" : "Upload a font"}
      </Button>
      {chosen && (
        <form
          className={`${subCardClasses} space-y-3 p-3`}
          aria-label="The font to upload"
          onSubmit={(e) => {
            e.preventDefault();
            void add();
          }}
          onKeyDown={(e) => {
            if (e.key !== "Escape" || busy) return;
            e.stopPropagation();
            cancel();
          }}
        >
          <p className="text-xs [overflow-wrap:anywhere] text-ink-60">
            {chosen.file.name}, {formatDecimalBytes(chosen.file.size)}
          </p>
          {chosen.preview && (
            <p aria-hidden className="text-lg leading-snug [overflow-wrap:anywhere] text-ink-90" style={{ fontFamily: `"${PREVIEW_FAMILY}", var(--font-sans), system-ui, sans-serif` }}>
              {name.trim() || "Good evening"} <span className="text-sm text-ink-70">16 of 17 apps are up, 12:45</span>
            </p>
          )}
          <TextField ref={nameField} label="Name" value={name} maxLength={MAX_FONT_NAME} autoComplete="off" onChange={(e) => setName(e.target.value)} hint="What the font lists call it." />
          {problem}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" size="sm" disabled={busy}>
              {busy ? "Adding…" : "Add font"}
            </Button>
            <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={cancel}>
              Cancel
            </Button>
          </div>
        </form>
      )}
      {!chosen && problem}
      <Hint>
        A .woff2 file, {MAX_FONT_BYTES / 1024 / 1024} MB at most, and {MAX_UPLOADED_FONTS} fonts in all. Upload only a font you&apos;re allowed to use on a website, such as one under
        the SIL Open Font License: every visitor&apos;s browser downloads it, and it goes into your backups.{" "}
        <Link href="/help/themes#your-own-fonts" className="underline underline-offset-2 hover:text-ink-80">
          Help
        </Link>
      </Hint>
    </div>
  );
}

function FontRow({
  font,
  users,
  onChanged,
  onDeleted,
}: {
  font: Item;
  users: string[];
  onChanged: () => Promise<void>;
  onDeleted: () => void;
}) {
  const [name, setName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Said in the row: the top of a long list is off the screen.
  const [error, setError] = useState<string | null>(null);
  const renameButton = useRef<HTMLButtonElement>(null);
  const deleteButton = useRef<HTMLButtonElement>(null);
  const nameField = useRef<HTMLInputElement>(null);
  const confirm = useConfirm();
  const toast = useToast();
  const id: FontId = font.id;
  const weights = font.weightMax ? `weights ${font.weight} to ${font.weightMax}` : `one weight (${font.weight})`;

  // `back` is what has the focus again if the server refuses.
  async function run(what: () => Promise<Response>, fallback: string, back: RefObject<HTMLElement | null>): Promise<boolean> {
    setBusy(true);
    setError(null);
    try {
      await read(await what(), fallback);
      await onChanged();
      flushSync(() => setBusy(false));
      return true;
    } catch (e) {
      thenFocus(back, () => {
        setError(said(e, fallback));
        setBusy(false);
      });
      return false;
    }
  }
  const stopRenaming = () =>
    thenFocus(renameButton, () => {
      setName(null);
      setError(null);
    });
  async function rename() {
    const next = (name ?? "").trim();
    if (next === font.name) return stopRenaming();
    const ok = await run(
      () => fetch(`/api/fonts/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: next }) }),
      "Couldn't rename the font.",
      nameField
    );
    if (!ok) return;
    toast(`${font.name} is now ${next}`);
    stopRenaming();
  }
  async function remove() {
    const ok = await confirm({
      title: `Delete ${font.name}?`,
      message:
        (users.length ? `It's used by ${listed(users)}. ` : "") +
        "Wherever it's chosen, a visitor's own theme included, text goes back to the standard font, and headings and numbers to the text's. This can't be undone.",
      confirmLabel: "Delete",
      danger: true,
    });
    if (!ok || !(await run(() => fetch(`/api/fonts/${id}`, { method: "DELETE" }), "Couldn't delete the font.", deleteButton))) return;
    toast(`${font.name} deleted`);
    onDeleted();
  }

  return (
    <li className="space-y-2 rounded-lg border border-fg/10 bg-fg/5 p-3">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <div className="min-w-0 flex-1 basis-48">
          <p className="text-base leading-snug [overflow-wrap:anywhere] text-ink-90" style={{ fontFamily: `${fontVar(id)}, system-ui, sans-serif` }}>
            {font.name}
          </p>
          <p className="text-xs text-ink-60">
            {font.size === null ? "Its file is missing or damaged, so the standard font shows. Delete it, upload it again, and choose it again where it was used." : `${formatDecimalBytes(font.size)}, ${weights}`}
          </p>
          <p className="text-xs text-ink-60">{users.length ? `Used by ${listed(users)}` : "Not used by the site, its themes or any account"}</p>
        </div>
        {name === null && (
          <div className="flex shrink-0 gap-2">
            <Button ref={renameButton} type="button" variant="ghost" size="sm" disabled={busy} aria-label={`Rename ${font.name}`} onClick={() => setName(font.name)}>
              Rename
            </Button>
            <Button ref={deleteButton} type="button" variant="ghost" size="sm" className="hover:text-status-down" disabled={busy} aria-label={`Delete ${font.name}`} onClick={() => void remove()}>
              Delete
            </Button>
          </div>
        )}
      </div>
      {name !== null && (
        <form
          aria-label={`Rename ${font.name}`}
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void rename();
          }}
          onKeyDown={(e) => {
            if (e.key !== "Escape") return;
            e.stopPropagation();
            stopRenaming();
          }}
        >
          <div className="min-w-0 flex-1 basis-48">
            <TextField ref={nameField} label="Name" value={name} maxLength={MAX_FONT_NAME} autoFocus autoComplete="off" onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="flex gap-2">
            <Button type="submit" size="sm" disabled={busy || !name.trim()}>
              Save
            </Button>
            <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={stopRenaming}>
              Cancel
            </Button>
          </div>
        </form>
      )}
      {error && (
        <p role="alert" className="text-xs text-status-down">
          {error}
        </p>
      )}
    </li>
  );
}
