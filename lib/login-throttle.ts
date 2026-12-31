import { peekRateLimit, rateLimit, refundRateLimit, type RateLimitResult } from "./rate-limit";

// The budgets sign-in, the step-up confirmation and the password change share
// (#158, #392). Each route also throttles per client (clientKey), which stops
// one source; the global counters here stop a run spread over many.

export const WINDOW_MS = 5 * 60 * 1000;
// Attempts one client gets per window before its lockout (escalating, #369).
export const PER_CLIENT_MAX_ATTEMPTS = 5;

// Wrong passwords from every address together. Charged, and enforced, only
// after a wrong password: a correct one never touches it, so a stranger can't
// spend it to lock the real admin out of login (#158).
const GLOBAL_PASSWORD_KEY = "login:global";
export const GLOBAL_MAX_ATTEMPTS = 50;

// Wrong authentication codes at sign-in, from every address together. Only a
// caller who has the password reaches the code check there, so only such a
// caller can spend this. Once it's spent, code checks pause for the window (longer each time,
// like a client lockout) rather than letting the six digits be worked through
// from many addresses at the password-hashing rate.
const GLOBAL_CODE_KEY = "login:global-totp";
export const GLOBAL_CODE_MAX_ATTEMPTS = 20;

// Charge one wrong password; `allowed: false` means the shared budget is spent
// and the caller answers 429.
export function chargeWrongPassword(): RateLimitResult {
  return rateLimit(GLOBAL_PASSWORD_KEY, GLOBAL_MAX_ATTEMPTS, WINDOW_MS);
}

// Wrong passwords for one account from every address together (#423): a
// guessing run spread over many addresses is bounded per account, not only
// by the shared budget above, and locks that account's guesses out longer
// each time. Charged only after a wrong password, like the shared budget, so
// it can't be spent to keep the account's owner out.
export const PER_ACCOUNT_MAX_ATTEMPTS = 40;
export function chargeWrongPasswordFor(account: string): RateLimitResult {
  return rateLimit(`login:account:${account}`, PER_ACCOUNT_MAX_ATTEMPTS, WINDOW_MS, { escalate: true });
}

// Charge one wrong code. True when this one used the budget up: the moment to
// say so, once.
export function chargeWrongCode(): boolean {
  const r = rateLimit(GLOBAL_CODE_KEY, GLOBAL_CODE_MAX_ATTEMPTS, WINDOW_MS, { escalate: true });
  return r.allowed && r.remaining === 0;
}

// Wrong codes typed by somebody signed in, per session (lib/confirm-code.ts),
// which ends at the last of them. Not sign-in's budget: a session needs no
// password to type one, and any member's would have paused everybody's
// sign-in. Charged before the code is looked at and given back for a right
// one, so many sent at once get no more tries than one after another.
export const PER_SESSION_CODE_ATTEMPTS = 10;
const DAY_MS = 24 * 60 * 60 * 1000;
const sessionCodesKey = (session: string) => `confirm:codes:${session}`;
export const chargeSessionCode = (session: string): RateLimitResult => rateLimit(sessionCodesKey(session), PER_SESSION_CODE_ATTEMPTS, DAY_MS);
export const sessionCodesLeft = (session: string): number => peekRateLimit(sessionCodesKey(session), PER_SESSION_CODE_ATTEMPTS).remaining;
export const refundSessionCode = (session: string): void => refundRateLimit(sessionCodesKey(session));

// Seconds until code checks resume; 0 while they're running.
export function codeChecksPausedFor(): number {
  const r = peekRateLimit(GLOBAL_CODE_KEY, GLOBAL_CODE_MAX_ATTEMPTS);
  return r.allowed ? 0 : r.retryAfterSeconds;
}
