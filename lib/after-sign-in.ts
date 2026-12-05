// Where a sign-in goes next (#423, #449, #644): a second factor an admin
// requires is set up first, on the account page; then a new account's
// welcome, which asks for its own password itself when one was set for it;
// then a password an admin set or reset, replaced on the account page;
// else where the person was going. Pure.
export const WELCOME_PATH = "/welcome";

export type SignedIn = { welcome?: boolean; mustChangePassword?: boolean; mustSetUpTwoFactor?: boolean };

export function afterSignIn(signedIn: SignedIn | null | undefined, next: string): string {
  if (signedIn?.mustSetUpTwoFactor) return signedIn.mustChangePassword ? "/account?section=sign-in&change=1" : "/account";
  if (signedIn?.welcome) return WELCOME_PATH;
  if (signedIn?.mustChangePassword) return "/account?section=sign-in&change=1";
  return next;
}
