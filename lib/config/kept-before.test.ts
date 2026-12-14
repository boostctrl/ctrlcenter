import { afterAll, describe, expect, it } from "vitest";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { keptBefore, keptNoteFile, noteKeptBefore } from "./kept-before";

// #960: what config.yaml.bak was kept before, noted beside it, as what's in
// it can't tell.
const dir = await fs.mkdtemp(path.join(os.tmpdir(), "ctrl-kept-"));
const bak = path.join(dir, "config.yaml.bak");
afterAll(() => fs.rm(dir, { recursive: true, force: true }));

describe("what config.yaml.bak was kept before", () => {
  it("is what was noted, for the copy it was noted with", async () => {
    await fs.writeFile(bak, "settings:\n  title: Home\n");
    await noteKeptBefore(bak, "settings:\n  title: Home\n", "save");
    expect(keptNoteFile(bak)).toBe(`${bak}.json`);
    expect(await keptBefore(bak, "settings:\n  title: Home\n")).toBe("save");
    // Another copy in its place: not this note's.
    expect(await keptBefore(bak, "settings:\n  title: Away\n")).toBeUndefined();
  });

  it("isn't known without a note, or from one it can't read", async () => {
    await fs.rm(keptNoteFile(bak), { force: true });
    expect(await keptBefore(bak, "x: 1\n")).toBeUndefined();
    await fs.writeFile(keptNoteFile(bak), "not json");
    expect(await keptBefore(bak, "x: 1\n")).toBeUndefined();
    await noteKeptBefore(bak, "x: 1\n", "import");
    const note = JSON.parse(await fs.readFile(keptNoteFile(bak), "utf8"));
    await fs.writeFile(keptNoteFile(bak), JSON.stringify({ ...note, before: "whim" }));
    expect(await keptBefore(bak, "x: 1\n")).toBeUndefined();
  });

  it.skipIf(process.platform === "win32")("is private, like the copy", async () => {
    await noteKeptBefore(bak, "x: 1\n", "upgrade");
    expect((await fs.stat(keptNoteFile(bak))).mode & 0o777).toBe(0o600);
  });

  it("doesn't stop the copy when the note can't be written", async () => {
    // Its folder is a file.
    await expect(noteKeptBefore(path.join(bak, "config.yaml.bak"), "x: 1\n", "import")).resolves.toBeUndefined();
    await expect(fs.access(`${bak}/config.yaml.bak.json`)).rejects.toBeTruthy();
  });
});
