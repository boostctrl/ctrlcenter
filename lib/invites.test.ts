import { describe, it, expect, beforeEach } from "vitest";
import fs from "fs/promises";
import path from "path";
import { useScratchConfig } from "@/lib/testing/routes";
import { INVITE_TTL_MS, consumeInvite, createInvite, findInvite, looksLikeInvite, pendingInvites, revokeInvites } from "./invites";

// One-time links for choosing a password (#579).
let dir: string;
beforeEach(async () => {
  dir = path.dirname(await useScratchConfig());
});

const NOW = 1_800_000_000_000;

describe("invite links", () => {
  it("makes a token shown once, and keeps only its hash", async () => {
    const { token, record } = await createInvite("sam", "invite", "admin", NOW);
    expect(looksLikeInvite(token)).toBe(true);
    expect(record).toEqual({ id: token.split("_")[1], account: "sam", purpose: "invite", createdAt: NOW, expiresAt: NOW + INVITE_TTL_MS, createdBy: "admin" });
    const file = await fs.readFile(path.join(dir, "invites.json"), "utf8");
    expect(file).not.toContain(token);
    expect(file).not.toContain(token.split("_")[2]);
    expect(JSON.parse(file).invites[0].hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("finds a link without using it, and uses it exactly once", async () => {
    const { token } = await createInvite("sam", "invite", "admin", NOW);
    expect(await findInvite(token, NOW + 1)).toMatchObject({ account: "sam", purpose: "invite" });
    expect(await findInvite(token, NOW + 2)).toMatchObject({ account: "sam" });
    // Two requests at the same moment: one gets it.
    const used = await Promise.all([consumeInvite(token, NOW + 3), consumeInvite(token, NOW + 3)]);
    expect(used.filter(Boolean)).toHaveLength(1);
    expect(await findInvite(token, NOW + 4)).toBeNull();
    expect(await consumeInvite(token, NOW + 4)).toBeNull();
  });

  it("stops working after 72 hours", async () => {
    const { token } = await createInvite("sam", "reset", "admin", NOW);
    expect(await findInvite(token, NOW + INVITE_TTL_MS - 1)).not.toBeNull();
    expect(await findInvite(token, NOW + INVITE_TTL_MS)).toBeNull();
    expect(await consumeInvite(token, NOW + INVITE_TTL_MS)).toBeNull();
    // And it leaves the list of what is pending.
    expect((await pendingInvites(NOW + INVITE_TTL_MS)).size).toBe(0);
  });

  it("refuses anything that isn't the token it made", async () => {
    const { token } = await createInvite("sam", "invite", "admin", NOW);
    const [, id, secret] = token.split("_");
    const other = `cci_${id}_${secret.replace(/^./, (c) => (c === "0" ? "1" : "0"))}`;
    expect(await findInvite(other, NOW)).toBeNull();
    expect(await findInvite("cci_00000000_" + "0".repeat(40), NOW)).toBeNull();
    expect(await findInvite("not a token", NOW)).toBeNull();
    expect(await findInvite("", NOW)).toBeNull();
    // The real one is untouched by the wrong guesses.
    expect(await findInvite(token, NOW)).not.toBeNull();
  });

  it("gives an account one link at a time: a new one replaces the old", async () => {
    const first = await createInvite("sam", "invite", "admin", NOW);
    const second = await createInvite("sam", "reset", "admin", NOW + 1000);
    expect(await findInvite(first.token, NOW + 2000)).toBeNull();
    expect(await findInvite(second.token, NOW + 2000)).toMatchObject({ purpose: "reset" });
    // Another account's link is its own.
    const kim = await createInvite("kim", "invite", "admin", NOW + 1000);
    expect([...(await pendingInvites(NOW + 2000)).keys()].sort()).toEqual(["kim", "sam"]);
    expect(await revokeInvites("sam")).toBe(1);
    expect(await findInvite(second.token, NOW + 2000)).toBeNull();
    expect(await findInvite(kim.token, NOW + 2000)).not.toBeNull();
    expect(await revokeInvites("sam")).toBe(0);
  });
});
