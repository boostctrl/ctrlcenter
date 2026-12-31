// Which CtrlCenter is running (#815), for the admin's Overview: the version
// from package.json, and for a build that isn't a release (the nightly) the
// build it is, which the image passes in CTRLCENTER_BUILD ("nightly-20261208
// 1a2b3c4", Dockerfile). Server-side only: the version is shown to the admin,
// never in a public page or bundle.
import pkg from "../package.json";

export type AppVersion = {
  // "3.6.0".
  version: string;
  // The build's tag and commit when it isn't a release, else null.
  build: { tag: string; commit: string | null } | null;
};

export function appVersion(env: string | undefined = process.env.CTRLCENTER_BUILD): AppVersion {
  return { version: pkg.version, build: buildOf(env) };
}

export function buildOf(env: string | undefined): AppVersion["build"] {
  const [tag, commit] = (env ?? "").trim().split(/\s+/);
  return tag ? { tag, commit: commit && /^[0-9a-f]{7,40}$/i.test(commit) ? commit.slice(0, 7) : null } : null;
}

// --- Which of two came first (#1458) ---

// A version's numbers, and what's after its dash: "3.10.0-rc.2".
const VERSION = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/;
export const isVersion = (s: string): boolean => VERSION.test(s);

// Below 0 when `a` came before `b`, above when after, 0 when they're the same,
// or one isn't a version. As semver has it: a candidate comes before its
// release, and its numbers count as numbers (rc.10 after rc.2).
export function compareVersions(a: string, b: string): number {
  const [x, y] = [VERSION.exec(a), VERSION.exec(b)];
  if (!x || !y) return 0;
  for (const i of [1, 2, 3]) if (Number(x[i]) !== Number(y[i])) return Number(x[i]) - Number(y[i]);
  if (!x[4] || !y[4]) return (x[4] ? 0 : 1) - (y[4] ? 0 : 1);
  const [p, q] = [x[4].split("."), y[4].split(".")];
  for (let i = 0; i < Math.max(p.length, q.length); i++) {
    if (p[i] === undefined || q[i] === undefined) return p[i] === undefined ? -1 : 1;
    const [n, m] = [p[i], q[i]].map((part) => (/^\d+$/.test(part) ? Number(part) : null));
    if (n !== null && m !== null && n !== m) return n - m;
    if ((n === null) !== (m === null)) return n === null ? 1 : -1;
    if (n === null && p[i] !== q[i]) return p[i] < q[i] ? -1 : 1;
  }
  return 0;
}

// The day a nightly was built: its tag's date.
const nightOf = (v: AppVersion) => /^nightly-(\d{8})$/.exec(v.build?.tag ?? "")?.[1] ?? "";

// Whether `a` is a newer CtrlCenter than `b`. A nightly has the version of the
// release or candidate it follows, so of the same version it's the newer one,
// and of two nightlies the later. Any other build can't be told from another
// of its version, and isn't said to be newer.
export const isNewer = (a: AppVersion, b: AppVersion): boolean => (compareVersions(a.version, b.version) || (nightOf(a) === nightOf(b) ? 0 : nightOf(a) > nightOf(b) ? 1 : -1)) > 0;

export const sameVersion = (a: AppVersion, b: AppVersion): boolean => a.version === b.version && a.build?.tag === b.build?.tag && a.build?.commit === b.build?.commit;

// What to call it in a sentence: "3.10.0", or a nightly by its tag.
export const versionName = (v: AppVersion): string => v.build?.tag ?? v.version;
