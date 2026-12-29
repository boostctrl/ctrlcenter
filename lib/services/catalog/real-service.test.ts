import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { LITE_CATALOG, type LiteServiceId } from ".";
import { liteRateBook, mapLiteSnapshot, probeLite, readLiteReplies, setLiteRateMinGap } from "../lite";
import { forRecording, owed, readPaths } from "./__tests__/fixed-paths";

// A catalogue service run for real (scripts/real-service.mjs starts it and
// sets these): the definition's probe and every request against it, through
// the app's own engine. Skipped in `npm test`, where nothing is running.
const id = process.env.REAL_SERVICE as LiteServiceId | undefined;

describe.skipIf(!id)("a catalogue service, run for real", () => {
  it("answers its definition", async () => {
    const def = LITE_CATALOG[id!];
    const cfg = {
      id: "real",
      url: process.env.REAL_URL!,
      apiKey: process.env.REAL_KEY ?? "",
      username: process.env.REAL_USER ?? "",
      password: process.env.REAL_PASS ?? "",
      allowInsecureTls: false,
    };
    const probe = await probeLite(id!, cfg);
    // A counter read as a rate (#818) needs two readings: the second is the
    // one checked and recorded.
    const rated = [...def.fields, ...def.health].some((m) => m.rate || m.per?.rate);
    let replies = await readLiteReplies(id!, cfg);
    if (rated) {
      setLiteRateMinGap(1_000);
      mapLiteSnapshot(def, replies, liteRateBook("real"));
      await new Promise((r) => setTimeout(r, 2_000));
      replies = await readLiteReplies(id!, cfg);
    }
    const snapshot = mapLiteSnapshot(def, replies, liteRateBook("real"));
    console.log(`REAL ${JSON.stringify({ probe, snapshot })}`);
    expect(probe.ok, JSON.stringify(probe)).toBe(true);
    if (def.probe.server) expect(snapshot.server, "the server's own id").toBeTruthy();
    if (def.probe.host) expect(probe.detail, "Test connection names the machine").toMatch(/ on nas$/);
    expect(probe.warning).toBeUndefined();
    // A wrong key, or password, is told apart from the right one (#1368).
    if ((cfg.apiKey || cfg.password) && !process.env.REAL_OPEN) {
      const wrong = await probeLite(id!, { ...cfg, id: "wrong", apiKey: cfg.apiKey && `${cfg.apiKey.slice(0, -4)}0000`, password: cfg.password && "not-the-password" });
      expect(wrong.ok, `Test connection passes with a wrong ${cfg.apiKey ? "key" : "password"}: ${JSON.stringify(wrong)}`).toBe(false);
    }
    for (const [name, reply] of Object.entries(replies)) expect(reply, `${name} answered nothing`).not.toBeUndefined();
    // Each path's fixed part is in what it answered; what a `*` met empty
    // wasn't tried, and is said so.
    const readings = readPaths(def, replies);
    for (const r of readings) if (owed(def, replies, r)) expect(r.found, `${r.what}: ${r.from}'s answer has no such place`).toBe(true);
    const untried = readings.filter((r) => r.field && r.found && !r.tried).map((r) => r.what);
    console.log(`REAL-UNTRIED ${JSON.stringify(untried)}`);

    // Against an earlier recording: a field that had a value then has one
    // now. One that doesn't is how a new version shows it moved something.
    const earlier = process.env.REAL_COMPARE;
    if (earlier) {
      const recorded = JSON.parse(readFileSync(earlier, "utf8"));
      const then = mapLiteSnapshot(def, recorded.replies);
      for (const f of then.fields) {
        if (f.value === null || recorded.untried?.includes(f.label)) continue;
        const now = snapshot.fields.find((g) => g.label === f.label);
        expect(now?.value ?? null, `${f.label} had a value with ${def.label} ${recorded.version}, and has none now`).not.toBeNull();
      }
    }

    const out = process.env.REAL_RECORD;
    if (out) {
      const said = probe.ok && probe.detail ? probe.detail.slice(def.label.length).replace(/ on nas$/, "").trim() : "";
      const version = said || process.env.REAL_IMAGE_VERSION || "";
      mkdirSync(path.dirname(out), { recursive: true });
      writeFileSync(
        out,
        `${JSON.stringify(
          { service: id, version, image: process.env.REAL_IMAGE ?? "", on: process.env.REAL_ON ?? "container", date: new Date().toISOString().slice(0, 10), untried, replies: forRecording(def, replies) },
          null,
          2
        )}\n`
      );
    }
  }, 60_000);
});
