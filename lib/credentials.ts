import type { User } from "./schema/auth";
import { verifyEnvPassword, verifyPasswordHash } from "./auth";
import { usesEnvPassword } from "./accounts";
import { isSealed } from "./config-crypto";
import { spendTotpRecoveryCode } from "./config";
import { verifyTotpOnce } from "./totp";
import { verifyRecoveryCode } from "./recovery-codes";
import { log } from "./log";

// The one credential check (#366), per account (#423): the password (a
// stored hash, else ADMIN_PASSWORD for the founding admin) and, with the
// second factor on, a current authenticator code or an unused recovery code
// (spent on success). Sign-in and the step-up confirmation both run this,
// so they can't drift apart. A disabled account fails like a wrong password.
export type CredentialResult =
  | { ok: true }
  // The password was wrong (never says which part).
  | { ok: false; reason: "password" }
  // The password was right; a code is needed and none was given.
  | { ok: false; reason: "totp-required" }
  // The password was right; the code didn't match (or was already spent).
  | { ok: false; reason: "code" };

export async function verifyCredentials(
  account: User,
  password: unknown,
  totpCode: unknown
): Promise<CredentialResult> {
  if (typeof password !== "string") return { ok: false, reason: "password" };
  if (!account.enabled) return noSuchAccount(password);
  const ok = account.passwordHash
    ? await verifyPasswordHash(password, account.passwordHash, account.passwordSalt)
    : usesEnvPassword(account) && verifyEnvPassword(password);
  if (!ok) return account.passwordHash ? { ok: false, reason: "password" } : noSuchAccount(password);
  return verifySecondFactor(account, totpCode);
}

// Where there's no stored password to check, or no account: it takes as long
// as a wrong one does, so how soon the answer comes tells no names.
export async function noSuchAccount(password: unknown): Promise<CredentialResult> {
  if (typeof password === "string") await verifyPasswordHash(password, "0".repeat(64), "0".repeat(32));
  return { ok: false, reason: "password" };
}

// The second factor alone, for an account that has proved who it is some
// other way: the password above, or a provider's sign-in that didn't vouch
// for a second factor (#504). Passes when the account has none.
export async function verifySecondFactor(account: User, totpCode: unknown): Promise<CredentialResult> {
  if (!account.totp.enabled) return { ok: true };
  const code = typeof totpCode === "string" ? totpCode.trim() : "";
  if (code === "") return { ok: false, reason: "totp-required" };
  if (await verifyTotpOnce(account.totp.secret, code)) return { ok: true };
  // Not a valid time code — try it as a one-time recovery code, spending it
  // on success so it can't be reused.
  const match = await verifyRecoveryCode(code, account.totp.recoveryCodes);
  if (match.matched && (await spendTotpRecoveryCode(account.id, match.matched.hash))) return { ok: true };
  if (isSealed(account.totp.secret)) {
    log.warn("can't read an account's two-factor secret: config.key or CONFIG_KEY isn't the key it was saved with", {
      account: account.id,
    });
  }
  return { ok: false, reason: "code" };
}

// What to say of a code that didn't pass. With the account's secret under a
// key that isn't here (#886: config.yaml restored without its config.key), no
// code from an app can: only a recovery code gets in, or another admin
// turning the factor off.
export function wrongCodeMessage(account: User | null, otherwise = "Invalid authentication code"): string {
  return account && isSealed(account.totp.secret)
    ? "CtrlCenter can't read your two-factor secret: the key it was saved with is missing. Use a recovery code, or ask another admin to turn your two-factor off."
    : otherwise;
}
