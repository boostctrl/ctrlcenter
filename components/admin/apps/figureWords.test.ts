import { describe, expect, it } from "vitest";
import { setsOf } from "@/lib/permissions";
import { figureWords } from "./figureWords";

const sets = (permissions?: Parameters<typeof setsOf>[0]["auth"]["permissions"]) => setsOf({ auth: { permissions }, settings: { media: { who: "members" } } });

// What an app's editor says of who gets its figures (#1231).
describe("figureWords", () => {
  it("says of a response time alone that it's for anyone signed in", () => {
    expect(figureWords("members", null, ["response"], sets())).toBe("Anyone signed in who sees the app gets it.");
    expect(figureWords("public", null, ["response"], sets())).toBe("Anyone signed in who sees the app gets it. A visitor doesn't get a response time.");
  });

  it("says who, and which figures stop short of them", () => {
    expect(figureWords("admin", "proxmox", ["guests", "cpu"], sets())).toBe("Only admins, signed in, see them on the card.");
    expect(figureWords("public", "proxmox", ["guests", "nodes"], sets())).toBe("Everyone who sees the app gets them, signed in or not.");
    expect(figureWords("public", "proxmox", ["guests", "cpu", "memory"], sets())).toBe(
      "Everyone who sees the app gets them, signed in or not. CPU in use and Memory in use: admins only."
    );
    expect(figureWords("public", "sonarr", ["week", "errors", "response"], sets())).toBe(
      "Everyone who sees the app gets them, signed in or not. Health errors: only those with the Health permission. The response time: anyone signed in."
    );
    expect(figureWords("members", "sonarr", ["week", "errors", "response"], sets())).toBe("Anyone signed in who sees the app gets them.");
  });

  it("goes by Counts and states, as a tile does", () => {
    expect(figureWords("public", "plex", ["streams"], sets({ everyone: [], members: ["counts"] }))).toBe(
      "Anyone signed in who sees the app gets them. A visitor doesn't: only members have Counts and states."
    );
    expect(figureWords("members", "plex", ["streams"], sets({ everyone: [], members: [] }))).toBe("Only admins get them for now: nobody else has Counts and states.");
    expect(figureWords("members", "plex", ["streams"], sets({ everyone: [], members: [], groups: { ops: ["counts"] } }))).toBe(
      "Only admins and the groups with Counts and states get them: members don't have it."
    );
  });
});
