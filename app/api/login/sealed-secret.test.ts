import { describe, it, expect, beforeAll, vi } from "vitest";
import fs from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { useScratchConfig, request } from "@/lib/testing/routes";
import { FOUNDING_ACCOUNT_ID } from "@/lib/schema";
import { totpCode } from "@/lib/totp";

// Signing in with the two-factor secret under a key that isn't here (#886):
// config.yaml restored without the config.key it was saved with. In a file of
// its own, as the wrong codes count on a budget route.test.ts measures.
const SECRET = "JBSWY3DPEHPK3PXP";
let POST: typeof import("./route").POST;

beforeAll(async () => {
  await useScratchConfig();
  vi.stubEnv("ADMIN_PASSWORD", "correct horse");
  ({ POST } = await import("./route"));
});

const signIn = (totp: string) =>
  POST(request("/api/login", { method: "POST", body: { password: "correct horse", totp } }));

describe("POST /api/login without the two-factor secret's key", () => {
  it("takes a recovery code, and no other, and says so", async () => {
    const { activateTotp, readConfigInternal } = await import("@/lib/config");
    const { forgetConfigKeys, keyFilePath } = await import("@/lib/config-crypto");
    const { hashRecoveryCodes } = await import("@/lib/recovery-codes");
    await activateTotp(FOUNDING_ACCOUNT_ID, SECRET, await hashRecoveryCodes(["abcde-fghij"]));
    expect((await signIn(await totpCode(SECRET))).status).toBe(200);

    await fs.writeFile(keyFilePath(), randomBytes(32).toString("base64url"));
    forgetConfigKeys();
    // The config's read cache goes by the file, which hasn't changed.
    const later = new Date(Date.now() + 5000);
    await fs.utimes(process.env.CONFIG_PATH!, later, later);
    const sealed = (await readConfigInternal()).auth.totp.secret;
    expect(sealed).toMatch(/^enc:v1:/);

    // The next code from the app, and one made from the file's own text.
    for (const totp of [await totpCode(SECRET, Date.now() + 30_000), await totpCode(sealed)]) {
      const res = await signIn(totp);
      expect(res.status).toBe(401);
      expect((await res.json()).error).toMatch(/Use a recovery code/);
    }
    expect((await signIn("abcde-fghij")).status).toBe(200);
  });
});
