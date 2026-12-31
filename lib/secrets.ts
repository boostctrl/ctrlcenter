import { AsyncLocalStorage } from "node:async_hooks";

// Secrets that can live in the environment instead of config.yaml: a
// CTRLCENTER_* variable, when set, beats the stored value. One helper so
// every credential field — integration passwords/keys, the CalDAV password,
// the SMTP password — resolves the same way (#212). Resolution happens at use
// time, server-side only; the resolved value never lands in the config file
// or any serialized settings object.
export function resolveSecret(envName: string, stored: string): string {
  if (envSecretsOff.getStore()) return stored;
  return process.env[envName] || stored;
}

// `${NAME}` references in a stored value (#300): an integration's URL,
// username, password or key, and an API widget's URL and header values
// (#302), can name environment variables instead of holding the secret.
// Expanded server-side at use time; an unset variable expands to "". Inside
// withoutEnvSecrets every reference expands to "", so a probe of a typed-in
// URL can't be handed one.
const ENV_REF = /\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g;
// The app's own credentials are never a service's (#378): the admin password,
// the cookie-signing secret and the key config.yaml's secrets are encrypted
// with, or were, always expand to "", so no widget or integration can carry
// them to the host it calls.
const RESERVED_ENV = new Set(["ADMIN_PASSWORD", "SESSION_SECRET", "CONFIG_KEY", "CONFIG_KEY_PREVIOUS"]);
export function expandEnvRefs(value: string): string {
  if (!value.includes("${")) return value;
  const off = envSecretsOff.getStore();
  return value.replace(ENV_REF, (_, name: string) =>
    off || RESERVED_ENV.has(name) ? "" : (process.env[name] ?? "")
  );
}

// The variables a value names, but for the app's own, which it can't have.
export const envRefs = (value: string): string[] => [...value.matchAll(ENV_REF)].map((m) => m[1]).filter((name) => !RESERVED_ENV.has(name));

// Those that aren't set, so a field read as empty can say why (#651's try-out:
// a Homepage widget's {{HOMEPAGE_VAR_…}} comes in as a reference whose variable
// may not be set yet). None inside withoutEnvSecrets, where every reference is
// empty on purpose.
export const unsetEnvRefs = (value: string): string[] => (envSecretsOff.getStore() ? [] : envRefs(value).filter((name) => !process.env[name]));

// Env-held secrets belong to the services they were configured for. A "Test
// connection" probe takes its URL from the admin form, so if it ran with them
// it would send e.g. CTRLCENTER_SONARR_KEY to whatever URL was typed in —
// handing out a secret the UI otherwise never reveals. Probes that target
// anything other than the saved URL run inside withoutEnvSecrets, where
// resolveSecret sees only the values the request itself supplied.
const envSecretsOff = new AsyncLocalStorage<true>();

export function withoutEnvSecrets<T>(fn: () => Promise<T>): Promise<T> {
  return envSecretsOff.run(true, fn);
}

// Whether a probe URL is the saved one, ignoring case, surrounding space, and
// trailing slashes — the forms people actually retype a URL in.
export function isSavedUrl(candidate: string, saved: string): boolean {
  const norm = (u: string) => u.trim().replace(/\/+$/, "").toLowerCase();
  return saved.trim() !== "" && norm(candidate) === norm(saved);
}
