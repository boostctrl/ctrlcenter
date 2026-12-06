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
// `look` also prints what has keyboard focus, the messages that flashed up
// since the last look (toasts, alerts, live regions), files downloaded and
// tabs opened; it saves the whole page and, separately, the screen as the
// person sees it (fixed bars sit over the middle of a whole-page picture).
//
// Things a script trips on that aren't findings:
// - A switch's real checkbox is visually hidden under its drawn track:
//   `getByRole("switch", …).check({ force: true })`, or click its label.
// - "Sign in" also matches "Sign in with a passkey": pass `exact: true`.
// - Each script is a fresh page load. Do what must happen on one page (fill
//   a form, then save it) in one script.
// - An editor's region is named for what it edits ("Edit Plex"), so typing a
//   new name renames it: find the region before typing, and keep it.
// - A label matches inside longer ones: "URL" also finds "Icon (slug or
//   image URL)". Pass `exact: true`.
// - The browser's clock is the instance's site time zone (instance.json
//   `timeZone`), as for a person living there.
// - The city search knows Chicago, Berlin and London (a stub); any other
//   city finds nothing, as an unknown one does live.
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
  const dir = path.resolve(process.env.PERSONA_OUT ?? path.dirname(instanceFile), "personas", name);
  fs.mkdirSync(dir, { recursive: true });
  const stateFile = path.join(dir, `session-${device}.json`);
  if (!VIEWPORTS[device]) throw new Error(`device is one of ${Object.keys(VIEWPORTS).join(", ")}`);

  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  const context = await browser.newContext({
    ...VIEWPORTS[device],
    colorScheme,
    timezoneId: instance.timeZone ?? "America/Chicago",
    acceptDownloads: true,
    ...(fs.existsSync(stateFile) ? { storageState: stateFile } : {}),
  });
  await stubThirdParty(context);
  // What flashes up and goes (a toast, a "Saved"), kept until the next look.
  await context.addInitScript(() => {
    const seen = (window.__personaMessages = []);
    const note = (el) => {
      const text = el?.textContent?.trim().slice(0, 200);
      if (text && seen[seen.length - 1] !== text) seen.push(text);
    };
    const live = '[role="status"], [role="alert"], [aria-live]:not([aria-live="off"])';
    new MutationObserver((records) => {
      for (const r of records) {
        const el = r.target.nodeType === 1 ? r.target : r.target.parentElement;
        const region = el?.closest?.(live) ?? (el?.matches?.(live) ? el : null);
        if (region) note(region);
        for (const n of r.addedNodes) if (n.nodeType === 1 && n.matches(live)) note(n);
      }
    }).observe(document, { subtree: true, childList: true, characterData: true });
  });
  const page = await context.newPage();
  const events = [];
  page.on("download", async (d) => {
    const file = path.join(dir, d.suggestedFilename());
    await d.saveAs(file).catch(() => {});
    events.push(`downloaded ${d.suggestedFilename()} → ${file}`);
  });
  context.on("page", (p) => p !== page && events.push(`opened a new tab: ${p.url() || "(loading)"}`));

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
    const stem = path.join(dir, `${String(++shots).padStart(2, "0")}-${device}-${label}`);
    const file = `${stem}.png`;
    const screen = `${stem}-screen.png`;
    await page.screenshot({ path: file, fullPage: true });
    await page.screenshot({ path: screen });
    const sideways = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    const tree = await page.locator("body").ariaSnapshot();
    const focused = page.locator("*:focus");
    const focus = (await focused.count()) ? (await focused.first().ariaSnapshot()).replace(/^- /, "").split("\n")[0] : "nothing (the page itself)";
    const messages = await page.evaluate(() => (window.__personaMessages ?? []).splice(0));
    console.log(`--- ${label} · ${page.url()} · ${device}`);
    console.log(tree);
    console.log(`focus: ${focus}`);
    if (messages.length) console.log(`messages since the last look:\n  ${messages.join("\n  ")}`);
    for (const e of events.splice(0)) console.log(e);
    if (sideways > 0) console.log(`(the page scrolls sideways by ${sideways}px)`);
    console.log(`screenshot: ${file} (whole page), ${screen} (the screen)`);
    return { tree, focus, messages, screenshot: file, screen };
  };

  const done = async () => {
    await context.storageState({ path: stateFile });
    if (trouble.length) console.log(`underneath:\n  ${[...new Set(trouble)].join("\n  ")}`);
    await browser.close();
  };

  return { page, context, base: instance.base, instance, look, done };
}
