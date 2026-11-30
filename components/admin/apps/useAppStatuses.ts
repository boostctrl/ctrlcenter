"use client";

import { useCallback, useState } from "react";
import type { AppStatus, StatusResponse } from "@/lib/status";
import { usePolling } from "@/components/usePolling";

// As often as the status checks themselves can run.
const STATUS_POLL_MS = 60_000;

// Each app's live state, by id: for the Apps list and an app's editor (#585),
// and the Checks table (#589). Polls only while the status checks are on.
export function useAppStatuses(enabled: boolean): Map<string, AppStatus> {
  const [statuses, setStatuses] = useState<Map<string, AppStatus>>(new Map());
  const load = useCallback(async (signal: AbortSignal) => {
    try {
      const res = await fetch("/api/status", { cache: "no-store", signal });
      if (!res.ok) return;
      const data = (await res.json()) as StatusResponse;
      if (!signal.aborted && Array.isArray(data?.results)) setStatuses(new Map(data.results.map((r) => [r.id, r])));
    } catch {
      // The next poll tries again.
    }
  }, []);
  usePolling(load, STATUS_POLL_MS, { enabled });
  return statuses;
}
