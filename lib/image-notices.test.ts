import { describe, expect, it } from "vitest";
import { branchOf, imageNotices, parseInstalled, textsFor } from "../scripts/image-notices.mjs";

// The image's own notices (#912): Node.js and the base image's packages.
const DB = `C:Q1abc=
P:busybox
V:1.37.0-r18
A:x86_64
L:GPL-2.0-only
o:busybox

P:musl
V:1.2.5-r10
L:MIT
o:musl

P:ca-certificates-bundle
L:MPL-2.0 AND MIT
o:ca-certificates

P:libgcc
L:GPL-2.0-or-later AND LGPL-2.1-or-later
o:gcc
`;

describe("the image's notices (#912)", () => {
  it("reads Alpine's installed packages: name, licence and origin, by name", () => {
    expect(parseInstalled(DB)).toEqual([
      { name: "busybox", licence: "GPL-2.0-only", origin: "busybox" },
      { name: "ca-certificates-bundle", licence: "MPL-2.0 AND MIT", origin: "ca-certificates" },
      { name: "libgcc", licence: "GPL-2.0-or-later AND LGPL-2.1-or-later", origin: "gcc" },
      { name: "musl", licence: "MIT", origin: "musl" },
    ]);
    expect(parseInstalled("P:x\n")).toEqual([{ name: "x", licence: "unknown", origin: "x" }]);
  });

  it("finds the aports branch of a release", () => {
    expect(branchOf("3.22.2\n")).toBe("v3.22");
    expect(branchOf("edge")).toBe("master");
  });

  it("carries each GPL, LGPL and MPL text named, once", () => {
    expect(textsFor(parseInstalled(DB)).map((t: { file: string }) => t.file)).toEqual(["LGPL-2.1.txt", "GPL-2.0.txt", "MPL-2.0.txt"]);
    expect(textsFor([{ name: "x", licence: "LGPL-3.0-or-later", origin: "x" }]).map((t: { file: string }) => t.file)).toEqual(["LGPL-3.0.txt", "GPL-3.0.txt"]);
    expect(textsFor([{ name: "x", licence: "MIT", origin: "x" }])).toEqual([]);
  });

  it("says where each package's source is, with no versions", () => {
    const out = imageNotices({
      packages: parseInstalled(DB),
      release: "3.22.2",
      nodeLicense: "Node.js is licensed for use as follows:\n",
      texts: [{ name: "GNU General Public License, version 2", text: "GNU GENERAL PUBLIC LICENSE" }],
    });
    expect(out).toContain("Node.js (the runtime)");
    expect(out).toContain("Node.js is licensed for use as follows:");
    expect(out).toContain("https://gitlab.alpinelinux.org/alpine/aports/-/tree/v3.22/");
    expect(out).toContain("busybox (from busybox): GPL-2.0-only");
    expect(out).toContain("GNU GENERAL PUBLIC LICENSE");
    expect(out).not.toContain("1.37.0");
  });
});
