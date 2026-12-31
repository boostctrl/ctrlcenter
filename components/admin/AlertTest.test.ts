import { describe, expect, it } from "vitest";
import { failedWords } from "./AlertTest";

describe("a test that failed", () => {
  // "HTTP 401" alone said nothing of what to do.
  it("says what a refusal means, and leaves the rest as it is", () => {
    expect(failedWords("HTTP 401")).toBe("HTTP 401: the service wants a sign-in, or refuses the one it was given. Check the key or token.");
    expect(failedWords("HTTP 404")).toMatch(/^HTTP 404: nothing at that address takes messages\./);
    expect(failedWords("HTTP 503")).toBe("HTTP 503");
    expect(failedWords("Name not found (ntfy.lan)")).toBe("Name not found (ntfy.lan)");
  });
});
