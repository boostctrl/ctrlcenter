import { afterEach, describe, expect, it, vi } from "vitest";
import { resolveIntegration, variablesOf } from "./resolve";
import { integrationLabels } from "./ids";
import { withoutEnvSecrets } from "../secrets";
import { integrationSchema } from "../schema";

// Credentials as clients use them (#300).
const sonarr = (over: Record<string, unknown> = {}) =>
  integrationSchema.parse({ id: "sonarr", type: "sonarr", url: "http://s.lan", apiKey: "stored", ...over });

afterEach(() => vi.unstubAllEnvs());

describe("resolveIntegration", () => {
  it("expands ${ENV} references in every text field; an unset one is empty", () => {
    vi.stubEnv("S_HOST", "s.lan:8989");
    vi.stubEnv("S_KEY", "k-env");
    const r = resolveIntegration(sonarr({ id: "x", url: "http://${S_HOST}", apiKey: "${S_KEY}", username: "${NOPE}" }));
    expect(r).toMatchObject({ url: "http://s.lan:8989", apiKey: "k-env", username: "" });
  });

  it("sends a pasted key without the spaces or line breaks a copy left at its ends", () => {
    expect(resolveIntegration(sonarr({ apiKey: "  12-abcdef\n" })).apiKey).toBe("12-abcdef");
    vi.stubEnv("S_KEY", "k-env\r\n");
    expect(resolveIntegration(sonarr({ id: "x", apiKey: "${S_KEY}" })).apiKey).toBe("k-env");
    // A password may hold spaces of its own.
    const qb = resolveIntegration(integrationSchema.parse({ id: "qb", type: "qbittorrent", password: " p w " }));
    expect(qb.password).toBe(" p w ");
  });

  it("lets the pre-3.0 variable beat the stored secret only for the id = type integration", () => {
    vi.stubEnv("CTRLCENTER_SONARR_KEY", "legacy");
    expect(resolveIntegration(sonarr()).apiKey).toBe("legacy");
    expect(resolveIntegration(sonarr({ id: "sonarr-4k" })).apiKey).toBe("stored");
    // A login type's variable applies to its password, not an API key.
    vi.stubEnv("CTRLCENTER_QBITTORRENT_PASS", "qb-legacy");
    const qb = resolveIntegration(
      integrationSchema.parse({ id: "qbittorrent", type: "qbittorrent", password: "p", apiKey: "a" })
    );
    expect(qb).toMatchObject({ password: "qb-legacy", apiKey: "a" });
  });

  // #651's try-out: a token brought in from Homepage as a variable that
  // wasn't set yet read as a field left blank.
  it("names the variables its credentials read that aren't set, but not inside withoutEnvSecrets", async () => {
    vi.stubEnv("S_KEY", "k-env");
    const unset = (type: string, over: Record<string, unknown>) => resolveIntegration(integrationSchema.parse({ id: "x", type, url: "http://s.lan", ...over })).unset;
    expect(unset("sonarr", { apiKey: "${HOMEPAGE_VAR_KEY}" })).toEqual(["HOMEPAGE_VAR_KEY"]);
    expect(unset("sonarr", { apiKey: "${S_KEY}" })).toBeUndefined();
    expect(unset("qbittorrent", { username: "${HOMEPAGE_VAR_USER}", password: "${ADMIN_PASSWORD}" })).toEqual(["HOMEPAGE_VAR_USER"]);
    expect(unset("proxmox", { username: "${PVE_USER}", apiKey: "${PVE_SECRET}" })).toEqual(["PVE_USER", "PVE_SECRET"]);
    // Not of a field the type has no use for, nor one the older variable stands in for.
    expect(unset("sonarr", { apiKey: "k", username: "${HOMEPAGE_VAR_USER}" })).toBeUndefined();
    vi.stubEnv("CTRLCENTER_SONARR_KEY", "legacy");
    expect(resolveIntegration(sonarr({ apiKey: "${HOMEPAGE_VAR_KEY}" })).unset).toBeUndefined();
    const probe = await withoutEnvSecrets(async () => unset("sonarr", { apiKey: "${HOMEPAGE_VAR_KEY}" }));
    expect(probe).toBeUndefined();
    expect(variablesOf(sonarr({ apiKey: "${S_KEY}", username: "${HOMEPAGE_VAR_USER}" }))).toEqual(["S_KEY"]);
  });

  it("expands nothing from the environment inside withoutEnvSecrets", async () => {
    vi.stubEnv("S_KEY", "k-env");
    vi.stubEnv("CTRLCENTER_SONARR_KEY", "legacy");
    const r = await withoutEnvSecrets(async () => resolveIntegration(sonarr({ apiKey: "${S_KEY}" })));
    expect(r.apiKey).toBe("");
    const typed = await withoutEnvSecrets(async () => resolveIntegration(sonarr({ apiKey: "typed" })));
    expect(typed.apiKey).toBe("typed");
  });
});

describe("integrationLabels", () => {
  it("names each by its name or type, numbering repeats", () => {
    const list = [sonarr(), sonarr({ id: "b" }), sonarr({ id: "c", name: "Sonarr 4K" })];
    expect(integrationLabels(list)).toEqual({ sonarr: "Sonarr", b: "Sonarr 2", c: "Sonarr 4K" });
  });
});
