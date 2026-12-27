import { beforeEach, describe, expect, it, vi } from "vitest";
import { request, useScratchConfig } from "./testing/routes";

const notifySecurityEvent = vi.hoisted(() => vi.fn());
vi.mock("./security-alerts", async (importOriginal) => ({ ...(await importOriginal<typeof import("./security-alerts")>()), notifySecurityEvent }));

beforeEach(async () => {
  await useScratchConfig();
});

describe("refuseWrongPassword", () => {
  it("counts guesses for an account whatever address they're from, and says once that it ran out", async () => {
    const { refuseWrongPassword } = await import("./wrong-password");
    const { PER_ACCOUNT_MAX_ATTEMPTS } = await import("./login-throttle");
    const { SESSION_GUESSING } = await import("./security-alerts");
    const guess = (account: string) => refuseWrongPassword(request("/api/password", { method: "POST" }), account);
    for (let i = 0; i < PER_ACCOUNT_MAX_ATTEMPTS; i++) expect(await guess("sam")).toBeNull();
    expect(notifySecurityEvent).toHaveBeenCalledOnce();
    expect(notifySecurityEvent.mock.calls[0][0]).toMatchObject({ kind: "signin.locked", account: "sam", detail: SESSION_GUESSING });
    const refused = await guess("sam");
    expect(refused?.status).toBe(429);
    expect(Number(refused?.headers.get("Retry-After"))).toBeGreaterThan(0);
    // Another account's guesses still go by their own.
    expect(await guess("alex")).toBeNull();
    expect(notifySecurityEvent).toHaveBeenCalledOnce();
  });
});
