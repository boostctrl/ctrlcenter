import { describe, expect, it } from "vitest";
import { setsOf } from "@/lib/permissions";
import { attentionWords } from "./AttentionSettings";

// Who a Needs a look card tells of the integrations: whoever has Counts and
// states (#1183), which its settings said nothing of (#1490).
const sets = (everyone: "counts"[], members: "counts"[]) => setsOf({ auth: { permissions: { everyone, members } }, settings: { media: { who: "members" } } } as unknown as Parameters<typeof setsOf>[0]);

describe("attentionWords", () => {
  it("says who gets the integrations, by the permission sets", () => {
    expect(attentionWords("admin", sets([], []))).toMatch(/every app and integration/);
    expect(attentionWords("public", sets(["counts"], []))).toMatch(/integrations whose tile/);
    expect(attentionWords("members", sets([], ["counts"]))).toMatch(/integrations whose tile/);
    expect(attentionWords("public", sets([], ["counts"]))).toMatch(/a visitor doesn’t have Counts and states/);
    expect(attentionWords("members", sets([], []))).toMatch(/no integrations: members don’t have/);
    expect(attentionWords("public", sets([], []))).toMatch(/no integrations: neither visitors nor members have/);
  });
});
