// What an integration's error says of the service (#704): it never answered,
// it answered and turned down the key or password, or something else went
// wrong. "Can't be reached" is true of the first alone. Plain strings, so a
// client page can tell them apart; the service modules throw these same
// messages for a failed connection, or, where it can tell why, an app
// check's reason for one (lib/check-failure: "Connection refused", "Name not
// found", #916), each of them a service that wasn't reached.
import { isFailureReason } from "./check-failure";

export const COULDNT_CONNECT = "Couldn't connect";
export const TIMED_OUT = "Timed out";
export const CONNECTION_CLOSED = "Connection closed";
export const SESSION_CLOSED = "Session closed";
export const CONNECTION_LOST = "Connection lost";

const NO_ANSWER = new Set([COULDNT_CONNECT, TIMED_OUT, CONNECTION_CLOSED, SESSION_CLOSED]);

// The services' own words for a sign-in they refused (lib/services/*, and
// the lighter integrations' engine, lib/services/lite.ts), and the statuses
// that mean the same from any of them. The engine's went unread, so Connect
// added a key it turned down without a word (#1131's try-out).
const REFUSED = /^(Invalid API key|Invalid token|Login failed|NPM refused the sign-in|Sign-in refused|Unauthorized|HTTP 40[13]$)/;

export type ServiceTrouble = "unreachable" | "refused" | "other";

// Whether it's the service's own answer that was wrong, an error status or
// a reply it couldn't read, rather than a check that couldn't be made ("No
// URL set") or a setting it needs (#1138's review).
export const answeredWrong = (error: string): boolean => /^HTTP \d{3}$/.test(error) || error === "Not a JSON response";

export function serviceTrouble(error: string): ServiceTrouble {
  if (NO_ANSWER.has(error) || error.startsWith(CONNECTION_LOST) || isFailureReason(error)) return "unreachable";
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
// "Couldn't connect" says nothing "Can't reach it" doesn't: "Can't reach it:
// Couldn't connect" said it twice (#916).
// The engine's "Sign-in refused — check the API key" is said once:
// "Refused the sign-in — check the API key".
export function troubleLine(error: string | null): string {
  if (!error || error === COULDNT_CONNECT) return "Can't reach it";
  if (error.startsWith("Sign-in refused")) return `Refused the sign-in${error.slice("Sign-in refused".length)}`;
  const trouble = serviceTrouble(error);
  const lead = trouble === "unreachable" ? "Can't reach it" : trouble === "refused" ? "Refused the sign-in" : "Not working";
  return `${lead}: ${error}`;
}
