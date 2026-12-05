import { NextRequest, NextResponse } from "next/server";
import { viewerOf } from "@/lib/api-auth";
import { signFlow } from "@/lib/auth";
import { readConfigInternal } from "@/lib/config";
import { CONFIRM_COOKIE, PASSKEY_CHALLENGE_TTL, confirmationOptions, passkeyRequestObstacle, passkeysHere } from "@/lib/passkeys";
import { flowCookieOptions } from "@/lib/oidc-responses";

// The start of confirming it's you with a passkey (#676): the options for
// the browser, naming only this account's passkeys for this host, and the
// challenge, kept in a signed cookie tied to this session.
export async function POST(request: NextRequest) {
  const config = await readConfigInternal();
  const viewer = await viewerOf(request, config.auth);
  if (!viewer || viewer.token) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const obstacle = passkeyRequestObstacle(request, "use");
  if (obstacle) return NextResponse.json({ error: obstacle }, { status: 409 });
  if (passkeysHere(request, viewer.account).length === 0) {
    return NextResponse.json({ error: "Your account has no passkey for this address." }, { status: 409 });
  }
  const options = await confirmationOptions(request, viewer.account);
  const res = NextResponse.json(options);
  res.cookies.set(
    CONFIRM_COOKIE,
    await signFlow(
      { challenge: options.challenge, account: viewer.account.id, session: viewer.session.id },
      "passkey-confirm",
      PASSKEY_CHALLENGE_TTL
    ),
    flowCookieOptions(request, PASSKEY_CHALLENGE_TTL, "/api/reauth/passkey")
  );
  return res;
}
