"use client";

import { useEffect, useRef, useState } from "react";
import {
  BUNDLED_BACKGROUNDS,
  MAX_WALLPAPER_BLUR,
  WALLPAPER_FITS,
  fitAfterLeavingBundled,
  isWallpaperSrc,
  type BundledBackground,
  type Wallpaper,
  type WallpaperFit,
} from "@/lib/theme";
import { buttonClasses } from "@/lib/buttons";
import { ChipGroup } from "../ChipGroup";
import { focusWhereLost } from "../focusWhereLost";
import { OptionCard, OptionGrid } from "./OptionCard";
import { Slider } from "./Slider";

// A picture on this site, its address copied whole, as its path: one served
// over plain http on a home network is no https address, and loads (#1292).
const onThisSite = (src: string): string => {
  const own = `${window.location.origin}/`;
  return src.toLowerCase().startsWith(own) ? src.slice(own.length - 1) : src;
};

// Whether what's typed is a color, by any of its names in CSS.
const isColor = (typed: string) => /^#?([\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.test(typed) || (typeof CSS !== "undefined" && !!CSS.supports?.("color", typed));

// How long after the last key an address is looked at, and how long a picture
// may take before it's said to be on its way (#1480).
const PAUSE_MS = 900;
const SLOW_MS = 500;

const LET_GO = ["mouseup", "dragend", "pointercancel"] as const;

// Whether a mouse button, or a finger as it's tapped, is down.
function useMouseDown() {
  const down = useRef(false);
  useEffect(() => {
    const press = () => void (down.current = true);
    const release = () => void (down.current = false);
    window.addEventListener("mousedown", press, true);
    for (const e of LET_GO) window.addEventListener(e, release, true);
    return () => {
      window.removeEventListener("mousedown", press, true);
      for (const e of LET_GO) window.removeEventListener(e, release, true);
    };
  }, []);
  return down;
}

function onceLetGo(then: () => void) {
  const go = () => {
    for (const e of LET_GO) window.removeEventListener(e, go, true);
    then();
  };
  for (const e of LET_GO) window.addEventListener(e, go, true);
}

// The wallpaper controls (#333), shared by the theme builder's Scene tab, the
// admin pack editor and Settings → General. In the order a choice is made: a
// row of tiles — None, then the bundled backgrounds (#348) — an image of your
// own (an address typed, or for an admin, uploaded), and once there is one,
// blur, dim and fit. `value` null means no wallpaper; the None tile is how it
// is removed. The address commits on blur or Enter, not per keystroke, so the
// page doesn't fetch every partial URL.
export function WallpaperFields({
  value,
  onChange,
  idPrefix,
  canUpload = false,
  compact = false,
}: {
  value: Wallpaper | null;
  onChange: (wallpaper: Wallpaper | null) => void;
  idPrefix: string;
  canUpload?: boolean;
  compact?: boolean;
}) {
  // The address box holds an image of your own — a typed address or an
  // upload — never a bundled pattern's path: the Pattern row shows that
  // choice, and typing an address here replaces it.
  const ownSrc = (v: Wallpaper | null) =>
    v && !BUNDLED_BACKGROUNDS.some((b) => b.src === v.src) ? v.src : "";
  const [src, setSrc] = useState(ownSrc(value));
  const [srcError, setSrcError] = useState<string | null>(null);
  // An address that's whole by the look of it, not taken yet: Enter does.
  const [ready, setReady] = useState(false);
  const pause = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(pause.current), []);
  const forgetPause = () => {
    clearTimeout(pause.current);
    setReady(false);
  };
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  // Both messages go whenever the source changes, whichever way: a failed
  // upload's error has nothing to say about the bundled pattern or address
  // picked after it.
  const clearErrors = () => {
    forgetPause();
    setSrcError(null);
    setUploadError(null);
  };
  // Follow an outside change (a theme restored, a pack applied) into the box.
  const outside = ownSrc(value);
  const lastOutside = useRef(outside);
  useEffect(() => {
    if (lastOutside.current !== outside) {
      lastOutside.current = outside;
      clearTimeout(pause.current);
      setSrc(outside);
      setReady(false);
      setSrcError(null);
      setUploadError(null);
    }
  }, [outside]);

  // One whose picture can't be fetched shows nothing, and nothing said so
  // (#1393): a wrong address, a site that's gone, one that isn't an image.
  // Asked for as the page itself asks for it.
  const [dead, setDead] = useState<string | null>(null);
  // One that takes its time, so far (#1480).
  const [slow, setSlow] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!outside) return;
    const picture = new Image();
    const waiting = setTimeout(() => setSlow(outside), SLOW_MS);
    const arrived = () => {
      clearTimeout(waiting);
      setSlow(null);
    };
    picture.onload = () => {
      arrived();
      setDead(null);
    };
    picture.onerror = () => {
      arrived();
      // Blur, Dim and Fit go: the keyboard on one goes to the address, which
      // says why.
      if (root.current?.contains(document.activeElement)) focusWhereLost(() => box.current);
      setDead(outside);
    };
    picture.src = outside;
    return () => {
      arrived();
      picture.onload = picture.onerror = null;
    };
  }, [outside]);
  const notLoading = !!outside && dead === outside;
  const loading = !!outside && slow === outside && !notLoading;

  const wp: Wallpaper = value ?? { src: "", blur: 0, dim: 0, fit: "cover" };
  // What's wrong with what's typed, if anything.
  const wrongWith = (next: string): string | null =>
    isWallpaperSrc(next)
      ? null
      : isColor(next)
        ? "That's a color, not a picture. For a plain background, pick None above and set Background among the theme's colors."
        : `Use an https:// image address${canUpload ? ", an upload" : ""} or a bundled pattern above.`;
  // Said at a pause in the typing (#1480): it came only on Enter, or on leaving
  // the box. Not of the start of an address, which is no mistake yet.
  const typeSrc = (typed: string) => {
    setSrc(typed);
    clearErrors();
    const next = onThisSite(typed.trim());
    if (!next || next === value?.src || ["https://", `${window.location.origin}/`].some((start) => start.startsWith(next.toLowerCase()))) return;
    pause.current = setTimeout(() => {
      const wrong = wrongWith(next);
      setSrcError(wrong);
      setReady(!wrong);
    }, PAUSE_MS);
  };
  const commitSrc = () => {
    forgetPause();
    const next = onThisSite(src.trim());
    if (!next) {
      setSrcError(null);
      // An emptied box removes an image of your own; a pattern picked in the
      // row above was never in the box, so it stays.
      if (value && ownSrc(value)) {
        clearErrors();
        onChange(null);
      }
      return;
    }
    const wrong = wrongWith(next);
    setSrcError(wrong);
    if (wrong) return;
    if (next !== value?.src) {
      clearErrors();
      onChange({ ...wp, src: next, fit: fitAfterLeavingBundled(value) });
    }
  };
  // Left by a press on something else, it goes in as that's let go: Blur, Dim
  // and Fit came in under the pointer, and moved Save as my theme out from
  // under it (#1393's try-out).
  const pressing = useMouseDown();
  const leaveSrc = () => (pressing.current ? onceLetGo(commitSrc) : commitSrc());
  const patch = (p: Partial<Wallpaper>) => {
    if (!value) return;
    onChange({ ...value, ...p });
  };
  // A bundled background keeps the blur and dim and takes the fit it was
  // drawn for, and empties the address box. Moving on to an address or an
  // upload gives that fit back (fitAfterLeavingBundled).
  const pickBundled = (b: BundledBackground) => {
    setSrc("");
    clearErrors();
    if (b.src !== value?.src) onChange({ ...wp, src: b.src, fit: b.fit });
  };
  const pickNone = () => {
    setSrc("");
    clearErrors();
    if (value) onChange(null);
  };

  async function handleUpload(file: File) {
    setUploading(true);
    setUploadError(null);
    try {
      const body = new FormData();
      body.append("file", file);
      const res = await fetch("/api/wallpapers", { method: "POST", body });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error || "Upload failed");
      setSrc(data.url);
      setSrcError(null);
      onChange({ ...wp, src: data.url, fit: fitAfterLeavingBundled(value) });
    } catch (e) {
      setUploadError(e instanceof Error ? e.message : "Upload failed");
    } finally {
      setUploading(false);
    }
  }

  const labelClass = compact ? "text-xs text-ink-60" : "text-xs font-medium text-ink-55 md:text-[length:calc(11px*var(--text-grow))]";
  const tileClass = `block w-full overflow-hidden rounded-md ring-1 ring-fg/10 ${compact ? "h-6" : "h-10"}`;
  const bundled = BUNDLED_BACKGROUNDS.find((b) => b.src === value?.src);
  const srcId = `${idPrefix}-src`;
  return (
    <div ref={root} className={compact ? "space-y-2" : "grid grid-cols-1 gap-x-6 gap-y-3 @[28rem]:grid-cols-2"}>
      {/* None and the bundled backgrounds (#348): patterns shipped with the
          app, so a wallpaper needs no address or upload. The row is sized by
          its own width, not the viewport: the tile's name is its only
          visible identifier in compact mode, and six across needs about
          42rem for the names to fit, three across about 18rem, so inside a
          narrower box — a pack card in the Themes tab — the six wrap as two
          rows of three (or three of two) instead of truncating. */}
      <div className={`@container ${compact ? "space-y-1" : "space-y-1 @[28rem]:col-span-2"}`}>
        <span id={`${idPrefix}-bundled`} className={`block ${labelClass}`}>
          Pattern
        </span>
        <OptionGrid labelledBy={`${idPrefix}-bundled`} className="grid grid-cols-2 gap-2 @2xs:grid-cols-3 @2xl:grid-cols-6">
          <OptionCard
            selected={!value}
            onClick={pickNone}
            name="None"
            desc={compact ? undefined : "The scene alone"}
            title="No wallpaper"
          >
            <span className={tileClass} style={{ backgroundColor: "var(--background)" }} aria-hidden />
          </OptionCard>
          {BUNDLED_BACKGROUNDS.map((b) => (
            <OptionCard
              key={b.id}
              selected={value?.src === b.src}
              onClick={() => pickBundled(b)}
              name={b.name}
              desc={compact ? undefined : b.description}
              title={b.description}
            >
              <span
                className={tileClass}
                style={{
                  backgroundColor: "var(--background)",
                  backgroundImage: `url("${b.src}")`,
                  backgroundSize: b.fit === "tile" ? "auto" : "cover",
                  backgroundRepeat: b.fit === "tile" ? "repeat" : "no-repeat",
                }}
                aria-hidden
              />
            </OptionCard>
          ))}
        </OptionGrid>
      </div>
      <div className={compact ? "space-y-1" : "space-y-1 @[28rem]:col-span-2"}>
        <label htmlFor={srcId} className={labelClass}>
          Your own image
        </label>
        <div className="flex gap-2">
          <input
            ref={box}
            id={srcId}
            type="url"
            value={src}
            onChange={(e) => typeSrc(e.target.value)}
            onBlur={leaveSrc}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                commitSrc();
              }
            }}
            placeholder="https://…"
            spellCheck={false}
            // What's in the box goes in on leaving it, and only if it's an
            // image's address: till then it's a draft a load of the page
            // would lose, inside settings that save themselves
            // (whenFree.ts).
            data-text-kept={src.trim() !== ownSrc(value) ? "false" : undefined}
            aria-invalid={srcError ? true : undefined}
            aria-describedby={srcError ? `${srcId}-error` : ready || loading ? `${srcId}-note` : notLoading ? `${srcId}-dead` : `${srcId}-desc`}
            className="accent-focus min-w-0 flex-1 rounded-lg border border-fg/10 bg-fg/5 px-2.5 py-1.5 text-xs text-fg outline-none transition-colors placeholder:text-ink-40"
          />
          {canUpload && (
            <>
              <input
                ref={fileInput}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="sr-only"
                tabIndex={-1}
                aria-hidden
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleUpload(f);
                  e.target.value = "";
                }}
              />
              <button
                type="button"
                onClick={() => fileInput.current?.click()}
                disabled={uploading}
                className={buttonClasses("ghost", "sm")}
              >
                {uploading ? "Uploading…" : "Upload"}
              </button>
            </>
          )}
        </div>
        {srcError ? (
          <p id={`${srcId}-error`} role="alert" className="text-xs text-status-down">
            {srcError}
          </p>
        ) : uploadError ? (
          <p role="alert" className="text-xs text-status-down">
            {uploadError}
          </p>
        ) : ready || loading ? (
          <p id={`${srcId}-note`} role="status" className="text-xs text-ink-60">
            {ready ? "Press Enter, or leave the box, to use this address." : "Loading the picture…"}
          </p>
        ) : notLoading ? (
          <p id={`${srcId}-dead`} role="alert" className="text-xs text-status-warning-text">
            No picture loads from that address, so there&apos;s none behind the page. Check it, or that the site is up.
          </p>
        ) : (
          !compact && (
            <p id={`${srcId}-desc`} className="text-xs text-ink-40 md:text-[length:calc(11px*var(--text-grow))]">
              A web address{canUpload ? ", or a PNG, JPEG or WebP upload up to 4 MB" : ""}
              {bundled ? ` — replaces the ${bundled.name} pattern` : ""}.
            </p>
          )
        )}
      </div>
      {/* Not for one that isn't there (#1480). */}
      {value && !notLoading && (
        <>
          <div className="space-y-1">
            <div className="flex items-baseline justify-between gap-2">
              <label htmlFor={`${idPrefix}-blur`} className={labelClass}>
                Blur
              </label>
              <output htmlFor={`${idPrefix}-blur`} className="font-mono text-xs text-ink-40 tabular-nums md:text-[length:calc(11px*var(--text-grow))]">
                {wp.blur}px
              </output>
            </div>
            <Slider
              id={`${idPrefix}-blur`}
              min={0}
              max={MAX_WALLPAPER_BLUR}
              step={2}
              value={wp.blur}
              onChange={(e) => patch({ blur: Number(e.target.value) })}
            />
          </div>
          <div className="space-y-1">
            <div className="flex items-baseline justify-between gap-2">
              <label htmlFor={`${idPrefix}-dim`} className={labelClass}>
                Dim
              </label>
              <output htmlFor={`${idPrefix}-dim`} className="font-mono text-xs text-ink-40 tabular-nums md:text-[length:calc(11px*var(--text-grow))]">
                {wp.dim}%
              </output>
            </div>
            <Slider
              id={`${idPrefix}-dim`}
              min={0}
              max={100}
              step={5}
              value={wp.dim}
              onChange={(e) => patch({ dim: Number(e.target.value) })}
            />
            {!compact && (
              <p className="text-xs text-ink-40 md:text-[length:calc(11px*var(--text-grow))]">Fades the image toward the page color so cards stay readable.</p>
            )}
          </div>
          <div className={compact ? "space-y-1" : "space-y-1 @[28rem]:col-span-2"}>
            <span id={`${idPrefix}-fit`} className={`block ${labelClass}`}>
              Fit
            </span>
            <ChipGroup
              label="Wallpaper fit"
              size="xs"
              fit
              options={WALLPAPER_FITS.map((f) => ({ value: f.id, label: f.name }))}
              value={wp.fit}
              onChange={(fit: WallpaperFit) => patch({ fit })}
            />
          </div>
        </>
      )}
    </div>
  );
}
