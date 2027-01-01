import { NextResponse, type NextRequest } from "next/server";
import { viewerOf } from "./api-auth";
import { passwordConfigured } from "./accounts";
import { readConfigInternal } from "./config";
import { passkeysHere } from "./passkeys";
import { tokenActionRoute } from "./token-routes";
import type { AuthConfig } from "./schema/auth";

// Step-up re-authentication (#366). A signed-in session is enough for
// ordinary admin work, but the actions a stolen session could do the most
// harm with — changing the password, turning the second factor off,
// re-pointing where a credential is sent (an integration; an API widget, a
// calendar or an email channel's server, see lib/reauth-targets.ts, #378),
// exporting secrets, restoring a backup, the destructive dashboard actions —
// also need the credentials to have been
// re-proved recently: at sign-in, or through POST /api/reauth since. The
// admin UI answers the 403 below with a "Confirm it's you" dialog, which says
// what it's for (`what`, #960), and retries.
export const REAUTH_WINDOW_MS = 10 * 60 * 1000;
// For what gives a way past the second factor (#915), a confirmation made for
// it: long enough for the retry the dialog sends, and no more.
export const FRESH_AUTH_MS = 60 * 1000;

export type RecentAuth =
  | { ok: true; sessionId: string }
  | { ok: false; response: NextResponse };

// Whether the request's session proved its credentials within the window.
// No live session → 401; one whose proof is stale → 403 with
// `reauthRequired`, the signal the UI acts on. Any account's session counts
// (#423): a member confirms its own password for its own changes, and the
// admin-only routes check the role before they get here. `auth` is the
// fast path callers that already read the config take (see isAdminRequest).
export async function requireRecentAuth(
  request: NextRequest,
  // What's being confirmed, as the start of the dialog's sentence: "Restoring
  // a backup" (needs a code from your authenticator).
  what: string,
  auth?: AuthConfig,
  now = Date.now(),
  within = REAUTH_WINDOW_MS
): Promise<RecentAuth> {
  const viewer = await viewerOf(request, auth);
  if (!viewer) {
    return { ok: false, response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  }
  const { session } = viewer;
  const sessionId = session.id;
  // A token (#538) has no password to re-prove: one with the actions scope
  // is the credential for the actions it may take, and confirms nothing
  // else.
  if (viewer.token) {
    return viewer.token.scope === "actions" && tokenActionRoute(request.method, request.nextUrl.pathname)
      ? { ok: true, sessionId }
      : { ok: false, response: NextResponse.json({ error: "A token can't confirm this" }, { status: 403 }) };
  }
  if (now - session.reauthAt > within) {
    // A session from a provider (#504) can confirm there instead: the
    // dialog offers it by name. An account with a passkey for this address
    // can confirm with it (#676). With either on offer, the password is
    // offered only when the account has one (an account the provider made
    // has none). With an authenticator, the provider is offered only where
    // it asks for a second factor, as the admin says it does or as it said of
    // this session: its code is asked for otherwise, as at sign-in.
    const o = session.via === "oidc" ? (await readConfigInternal()).settings.signIn.oidc : null;
    const provider = o?.enabled && (!viewer.account.totp.enabled || o.enforcesTwoFactor || session.twoFactor) ? o.label.trim() || "single sign-on" : null;
    const passkey = passkeysHere(request, viewer.account).length > 0;
    return {
      ok: false,
      response: NextResponse.json(
        {
          error: "Confirm it's you to continue",
          reauthRequired: true,
          what,
          // With an authenticator, its code is all that's asked for (#915).
          ...(viewer.account.totp.enabled ? { totpRequired: true } : {}),
          ...(provider ? { provider } : {}),
          ...(passkey ? { passkey: true } : {}),
          ...(provider || passkey ? { password: passwordConfigured(viewer.account) } : {}),
        },
        { status: 403 }
      ),
    };
  }
  return { ok: true, sessionId };
}
