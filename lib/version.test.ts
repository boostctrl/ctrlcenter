import { describe, expect, it } from "vitest";
import pkg from "../package.json";
import { appVersion } from "./version";

describe("appVersion (#815)", () => {
  it("is package.json's version for a release", () => {
    expect(appVersion("")).toEqual({ version: pkg.version, build: null });
    expect(appVersion(undefined).version).toBe(pkg.version);
  });

  it("names a nightly by its tag and short commit", () => {
    expect(appVersion("nightly-20261208 1a2b3c4d5e6f").build).toEqual({ tag: "nightly-20261208", commit: "1a2b3c4" });
    expect(appVersion("nightly-20261208").build).toEqual({ tag: "nightly-20261208", commit: null });
    expect(appVersion("nightly-20261208 <b>").build).toEqual({ tag: "nightly-20261208", commit: null });
  });
});
