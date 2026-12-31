// A release's image, running on a folder of its own, and the people signed in
// to it: what the upgrade check (upgrade-check.mjs, #1462) and the maker of
// the tests' fixtures (release-home.mjs, #1446) share. It asks for Docker and
// nothing from node_modules: the image workflow runs it with nothing
// installed.
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";

export const IMAGE = "ghcr.io/boostctrl/ctrlcenter";

// The people in every home the fixtures were made from, and what they sign in
// with. All made up, as is everything else in them.
export const PEOPLE = {
  admin: { username: "admin", password: "made-up-admin-password" },
  alex: { username: "alex", password: "made-up-alex-password" },
  sam: { username: "sam", password: "made-up-sam-password" },
};
// What a person's browser says it is, and where they come from: nothing of
// the machine this runs on.
const HEADERS = { "User-Agent": "Mozilla/5.0 (Tablet; made up for the upgrade tests)", "X-Forwarded-For": "192.0.2.10" };

export const docker = (...args) => execFileSync("docker", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 64 * 1024 * 1024 }).trim();
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export async function until(what, ms, ready) {
  const end = Date.now() + ms;
  for (;;) {
    const answer = await ready();
    if (answer) return answer;
    if (Date.now() > end) throw new Error(`${what}: not after ${Math.round(ms / 1000)} seconds.`);
    await wait(250);
  }
}

// Start `image` on `dir`, as whoever runs this, and wait until it answers.
// On a port of 127.0.0.1's own choosing, or on the host's network at `port`,
// where it reaches the sample services.
export async function start(image, dir, { name, port, env = {} }) {
  try {
    docker("rm", "-f", name);
  } catch {
    // None left of an earlier run.
  }
  const at = port ? ["--network", "host", "-e", "HOSTNAME=127.0.0.1", "-e", `PORT=${port}`] : ["-p", "127.0.0.1::3000"];
  const vars = { ADMIN_PASSWORD: PEOPLE.admin.password, TRUSTED_PROXY_HOPS: "1", ...env };
  docker(
    "run", "-d", "--name", name, "--memory", "700m", "--user", `${process.getuid()}:${process.getgid()}`, "-v", `${dir}:/config`,
    ...at, ...Object.entries(vars).flatMap(([k, v]) => ["-e", `${k}=${v}`]), image
  );
  const base = `http://127.0.0.1:${port ?? docker("port", name, "3000/tcp").split("\n")[0].split(":").pop()}`;
  const logs = () => execFileSync("sh", ["-c", `docker logs ${name} 2>&1`], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  try {
    await until(`${image} answers on ${dir}`, 120_000, async () => {
      if (docker("inspect", "-f", "{{.State.Running}}", name) !== "true") throw new Error(`${image} stopped as it started.`);
      return (await fetch(`${base}/api/health`).catch(() => null))?.ok;
    });
  } catch (e) {
    const said = logs().split("\n").slice(-60).join("\n");
    docker("rm", "-f", name);
    throw new Error(`${e.message}\n${said}`);
  }
  return { base, name, image, logs, stop: () => docker("stop", "-t", "20", name), remove: () => docker("rm", "-f", name) };
}

// Someone at the site: their cookies, and what they ask it.
export function person(base, { cookies = {}, headers = {} } = {}) {
  const jar = { ...cookies };
  const ask = async (method, path, body, more = {}) => {
    const form = body instanceof FormData;
    const res = await fetch(base + path, {
      method,
      redirect: "manual",
      signal: AbortSignal.timeout(120_000),
      headers: {
        Origin: base,
        ...HEADERS,
        ...headers,
        ...(Object.keys(jar).length ? { Cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join("; ") } : {}),
        ...(body === undefined || form ? {} : { "Content-Type": "application/json" }),
        ...more,
      },
      body: body === undefined || form ? body : JSON.stringify(body),
    });
    for (const line of res.headers.getSetCookie()) {
      const [, k, v] = /^([^=]+)=([^;]*)/.exec(line) ?? [];
      if (k) jar[k] = v;
    }
    const text = await res.text();
    let json;
    try {
      json = JSON.parse(text);
    } catch {
      // A page.
    }
    return { ok: res.ok, status: res.status, text, json };
  };
  // The same, for an answer it can't do without.
  const must = async (method, path, body, more) => {
    const r = await ask(method, path, body, more);
    if (!r.ok) throw new Error(`${method} ${path} answered ${r.status}: ${r.text.slice(0, 300)}`);
    return r.json ?? r.text;
  };
  return { ask, must, cookies: jar };
}

export async function signIn(base, who, code) {
  const p = person(base);
  await p.must("POST", "/api/login", { ...who, ...(code ? { totp: code } : {}) });
  return p;
}

// The code an authenticator app shows for a secret.
export function totpCode(secret, at = Date.now()) {
  const bits = [...secret.replace(/=+$/, "")].map((c) => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(c).toString(2).padStart(5, "0")).join("");
  const step = Buffer.alloc(8);
  step.writeBigUInt64BE(BigInt(Math.floor(at / 30_000)));
  const mac = crypto.createHmac("sha1", Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)))).update(step).digest();
  return String((mac.readUInt32BE(mac[19] & 15) & 0x7fffffff) % 1e6).padStart(6, "0");
}

// Hours of checks for these apps, as 2.x kept them (status-history.json),
// which every 3.x release takes into its own database as it starts: history
// of the days before today, in that release's own writing.
export function pastChecks(apps, days, now = Date.now()) {
  const HOUR = 3_600_000;
  const hour = Math.floor(now / HOUR);
  const history = { apps: {}, recent: {}, downSince: {}, outages: {} };
  apps.forEach((id, n) => {
    const hours = {};
    for (let h = hour - days * 24; h < hour; h++) hours[h] = (h + n) % 37 === 0 ? [40, 20, 40, 4000, 300] : [60, 0, 60, 60 * (20 + n), 90];
    history.apps[id] = hours;
    const down = (hour - 30 - n) * HOUR;
    history.outages[id] = [[down, down + HOUR, "The power went"], [down + 9 * HOUR, down + 10 * HOUR]];
  });
  return history;
}
