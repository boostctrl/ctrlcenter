import { describe, it, expect } from "vitest";
import fs from "fs/promises";
import path from "path";

const ROOT = path.resolve(__dirname, "..");

async function pages(dir: string): Promise<string[]> {
  const found: string[] = [];
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...(await pages(full)));
    else if (entry.name === "page.tsx") found.push(path.relative(ROOT, full));
  }
  return found;
}

// #770: setup and sign-in took the dashboard's title, so a tab or the
// history said "Home" for both.
describe("page titles", () => {
  it("every page names itself, but the home page and an old address that redirects", async () => {
    const untitled: string[] = [];
    for (const page of await pages(path.join(ROOT, "app"))) {
      if (page === path.join("app", "page.tsx")) continue;
      const source = await fs.readFile(path.join(ROOT, page), "utf8");
      if (/export (const metadata|async function generateMetadata)/.test(source)) continue;
      // A page that only sends you on: it redirects, and renders nothing.
      if (/redirect\(/.test(source) && !/return\s*[(<]/.test(source)) continue;
      untitled.push(page);
    }
    expect(untitled).toEqual([]);
  });
});
