// Where an app, a bookmark or a search of the web opens (#1407): the site's
// (settings.openApps), or the one a visitor chose in Preferences. A kiosk
// keeps to a new tab, whatever is chosen: the wall's own page stays up.
export const OPEN_APPS = ["new-tab", "same-tab"] as const;
export type OpenApps = (typeof OPEN_APPS)[number];
export const OPEN_APPS_NAMES: Record<OpenApps, string> = { "new-tab": "A new tab", "same-tab": "The same tab" };

// What the link itself carries. An app is never told where it was opened
// from, either way.
export type AppLinkProps = { target?: "_blank"; rel: "noreferrer" };
export const appLinkProps = (open: OpenApps): AppLinkProps => (open === "same-tab" ? { rel: "noreferrer" } : { target: "_blank", rel: "noreferrer" });

// Opens an address as a press on such a link does, for what has no link of
// its own to press: a result the search's Enter goes to.
export function openApp(href: string, open: OpenApps): void {
  if (open === "new-tab") window.open(href, "_blank", "noopener,noreferrer");
  else Object.assign(document.createElement("a"), { href, ...appLinkProps(open) }).click();
}
