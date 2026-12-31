"use client";

import { useEffect, useEffectEvent, useRef, useState, useSyncExternalStore } from "react";
import {
  isFaintIcon,
  loadIconMetadata,
  resolveIconUrl,
  resolveThemedIconUrl,
  type IconMetadata,
} from "@/lib/icons";
import { stretch, toneRange } from "@/lib/icon-range";
import { useLookPrefs } from "./PrefsProvider";

type IconProps = {
  icon: string;
  name: string;
  size?: number;
  className?: string;
  /** A preview's own filter, in place of the one the page's theme draws its
      icons with (#832). */
  filter?: string;
  /** Told when the icon couldn't be loaded and its letter shows instead. */
  onMissing?: () => void;
};

// Icon metadata (light/dark variants) is fetched once for the whole page; share
// it across every Icon so they don't each refetch.
let sharedMetadata: IconMetadata | null = null;

// The filter that stretches each icon to its own range of light (#1381), by its
// address: read once from the picture as it's drawn, and only where icons are
// in two tones. One from another site can't be read, and goes without.
const stretched = new Map<string, string | undefined>();
const waiting = new Set<() => void>();
const onRead = (told: () => void) => {
  waiting.add(told);
  return () => {
    waiting.delete(told);
  };
};
function read(img: HTMLImageElement, url: string) {
  if (stretched.has(url)) return;
  let by: string | undefined;
  try {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 32;
    const at = canvas.getContext("2d", { willReadFrequently: true });
    at?.drawImage(img, 0, 0, 32, 32);
    const range = at && toneRange(at.getImageData(0, 0, 32, 32).data);
    by = range ? stretch(range) : undefined;
  } catch {
    // Another site's, which a canvas may not be read back with.
  }
  stretched.set(url, by);
  if (by) for (const told of waiting) told();
}

export default function Icon({ icon, name, size = 28, className = "", filter, onMissing }: IconProps) {
  const { surfaceIsLight, iconsToned } = useLookPrefs();
  const [metadata, setMetadata] = useState<IconMetadata | null>(sharedMetadata);
  // Track the URLs that failed rather than a boolean, so when the icon changes
  // (e.g. editing the slug in the admin icon field) the new src is retried
  // instead of staying stuck on the fallback letter.
  const [failed, setFailed] = useState<ReadonlySet<string>>(() => new Set());
  const imgRef = useRef<HTMLImageElement>(null);

  useEffect(() => {
    if (sharedMetadata) return;
    let active = true;
    loadIconMetadata().then((m) => {
      sharedMetadata = m;
      if (active) setMetadata(m);
    });
    return () => {
      active = false;
    };
  }, []);

  // Prefer the variant that suits the current surface; before metadata loads (or
  // on failure) fall back to the base icon, which one the server draws for the
  // surface doesn't wait for (#1418). A variant the CDN refuses falls
  // back to the base icon too, and only then to the letter (#1093).
  const base = resolveIconUrl(icon);
  const themed = resolveThemedIconUrl(icon, metadata ?? {}, surfaceIsLight);
  const url = themed && !failed.has(themed) ? themed : base && !failed.has(base) ? base : null;
  const fail = (u: string) => {
    setFailed((was) => new Set(was).add(u));
    // Only the base icon's failure leaves the letter.
    if (u === base || !base || failed.has(base)) onMissing?.();
  };

  // onError alone misses a failure that completes BEFORE React hydrates: the
  // server-rendered <img> 404s (fast now that slug icons come from this app's
  // own proxy, #128), the error event fires with no listener attached, and the
  // broken-image glyph sticks. decode() settles the same way whenever it's
  // called — it rejects for an image that failed (or goes on to fail) and
  // resolves for one that rendered — so run it once per URL after mount. It
  // rejects too when the variant takes the place of one still loading, which
  // hasn't failed.
  const failNow = useEffectEvent(fail);
  const toned = filter === undefined ? iconsToned : filter.startsWith("url(");
  const by = useSyncExternalStore(
    onRead,
    () => (toned && url ? stretched.get(url) : undefined),
    () => undefined
  );
  useEffect(() => {
    const el = imgRef.current;
    if (!el || !url || !toned) return;
    let active = true;
    el.decode().then(
      () => active && read(el, url),
      () => {}
    );
    return () => {
      active = false;
    };
  }, [url, toned]);
  useEffect(() => {
    const el = imgRef.current;
    if (!el || !url) return;
    let active = true;
    el.decode().catch(() => {
      if (active && el.getAttribute("src") === url) failNow(url);
    });
    return () => {
      active = false;
    };
  }, [url]);

  if (!url) {
    return (
      <div
        className={`app-letter flex items-center justify-center rounded-lg bg-fg/10 text-ink-70 ${className}`}
        style={{ "--letter": `${size}px`, filter } as React.CSSProperties}
        aria-hidden
      >
        {name.charAt(0).toUpperCase() || "?"}
      </div>
    );
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element -- external, arbitrary-domain icon URLs aren't statically known for next/image
    <img
      ref={imgRef}
      src={url}
      alt=""
      width={size}
      height={size}
      data-faint={(metadata && isFaintIcon(url, metadata, surfaceIsLight)) || undefined}
      className={`app-icon object-contain ${className}`}
      style={filter || by ? ({ filter: filter && [by, filter].filter(Boolean).join(" "), "--icon-range": by } as React.CSSProperties) : undefined}
      onError={() => fail(url)}
    />
  );
}
