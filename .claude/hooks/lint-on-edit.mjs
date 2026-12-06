// Claude Code PostToolUse hook (#809): lint the file an edit just touched,
// so an ESLint error shows up at the edit instead of a minute into the
// quality gate. Errors only, as `npm run lint` fails only on errors; exit 2
// hands them back to Claude to fix. Anything else (not a script, outside
// the repo, ESLint missing) passes silently.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

let input = {};
try {
  input = JSON.parse(fs.readFileSync(0, "utf8"));
} catch {
  process.exit(0);
}
const root = process.env.CLAUDE_PROJECT_DIR || process.cwd();
const file = input.tool_response?.filePath ?? input.tool_input?.file_path;
if (!file || !/\.[cm]?[jt]sx?$/.test(file) || !fs.existsSync(file)) process.exit(0);

const rel = path.relative(root, path.resolve(root, file));
if (rel.startsWith("..") || path.isAbsolute(rel)) process.exit(0);
if (/(^|\/)(node_modules|\.next|\.claude\/worktrees)\//.test(rel)) process.exit(0);

const eslint = path.join(root, "node_modules", ".bin", "eslint");
if (!fs.existsSync(eslint)) process.exit(0);

const run = spawnSync(
  eslint,
  ["--quiet", "--no-warn-ignored", "--cache", "--cache-location", "node_modules/.cache/eslint-on-edit", rel],
  { cwd: root, encoding: "utf8" }
);
if (run.status === 0) process.exit(0);
const out = `${run.stdout ?? ""}${run.stderr ?? ""}`.trim();
if (run.status === 1) {
  console.error(`ESLint errors in ${rel}; npm run lint fails on these:\n${out}`);
  process.exit(2);
}
// ESLint itself failed (a broken config, a crash): say so, don't block.
console.error(`ESLint couldn't lint ${rel}: ${out || run.error?.message || `exit ${run.status}`}`);
process.exit(1);
