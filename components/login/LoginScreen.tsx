import { readConfigInternal } from "@/lib/config";
import { adminPasswordConfigured } from "@/lib/auth";
import { accountsOf } from "@/lib/accounts";
import BackHome from "@/components/BackHome";
import { viewerFromCookies } from "@/lib/api-auth";
import LoginForm from "./LoginForm";
import SignedInNote from "./SignedInNote";
import { oidcButtonLabel, oidcReady } from "@/lib/oidc";
import { forwardIdentity } from "@/lib/forward-auth";
import { headers } from "next/headers";
import { pickBoard } from "@/lib/nav";

// The sign-in screen: at /login for everyone (#450) and at /admin/login,
// where the proxy sends a signed-out visit to an admin page. Rendered per
// request: whether a password exists depends on the runtime environment and
// config, not on anything known at build time. `fallback` is where a sign-in
// with no `next` lands: the portal from the admin address, the dashboard
// from the plain one.
export default async function LoginScreen({ fallback }: { fallback: string }) {
  const { auth, settings, boards } = await readConfigInternal();
  // Signing in through a provider (#504), when it's set up.
  const o = settings.signIn.oidc;
  // Already signed in (#1048): the page says who, above the form.
  const viewer = await viewerFromCookies(auth);
  return (
    <main id="main-content" tabIndex={-1} className="flex min-h-screen flex-col items-center justify-center gap-6 px-6 py-10">
      {viewer && <SignedInNote name={viewer.account.name || viewer.account.id} id={viewer.account.id} />}
      {/* No Suspense boundary around the form (#648): the page renders per
          request, so its search params need none, and a boundary that
          streamed in after PrefsProvider's first update was rendered again
          on the client, leaving a hidden second copy of the form behind. */}
      <LoginForm
        passwordConfigured={adminPasswordConfigured(auth)}
        singleAccount={accountsOf(auth).length === 1}
        fallback={fallback}
        provider={oidcReady(o) ? oidcButtonLabel(o) : null}
        forwardUser={forwardIdentity(await headers(), settings.signIn.forwardAuth)?.raw ?? null}
        signedIn={Boolean(viewer)}
      />
      {/* Only where it leads somewhere: with no board open to everyone, home
          sends a visitor back here (#1250). */}
      {(viewer || pickBoard(boards, null, null).kind !== "signIn") && <BackHome />}
    </main>
  );
}
