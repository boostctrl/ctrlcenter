"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { replaceAddress } from "@/lib/replace-address";
import { askedRange, type StatusRangeKey } from "@/lib/status";

const RANGE_PARAM = "range";

// The range its address asks for, for a link to carry on: "" when it asks
// for none, which is the site's own.
export function useRangeQuery(): string {
  const asked = askedRange(useSearchParams()?.get(RANGE_PARAM));
  return asked ? `?${RANGE_PARAM}=${asked}` : "";
}

// The range a Status page is over (#1256): its address's (`?range=`, as a
// status card's row and foot open it), or `standard`, the site's. One picked
// goes into the address, so a reload keeps it, and Back from an app's page.
export function useStatusRange(standard: StatusRangeKey): [StatusRangeKey, (range: StatusRangeKey) => void] {
  const asked = askedRange(useSearchParams()?.get(RANGE_PARAM));
  const [range, setRange] = useState(asked ?? standard);
  // The address changed under it: the bar's Status, pressed on Status.
  const [was, setWas] = useState(asked);
  if (was !== asked) {
    setWas(asked);
    setRange(asked ?? standard);
  }
  const pick = (picked: StatusRangeKey) => {
    setRange(picked);
    const url = new URL(window.location.href);
    if (picked === standard) url.searchParams.delete(RANGE_PARAM);
    else url.searchParams.set(RANGE_PARAM, picked);
    replaceAddress(url.pathname + url.search + url.hash);
  };
  return [range, pick];
}
