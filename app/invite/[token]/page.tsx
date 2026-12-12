import type { Metadata } from "next";
import Link from "next/link";
import { readConfigInternal } from "@/lib/config";
import { findAccount } from "@/lib/accounts";
import { findInvite } from "@/lib/invites";
import { buttonClasses } from "@/lib/buttons";
import BackHome from "@/components/BackHome";
import InviteForm from "@/components/account/InviteForm";

// Never indexed, and the address (which is the link itself) never sent on as
// a referrer.
export const metadata: Metadata = { title: "Choose your password", robots: { index: false, follow: false }, referrer: "no-referrer" };
export const dynamic = "force-dynamic";

// Where a one-time link leads (#579): the person it was sent to chooses the
// account's password. Open to someone who isn't signed in; the link is the
// proof. A link that ran out, was used or never existed gets the same page,
// which says to ask for a new one.
export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const pending = await findInvite(token);
  const account = pending ? findAccount((await readConfigInternal()).auth, pending.account) : null;
  return (
    <main id="main-content" tabIndex={-1} className="flex min-h-screen flex-col items-center justify-center gap-6 px-6">
      {pending && account?.enabled ? (
        <InviteForm
          token={token}
          purpose={pending.purpose}
          id={account.id}
          name={account.name}
          // It signs in the usual way afterwards when it has a second factor.
          secondFactor={account.totp.enabled || account.passkeys.length > 0}
        />
      ) : (
        <div className="glass-card flex w-full max-w-sm flex-col gap-3 p-8">
          <h1 className="text-2xl font-bold">This link can&apos;t be used</h1>
          <p className="text-sm text-ink-80">It has expired or was already used. A link works once, for 72 hours.</p>
          <p className="text-sm text-ink-80">Ask an admin for a new one.</p>
          <Link href="/login" className={`${buttonClasses("ghost")} text-center`}>
            Sign in
          </Link>
        </div>
      )}
      <BackHome />
    </main>
  );
}
