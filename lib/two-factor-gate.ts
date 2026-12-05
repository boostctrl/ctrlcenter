// Where an account that must set up two-factor may go (#449). An admin can
// require a second factor of an account; until it has one, the account
// reaches only its own page and the calls that page makes, so it can set the
// factor up (and change its password, see its sessions, confirm it's itself
// and sign out). Everything else answers as it would to a visitor, or sends
// the account back to its page.

import { ACCOUNT_PATH, OLD_ACCOUNT_PATH, accountHref } from "./account-page";

// The pages: the account's own (#638, #698, and the address it moved from),
// and signing in again.
const PAGES = [ACCOUNT_PATH, OLD_ACCOUNT_PATH, "/login", "/admin/login"];

// The APIs the account page uses.
// A passkey (#537) is a second factor too: an account held for one may add it.
// Its own display name (#581) is on the same page, and harmless to change.
const APIS = ["/api/2fa", "/api/password", "/api/sessions", "/api/reauth", "/api/login", "/api/logout", "/api/auth", "/api/passkeys", "/api/account"];

const under = (pathname: string, prefix: string) => pathname === prefix || pathname.startsWith(`${prefix}/`);

export function allowedBeforeTwoFactor(pathname: string): boolean {
  return [...PAGES, ...APIS].some((p) => under(pathname, p));
}

// Where a page request goes instead: the account's Sign-in.
export const TWO_FACTOR_SETUP_PAGE = accountHref({}, "sign-in");
