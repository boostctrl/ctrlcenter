// A persona's browser (#692). Each step of an audit is a short script that
// imports this, does one thing a person would do, and looks at the result:
//
//   import { persona } from "<repo>/.claude/skills/persona-audit/browse.mjs";
//   const { page, base, look, done } = await persona("installer", "phone");
//   await page.goto(base + "/admin");
//   await page.getByLabel("Password").fill("…");
//   await page.getByRole("button", { name: "Sign in", exact: true }).click();
//   await look("after-sign-in");
//   await done();
//
// The session (cookies, local storage) is kept per persona between scripts,
// so the next step carries on where this one stopped. `look` shows the page
// the way a person meets it: its accessibility tree (what a screen reader
// reads; the names to click by) and a screenshot to open with the Read tool.
//
// Environment: PERSONA_INSTANCE, the instance.json that start.mjs wrote;
// PERSONA_OUT, where each persona's session and pictures go (default: beside
// instance.json); CHROMIUM_PATH, a Chromium if Playwright's isn't installed.
import fs from "node:fs";
import path from "node:path";
import { chromium, devices } from "playwright-core";
import { stubThirdParty } from "../../../scripts/third-party-stubs.mjs";

const VIEWPORTS = {
  desktop: { viewport: { width: 1440, height: 900 } },
  laptop: { viewport: { width: 1280, height: 800 } },
  tablet: { ...devices["iPad (gen 7)"], defaultBrowserType: undefined },
  phone: { ...devices["iPhone 13"], defaultBrowserType: undefined },
};

export async function persona(name, device = "desktop", { colorScheme = "light" } = {}) {
  const instanceFile = process.env.PERSONA_INSTANCE;
  if (!instanceFile) throw new Error("Set PERSONA_INSTANCE to the instance.json start.mjs wrote.");
  const instance = JSON.parse(fs.readFileSync(instanceFile, "utf8"));
  const dir = path.join(process.env.PERSONA_OUT ?? path.dirname(instanceFile), "personas", name);
  fs.mkdirSync(dir, { recursive: true });
  const stateFile = path.join(dir, `session-${device}.json`);
  if (!VIEWPORTS[device]) throw new Error(`device is one of ${Object.keys(VIEWPORTS).join(", ")}`);

  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  const context = await browser.newContext({
    ...VIEWPORTS[device],
    colorScheme,
    ...(fs.existsSync(stateFile) ? { storageState: stateFile } : {}),
  });
  await stubThirdParty(context);
  const page = await context.newPage();

  // What went wrong underneath, reported by `done`: a person wouldn't see
  // these, but they explain what the person did see.
  const trouble = [];
  page.on("pageerror", (e) => trouble.push(`page error: ${e.message}`));
  page.on("console", (m) => m.type() === "error" && trouble.push(`console error: ${m.text()}`));
  page.on("response", (r) => r.status() >= 500 && trouble.push(`HTTP ${r.status()} ${r.url()}`));

  let shots = fs.readdirSync(dir).filter((f) => f.endsWith(".png")).length;
  const look = async (label) => {
    await page.waitForLoadState("load");
    await page.waitForTimeout(600);
    const file = path.join(dir, `${String(++shots).padStart(2, "0")}-${device}-${label}.png`);
    await page.screenshot({ path: file, fullPage: true });
    const sideways = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    const tree = await page.locator("body").ariaSnapshot();
    console.log(`--- ${label} · ${page.url()} · ${device}`);
    console.log(tree);
    if (sideways > 0) console.log(`(the page scrolls sideways by ${sideways}px)`);
    console.log(`screenshot: ${file}`);
    return { tree, screenshot: file };
  };

  const done = async () => {
    await context.storageState({ path: stateFile });
    if (trouble.length) console.log(`underneath:\n  ${[...new Set(trouble)].join("\n  ")}`);
    await browser.close();
  };

  return { page, context, base: instance.base, instance, look, done };
}
