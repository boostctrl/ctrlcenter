// A home as a release left it, opened by today's code: the folder made of
// the fixtures (README.md) in a place of its own, the clock at when the
// release stopped, and nothing this process knew of another folder.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { vi } from "vitest";

export type Painted = { classes: string[]; attrs: Record<string, string>; vars: Record<string, string> };
export type Browser = {
  policy: "all" | "packs";
  painted: { dark: Painted; light: Painted };
  opens: { headings: string[]; favorites: string[] };
  storage: Record<string, string>;
  cookies: Record<string, string>;
};
type Outage = { startMs: number; endMs: number | null; downMs: number; exact: boolean; recorded?: true; note?: string };
// What the release said of itself, and what it handed out.
export type About = {
  release: string;
  wroteAt: number;
  cookies: Record<string, Record<string, string>>;
  totp: { id: string; secret: string; recovery: string[] };
  invite?: string;
  tokens?: string[];
  outages: Record<string, Outage[]>;
  history: Record<string, number>;
  browsers?: Record<string, Browser>;
};

// The releases there are fixtures of, oldest first.
export const RELEASES = fs
  .readdirSync(__dirname)
  .flatMap((name) => /^data-(\d+\.\d+)$/.exec(name)?.[1] ?? [])
  .sort((a, b) => a.localeCompare(b, "en", { numeric: true }));

export const about = (release: string): About => JSON.parse(fs.readFileSync(path.join(__dirname, `data-${release}`, "about.json"), "utf8"));

export function openHome(release: string): { dir: string; at: (name: string) => string; about: About; close: () => void } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `ctrlcenter-from-${release}-`));
  fs.cpSync(path.join(__dirname, `data-${release}`), dir, { recursive: true });
  fs.copyFileSync(path.join(__dirname, `config-${release}.yaml`), path.join(dir, "config.yaml"));
  process.env.CONFIG_PATH = path.join(dir, "config.yaml");
  const said = about(release);
  vi.useFakeTimers({ now: said.wroteAt, toFake: ["Date"] });
  vi.resetModules();
  for (const key of Object.keys(globalThis)) if (key.startsWith("__ctrlcenter")) delete (globalThis as Record<string, unknown>)[key];
  return {
    dir,
    at: (name) => path.join(dir, name),
    about: said,
    close: () => {
      vi.useRealTimers();
      delete process.env.CONFIG_PATH;
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}
