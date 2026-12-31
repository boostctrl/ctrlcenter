import { createHmac, randomBytes } from "node:crypto";
import { globalSingleton } from "../singleton";

// Tells one stored key or password from the next without saying anything of
// either (#1529): an admin's page has a placeholder for it (#382), and with
// this, whether it was changed since the page was opened. The key it's made
// with is this run's alone and never written down, so nothing can be guessed at
// from a mark, and one from before a restart is no longer known.
const run = globalSingleton("__ctrlcenterKeyMarks", () => ({ id: randomBytes(6).toString("base64url"), key: randomBytes(32) }));

export const keyMark = (integration: string, field: string, value: string): string =>
  `${run.id}.${createHmac("sha256", run.key).update(JSON.stringify([integration, field, value])).digest("base64url").slice(0, 22)}`;

export const markKnown = (mark: unknown): mark is string => typeof mark === "string" && mark.startsWith(`${run.id}.`);
