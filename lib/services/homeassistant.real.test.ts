import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { mapHomeAssistant, probeHomeAssistant, readHomeAssistantReplies } from "./homeassistant";
import { SAID, readings, said, stateWords, trimmed } from "./__tests__/homeassistant-recorded";
import { openHaSession } from "./homeassistant-ws";

// Home Assistant run for real (#651): scripts/real-service.mjs starts its
// image, onboards it, gives it something to say and sets these. Its client
// reads it as it reads anyone's, and each reading the recipe set up has to
// come back. Skipped in `npm test`, where nothing is running; the recording
// it makes is read back there (./homeassistant.checked.test.ts).
const run = process.env.REAL_SERVICE === "homeassistant";

describe.skipIf(!run)("Home Assistant, run for real", () => {
  it("answers its client", async () => {
    const cfg = { url: process.env.REAL_URL!, apiKey: process.env.REAL_KEY ?? "" };
    const probe = await probeHomeAssistant(cfg);
    const replies = await readHomeAssistantReplies(cfg);
    const snapshot = mapHomeAssistant(replies);
    const read = readings(snapshot);
    console.log(`REAL ${JSON.stringify({ probe, read })}`);
    expect(probe.ok, JSON.stringify(probe)).toBe(true);
    expect(snapshot.unread ?? [], JSON.stringify(snapshot.unreadWhy)).toEqual([]);
    for (const [what, value] of Object.entries(read)) expect(value, `${what} read nothing`).not.toBeNull();

    // What a card of the entities picked says of them (#1233), and Home
    // Assistant's own words for every state it has any for.
    expect(said(replies)).toEqual(SAID);
    const session = await openHaSession(`${cfg.url.replace(/^http/, "ws")}/api/websocket`, cfg.apiKey);
    const { resources } = await session.call<{ resources: Record<string, unknown> }>("frontend/get_translations", { language: "en", category: "entity_component" });
    session.close();
    const words = stateWords(resources);
    expect(Object.keys(words).length).toBeGreaterThan(100);

    // Against an earlier recording: what read something then reads
    // something now.
    const earlier = process.env.REAL_COMPARE;
    if (earlier) {
      const recorded = JSON.parse(readFileSync(earlier, "utf8"));
      const then = readings(mapHomeAssistant(recorded.replies));
      for (const [what, value] of Object.entries(then)) {
        if (value !== null) expect(read[what], `${what} read something with Home Assistant ${recorded.version}, and nothing now`).not.toBeNull();
      }
    }

    const out = process.env.REAL_RECORD;
    if (out) {
      mkdirSync(path.dirname(out), { recursive: true });
      writeFileSync(
        out,
        `${JSON.stringify(
          {
            service: "homeassistant",
            version: snapshot.version,
            image: process.env.REAL_IMAGE ?? "",
            on: "container",
            date: new Date().toISOString().slice(0, 10),
            replies: trimmed(replies),
            words,
          },
          null,
          2
        )}\n`
      );
    }
  }, 60_000);
});
