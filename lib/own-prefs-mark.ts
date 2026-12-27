import { createHmac, randomBytes } from "node:crypto";
import { persistedSessionSecret } from "./session-secret";
import { globalSingleton } from "./singleton";

// Only until a restart, when there's no secret kept: never ADMIN_PASSWORD,
// which could be guessed at from a value every service at this address is
// sent. A cookie from before the restart is then no one's, and the next page
// writes it anew.
const UNKEPT = globalSingleton("__ctrlcenterOwnPrefsSecret", () => randomBytes(32).toString("base64url"));

// What the cookie of a browser that keeps its own settings (#1108) calls the
// account it's for (lib/own-prefs-cookie.ts): keyed by a secret only the
// server has (#1394), and handed to that account's own pages, which write it.
export async function ownPrefsMark(accountId: string): Promise<string> {
  const secret = process.env.SESSION_SECRET || (await persistedSessionSecret()) || UNKEPT;
  return createHmac("sha256", secret).update(`own-prefs\0${accountId}`).digest("base64url").slice(0, 22);
}
