// What each kind of viewer sees with the permission sets as they come
// (#1183), for tests: `media` is who the Media page is set to be for.
import { accessOf, type Access } from "../permissions";
import type { Viewing, Who } from "../visibility";

export const seenBy = (viewer: Viewing | null, media: "members" | "everyone" = "members"): Access => accessOf({ auth: { permissions: undefined }, settings: { media: { who: media } } }, viewer);

export const asWho = (who: Who, media?: "members" | "everyone"): Access =>
  seenBy(who === "visitor" ? null : { account: { id: who, groups: [] }, isAdmin: who === "admin" }, media);
