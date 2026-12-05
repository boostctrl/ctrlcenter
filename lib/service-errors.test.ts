import { describe, it, expect } from "vitest";
import { serviceTrouble, troubleLine, troubleTitle } from "./service-errors";

// #704: a refused key read "Sonarr can't be reached", though Sonarr answered.
describe("what an integration's error says of the service", () => {
  it("tells no answer from a refused sign-in from anything else", () => {
    for (const e of ["Couldn't connect", "Timed out", "Connection closed", "Session closed", "Connection lost, or the response was too large"]) {
      expect(serviceTrouble(e), e).toBe("unreachable");
    }
    for (const e of [
      "Invalid API key",
      "Invalid API key, or it isn't admin's",
      "Login failed — check the username and password",
      "NPM refused the sign-in",
      "HTTP 401",
      "HTTP 403",
    ]) {
      expect(serviceTrouble(e), e).toBe("refused");
    }
    for (const e of ["HTTP 500", "HTTP 4010", "Not a JSON response", "Set a valid http(s) URL"]) {
      expect(serviceTrouble(e), e).toBe("other");
    }
  });

  it("heads each as it is", () => {
    expect(troubleTitle("Sonarr", "Timed out")).toBe("Sonarr can't be reached");
    expect(troubleTitle("Sonarr", "Invalid API key")).toBe("Sonarr refused the sign-in");
    expect(troubleTitle("Sonarr", "HTTP 500")).toBe("Sonarr isn't working");
  });

  // The Integrations deck's list of what's wrong, under each service's name.
  it("says each as a line under the service's name", () => {
    expect(troubleLine("Timed out")).toBe("Can't reach it: Timed out");
    expect(troubleLine("Invalid API key")).toBe("Refused the sign-in: Invalid API key");
    expect(troubleLine("HTTP 500")).toBe("Not working: HTTP 500");
    expect(troubleLine(null)).toBe("Can't reach it");
  });
});
