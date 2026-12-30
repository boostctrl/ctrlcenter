"use client";

// The layout editor's board menu (#303): switch to another board's editor;
// rename, reorder, set who can open, or delete this one (#318); or start a
// new board — without a trip to Admin → Boards & widgets. Saves the board list
// (PUT /api/boards; layouts aren't sent, so they're kept as stored).
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { BOARD_TEMPLATES, TILE_VIEWERS, nameForTemplate, templateOf, type BoardTemplateId, type TemplateLooks } from "@/lib/board-templates";
import { createBoard, deleteBoardAndCards, saveBoards } from "./admin/settingsApi";
import { useConfirm } from "./admin/Confirm";
import { useFocusTrap } from "./admin/useFocusTrap";
import { Glyph } from "./site-bar/glyphs";
import { MaxLengthNote } from "./admin/ui";
import TemplateLook from "./TemplateLook";
import { diffList } from "@/lib/list-patch";
import { buttonClasses } from "@/lib/buttons";
import ViewAsVisitor from "./ViewAsVisitor";
import { CARDS_GO_TOO, alsoTheirCards, deleteBoardTitle, visitorsHome } from "./admin/boards/boardView";
import type { SaveState } from "./admin/useAutosave";
import type { Audience } from "@/lib/schema/audience";
import { boardOpeners } from "@/lib/visibility";
import type { CardAudience } from "@/lib/schema";

// A private board, as Boards & widgets sums up who opens it.
function privateName(board: EditorBoard): string {
  const who = boardOpeners({ ...board, visibility: "private" });
  return who.level === "members" ? "Members" : who.level === "some" ? `Admins and ${who.named} more` : "Private";
}

export type EditorBoard = {
  id: string;
  name: string;
  visibility: "public" | "private";
  // Who else opens a private one (#423), which the menu names it by.
  audience?: Audience;
  // A gallery pack pinned as the board's theme (#337), by its key (#395) —
  // or by name, for a pin saved before keys were stored.
  theme?: string;
};

// A gallery pack as the theme picker offers it: its stable key and its name.
export type PackChoice = { key: string; name: string };

// The option a stored pin selects: its key, whether the pin is the key or
// the name (#395); "" for none or a pack that's gone.
export function pinnedPackKey(ref: string | undefined, packs: PackChoice[]): string {
  if (!ref) return "";
  return (packs.find((p) => p.key === ref) ?? packs.find((p) => p.name === ref))?.key ?? "";
}

const MAX_BOARDS = 20;
const MAX_NAME = 60;

const nameOf = (b: EditorBoard) => b.name.trim() || b.id;
// Each board by its own address: the admin's home board (the first, or
// their start board, #643) sends them on to /?edit=1 from there.
const editorHref = (id: string) => `/b/${encodeURIComponent(id)}?edit=1`;

export default function BoardsMenu({
  boards,
  currentId,
  packs = [],
  save: layoutSave,
  onLeave,
  onSwitch,
  leaveFor = (go) => (go(), true),
  own = [],
  mediaPage = true,
  templates,
}: {
  boards: EditorBoard[];
  currentId: string;
  // The gallery's packs, to pin one as this board's theme (#337).
  packs?: PackChoice[];
  // How the layout's own save stands, for View as a visitor to wait for,
  // and to keep the editor's Undo while it's away.
  save: SaveState;
  onLeave?: () => void;
  // Another board's editor is opened from this one.
  onSwitch?: () => void;
  // Goes on to it, now or once a change that couldn't be saved is, or is let
  // go of (#1392). Whether it went. The links are the editor's to hold.
  leaveFor?: (go: () => void) => boolean;
  // The cards on this board and no other, which can go with it (#827).
  own?: readonly string[];
  // Whether the Media page is on, which the Media template adds its rows of.
  mediaPage?: boolean;
  // What each template would make here.
  templates?: TemplateLooks;
}) {
  const router = useRouter();
  const confirm = useConfirm();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const index = boards.findIndex((b) => b.id === currentId);
  const current = boards[index];
  const pinned = packs.find((p) => p.key === pinnedPackKey(current?.theme, packs));
  const [rename, setRename] = useState(current ? current.name : "");
  const [newName, setNewName] = useState("");
  // Said in its form: at the menu's foot it was below what's in sight.
  const [newError, setNewError] = useState<string | null>(null);
  const [template, setTemplate] = useState<BoardTemplateId>("empty");
  const [tiles, setTiles] = useState<CardAudience>("admin");
  const ref = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  // Where the popover sits on large screens: above its button. It renders in
  // a portal, clear of the editor bar (whose blur would otherwise contain it
  // and whose phone row scrolls sideways).
  const [pos, setPos] = useState({ left: 0, bottom: 0 });

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      // A confirmation open over the menu closes first.
      if (e.key !== "Escape" || document.querySelector("[role='alertdialog']")) return;
      setOpen(false);
      buttonRef.current?.focus();
    };
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      // A confirmation opened from the menu is part of it.
      if ((t as Element).closest?.("[role='alertdialog']")) return;
      if (!ref.current?.contains(t) && !popRef.current?.contains(t))
        setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
    };
  }, [open]);

  // Focus follows the menu (#399): its first entry on open, and the trap puts
  // it back on the button on close.
  const trapRef = useFocusTrap<HTMLDivElement>(open);
  useEffect(() => {
    if (!open) return;
    popRef.current?.querySelector<HTMLElement>("a[href], button:not([disabled])")?.focus();
  }, [open]);

  if (!current) return null;

  async function save(next: EditorBoard[], then?: () => void) {
    setBusy(true);
    setError(null);
    try {
      // Only what this menu changed goes out (#396): one board's name,
      // visibility or theme ("" for none, so clearing it sticks), a removal,
      // or the order. A board another tab added meanwhile isn't touched.
      const item = ({ id, name, visibility, theme }: EditorBoard) => ({ id, name, visibility, theme: theme ?? "" });
      const patch = diffList(boards.map(item), next.map(item));
      if (patch) await saveBoards(patch);
      if (then) then();
      else router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save the boards");
    } finally {
      setBusy(false);
    }
  }

  function move(by: -1 | 1) {
    const to = index + by;
    const next = [...boards];
    [next[index], next[to]] = [next[to], next[index]];
    // Becoming (or leaving) the first board may change this board's
    // address: its own sends it on to `/` when that's where it is.
    save(next, () => {
      const go = () => router.replace(editorHref(currentId), { scroll: false });
      if (index !== 0 && to !== 0) return go();
      leaveFor(() => {
        onSwitch?.();
        go();
      });
    });
  }

  function setVisibility(visibility: EditorBoard["visibility"]) {
    save(boards.map((b) => (b.id === currentId ? { ...b, visibility } : b)));
  }

  // Pin a gallery theme on this board by its key, or "" for the site's
  // (#337, #395).
  function setTheme(theme: string) {
    save(boards.map((b) => (b.id === currentId ? { ...b, theme: theme || undefined } : b)));
  }

  // Delete this board, then edit the home board. Its widgets stay: on other
  // boards, and in Admin → Boards & widgets.
  async function remove() {
    const next = boards.filter((b) => b.id !== currentId);
    let cardsToo = false;
    const homeNext = index === 0 ? ` ${nameOf(next[0])} becomes the home page.` : "";
    const ok = await confirm({
      title: deleteBoardTitle(nameOf(current)),
      message: `Its arrangement goes; its widgets stay, on any other boards they're on and in Admin → Boards & widgets.${homeNext}`,
      confirmLabel: "Delete board",
      danger: true,
      ...(own.length > 0 ? { also: { label: alsoTheirCards(own.length), message: `${CARDS_GO_TOO}${homeNext}`, set: (on: boolean) => (cardsToo = on) } } : {}),
    });
    if (!ok) return;
    if (cardsToo) {
      setBusy(true);
      setError(null);
      try {
        await deleteBoardAndCards(currentId);
        setOpen(false);
        onSwitch?.();
        router.push(editorHref(next[0].id));
      } catch (e) {
        setError(e instanceof Error ? e.message : "Couldn't delete the board");
      } finally {
        setBusy(false);
      }
      return;
    }
    save(next, () => {
      setOpen(false);
      onSwitch?.();
      router.push(editorHref(next[0].id));
    });
  }

  // A new board, empty or from a template (#827), then its editor.
  async function create() {
    const name = newName.trim();
    if (!name || busy) return;
    setBusy(true);
    setNewError(null);
    try {
      const { board } = await createBoard(name, template, templates?.[template].tiles ? tiles : undefined);
      setNewName("");
      setTemplate("empty");
      setTiles("admin");
      setOpen(false);
      const went = leaveFor(() => {
        onSwitch?.();
        router.push(editorHref(board.id));
      });
      // Listed here too, should they stay.
      if (!went) router.refresh();
    } catch (e) {
      setNewError(e instanceof Error ? e.message : "Couldn't add the board");
    } finally {
      setBusy(false);
    }
  }

  const field =
    "min-w-0 flex-1 rounded-lg border border-fg/15 bg-fg/[0.03] px-2.5 py-1.5 text-sm text-ink-90 outline-none focus-visible:border-violet-400";
  // The menu's actions on the app's button recipe (#399).
  const small = `${buttonClasses("ghost", "sm")} shrink-0`;

  return (
    // In the editor's bar on a large screen, a long name is what gives way
    // (#1250).
    <div ref={ref} className="relative max-w-48 shrink-0 lg:min-w-16 lg:shrink bar-least:min-w-0 bar-least:shrink-0">
      <button
        ref={buttonRef}
        type="button"
        aria-expanded={open}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setPos({ left: r.left, bottom: window.innerHeight - r.top + 12 });
          setRename(current.name);
          setError(null);
          setOpen((o) => !o);
        }}
        title={`Board: ${nameOf(current)}`}
        className={`${buttonClasses("ghost", "sm")} block max-w-full truncate`}
      >
        <span className="bar-least:sr-only">Board: {nameOf(current)}</span>
        <Glyph name="board" className="hidden h-[1lh] w-4 bar-least:block" />
      </button>
      {open &&
        createPortal(
          <div
            ref={(el) => {
              popRef.current = el;
              trapRef.current = el;
            }}
            data-boards-menu
            data-editor-keep
            role="dialog"
            aria-label="Boards"
            style={
              {
                "--pop-left": `${pos.left}px`,
                "--pop-bottom": `${pos.bottom}px`,
              } as React.CSSProperties
            }
            className="fixed inset-x-3 bottom-36 z-[50] flex max-h-[70vh] flex-col gap-3 overflow-y-auto rounded-2xl border border-fg/10 bg-[var(--background)] p-3 text-sm shadow-2xl lg:inset-x-auto lg:bottom-[var(--pop-bottom)] lg:left-[var(--pop-left)] lg:w-80"
          >
            <nav aria-label="Edit another board">
              <ul className="flex flex-col gap-0.5">
                {boards.map((b, i) => (
                  <li key={b.id}>
                    <Link
                      href={editorHref(b.id)}
                      aria-current={b.id === currentId ? "page" : undefined}
                      onClick={(e) => {
                        setOpen(false);
                        // A new tab is an editor of its own.
                        if (b.id !== currentId && !e.metaKey && !e.ctrlKey && !e.shiftKey) onSwitch?.();
                      }}
                      className={`marks-chosen flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 transition-colors hover:bg-fg/5 ${
                        b.id === currentId
                          ? "bg-fg/5 font-medium text-ink-90"
                          : "text-ink-70"
                      }`}
                    >
                      <span className="truncate">{nameOf(b)}</span>
                      <span className="shrink-0 text-xs text-ink-55">
                        {i === 0
                          ? "Home"
                          : b.visibility === "private"
                            ? privateName(b)
                            : ""}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
            <form
              className="flex flex-col gap-1.5 border-t border-fg/10 pt-3"
              onSubmit={(e) => {
                e.preventDefault();
                save(
                  boards.map((b) =>
                    b.id === currentId ? { ...b, name: rename.trim() } : b,
                  ),
                );
              }}
            >
              <label
                htmlFor="editor-board-name"
                className="text-xs text-ink-60"
              >
                This board&apos;s name
              </label>
              <div className="flex gap-1.5">
                <input
                  id="editor-board-name"
                  value={rename}
                  maxLength={MAX_NAME}
                  aria-describedby="editor-board-name-note"
                  onChange={(e) => setRename(e.target.value)}
                  className={field}
                />
                <button
                  type="submit"
                  disabled={busy || rename.trim() === current.name.trim()}
                  className={small}
                >
                  Rename
                </button>
              </div>
              <MaxLengthNote id="editor-board-name-note" value={rename} max={MAX_NAME} />
              <div className="flex gap-1.5">
                <button
                  type="button"
                  disabled={busy || index === 0}
                  onClick={() => move(-1)}
                  className={small}
                >
                  Move earlier
                </button>
                <button
                  type="button"
                  disabled={busy || index === boards.length - 1}
                  onClick={() => move(1)}
                  className={small}
                >
                  Move later
                </button>
              </div>
            </form>
            <div className="flex flex-col gap-1.5 border-t border-fg/10 pt-3">
              <label
                htmlFor="editor-board-visibility"
                className="text-xs text-ink-60"
              >
                Who can open this board
              </label>
              <select
                id="editor-board-visibility"
                value={current.visibility}
                disabled={busy}
                onChange={(e) =>
                  setVisibility(e.target.value === "private" ? "private" : "public")
                }
                className={field}
              >
                {/* Narrowest first, as every Who sees it runs (#1173). A
                    private board shared with members, or with some, is
                    called that: it read Private (#1389's try-out). Who it's
                    shared with is set in Boards & widgets. */}
                <option value="private">{privateName(current)}</option>
                <option value="public">Everyone</option>
              </select>
              {current.visibility === "private" && index === 0 && <p className="text-xs text-ink-55">{visitorsHome(boards)}</p>}
              {current.visibility === "private" && <p className="text-xs text-ink-55">A visitor can&apos;t open it, so there&apos;s no View as a visitor here.</p>}
              {current.visibility === "public" && (
                <>
                  {/* A change made in this menu is waited for too. */}
                  <ViewAsVisitor
                    boardId={currentId}
                    save={busy ? "saving" : layoutSave}
                    onLeave={onLeave}
                    // Out of the way of what's asked first (#1392).
                    leaveFor={(go) => {
                      const went = leaveFor(go);
                      if (!went) setOpen(false);
                      return went;
                    }}
                  />
                  <p className="text-xs text-ink-55">
                    This board as someone who isn&apos;t signed in gets it: without
                    your favorites, or anything only for members or admins.
                  </p>
                </>
              )}
            </div>
            {packs.length > 0 && (
              <div className="flex flex-col gap-1.5 border-t border-fg/10 pt-3">
                <label htmlFor="editor-board-theme" className="text-xs text-ink-60">
                  This board&apos;s theme
                </label>
                <select
                  id="editor-board-theme"
                  value={pinnedPackKey(current.theme, packs)}
                  disabled={busy}
                  onChange={(e) => setTheme(e.target.value)}
                  className={field}
                >
                  <option value="">The site theme</option>
                  {packs.map((p) => (
                    <option key={p.key} value={p.key}>
                      {p.name}
                    </option>
                  ))}
                </select>
                {/* The list, closed, cuts a long name, and with it the number
                    that tells it from another (#1197). */}
                {pinned && pinned.name.length > 24 && <p className="text-xs [overflow-wrap:anywhere] text-ink-70">{pinned.name}</p>}
                <p className="text-xs text-ink-55">
                  A theme from the gallery, on this board only. Visitors&apos; own
                  choices still apply over it.
                </p>
              </div>
            )}
            {boards.length < MAX_BOARDS && (
              <form
                className="flex flex-col gap-1.5 border-t border-fg/10 pt-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  void create();
                }}
              >
                <p className="text-xs font-medium text-ink-80">New board</p>
                <label htmlFor="editor-new-board-template" className="text-xs text-ink-60">
                  Start from
                </label>
                <select
                  id="editor-new-board-template"
                  value={template}
                  aria-describedby="editor-new-board-blurb"
                  onChange={(e) => {
                    const next = templateOf(e.target.value).id;
                    setNewName((n) => nameForTemplate(n, template, next, boards.map(nameOf)));
                    setTemplate(next);
                  }}
                  className={field}
                >
                  {BOARD_TEMPLATES.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label}
                    </option>
                  ))}
                </select>
                <TemplateLook id="editor-new-board-blurb" template={template} look={templates?.[template]} mediaPage={mediaPage} />
                {(templates?.[template].tiles ?? 0) > 0 && (
                  <>
                    <label htmlFor="editor-new-board-tiles" className="text-xs text-ink-60">
                      Who sees its tiles
                    </label>
                    <select id="editor-new-board-tiles" value={tiles} onChange={(e) => setTiles(TILE_VIEWERS.find((v) => v.who === e.target.value)?.who ?? "admin")} className={field}>
                      {TILE_VIEWERS.map(({ who, label }) => (
                        <option key={who} value={who}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </>
                )}
                <label
                  htmlFor="editor-new-board"
                  className="text-xs text-ink-60"
                >
                  New board&apos;s name
                </label>
                <div className="flex gap-1.5">
                  <input
                    id="editor-new-board"
                    value={newName}
                    maxLength={MAX_NAME}
                    aria-describedby="editor-new-board-note"
                    placeholder="Media, Infra…"
                    onChange={(e) => setNewName(e.target.value)}
                    className={field}
                  />
                  <button
                    type="submit"
                    aria-disabled={busy || undefined}
                    disabled={!newName.trim()}
                    className={small}
                  >
                    Create
                  </button>
                </div>
                <MaxLengthNote id="editor-new-board-note" value={newName} max={MAX_NAME} />
                {newError && (
                  <p role="alert" className="text-xs text-status-down">
                    {newError}
                  </p>
                )}
              </form>
            )}
            {boards.length > 1 && (
              <div className="border-t border-fg/10 pt-3">
                <button
                  type="button"
                  disabled={busy}
                  onClick={remove}
                  className={buttonClasses("danger", "sm")}
                >
                  Delete this board
                </button>
              </div>
            )}
            {error && (
              <p role="alert" className="text-xs text-status-down">
                {error}
              </p>
            )}
            <p className="text-xs text-ink-55">
              All boards are also in{" "}
              <Link
                href="/admin/boards"
                className="underline hover:text-ink-80"
              >
                Admin → Boards &amp; widgets
              </Link>
              .
            </p>
          </div>,
          document.body,
        )}
    </div>
  );
}
