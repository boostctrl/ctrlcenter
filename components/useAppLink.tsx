"use client";

import { createContext, useContext, type ReactNode } from "react";
import { appLinkProps, type AppLinkProps, type OpenApps } from "@/lib/open-apps";
import { useOpenApps } from "./PrefsProvider";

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
