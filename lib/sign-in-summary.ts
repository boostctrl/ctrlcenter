// How an account signs in, in a few words: for its own account page and for
// the admin's list of accounts. Plain functions, shared by the server and
// the client.
//
// A passkey counts as two-factor on its own (#537, #575): an account with
// one and no authenticator app has a second factor, in everything said
// here.

// What the account has for a second factor.
export function secondFactorSummary(authenticator: boolean, passkeys: number): { text: string; on: boolean } {
  const parts = [authenticator ? "authenticator app" : null, passkeys === 1 ? "a passkey" : passkeys > 1 ? `${passkeys} passkeys` : null].filter(Boolean);
  return parts.length > 0 ? { text: `Two-factor on: ${parts.join(" and ")}`, on: true } : { text: "Two-factor off", on: false };
}

export type SignInFacts = {
  enabled: boolean;
  totp: boolean;
  passkeys: number;
  requireTwoFactor: boolean;
  // Whether it has a password at all: one made with an invite has none
  // until its link is used (#579).
  hasPassword: boolean;
  // A one-time link waiting to be used.
  invite: { purpose: "invite" | "reset" } | null;
};

// One line for an account's row. `warn` marks what needs someone to act.
export function signInLine(a: SignInFacts): { text: string; warn: boolean } {
  if (!a.enabled) return { text: "Disabled", warn: true };
  if (!a.hasPassword && a.passkeys === 0) {
    return a.invite ? { text: "Invite not used yet", warn: false } : { text: "No way to sign in: send an invite link", warn: true };
  }
  const second = [a.totp ? "Authenticator" : null, a.passkeys === 1 ? "1 passkey" : a.passkeys > 1 ? `${a.passkeys} passkeys` : null].filter(Boolean);
  if (second.length === 0) {
    return a.requireTwoFactor ? { text: "Two-factor required, not set up", warn: true } : { text: "Password only", warn: false };
  }
  const tail = [a.requireTwoFactor ? "required" : null, a.invite ? "reset link sent" : null].filter(Boolean);
  return { text: [second.join(" and "), ...tail].join(" · "), warn: false };
}
