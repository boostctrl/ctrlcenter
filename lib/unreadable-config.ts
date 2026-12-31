import { configCopies, COPIES_FOLDER } from "./config/copies";
import { log } from "./log";

// What's logged while config.yaml can't be read (#264): the reason, once each
// time it changes and again each minute it goes on. A page load is several
// requests, each failing the same way, and anyone can send one. Only the
// message: an error's other fields can hold the file's text, secrets
// included (#858). And where its earlier versions are, if there are any
// (#1413): the page can't say, as who's an admin is in that same file.
let lastNoted: { message: string; at: number } | null = null;
export async function noteUnreadable(e: unknown): Promise<void> {
  const message = e instanceof Error ? e.message : String(e);
  const now = Date.now();
  if (lastNoted && lastNoted.message === message && now - lastNoted.at < 60_000) return;
  lastNoted = { message, at: now };
  const kept = (await configCopies()).length > 0;
  log.error(`CtrlCenter couldn't read its configuration, so it answers 503 until it can: ${message}${kept ? `. Earlier versions of it are in ${COPIES_FOLDER}/, beside it.` : ""}`);
}
