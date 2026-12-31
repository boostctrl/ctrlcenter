"use client";

import { useEffect, useRef } from "react";
import { useSearchParams } from "next/navigation";
import { replaceAddress } from "@/lib/replace-address";

// What an address asks of the page it opens, or of one that's open already:
// `?group=` from the admin search, say (#1536). Done once, and taken off the
// address, so the same can be asked for again. `names` is a constant.
export function useAsked(names: readonly string[], act: (asked: URLSearchParams) => void): void {
  const address = useSearchParams()?.toString() ?? "";
  const latest = useRef(act);
  useEffect(() => {
    latest.current = act;
  });
  useEffect(() => {
    const at = new URL(window.location.href);
    if (!names.some((n) => at.searchParams.has(n))) return;
    const asked = new URLSearchParams(at.search);
    for (const n of names) at.searchParams.delete(n);
    replaceAddress(at.pathname + at.search + at.hash);
    latest.current(asked);
  }, [address, names]);
}
