import { describe, expect, it } from "vitest";
import { APP_FIELDS, BOOKMARK_FIELDS } from "@/lib/item-merge";
import { appItemSchema, type AppItem } from "@/lib/schema";
import { appPayload, draftOfApp, type AppDraft } from "../apps/appDraft";
import { ChangedElsewhere } from "./changedElsewhere";
import { afterSave, answered, askedAbout, changedHere, changesIn, ownSince, type Shared } from "./elsewhere";
import { BOOKMARK_FORM, appForm } from "./itemForm";

const GROUPS = [{ id: "media", name: "Media" }, { id: "tools", name: "Tools" }];
const shared: Shared<AppItem, AppDraft> = {
  fields: APP_FIELDS,
  form: appForm([{ id: "plex", label: "Plex", type: "plex" }]),
  draftOf: (a) => draftOfApp(a, GROUPS),
  sent: (d) => appPayload(d, true),
};
const app = (over: Partial<AppItem> = {}) => appItemSchema.parse({ id: "plex", name: "Plex", url: "https://plex.test", group: "media", private: true, audience: { members: true }, ...over });
const from = (item: AppItem) => ({ item, draft: shared.draftOf(item) });

// Two people editing one item (#1529).
describe("an open editor and what was changed elsewhere", () => {
  it("has a word for every field there is", () => {
    expect(APP_FIELDS.filter((f) => !shared.form[f.id])).toEqual([]);
    expect(BOOKMARK_FIELDS.filter((f) => !BOOKMARK_FORM[f.id])).toEqual([]);
    const full = shared.draftOf(app({ integration: "plex", figures: ["streams"], figuresFor: "members", audience: { users: ["sam"], groups: ["family"] }, tags: ["tv", "home"], checkType: "tcp", port: 32400, interval: 5 }));
    const said = Object.fromEntries(APP_FIELDS.map((f) => [f.id, shared.form[f.id].says(full, full)]));
    expect(said).toMatchObject({ name: "Plex", group: "Media", who: "Admins, sam and the group family", tags: "tv, home", check: "TCP port · 32400", interval: "5 min", subtitle: "Empty", timeout: "The usual", monitor: "On" });
    expect(said.figures).toMatch(/^Plex: .+ · members$/);
  });

  it("sends only what was changed in it", () => {
    const base = from(app());
    expect(changesIn(shared, base.draft, base.draft)).toEqual({});
    expect(changesIn(shared, { ...base.draft, name: "Plex ", subtitle: "TV", groupName: "Tools" }, base.draft)).toEqual({ subtitle: "TV", groupName: "Tools" });
  });

  it("takes in what a save found changed elsewhere, and leaves what's being typed", () => {
    const base = from(app());
    const sent = { ...base.draft, subtitle: "TV " };
    const now = app({ subtitle: "TV", name: "Films", icon: "tv", private: false, audience: undefined });
    // The icon was changed here too while the save was out.
    const typed = { ...sent, subtitle: "TV and", icon: "movie" };
    const next = afterSave(shared, base, sent, typed, now);
    expect(next.taken).toBe(true);
    expect(next.draft).toMatchObject({ name: "Films", private: false, audience: null, some: false, subtitle: "TV and", icon: "movie" });
    // That one is still made from what it was, so the next save asks.
    expect(next.base.item).toMatchObject({ name: "Films", icon: "", subtitle: "TV" });
    expect(changesIn(shared, next.draft, next.base.draft)).toEqual({ subtitle: "TV and", icon: "movie" });
    expect(afterSave(shared, base, sent, sent, app({ subtitle: "TV" })).taken).toBe(false);
  });

  it("puts the one chosen in, with the rest of both", () => {
    const base = from(app());
    const now = app({ name: "Films", subtitle: "Every one", tags: ["tv"] });
    const mine = { ...base.draft, name: "Telly", icon: "tv" };
    const refused = new ChangedElsewhere(["name"], now);
    expect(askedAbout(shared, base, mine, refused)).toEqual(["name"]);
    const newer = answered(shared, base, mine, now, ["name"], "newer");
    expect(newer.draft).toMatchObject({ name: "Films", subtitle: "Every one", tags: "tv", icon: "tv" });
    expect(changesIn(shared, newer.draft, newer.base.draft)).toEqual({ icon: "tv" });
    const kept = answered(shared, base, mine, now, ["name"], "mine");
    expect(kept.draft).toMatchObject({ name: "Telly", subtitle: "Every one", tags: "tv", icon: "tv" });
    expect(changesIn(shared, kept.draft, kept.base.draft)).toEqual({ name: "Telly", icon: "tv" });
  });

  it("knows its own change, from a save nobody heard back from, and asks about the rest", () => {
    const base = from(app());
    const lost = { ...base.draft, name: "Telly", icon: "tv" };
    const draft = { ...lost, name: "Telly 2", icon: "movie", tags: "films" };
    // Its name was stored, and somebody else has changed the icon since.
    const now = app({ name: "Telly", icon: "reel" });
    const refused = new ChangedElsewhere(["name", "icon"], now);
    const since = ownSince(shared, base, [lost, { ...lost, name: "Tel" }], refused);
    expect(since.refused.fields).toEqual(["icon"]);
    expect(askedAbout(shared, since.base, draft, since.refused)).toEqual(["icon"]);
    expect(changedHere(shared, since.base, draft)).toEqual(["name", "icon", "tags"]);
    expect(changesIn(shared, draft, since.base.draft)).toEqual({ name: "Telly 2", icon: "movie", tags: ["films"] });
    // Neither's when what's there is nothing it sent.
    expect(ownSince(shared, base, [{ ...lost, name: "Tel", icon: "" }], refused)).toEqual({ base, refused });
  });

  it("asks about one changed while the question is up, too", () => {
    const base = from(app());
    const refused = new ChangedElsewhere(["name"], app({ name: "Films", subtitle: "Every one" }));
    expect(askedAbout(shared, base, { ...base.draft, name: "Telly", subtitle: "Mine" }, refused)).toEqual(["name", "subtitle"]);
    expect(askedAbout(shared, base, { ...base.draft, name: "Telly", subtitle: "Every one" }, refused)).toEqual(["name"]);
  });
});
