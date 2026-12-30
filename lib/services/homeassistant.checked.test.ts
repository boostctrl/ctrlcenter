import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { mapHomeAssistant, probeSummary } from "./homeassistant";
import { GLANCES } from "@/components/monitor/glances";
import { RECORDING, SAID, readings, said } from "./__tests__/homeassistant-recorded";
import { haSays } from "./homeassistant-words";
import { RECIPES } from "../../scripts/real-service.mjs";

// What a real Home Assistant answered (scripts/real-service.mjs
// homeassistant --record), read back through today's client: a change to
// how it reads Home Assistant that the real answers no longer fit fails
// here, without Home Assistant running (#651).
const recorded = JSON.parse(readFileSync(path.join(import.meta.dirname, "../..", RECORDING), "utf8"));

describe("Home Assistant, checked against the real one", () => {
  it("has a recipe, and a recording of what it answered", () => {
    expect((RECIPES as Record<string, { full?: string }>).homeassistant?.full).toBe("lib/services/homeassistant.real.test.ts");
    expect(recorded.service).toBe("homeassistant");
    expect(recorded.version).toMatch(/^\d{4}\.\d+\.\d+/);
    expect(recorded.date).toMatch(/^\d{4}-\d\d-\d\d$/);
  });

  it("reads everything the recipe gave it to say", () => {
    const read = readings(mapHomeAssistant(recorded.replies));
    for (const [what, value] of Object.entries(read)) expect(value, `${what} read nothing from the recording`).not.toBeNull();
    expect(read.repair).toMatch(/^error: .*Broken automation/);
    expect(read.notification).not.toMatch(/\*\*/);
  });

  it("counts the same on its card and in Test connection", () => {
    const s = mapHomeAssistant(recorded.replies);
    expect(s.entities.total).toBe((recorded.replies.states as unknown[]).length);
    expect(GLANCES.homeassistant(s, null).center).toBe(String(s.entities.total));
    expect(probeSummary(s)).toContain(`${s.entities.total} entities, ${s.repairCounts.red + s.repairCounts.amber} repairs, ${s.notificationCount} notifications`);
  });

  // #1233: a card of the entities an admin picks says what Home Assistant's
  // own pages do.
  it("says what the entities picked say, in Home Assistant's own words", () => {
    expect(said(recorded.replies)).toEqual(SAID);
    const words = Object.entries(recorded.words as Record<string, string>);
    expect(words.length).toBeGreaterThan(100);
    const ours = words.map(([key]) => {
      const [domain, ...rest] = key.split(".");
      const state = rest.pop()!;
      const says = haSays(`${domain}.it`, { state, name: "", unit: "", deviceClass: rest[0] ?? "", figure: false });
      return [key, "value" in says ? says.value : null];
    });
    // But for the words that mislead beside a name (#1491).
    const own = { "automation.off": "Disabled", "automation.on": "Enabled" };
    expect(Object.fromEntries(ours)).toEqual({ ...recorded.words, ...own });
  });
});
