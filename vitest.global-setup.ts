// One temporary folder per test run (#820): every folder the tests make
// with fs.mkdtemp lands inside it, through TMPDIR, which the workers inherit,
// and the whole of it goes when the run ends. Before this they piled up in
// the system's temp directory, about 33,000 of them after a few weeks.
// Per run, so two runs side by side (two checkouts) never touch each other's.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export default function setup(): () => void {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ctrlcenter-vitest-"));
  const before = process.env.TMPDIR;
  process.env.TMPDIR = dir;
  return () => {
    if (before === undefined) delete process.env.TMPDIR;
    else process.env.TMPDIR = before;
    fs.rmSync(dir, { recursive: true, force: true });
  };
}
