"use client";

// How an app is, as its card and a phone's favorite show it: the mark of its
// own check and of what its integration says of itself, and that in words.
import { useAppFigures } from "./AppFigures";
import { useCustomize } from "./Customize";
import { useAppMark, useBoardStatusStyle, withIntegration, type AppMark } from "./StatusProvider";
import { STATE_WORDS } from "@/lib/status-style";
import type { AppFigures, AppFiguresRead } from "@/lib/widgets/app-figures";

export type AppState = {
  service: AppFigures | undefined;
  // None while customizing: the pin takes the dot's corner (#642), and a
  // dashed line is a hidden app's.
  mark: AppMark | null;
  // Why it isn't simply up: "Down", or what its integration says, `theirs`
  // (#1486).
  says: string | null;
  theirs: boolean;
};

export function useAppState(id: string, read: AppFiguresRead | undefined): AppState {
  const { on: customizing } = useCustomize();
  const own = useAppMark(id);
  const service = useAppFigures(read);
  const mark = withIntegration(own, service?.mark, useBoardStatusStyle());
  if (customizing || !mark || mark.state === "up") return { service, mark: customizing ? null : mark, says: null, theirs: false };
  const theirs = mark.state === "warning" ? service?.mark : undefined;
  return { service, mark, says: theirs ? (theirs.why ?? theirs.word) : STATE_WORDS[mark.state], theirs: theirs !== undefined };
}
