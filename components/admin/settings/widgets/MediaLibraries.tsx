"use client";

import { useId, useState } from "react";
import { buttonClasses } from "@/lib/buttons";
import { listNames } from "@/lib/status";
import type { LeftOutLibrary } from "@/lib/schema/media";
import { apiErrorMessage } from "../../apiError";

type Library = { id: string; name: string };

// Which of a Plex's or a Jellyfin's libraries feed the Media page (#1151):
// all of them, less those left out here, as one of home videos may be. What's
// left out is kept by its id with its name, so it's said without asking the
// server, and one that's since gone from it can still be put back.
export default function MediaLibraries({
  integration,
  name,
  never,
  leftOut,
  onChange,
}: {
  integration: string;
  name: string;
  // The kinds of library that aren't listed, as nothing in them ever shows.
  never: string;
  leftOut: LeftOutLibrary[];
  onChange: (leftOut: LeftOutLibrary[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [found, setFound] = useState<Library[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const id = useId();
  const load = async () => {
    setError(null);
    try {
      const res = await fetch(`/api/media/libraries?integration=${encodeURIComponent(integration)}`);
      if (res.ok) setFound(((await res.json()) as { libraries: Library[] }).libraries);
      else setError(apiErrorMessage(await res.json().catch(() => null), "Couldn't read its libraries"));
    } catch {
      setError("Couldn't read its libraries");
    }
  };
  const gone = leftOut.filter((l) => found && !found.some((f) => f.id === l.library));
  const rows = [...(found ?? []).map((f) => ({ ...f, gone: false })), ...gone.map((l) => ({ id: l.library, name: l.name || "A library", gone: true }))];
  const out = new Set(leftOut.map((l) => l.library));
  const none = found !== null && found.length > 0 && found.every((f) => out.has(f.id));
  const names = leftOut.map((l) => found?.find((f) => f.id === l.library)?.name ?? (l.name || "a library"));
  return (
    <div className="-mt-1 flex flex-col gap-2 border-l border-fg/10 pl-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <p className="text-xs text-ink-60 [overflow-wrap:anywhere]">{leftOut.length === 0 ? "Every library of films and shows." : none ? "None of its libraries, so nothing from it shows." : `Leaves out ${listNames(names)}.`}</p>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={id}
          aria-label={`Choose libraries on ${name}`}
          onClick={() => {
            setOpen(!open);
            if (!open && !found) void load();
          }}
          className={`inline-flex items-center gap-1.5 ${buttonClasses("ghost", "sm")}`}
        >
          Choose libraries
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden className={`shrink-0 transition-transform ${open ? "rotate-180" : ""}`}>
            <path d="m6 9 6 6 6-6" />
          </svg>
        </button>
      </div>
      <div id={id} hidden={!open}>
        {error ? (
          <p role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-70">
            {error}.
            <button type="button" onClick={() => void load()} className={buttonClasses("ghost", "sm")}>
              Try again
            </button>
          </p>
        ) : !found ? (
          <p role="status" className="text-xs text-ink-60">
            Reading its libraries…
          </p>
        ) : rows.length === 0 ? (
          <p className="text-xs text-ink-60">It has no library of films or shows.</p>
        ) : (
          <>
            <ul aria-label={`Libraries on ${name}`} className="flex flex-col">
              {rows.map((l) => (
                <li key={l.id}>
                  <label className="flex cursor-pointer items-center gap-2 py-1 text-sm text-ink-80 max-md:min-h-11 pointer-coarse:min-h-11">
                    <input
                      type="checkbox"
                      checked={!out.has(l.id)}
                      onChange={(e) => onChange(e.target.checked ? leftOut.filter((x) => x.library !== l.id) : [...leftOut, { integration, library: l.id, name: l.name }])}
                      className="accent-focus h-4 w-4 shrink-0"
                    />
                    <span className="min-w-0 [overflow-wrap:anywhere]">
                      {l.name} {l.gone && <span className="text-ink-60">(no longer there)</span>}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
            <p className="mt-1 text-xs text-ink-60">Its {never} never show here.</p>
          </>
        )}
      </div>
    </div>
  );
}
