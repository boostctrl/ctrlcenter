// Look at the pages a change touches as people meet them (#808): the
// production build, serving the home lab the persona audit uses (sample
// services answering every integration, two Sonarrs, an app that's always
// down, a member), signed in as the admin, the member or no one, at a
// phone's and a desktop's width, in light and dark. Each page fails on what
// the smoke test fails on: a page error, a broken same-origin request, no
// stylesheet.
//
//   npm run look -- /admin/integrations /status --as member --phone --dark
//
//   <pages>            paths to open (default: /)
//   --as WHO           admin (the default), member, or visitor (signed out)
//   --phone, --desktop one device (default: both)
//   --light, --dark    one scheme (default: both)
//   --fresh            a new install waiting at setup, instead
//   --instance FILE    use a running instance: the instance.json written by
//                      .claude/skills/persona-audit/start.mjs
//   --out DIR          where the pictures go (default: look/)
//
// The pictures are named <page>[-<who>]-<device>-<scheme>.png: the whole
// page, and on a phone also -screen.png, the first screen. Needs a build
// (`npm run build`) unless given --instance, and a Chromium as the smoke test
// does: `npx playwright-core install chromium`, or CHROMIUM_PATH.
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { devices } from "playwright-core";
import { checkPage, launchBrowser } from "./page-check.mjs";
import { stubThirdParty } from "./third-party-stubs.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const START = path.join(ROOT, ".claude", "skills", "persona-audit", "start.mjs");
const DEVICES = {
  phone: { ...devices["iPhone 13"], defaultBrowserType: undefined },
  desktop: { viewport: { width: 1440, height: 900 } },
};
const WHO = ["admin", "member", "visitor"];

function usage(problem) {
  console.error(`${problem}\nUsage: npm run look -- [/page …] [--as admin|member|visitor] [--phone|--desktop] [--light|--dark] [--fresh] [--instance FILE] [--out DIR]`);
  process.exit(2);
}

function options(argv) {
  const o = { pages: [], as: "admin", devices: [], schemes: [], fresh: false, instance: null, out: path.join(ROOT, "look") };
  for (let i = 0; i < argv.length; i++) {
    const [flag, inline] = argv[i].startsWith("--") ? argv[i].split(/=(.*)/s) : [argv[i]];
    const value = () => inline ?? argv[++i] ?? usage(`${flag} needs a value.`);
    if (flag === "--as") o.as = value();
    else if (flag === "--phone" || flag === "--desktop") o.devices.push(flag.slice(2));
    else if (flag === "--light" || flag === "--dark") o.schemes.push(flag.slice(2));
    else if (flag === "--fresh") o.fresh = true;
    else if (flag === "--instance") o.instance = path.resolve(value());
    else if (flag === "--out") o.out = path.resolve(value());
    else if (flag === "--help" || flag === "-h") usage("Look at pages of the build, as people meet them.");
    else if (flag.startsWith("/")) o.pages.push(flag);
    else usage(`Not a page or an option: ${flag} (pages start with /).`);
  }
  if (!WHO.includes(o.as)) usage(`--as is one of ${WHO.join(", ")}.`);
  if (o.pages.length === 0) o.pages.push("/");
  if (o.devices.length === 0) o.devices = Object.keys(DEVICES);
  if (o.schemes.length === 0) o.schemes = ["light", "dark"];
  return o;
}

// A new instance, through the persona audit's start.mjs: resolves once it's
// healthy and its accounts exist.
async function startInstance(state) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `ctrlcenter-look-${state}-`));
  const child = spawn(process.execPath, [START, state, dir], { stdio: ["ignore", "pipe", "pipe"] });
  let log = "";
  child.stderr.on("data", (d) => (log += d));
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      child.kill("SIGTERM");
      reject(new Error(`the instance took over 90 s to start:\n${log}`));
    }, 90_000);
    child.stdout.on("data", (d) => {
      log += d;
      if (!log.includes("\nReady.")) return;
      clearTimeout(timer);
      resolve();
    });
    child.on("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`the instance didn't start (exit ${code}):\n${log.trim()}`));
    });
  });
  const instance = JSON.parse(fs.readFileSync(path.join(dir, "instance.json"), "utf8"));
  return {
    instance,
    // Stops it, then removes its folder (#820) once it has exited.
    stop: async () => {
      child.removeAllListeners("exit");
      const exited = new Promise((resolve) => child.once("exit", resolve));
      child.kill("SIGTERM");
      await Promise.race([exited, new Promise((resolve) => setTimeout(resolve, 5_000))]);
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

const slug = (page) => page.replace(/^\/+/, "").replace(/[^a-z0-9]+/gi, "-").replace(/^-+|-+$/g, "").toLowerCase() || "home";

async function main() {
  const o = options(process.argv.slice(2));
  let instance;
  let stop = async () => {};
  if (o.instance) instance = JSON.parse(fs.readFileSync(o.instance, "utf8"));
  else {
    const state = o.fresh ? "fresh" : "populated";
    process.stdout.write(`Starting a ${state} instance … `);
    ({ instance, stop } = await startInstance(state));
    console.log(instance.base);
  }
  const account = o.as === "visitor" ? null : instance.accounts?.[o.as];
  if (o.as !== "visitor" && !account) {
    await stop();
    usage(`This instance has no ${o.as} account${instance.state === "fresh" ? " (a fresh install has only the admin)" : ""}.`);
  }

  fs.mkdirSync(o.out, { recursive: true });
  const browser = await launchBrowser();
  const failed = [];
  const files = [];
  try {
    for (const device of o.devices) {
      for (const scheme of o.schemes) {
        const context = await browser.newContext({
          ...DEVICES[device],
          colorScheme: scheme,
          timezoneId: instance.timeZone ?? "UTC",
        });
        await stubThirdParty(context);
        if (account) {
          const res = await context.request.post(`${instance.base}/api/login`, {
            data: { username: account.username, password: account.password },
            headers: { Origin: instance.base },
          });
          if (!res.ok()) throw new Error(`signing in as ${o.as} failed: HTTP ${res.status()} ${await res.text()}`);
        }
        for (const page of o.pages) {
          const name = [slug(page), o.as === "admin" ? null : o.as, device, scheme].filter(Boolean).join("-");
          const file = path.join(o.out, `${name}.png`);
          let sideways = 0;
          // On a phone, the first screen too: its tab bar is fixed to the
          // bottom, so the whole-page picture shows it partway down.
          const screen = device === "phone" ? file.replace(/\.png$/, "-screen.png") : undefined;
          const result = await checkPage(context, instance.base + page, {
            screenshot: file,
            screen,
            before: async (p) => {
              sideways = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
            },
          });
          files.push(file, ...(screen ? [screen] : []));
          const landed = new URL(result.finalUrl);
          const moved = landed.pathname + landed.search !== page ? ` (landed on ${landed.pathname}${landed.search})` : "";
          const shown = [file, screen].filter(Boolean).map((f) => path.relative(process.cwd(), f)).join(", ");
          console.log(`${result.failures.length ? "FAIL" : "ok  "}  ${page} ${device} ${scheme}${moved} → ${shown}`);
          for (const f of result.failures) console.log(`        ${f}`);
          if (sideways > 0) console.log(`        note: the page scrolls sideways by ${sideways}px`);
          if (result.failures.length) failed.push(`${page} ${device} ${scheme}`);
        }
        await context.close();
      }
    }
  } finally {
    await browser.close();
    await stop();
  }
  console.log(`\n${files.length} picture${files.length === 1 ? "" : "s"} in ${path.relative(process.cwd(), o.out) || "."}/` + (failed.length ? `; ${failed.length} failed` : ""));
  return failed.length ? 1 : 0;
}

main().then(
  (code) => process.exit(code),
  (e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  }
);
