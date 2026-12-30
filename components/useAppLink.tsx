"use client";

import { createContext, useContext, type ReactNode } from "react";
import { appLinkProps, storyPlace, type AppLinkProps, type OpenApps, type StoryPlace, type StoryPlaces } from "@/lib/open-apps";
import { useOpenApps, useOpenStories } from "./PrefsProvider";

// A kiosk's board (#548), whose links always open in a new tab: the wall's
// own page stays up behind what was opened.
const WallContext = createContext(false);
export const OnWall = ({ children }: { children: ReactNode }) => <WallContext value>{children}</WallContext>;
export const useOnWall = (): boolean => useContext(WallContext);

// Where the apps, bookmarks and searches of the web on a page open (#1407).
export function useAppsOpen(): OpenApps {
  const chosen = useOpenApps();
  return useOnWall() ? "new-tab" : chosen;
}

// What a link to an app or a bookmark carries for it: every list of them
// asks here, so none differs.
export const useAppLink = (): AppLinkProps => appLinkProps(useAppsOpen());

// And where a story's link goes (#1431).
export function useStoryPlace(story: StoryPlaces): StoryPlace | null {
  const chosen = useOpenStories();
  return storyPlace(story, chosen, useOnWall());
}

// Whether it leaves for the story's site where this reader's others open here:
// what a list marks. To someone who has them all open on their sites, or on a
// wall, it would say the same of every one.
export function useStoryLeaves(story: StoryPlaces): boolean {
  const here = useOpenStories() === "here";
  const place = useStoryPlace(story);
  return !useOnWall() && here && place !== null && "site" in place;
}
