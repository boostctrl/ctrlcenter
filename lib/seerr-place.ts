import type { SeerrWent } from "./services/seerr";

// Where a Seerr request goes, in words (#985): for its page, the search and
// Seerr's own answers.

// "Radarr 4K (Ultra-HD)".
export const placeOf = (server: string, profile?: string) => (profile ? `${server} (${profile})` : server);

// Where one just approved went, after what says that it was. Nothing where
// Seerr didn't say.
export const wentSaid = (went: SeerrWent | undefined): string =>
  went?.server ? ` It goes to ${placeOf(went.server, went.profile)}.` : went?.nowhere ? " It goes nowhere: Seerr has no default server for it." : "";
