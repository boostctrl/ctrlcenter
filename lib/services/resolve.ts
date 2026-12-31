// An integration's credentials as its client uses them (#300): `${ENV}`
// references expanded, and for the integration a 2.x config migrated to (id
// = type), the pre-3.0 environment variable (CTRLCENTER_SONARR_KEY, …)
// still beating the stored secret. Server-only; the result never leaves the
// server.
import type { Integration } from "../schema";
import { envRefs, expandEnvRefs, resolveSecret, unsetEnvRefs } from "../secrets";
import { SERVICE_META } from "./ids";

export type ResolvedIntegration = {
  // The integration it was resolved from, where there is one (a connection
  // test before saving has none): what a kept session belongs to (#855).
  id?: string;
  url: string;
  username: string;
  password: string;
  apiKey: string;
  allowInsecureTls: boolean;
  // Where a browser opens it (#1409), for the links on its page: the address
  // it's read at can be a container's name.
  openUrl?: string;
  // The variables what it signs in with is read from that aren't set, for
  // what's said when it can't be read (lib/services/unset.ts).
  unset?: string[];
};

type SignsIn = Pick<Integration, "type" | "username" | "password" | "apiKey">;

// The fields its type signs in with: another may still hold something in a
// file written by hand.
function signsInWith({ type, username, password, apiKey }: SignsIn): string[] {
  const meta = SERVICE_META[type];
  if (meta.credentials === "none") return [];
  if (meta.credentials === "userPass") return [username, password];
  return meta.keyUserHint ? [username, apiKey] : [apiKey];
}

// The variables those name, set or not.
export const variablesOf = (i: SignsIn): string[] => [...new Set(signsInWith(i).flatMap(envRefs))];

export function resolveIntegration(
  i: Pick<Integration, "id" | "type" | "url" | "username" | "password" | "apiKey" | "allowInsecureTls">
): ResolvedIntegration {
  const meta = SERVICE_META[i.type];
  const legacy = (field: "password" | "apiKey", stored: string) =>
    i.id === i.type && meta.legacyEnv && (meta.credentials === "apiKey") === (field === "apiKey")
      ? resolveSecret(meta.legacyEnv, stored)
      : stored;
  const password = legacy("password", i.password);
  const apiKey = legacy("apiKey", i.apiKey);
  const unset = [...new Set(signsInWith({ type: i.type, username: i.username, password, apiKey }).flatMap(unsetEnvRefs))];
  return {
    ...(unset.length > 0 ? { unset } : {}),
    id: i.id,
    url: expandEnvRefs(i.url),
    username: expandEnvRefs(i.username),
    password: expandEnvRefs(password),
    // A key never holds a space or a line break, and a pasted one can carry
    // either at its ends: sent as it is, it reads as a wrong key. A password
    // may hold spaces, so it is left as typed.
    apiKey: expandEnvRefs(apiKey).trim(),
    allowInsecureTls: i.allowInsecureTls,
  };
}

// What it signs in with, which the server's log leaves out of a service's own
// words (wholeReading).
export const signInOf = (cfg: Pick<ResolvedIntegration, "username" | "password" | "apiKey">): string[] => [cfg.username, cfg.password, cfg.apiKey];
