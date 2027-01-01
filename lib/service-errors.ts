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
export const NOT_JSON = "Not a JSON response";
// Of something asked of a service that it didn't answer in time: it may have
// been done all the same.
export const MAYBE_DONE = "No answer in time, and it may have been done";

// Whether that can be said of an error: the answer didn't come, after it was
// asked. Any other is an answer, or nothing was asked.
export const maybeDone = (error: string): boolean =>
  error === MAYBE_DONE || error === CONNECTION_CLOSED || error === "HTTP 504" || error.startsWith(CONNECTION_LOST) || /^(Timed out(?! connecting)|Connection dropped)/.test(error);

const NO_ANSWER = new Set([COULDNT_CONNECT, TIMED_OUT, CONNECTION_CLOSED, SESSION_CLOSED]);

// The services' own words for a sign-in they refused (lib/services/*, and
// the lighter integrations' engine, lib/services/lite.ts), and the statuses
// that mean the same from any of them. The engine's went unread, so Connect
// added a key it turned down without a word (#1131's try-out).
// So did Nginx Proxy Manager's own words, and a sign-in that can't work as
// it's typed (#1159's review).
const REFUSED =
  /^(Invalid API key|Invalid token|Login failed|Wrong email or password|NPM refused the sign-in|Sign-in refused|Unauthorized|This NPM user has |This TrueNAS signs a key in |The token ID isn't one |The secret isn't one |HTTP 40[13]$)/;

// Whether nothing came back at all, as when it's off or restarting. A name or a
// certificate that's wrong isn't that, though it can't be reached either: that's
// for someone to mend.
export const noAnswer = (error: string): boolean =>
  NO_ANSWER.has(error) || error.startsWith(CONNECTION_LOST) || /^(Timed out|Connection (refused|dropped)|(Host|Network) unreachable)/.test(error);

export type ServiceTrouble = "unreachable" | "refused" | "other";

// Whether it's the service's own answer that was wrong, an error status or
// a reply it couldn't read, rather than a check that couldn't be made ("No
// URL set") or a setting it needs (#1138's review).
export const answeredWrong = (error: string): boolean => /^HTTP \d{3}$/.test(error) || error === NOT_JSON;

// An answer that may be another in a minute: it's asked too often, or it, or
// a proxy in front of it, is down for now, or what's behind it is (#1503).
const PASSING = /\bHTTP (429|5\d\d)$|^NPM is turning sign-ins away |^[^,:]+ answers, but can't reach /;
// What isn't an answer: a check that couldn't be made, or that wants
// something the form hasn't given it.
const UNASKED = /^(No URL set|Probe failed|Set |Add |A variable is read only )| set: give (?:it|them) to CtrlCenter's container/;

// Whether what's at an address answered, but not as the service does: it's
// another one's, or a proxy's page, or its path is missing (#1159). Most
// services say so only by "HTTP 404" or a page where data should be, so it's
// anything they said that isn't one of the above.
export const answeredElsewhere = (error: string): boolean =>
  serviceTrouble(error) === "other" && !PASSING.test(error) && !UNASKED.test(error);

// Whether it says nothing of what the service was signed in to with: it
// didn't answer, or not as it does when it isn't down or asked too often.
export const notOfSignIn = (error: string): boolean => serviceTrouble(error) === "unreachable" || PASSING.test(error);

// Whether what came back says anything of the address at all.
export const wasAsked = (error: string): boolean => !UNASKED.test(error);

export function serviceTrouble(error: string): ServiceTrouble {
  // Proxmox VE's says what to do about a certificate after the reason.
  if (NO_ANSWER.has(error) || error.startsWith(CONNECTION_LOST) || isFailureReason(error.split(": ")[0])) return "unreachable";
  if (REFUSED.test(error)) return "refused";
  return "other";
}

// What an error means and what to look at, where the service's own answer
// says neither: "HTTP 500" and "Not a JSON response" gave the admin nothing
// to act on (#1136). Anything else is said as it came. For showing alone:
// what tells one failure from another reads the error itself.
const STATUS_MEANS: Record<string, string> = {
  "401": "it wants a sign-in, or turned down the one it was sent",
  "403": "it won't let this sign-in read it",
  "404": "nothing is at this address, or its version is too old to have it",
  "429": "it's being asked too often",
  "500": "an error of its own, which its logs may explain",
  "502": "a proxy in front of it answered, but it didn't",
  "503": "it's starting up, busy, or down behind a proxy",
  "504": "a proxy in front of it answered, but it didn't",
};
export function sayError(error: string): string {
  if (error === TIMED_OUT) return "Took too long to answer";
  if (error === NOT_JSON) return "Something other than its data came back, such as a sign-in page: check the address";
  const means = STATUS_MEANS[/^HTTP (\d{3})$/.exec(error)?.[1] ?? ""];
  return means ? `${error} — ${means}` : error;
}

// The same of an address just typed, as a sentence's two halves: a service
// that says so itself ("This address doesn't answer as Unraid's API: check
// it…") isn't said twice. One that wants a password the address before
// didn't is likely another's, where the service would say to add one.
export function newAddressSaid(label: string, error: string): { lead: string; why: string } {
  if (error === TIMED_OUT) return { lead: "took too long to answer", why: "" };
  if (serviceTrouble(error) === "unreachable") return { lead: "can't be reached", why: error === COULDNT_CONNECT ? "" : error };
  const wants = /^It (asks for .+?): add /.exec(error)?.[1];
  if (wants) return { lead: wants, why: `the one before didn't, so check that it's ${label}'s` };
  const own = /^Th(?:is|e) address (doesn't answer as [^:]+)(?:: (.*))?$/.exec(error);
  return own ? { lead: own[1], why: own[2] ?? "" } : { lead: `doesn't answer as ${label} does`, why: sayError(error) };
}

// A heading for it: "Sonarr can't be reached", "Sonarr refused the sign-in".
// One that's slow may be up (#1138), so it isn't said to be out of reach.
export function troubleTitle(label: string, error: string): string {
  if (error === TIMED_OUT) return `${label} took too long to answer`;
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
  if (error === TIMED_OUT) return "It took too long to answer";
  if (error.startsWith("Sign-in refused")) return `Refused the sign-in${error.slice("Sign-in refused".length)}`;
  const trouble = serviceTrouble(error);
  const lead = trouble === "unreachable" ? "Can't reach it" : trouble === "refused" ? "Refused the sign-in" : "Not working";
  return `${lead}: ${trouble === "refused" ? error : sayError(error)}`;
}
