import { describe, expect, it } from "vitest";
import { INTEGRATION_FIELDS } from "@/lib/item-merge";
import { SECRET_PLACEHOLDER, integrationSchema, type MarkedIntegration } from "@/lib/schema";
import { afterSave, askedAbout, changesIn } from "../editor/elsewhere";
import { ChangedElsewhere } from "../editor/changedElsewhere";
import { integrationShared } from "./integrationForm";

const made = (over: Partial<MarkedIntegration>): MarkedIntegration => ({
  ...integrationSchema.parse({ id: "tv", type: "sonarr", name: "Sonarr", url: "http://sonarr.lan", apiKey: SECRET_PLACEHOLDER }),
  marks: { apiKey: "a" },
  ...over,
});
const qb = made({ id: "qb", type: "qbittorrent", name: "", username: "admin", apiKey: "", password: SECRET_PLACEHOLDER, marks: { password: "a" } });
const shared = integrationShared([qb, made({})]);
const says = (field: string, d: MarkedIntegration, was = d) => shared.form[field].says(d, was);
const label = (field: string, d: MarkedIntegration) => {
  const l = shared.form[field].label;
  return typeof l === "string" ? l : l(d);
};

// #1529
describe("an integration's fields, changed here and elsewhere", () => {
  it("has a word for every one there is", () => {
    expect(INTEGRATION_FIELDS.filter((f) => !shared.form[f.id])).toEqual([]);
    const vpn = made({ id: "vpn", type: "gluetun", allowInsecureTls: true, alertOn: [], guards: undefined });
    expect([label("guards", vpn), says("guards", vpn), says("guards", { ...vpn, guards: false })]).toEqual(["qBittorrent behind it", "qBittorrent", "None"]);
    expect(says("address", vpn)).toBe("http://sonarr.lan · self-signed certificate allowed");
    expect([says("alerts", vpn), says("name", qb), says("enabled", qb)]).toEqual(["None on", "qBittorrent", "On"]);
    expect(says("alerts", made({ type: "seerr", alertOn: ["waiting"], alertOver: { waiting: 12 } }))).toMatch(/, over 12$/);
  });

  it("says of a key only whose it is", () => {
    const tv = made({});
    expect(says("signIn", tv)).toBe("The saved key");
    expect(says("signIn", made({ marks: { apiKey: "b" } }), tv)).toBe("A new key, saved there");
    expect(says("signIn", made({ apiKey: "typed-in-here" }), tv)).toBe("The key typed here");
    expect(says("signIn", made({ apiKey: "${SONARR_KEY}" }), tv)).toBe("${SONARR_KEY}");
    expect(says("signIn", { ...qb, username: "media", password: "typed-in-here" }, qb)).toBe("media · the password typed here");
    expect(says("signIn", { ...qb, username: "", password: "" }, qb)).toBe("No user · no password");
  });

  it("sends what was changed, a field emptied too, and never what's as it was", () => {
    const tv = made({ alertOn: ["health"], openUrl: "https://tv.test" });
    expect(changesIn(shared, tv, tv)).toEqual({});
    const sent = changesIn(shared, { ...tv, alertOn: undefined, openUrl: "", name: " Sonarr " }, tv);
    expect(Object.keys(sent).sort()).toEqual(["alertOn", "openUrl"]);
    expect(JSON.stringify({ ...tv, ...sent })).not.toMatch(/alertOn|openUrl|undefined/);
  });

  it("goes by the marks for a key changed elsewhere, and not after its own", () => {
    const tv = made({});
    const from = { item: tv, draft: tv };
    const typed = { ...tv, apiKey: "typed-in-here" };
    const theirs = made({ marks: { apiKey: "b" } });
    expect(askedAbout(shared, from, typed, new ChangedElsewhere(["signIn"], theirs))).toEqual(["signIn"]);
    // Its own save: the key stays as typed, and isn't sent again.
    const saved = afterSave(shared, from, typed, typed, theirs);
    expect(saved).toMatchObject({ taken: false, draft: typed, base: { item: theirs } });
    expect(changesIn(shared, { ...saved.draft, name: "TV" }, saved.base.draft)).toEqual({ name: "TV" });
    // Somebody else's, beside a new name here.
    const renamed = { ...tv, name: "TV" };
    expect(afterSave(shared, from, renamed, renamed, made({ name: "TV", marks: { apiKey: "b" } }))).toMatchObject({ taken: true, draft: { name: "TV", marks: { apiKey: "b" } } });
  });
});
