"use client";

import { useAccountSyncStatus } from "@/components/PrefsProvider";

// A change made here that hasn't reached the account (#1043): it couldn't
// be sent yet, or the session it was made in is over. Pinning a favorite
// offline said nothing outside My account. A quiet mark on the avatar,
// wherever the change was made; My account says what and where.
export function useUnsaved(): boolean {
  const { state } = useAccountSyncStatus();
  return state === "unsent" || state === "signed-out";
}

export const UNSAVED_WORDS = ", a change not saved to your account yet";

// At the avatar's foot, where the bell's count (top right) leaves room.
export function UnsavedMark({ on }: { on: boolean }) {
  if (!on) return null;
  return (
    <span
      aria-hidden
      data-unsaved
      className="absolute -bottom-0.5 -left-0.5 h-2.5 w-2.5 rounded-full bg-status-warning-mark ring-2 ring-[var(--background)]"
    />
  );
}
