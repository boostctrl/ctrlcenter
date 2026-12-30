"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Loading } from "@/components/kit/states";
import Icon from "@/components/Icon";
import { fetchIconLists, OWN_ICON, type IconList } from "@/lib/icons";
import { ICON_SETS, type IconSet } from "@/lib/icon-sets";
import { useConfirm } from "./Confirm";
import { useFocusTrap } from "./useFocusTrap";
import { controlClasses } from "./ui";
import { buttonClasses } from "@/lib/buttons";
import { squareIcon } from "./squareIcon";
import { MAX_ICON_BYTES, uploadSizeProblem } from "@/lib/upload-limits";
import { useRovingFocus } from "@/components/useRovingFocus";

const MAX_RESULTS = 120;
// Of each set but the first, which a search finds icons in as well (#1418).
const MAX_OTHERS = 48;

// How well a name answers a search: 0 for the name itself, then one that
// starts so, one with a word that does, and one with it anywhere; 4 for none.
function rank(name: string, q: string): number {
  if (name === q) return 0;
  if (name.startsWith(q)) return 1;
  return name.includes(`-${q}`) ? 2 : name.includes(q) ? 3 : 4;
}

// A set's icons a search finds, the likeliest first. Its words are joined as
// the names are ("home assistant"), and it can start with the set's own
// letters, as the icon field has them ("mdi-printer").
export function iconMatches(names: string[], prefix: string, query: string): string[] {
  const typed = query.trim().toLowerCase().replace(/\s+/g, "-");
  const q = prefix && typed.startsWith(prefix) ? typed.slice(prefix.length) : typed;
  if (!q) return names;
  const found: string[][] = [[], [], [], [], []];
  for (const name of names) found[rank(name, q)].push(name);
  return found.slice(0, 4).flat();
}

type UploadedIcon = { name: string; url: string };

const UPLOAD_ACCEPT = ".png,.jpg,.jpeg,.webp,.gif,.svg,.ico,image/*";

// An uploaded icon's name as it was uploaded: the server adds eight
// characters to keep each file apart ("wide-a5565051.png"), which a tile cut
// to "wide-a556505…", so they couldn't be told apart (#913).
export function uploadedIconLabel(name: string): string {
  return name.replace(/-[0-9a-f]{8}(\.[a-z0-9]+)$/i, "$1");
}

// Each uploaded icon's label, by its stored name: a name uploaded more than
// once is numbered after the first, in the list's order ("wide.png",
// "wide.png (2)"), so two tiles, and their Delete buttons, aren't named
// alike.
export function uploadedIconLabels(names: readonly string[]): Record<string, string> {
  const seen = new Map<string, number>();
  const out: Record<string, string> = {};
  for (const name of names) {
    const label = uploadedIconLabel(name);
    const n = (seen.get(label) ?? 0) + 1;
    seen.set(label, n);
    out[name] = n === 1 ? label : `${label} (${n})`;
  }
  return out;
}

// CtrlCenter's own logo, and the words that find it.
const OWN_ICON_WORDS = ["ctrlcenter", "ctrl", "control", "dashboard"];

// A grid of icons, one Tab stop for the lot (#795): the arrow keys move
// between them, Up and Down by the rows on screen, and Enter picks one.
// Each of up to 120 icons was a Tab stop of its own.
function IconGrid({ label, children }: { label: string; children: ReactNode }) {
  const rove = useRovingFocus({ grid: true });
  return (
    <div role="group" aria-label={label} {...rove.props} className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-6">
      {rove.hint}
      {children}
    </div>
  );
}

// Whose icons a set's are, and under what: said wherever they're offered, as
// selfh.st's licence asks.
function Credit({ set }: { set: IconSet }) {
  const link = "underline transition-colors hover:text-ink-80";
  return (
    <p>
      By{" "}
      <a href={set.home} target="_blank" rel="noreferrer" className={link}>
        {set.by}
      </a>
      , under{" "}
      <a href={set.licenceUrl} target="_blank" rel="noreferrer" className={link}>
        {set.licence}
      </a>
      .
    </p>
  );
}

// Searchable browser for the icon sets (lib/icon-sets.ts) plus the admin's
// own uploaded icons, so admins can pick a slug (or a custom image) instead of
// memorizing it.
// Clicking an icon fills the field with its slug or served URL; an image
// address typed into the search is offered as is (#316). `onClear`, when
// given, adds a "No icon" choice.
export default function IconPicker({
  onPick,
  onClose,
  onClear,
}: {
  onPick: (slug: string) => void;
  onClose: () => void;
  onClear?: () => void;
}) {
  const [lists, setLists] = useState<IconList[] | null>(null);
  const [error, setError] = useState(false);
  const [query, setQuery] = useState("");
  const [uploaded, setUploaded] = useState<UploadedIcon[]>([]);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const confirm = useConfirm();
  // Tab stays inside the dialog and focus returns to the opener (#399).
  const trapRef = useFocusTrap<HTMLDivElement>(true);

  useEffect(() => {
    let active = true;
    fetchIconLists()
      .then((s) => active && setLists(s))
      .catch(() => active && setError(true));
    fetch("/api/icons")
      .then((r) => (r.ok ? r.json() : []))
      .then(
        (list) =>
          active &&
          setUploaded(
            Array.isArray(list) ? list.filter((u) => !String(u.name).startsWith("wallpaper-")) : []
          )
      )
      .catch(() => {});
    inputRef.current?.focus();
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKey);
    return () => {
      active = false;
      document.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  async function handleUpload(file: File) {
    setUploading(true);
    setUploadError(null);
    try {
      // Too big is said before anything is sent, with how big it is (#913).
      const tooBig = uploadSizeProblem(file.size, MAX_ICON_BYTES, "an icon");
      if (tooBig) throw new Error(tooBig);
      const body = new FormData();
      // A non-square raster is squared here, before it's sent (#838).
      body.append("file", await squareIcon(file));
      const res = await fetch("/api/icons", { method: "POST", body });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.error || "Upload failed");
      }
      onPick(data.url);
      onClose();
    } catch (e) {
      setUploadError(e instanceof Error ? e.message : "Upload failed");
    } finally {
      setUploading(false);
    }
  }

  // Deleting an uploaded icon breaks every app, bookmark or board using it,
  // so it asks first, and only drops the tile once the server agreed (#399).
  async function handleDelete(name: string) {
    const label = labels[name] ?? uploadedIconLabel(name);
    const ok = await confirm({
      title: `Delete the icon “${label}”?`,
      message: "Any app, bookmark or board using it loses its icon. This can't be undone.",
      confirmLabel: "Delete",
      danger: true,
    });
    if (!ok) return;
    setUploadError(null);
    try {
      const res = await fetch(`/api/icons?name=${encodeURIComponent(name)}`, { method: "DELETE" });
      if (!res.ok) throw new Error();
      setUploaded((prev) => prev.filter((u) => u.name !== name));
    } catch {
      setUploadError(`Couldn't delete “${label}”.`);
    }
  }

  const q = query.trim().toLowerCase();
  // The first set, to browse; and with something to look for, all of them.
  const results = useMemo(
    () =>
      ICON_SETS.flatMap((set) => {
        const names = lists?.find((l) => l.id === set.id)?.names;
        return names && (q || set.prefix === "") ? [{ set, names: iconMatches(names, set.prefix, q) }] : [];
      }),
    [lists, q]
  );
  const shownUploaded = q
    ? uploaded.filter((u) => u.name.toLowerCase().includes(q))
    : uploaded;
  // Numbered over the whole list, so a search doesn't renumber them.
  const labels = uploadedIconLabels(uploaded.map((u) => u.name));

  // An image address typed into the search, offered as the icon itself.
  const typedUrl = /^https?:\/\/\S+$/i.test(query.trim()) ? query.trim() : "";
  // CtrlCenter's own logo, served with the app (#962): its card in a
  // dashboard of dashboards kept a letter, since the set doesn't have it.
  // Found by the start of one of its words, three letters or more ("Ctrl
  // Center" too): any letters of them found it, "a" and "ar" among them, and
  // so did a pasted …/dashboard-icons/svg/plex.svg.
  const ownQuery = q.replace(/\s+/g, "");
  const own = !typedUrl && (!q || (ownQuery.length >= 3 && OWN_ICON_WORDS.some((w) => w.startsWith(ownQuery))));
  const ownTile = own && (
    <button
      type="button"
      data-rove-item
      title="CtrlCenter"
      onClick={() => {
        onPick(OWN_ICON);
        onClose();
      }}
      className="flex flex-col items-center gap-1 rounded-lg border border-fg/10 bg-fg/[0.03] p-2 transition-colors hover:border-fg/30 hover:bg-fg/[0.06]"
    >
      <Icon icon={OWN_ICON} name="CtrlCenter" size={28} className="size-7 shrink-0" />
      <span className="w-full truncate text-center text-[10px] text-ink-50">CtrlCenter</span>
    </button>
  );
  // Named apart from your own icons, when they're shown above.
  const libraryHeading = shownUploaded.length > 0 && (
    <span className="text-xs font-medium tracking-wide text-ink-45 section-label">Icon library</span>
  );

  // Portaled to <body> so the overlay escapes the admin settings card's stacking
  // context: a .glass-card's backdrop-filter creates one (and a containing block
  // for fixed descendants), which would otherwise trap this fixed z-50 layer
  // behind the sibling settings cards.
  const overlay = (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 p-4 pt-[10vh] backdrop-blur-sm"
      onMouseDown={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Choose an icon"
    >
      {/* An opaque base under the glass card, as the confirmation's (#269):
          the glass alone takes its colour from the scrim, which left
          light-mode text unreadable (#680). */}
      <div className="w-full max-w-2xl rounded-[var(--surface-radius)] bg-background">
      <div
        ref={trapRef}
        className="glass-card flex max-h-[70vh] flex-col gap-4 p-5 [--surface-lift:0px]"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-4">
          <h3 className="font-semibold">Choose an icon</h3>
          <div className="flex items-center gap-3">
            <input
              ref={fileRef}
              type="file"
              accept={UPLOAD_ACCEPT}
              aria-label="Upload icon image"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) handleUpload(file);
                e.target.value = "";
              }}
            />
            {onClear && (
              <button
                type="button"
                onClick={() => {
                  onClear();
                  onClose();
                }}
                className={buttonClasses("ghost", "sm")}
              >
                No icon
              </button>
            )}
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              disabled={uploading}
              className={buttonClasses("ghost", "sm")}
            >
              {uploading ? "Uploading…" : "Upload image"}
            </button>
            {/* A 44px target on a phone, as the icons' Delete (#1074). */}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className={`${buttonClasses("plain", "icon")} md:not-pointer-coarse:h-8 md:not-pointer-coarse:w-8`}
            >
              ✕
            </button>
          </div>
        </div>

        {/* Said to a screen reader too (#913). */}
        {uploadError && (
          <p role="alert" className="text-sm text-status-down">
            {uploadError}
          </p>
        )}

        <input
          ref={inputRef}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search icons, or paste an image address…"
          aria-label="Search icons, or paste an image address"
          className={`${controlClasses} w-full`}
        />
        {lists && !q && (
          <p className="-mt-2 text-xs text-ink-50">
            A search also finds icons in {ICON_SETS.filter((set) => set.prefix && lists.some((l) => l.id === set.id)).map((set) => set.name).join(" and ")}.
          </p>
        )}

        {typedUrl && (
          <button
            type="button"
            onClick={() => {
              onPick(typedUrl);
              onClose();
            }}
            className="flex items-center gap-3 self-start rounded-lg border border-fg/10 bg-fg/[0.03] px-3 py-2 text-sm text-ink-80 transition-colors hover:border-fg/30 hover:bg-fg/[0.06]"
          >
            <Icon icon={typedUrl} name="?" size={24} />
            Use this image address
          </button>
        )}

        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto">
          {shownUploaded.length > 0 && (
            <div className="flex flex-col gap-2">
              <span className="text-xs font-medium tracking-wide text-ink-45 section-label">
                Your icons
              </span>
              {/* A tile's Delete is in the grid too, after its icon. */}
              <IconGrid label="Your icons">
                {shownUploaded.map((u) => (
                  <div key={u.name} className="relative">
                    <button
                      type="button"
                      data-rove-item
                      title={u.name}
                      onClick={() => {
                        onPick(u.url);
                        onClose();
                      }}
                      className="flex h-full w-full flex-col items-center gap-1 rounded-lg border border-fg/10 bg-fg/[0.03] p-2 transition-colors hover:border-fg/30 hover:bg-fg/[0.06]"
                    >
                      {/* Square whatever the image: a wide SVG or an ICO
                          kept its own shape, and its tile came out shorter
                          than the rest (#913). */}
                      <Icon icon={u.url} name={u.name} size={28} className="size-7 shrink-0" />
                      <span className="line-clamp-2 w-full text-center text-[10px] text-ink-50 [overflow-wrap:anywhere]">
                        {labels[u.name]}
                      </span>
                    </button>
                    {/* Always shown, and 44px tall on a phone, its ✕ small
                        in the tile's corner and clear of the icon: it was a
                        20px target, and on a larger screen showed only on
                        hover (#1074). */}
                    <button
                      type="button"
                      data-rove-item
                      onClick={() => handleDelete(u.name)}
                      aria-label={`Delete ${labels[u.name]}`}
                      className="group/delete absolute top-0 right-0 flex h-11 w-9 items-start justify-end rounded-lg p-1 md:size-8"
                    >
                      <span
                        aria-hidden
                        className="rounded-md bg-background/70 px-1.5 py-0.5 text-xs text-ink-50 transition-colors group-hover/delete:text-status-down"
                      >
                        ✕
                      </span>
                    </button>
                  </div>
                ))}
              </IconGrid>
            </div>
          )}

          {error || !lists ? (
            // CtrlCenter's own logo is served with the app, so it's offered
            // while the list loads, and on an install that can't reach it.
            <div className="flex flex-col gap-2">
              {ownTile && (
                <>
                  {libraryHeading}
                  <IconGrid label="Icon library">{ownTile}</IconGrid>
                </>
              )}
              {error ? (
                <p className="text-sm text-ink-50">
                  Couldn&apos;t load the icon list. You can still type a slug or image
                  URL directly, or upload an image above.
                </p>
              ) : (
                <Loading what="the icons" rows={4} shape="rows" />
              )}
            </div>
          ) : results.every((r) => r.names.length === 0) && shownUploaded.length === 0 && !own ? (
            <p className="text-sm text-ink-50">No icons match “{query}”.</p>
          ) : (
            results.map(({ set, names }, i) => {
              const shown = names.slice(0, i === 0 ? MAX_RESULTS : MAX_OTHERS);
              // CtrlCenter's own is first in the first set's, and counted
              // while it's here: found alone, it had "Showing 0 of 0" under
              // it (#1401).
              const more = i === 0 && own ? 1 : 0;
              if (shown.length + more === 0) return null;
              const title = shown.length > 0 ? set.name : "Icon library";
              return (
                <div key={set.id} className="flex flex-col gap-2">
                  <span className="text-xs font-medium tracking-wide text-ink-45 section-label">{title}</span>
                  <IconGrid label={title}>
                    {more > 0 && ownTile}
                    {shown.map((name) => {
                      const slug = set.prefix + name;
                      return (
                        <button
                          key={slug}
                          type="button"
                          data-rove-item
                          title={slug}
                          onClick={() => {
                            onPick(slug);
                            onClose();
                          }}
                          className="flex flex-col items-center gap-1 rounded-lg border border-fg/10 bg-fg/[0.03] p-2 transition-colors hover:border-fg/30 hover:bg-fg/[0.06]"
                        >
                          <Icon icon={slug} name={name} size={28} className="size-7 shrink-0" />
                          <span className="w-full truncate text-center text-[10px] text-ink-50">{name}</span>
                        </button>
                      );
                    })}
                  </IconGrid>
                  <div className="flex flex-wrap justify-between gap-x-4 gap-y-1 text-xs text-ink-50">
                    <p>
                      Showing {shown.length + more} of {names.length + more}.
                      {names.length > shown.length && " Type more of a name to narrow it down."}
                    </p>
                    {shown.length > 0 && <Credit set={set} />}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
      </div>
    </div>
  );

  return typeof document === "undefined"
    ? null
    : createPortal(overlay, document.body);
}
