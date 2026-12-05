// What an integration's error says of the service (#704): it never answered,
// it answered and turned down the key or password, or something else went
// wrong. "Can't be reached" is true of the first alone. Plain strings, so a
// client page can tell them apart; the service modules throw these same
// messages for a failed connection.
export const COULDNT_CONNECT = "Couldn't connect";
export const TIMED_OUT = "Timed out";
export const CONNECTION_CLOSED = "Connection closed";
export const SESSION_CLOSED = "Session closed";
export const CONNECTION_LOST = "Connection lost";

const NO_ANSWER = new Set([COULDNT_CONNECT, TIMED_OUT, CONNECTION_CLOSED, SESSION_CLOSED]);

// The services' own words for a sign-in they refused (lib/services/*), and
// the statuses that mean the same from any of them.
const REFUSED = /^(Invalid API key|Invalid token|Login failed|NPM refused the sign-in|Unauthorized|HTTP 40[13]$)/;

export type ServiceTrouble = "unreachable" | "refused" | "other";

export function serviceTrouble(error: string): ServiceTrouble {
  if (NO_ANSWER.has(error) || error.startsWith(CONNECTION_LOST)) return "unreachable";
  if (REFUSED.test(error)) return "refused";
  return "other";
}

// A heading for it: "Sonarr can't be reached", "Sonarr refused the sign-in".
export function troubleTitle(label: string, error: string): string {
  const trouble = serviceTrouble(error);
  return trouble === "unreachable"
    ? `${label} can't be reached`
    : trouble === "refused"
      ? `${label} refused the sign-in`
      : `${label} isn't working`;
}

// The same as a line under the service's name, in the Integrations deck's
// list of what's wrong: "Refused the sign-in: Invalid API key".
export function troubleLine(error: string | null): string {
  if (!error) return "Can't reach it";
  const trouble = serviceTrouble(error);
  const lead = trouble === "unreachable" ? "Can't reach it" : trouble === "refused" ? "Refused the sign-in" : "Not working";
  return `${lead}: ${error}`;
}
