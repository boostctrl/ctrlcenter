// Whether a stored password or key would go where it goes now: the same kind
// of service at the same address, as the config `then` (a dated copy's, or an
// imported file's) has it and as this one does. Only then is one that's missing
// there taken from here (./going-back.ts, ./redact.ts). An address that's
// missing itself is no other: it comes from here too, with the password.
import { isDeepStrictEqual } from "node:util";

export const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const PLACE = ["type", "url", "host", "port", "issuer"];

export function samePlace(then: unknown, now: unknown, missing: (v: string) => boolean): boolean {
  if (!isRecord(then) || !isRecord(now)) return false;
  const headers = (v: Record<string, unknown>) => (Array.isArray(v.headers) ? v.headers.map((h) => (h as { name?: unknown }).name) : []);
  return (
    PLACE.every((k) => then[k] === now[k] || (typeof then[k] === "string" && missing(then[k]))) &&
    (then.smtp === undefined || samePlace(then.smtp, now.smtp, missing)) &&
    isDeepStrictEqual(headers(then), headers(now))
  );
}
