// The icon sets an app, a bookmark, a group or a board can take its icon from
// (#1418), and how an icon's name says which: a plain name is one of
// dashboard-icons', and the others' start with the letters below, which other
// dashboards' files use for them too ("mdi-printer", "sh-plex").
//
// Each set's licence was read at its source, the package and the project:
//   - dashboard-icons: Apache 2.0, its LICENSE.
//   - selfh.st/icons: Creative Commons Attribution 4.0, its LICENSE.
//   - Material Design Icons: Apache 2.0. Pictogrammers' licence page leaves
//     out the icons in its "Brand / Logo" category, which it's removing, so
//     those and the ones it has deprecated aren't offered or served
//     (scripts/icon-facts.mjs drops them from lib/material-icons/names.json).
// Simple Icons isn't one of them: its DISCLAIMER says the CC0 of the
// collection doesn't mean its icons are CC0, and that most have no licence
// recorded. A "si-" name from another dashboard's file finds the icon of the
// same thing in these sets instead (lib/discovery.ts labelIcon).

export type IconSetId = "dashboard-icons" | "selfhst" | "mdi";

export type IconSet = {
  id: IconSetId;
  prefix: string;
  name: string;
  // Whose it is, where it's from and under what, shown with its icons.
  by: string;
  home: string;
  licence: string;
  licenceUrl: string;
};

export const ICON_SETS: readonly IconSet[] = [
  {
    id: "dashboard-icons",
    prefix: "",
    name: "Dashboard Icons",
    by: "Homarr Labs",
    home: "https://github.com/homarr-labs/dashboard-icons",
    licence: "Apache 2.0",
    licenceUrl: "https://www.apache.org/licenses/LICENSE-2.0",
  },
  {
    id: "selfhst",
    prefix: "sh-",
    name: "selfh.st/icons",
    by: "selfh.st",
    home: "https://github.com/selfhst/icons",
    licence: "CC BY 4.0",
    licenceUrl: "https://creativecommons.org/licenses/by/4.0/",
  },
  {
    id: "mdi",
    prefix: "mdi-",
    name: "Material Design Icons",
    by: "Pictogrammers",
    home: "https://github.com/Templarian/MaterialDesign",
    licence: "Apache 2.0",
    licenceUrl: "https://www.apache.org/licenses/LICENSE-2.0",
  },
];

// The version whose icons are served, the one names.json was made from.
export const MATERIAL_VERSION = "7.4.47";

// A name with its set's letters as they're written here: Home Assistant has a
// colon after them ("mdi:printer").
export const dashedSet = (name: string): string => name.replace(/^(mdi|sh|si):/i, "$1-");

// An icon's name as it's stored, taken apart: its set, and its name there.
export function inSet(slug: string): { set: IconSetId; name: string } {
  const set = ICON_SETS.find((s) => s.prefix && slug.startsWith(s.prefix)) ?? ICON_SETS[0];
  return { set: set.id, name: slug.slice(set.prefix.length) };
}

// Whether a set's icons are drawn for the card they're on, by the server: one
// color each (Material's), or a pale and a dark file beside the first
// (selfh.st's). Its address says which card.
export const drawnForCard = (slug: string): boolean => inSet(slug).set !== "dashboard-icons";
