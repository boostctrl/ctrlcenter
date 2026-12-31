import { describe, expect, it } from "vitest";
import { FEATURE_FORM, askForServiceHref } from "./docs-site";

// What a press on Ask for it (#1505) takes to GitHub: the service's name, and
// never something else that was typed or pasted there.
describe("asking for a service that isn't listed", () => {
  it("takes its name along", () => {
    const title = (typed: string) => new URL(askForServiceHref(typed)).searchParams.get("title");
    for (const name of ["Grocy", "Home Bridge", "Vaultwarden", "Frigate+", "2FAuth", "What’s Next", "Über"]) expect(title(` ${name} `), name).toBe(`Integration: ${name}`);
    expect(new URL(askForServiceHref("Grocy & co")).searchParams.get("template")).toBe("feature.yml");
  });

  it("takes nothing that could be an address, a key or a sentence", () => {
    for (const typed of [
      "http://192.0.2.5:9283",
      "192.0.2.5",
      "grocy.example.com",
      "grocy:9283",
      "nas/grocy",
      "me@example.com",
      "a1b2c3d4e5f6",
      "glpat-abcdefabcdefabcdefabcdef",
      "20250101",
      "the thing in the kitchen that counts what we have left",
      "x",
      "",
    ])
      expect(askForServiceHref(typed), typed).toBe(FEATURE_FORM);
  });
});
