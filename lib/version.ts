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
  const [tag, commit] = (env ?? "").trim().split(/\s+/);
  return {
    version: pkg.version,
    build: tag ? { tag, commit: commit && /^[0-9a-f]{7,40}$/i.test(commit) ? commit.slice(0, 7) : null } : null,
  };
}
