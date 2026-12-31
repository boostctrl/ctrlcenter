import { describe, expect, it } from "vitest";
import pkg from "../package.json";
import { appVersion, compareVersions, isNewer, isVersion, sameVersion, versionName, type AppVersion } from "./version";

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

describe("which version came first (#1458)", () => {
  const order = ["2.13.0", "3.0.0-rc.1", "3.0.0", "3.9.0", "3.9.1", "3.10.0-alpha", "3.10.0-alpha.1", "3.10.0-beta", "3.10.0-rc", "3.10.0-rc.1", "3.10.0-rc.2", "3.10.0-rc.10", "3.10.0", "3.10.1-rc.1", "3.10.1", "3.11.0", "4.0.0"];

  it("goes by the numbers, with a candidate before its release", () => {
    for (const [i, a] of order.entries()) for (const [j, b] of order.entries()) expect(Math.sign(compareVersions(a, b)), `${a} and ${b}`).toBe(Math.sign(i - j));
  });

  it("can't tell with what isn't a version", () => {
    for (const no of ["", "latest", "3.10", "v3.10.0", "3.10.0-", "3.10.0-rc..1", "3.10.0\n"]) {
      expect(isVersion(no), no).toBe(false);
      expect(compareVersions(no, "3.10.0"), no).toBe(0);
    }
  });

  const release = (version: string): AppVersion => ({ version, build: null });
  const built = (version: string, tag: string, commit: string | null = null): AppVersion => ({ version, build: { tag, commit } });

  it("has a nightly after the release it follows, and before the next", () => {
    const nightly = built("3.9.0", "nightly-20261229", "1a2b3c4");
    expect(isNewer(nightly, release("3.9.0"))).toBe(true);
    expect(isNewer(release("3.9.0"), nightly)).toBe(false);
    expect(isNewer(release("3.10.0-rc.1"), nightly)).toBe(true);
    expect(isNewer(nightly, release("3.10.0-rc.1"))).toBe(false);
    // Two of them, by their dates; the version still comes first.
    expect(isNewer(built("3.9.0", "nightly-20261230"), nightly)).toBe(true);
    expect(isNewer(nightly, built("3.9.0", "nightly-20261230"))).toBe(false);
    expect(isNewer(built("3.10.0", "nightly-20260101"), nightly)).toBe(true);
  });

  it("doesn't say one is newer when it can't be told: the same version built twice", () => {
    const [mine, other, again] = [built("3.10.0", "mine"), built("3.10.0", "nightly-20261231", "1a2b3c4"), built("3.10.0", "nightly-20261231", "5d6e7f8")];
    for (const [a, b] of [[mine, release("3.10.0")], [release("3.10.0"), mine], [other, again], [again, other], [release("3.10.0"), release("3.10.0")]]) expect(isNewer(a, b)).toBe(false);
    expect(sameVersion(other, again)).toBe(false);
    expect(sameVersion(mine, built("3.10.0", "mine"))).toBe(true);
    expect(sameVersion(mine, release("3.10.0"))).toBe(false);
  });

  it("names a release by its version and a nightly by its tag", () => {
    expect([release("3.10.0-rc.2"), built("3.10.0", "nightly-20261231", "1a2b3c4")].map(versionName)).toEqual(["3.10.0-rc.2", "nightly-20261231"]);
  });
});
