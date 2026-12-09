import { describe, expect, it } from "vitest";
import {
  base32Encode,
  base32Decode,
  generateTotpSecret,
  totpCode,
  verifyTotp,
  verifyTotpOnce,
  otpauthUri,
  generateRecoveryCodes,
  normalizeRecoveryCode,
} from "./totp";

// RFC 4226 Appendix D: the shared secret is the ASCII "12345678901234567890".
const RFC_SECRET_ASCII = "12345678901234567890";
const RFC_SECRET_BASE32 = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
// HOTP(secret, counter) for counters 0..9 (RFC 4226 Appendix D).
const RFC_HOTP = [
  "755224", "287082", "359152", "969429", "338314",
  "254676", "287922", "162583", "399871", "520489",
];

describe("base32", () => {
  it("encodes the RFC test secret to the expected base32", () => {
    const bytes = new TextEncoder().encode(RFC_SECRET_ASCII);
    expect(base32Encode(bytes)).toBe(RFC_SECRET_BASE32);
  });

  it("round-trips arbitrary bytes and tolerates spaces/lowercase on decode", () => {
    const bytes = new Uint8Array([0, 1, 2, 250, 255, 128, 64]);
    const encoded = base32Encode(bytes);
    expect([...base32Decode(encoded)]).toEqual([...bytes]);
    // A pasted, human-formatted secret still decodes.
    const spaced = encoded.match(/.{1,4}/g)!.join(" ").toLowerCase();
    expect([...base32Decode(spaced)]).toEqual([...bytes]);
  });
});

describe("totpCode (RFC 4226 vectors)", () => {
  it("matches HOTP for counters 0..9", async () => {
    for (let counter = 0; counter < RFC_HOTP.length; counter++) {
      // A time inside step `counter` (period 30s) selects that HOTP counter.
      const code = await totpCode(RFC_SECRET_BASE32, counter * 30_000);
      expect(code, `counter ${counter}`).toBe(RFC_HOTP[counter]);
    }
  });
});

describe("verifyTotpOnce (replay protection)", () => {
  // A distinct secret per test: the used-step memory is process-wide.
  const secret = () => generateTotpSecret();

  it("accepts a code once and refuses the same code again", async () => {
    const s = secret();
    const now = 1_000 * 30_000;
    const code = await totpCode(s, now);
    expect(await verifyTotpOnce(s, code, now)).toBe(true);
    expect(await verifyTotpOnce(s, code, now)).toBe(false);
    // Still refused later in its ±1-step window.
    expect(await verifyTotpOnce(s, code, now + 30_000)).toBe(false);
  });

  it("refuses an older step once a newer one was used", async () => {
    const s = secret();
    const now = 2_000 * 30_000;
    expect(await verifyTotpOnce(s, await totpCode(s, now), now)).toBe(true);
    const previous = await totpCode(s, now - 30_000);
    expect(await verifyTotpOnce(s, previous, now)).toBe(false);
    // The next step's code is still fine.
    const next = await totpCode(s, now + 30_000);
    expect(await verifyTotpOnce(s, next, now + 30_000)).toBe(true);
  });

  it("lets only one of two concurrent submissions through", async () => {
    const s = secret();
    const now = 3_000 * 30_000;
    const code = await totpCode(s, now);
    const results = await Promise.all([
      verifyTotpOnce(s, code, now),
      verifyTotpOnce(s, code, now),
    ]);
    expect(results.filter(Boolean)).toHaveLength(1);
  });
});

describe("verifyTotp", () => {
  it("accepts the current code and rejects a wrong one", async () => {
    const now = 5 * 30_000; // step 5
    expect(await verifyTotp(RFC_SECRET_BASE32, RFC_HOTP[5], now)).toBe(true);
    expect(await verifyTotp(RFC_SECRET_BASE32, "000000", now)).toBe(false);
  });

  it("allows ±1 step of clock skew", async () => {
    const now = 5 * 30_000;
    // A code from the previous and next step still verifies.
    expect(await verifyTotp(RFC_SECRET_BASE32, RFC_HOTP[4], now)).toBe(true);
    expect(await verifyTotp(RFC_SECRET_BASE32, RFC_HOTP[6], now)).toBe(true);
    // But not two steps away.
    expect(await verifyTotp(RFC_SECRET_BASE32, RFC_HOTP[7], now)).toBe(false);
  });

  it("rejects anything that isn't six digits", async () => {
    const now = 5 * 30_000;
    expect(await verifyTotp(RFC_SECRET_BASE32, "12345", now)).toBe(false);
    expect(await verifyTotp(RFC_SECRET_BASE32, "1234567", now)).toBe(false);
    expect(await verifyTotp(RFC_SECRET_BASE32, "abcdef", now)).toBe(false);
    expect(await verifyTotp("", "755224", 0)).toBe(false);
  });
});

// A secret no key here opens stays as its ciphertext (#886). Read as base32
// with the rest skipped, it would be a secret anyone with config.yaml has.
describe("a secret that's still encrypted", () => {
  const sealed = "enc:v1:q83vEjRWeJCrze8SNFZ4kKvN7xI0VniQq83vEjRWeJA";

  it("accepts no code, not even the one its own letters make", async () => {
    const now = 5 * 30_000;
    const code = await totpCode(sealed, now);
    expect(await verifyTotp(sealed, code, now)).toBe(false);
    expect(await verifyTotpOnce(sealed, code, now)).toBe(false);
  });

  it("leaves a secret written with spaces, dashes or lower case working", async () => {
    const now = 5 * 30_000;
    const written = RFC_SECRET_BASE32.match(/.{1,4}/g)!.join("-").toLowerCase();
    expect(await verifyTotp(written, RFC_HOTP[5], now)).toBe(true);
    expect(await verifyTotp(written.replaceAll("-", " "), RFC_HOTP[5], now)).toBe(true);
  });
});

describe("generateTotpSecret", () => {
  it("returns a 32-char base32 secret (160 bits) that its own code verifies", async () => {
    const secret = generateTotpSecret();
    expect(secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(await verifyTotp(secret, await totpCode(secret))).toBe(true);
  });
});

describe("otpauthUri", () => {
  it("encodes the secret, issuer, and algorithm params", () => {
    const uri = otpauthUri("JBSWY3DPEHPK3PXP", "admin", "CtrlCenter");
    expect(uri).toContain("otpauth://totp/CtrlCenter:admin?");
    expect(uri).toContain("secret=JBSWY3DPEHPK3PXP");
    expect(uri).toContain("issuer=CtrlCenter");
    expect(uri).toContain("algorithm=SHA1");
    expect(uri).toContain("digits=6");
  });
});

describe("recovery codes", () => {
  it("generates unique formatted codes", () => {
    const codes = generateRecoveryCodes(10);
    expect(codes).toHaveLength(10);
    expect(new Set(codes).size).toBe(10);
    for (const code of codes) expect(code).toMatch(/^[a-z0-9]{5}-[a-z0-9]{5}$/);
  });

  it("normalizes format/case for comparison", () => {
    expect(normalizeRecoveryCode("ABCDE-FGHIJ")).toBe("abcdefghij");
    expect(normalizeRecoveryCode("abcde fghij")).toBe("abcdefghij");
  });
});
