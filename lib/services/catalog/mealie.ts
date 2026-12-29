// Mealie: its API, with a long-lived API token as a bearer. Any member's
// token reads its household's statistics: the recipes and users of that
// household, and the categories and tags of its group, which the group's
// households share. Mealie 2 or later: Mealie 1 kept them on the group,
// and each answers the other's path with its web page rather than a 404,
// so an alternate path wouldn't find them. Test connection reads the same
// statistics, which need the token, so a wrong one is caught there; its
// version is only on a page open to anyone (/api/app/about) or an admin's.
import { defineLite } from "./schema";

export const mealie = defineLite({
  id: "mealie",
  label: "Mealie",
  tagline: "Recipes",
  icon: "mealie",
  group: "Household",
  intro: "The recipes in a household, the categories and tags they're sorted by, and its users.",
  placeholder: "http://192.168.1.10:9925",
  credentials: "apiKey",
  keyLabel: "API token",
  keyHint:
    "Mealie → your profile → Manage Your API Tokens → Generate (Mealie 2 or later), listed once Show advanced features is on in User Settings. Anyone in the household can make one: it reads that household's recipes.",
  images: ["mealie"],
  webPorts: [9000],
  liveMs: 300_000,
  auth: { type: "bearer" },
  requests: {
    stats: { path: "/api/households/statistics" },
  },
  probe: { from: "stats", expect: "$.totalRecipes" },
  fields: [
    { label: "Recipes", one: "Recipe", from: "stats", path: "$.totalRecipes", format: "compact", none: "No recipes yet" },
    { label: "Categories", from: "stats", path: "$.totalCategories" },
    { label: "Tags", from: "stats", path: "$.totalTags" },
    { label: "Users", from: "stats", path: "$.totalUsers" },
  ],
});
