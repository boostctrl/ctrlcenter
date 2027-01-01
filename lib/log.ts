// Minimal leveled logger for server-side diagnostics. The app previously
// swallowed every failure silently (a timed-out weather fetch, a rejected alert
// webhook, an unreadable feed), which made problems hard to trace. This writes
// one structured line per event to stdout/stderr so they surface in `docker
// logs` / the console.
//
// Level threshold via the LOG_LEVEL env var (debug | info | warn | error;
// default "info"). Context is passed as a flat object and rendered as
// space-separated key=value pairs. NOTE: never pass secrets or full third-party
// URLs (which can embed tokens, e.g. a private .ics address) — log the host
// instead (see `hostOf`).
import { failureReason, unsendable } from "./check-failure";

type Level = "debug" | "info" | "warn" | "error";

const ORDER: Record<Level, number> = { debug: 10, info: 20, warn: 30, error: 40 };
const threshold = ORDER[(process.env.LOG_LEVEL as Level) ?? "info"] ?? ORDER.info;

function render(meta?: Record<string, unknown>): string {
  if (!meta) return "";
  const parts: string[] = [];
  for (const [key, value] of Object.entries(meta)) {
    if (value === undefined) continue;
    let str: string;
    if (typeof value === "string") str = value;
    else {
      try {
        str = JSON.stringify(value);
      } catch {
        str = String(value);
      }
    }
    // Keep each pair on one line so a log line stays greppable, and free of
    // control characters: a logged string may be a sender's (a webhook's
    // event type), and an escape sequence would reach the terminal as is.
    parts.push(`${key}=${str.replace(/[\p{Cc}\s]+/gu, " ")}`);
  }
  return parts.length ? " " + parts.join(" ") : "";
}

function emit(level: Level, msg: string, meta?: Record<string, unknown>): void {
  if (ORDER[level] < threshold) return;
  // The message too, but for its lines: a parser's words on a file run over several.
  const line = `${new Date().toISOString()} ${level.toUpperCase().padEnd(5)} ctrlcenter: ${msg.replace(/[^\P{Cc}\n\t]+/gu, " ")}${render(meta)}`;
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
}

export const log = {
  debug: (msg: string, meta?: Record<string, unknown>) => emit("debug", msg, meta),
  info: (msg: string, meta?: Record<string, unknown>) => emit("info", msg, meta),
  warn: (msg: string, meta?: Record<string, unknown>) => emit("warn", msg, meta),
  error: (msg: string, meta?: Record<string, unknown>) => emit("error", msg, meta),
};

// The host of a URL, for logging without leaking a token embedded in the path
// or query. Falls back to "(invalid url)" so a bad value never throws in a log.
export function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return "(invalid url)";
  }
}

// A short reason string for a failed fetch/parse, distinguishing a timeout
// (AbortError) from other network/parse errors. fetch's own message for a URL
// it couldn't parse quotes the whole URL, a key in its query included, so that
// one is reduced to what Node's URL parser says (#402), and what it won't send
// at all is said in words of our own, as is what isn't JSON, whose first words
// the parser gives. Its bare "fetch failed" says nothing: the reason it wraps (a name not found, a refused
// connection, an untrusted certificate) is said instead (#666).
export function errorReason(e: unknown): string {
  if (!(e instanceof Error)) return String(e);
  if (e.name === "AbortError") return "timeout";
  if (e.message.startsWith("Failed to parse URL")) return "Invalid URL";
  if (e instanceof SyntaxError && / is not valid JSON$/.test(e.message)) return "Not valid JSON";
  if (e.message === "fetch failed") return failureReason(e) ?? e.message;
  const unsent = unsendable(e);
  if (unsent) return unsent;
  return e.message;
}
