"use client";

// Step-up re-authentication on the client (#366). A sensitive route answers
// 403 with `reauthRequired` when the session's credentials haven't been
// proved recently; fetchWithReauth catches that, asks the mounted
// <ReauthDialog> to collect the password or the code, posts /api/reauth, and
// retries the request once. Call sites keep plain fetch semantics.
//
// The dialog registers itself here rather than through a context, so the
// helpers in plain modules (settingsApi, the monitor actions) can use it
// without a provider threading through every page.

// What the dialog is for: a step-up confirmation (403 reauthRequired), or a
// fresh sign-in after the session ended or idled out (401, #399), which
// keeps the admin's draft and retries the save once they're back in.
export type ReauthMode = "confirm" | "signin";
// A session from a provider (#504): its name, to confirm there; whether the
// account has a passkey for this address to confirm with (#676); with
// either on offer, whether it has a password to confirm with instead; and
// what's being confirmed, "Restoring a backup" (#960).
export type ReauthOptions = { provider?: string; passkey?: boolean; password?: boolean; what?: string };
type Prompt = (totpRequired: boolean, mode: ReauthMode, options: ReauthOptions) => Promise<boolean>;

// The dialogs on the page, the latest on top: a page can hold two (the site
// bar's for the palette's actions, #546, and the page's own), and the one
// that goes takes only itself with it. Null clears them all.
let prompts: Prompt[] = [];
let pending: Promise<boolean> | null = null;

// Why the last refused save was refused, as the dialog found it (#1403), for
// the words beside what it leaves unsaved, still on the page: signed out
// (#399), or still signed in and no longer an admin.
let notAdmin = false;
export function noteNotAdmin(is: boolean): void {
  notAdmin = is;
}
export const refusedWords = (): string =>
  notAdmin ? "You're no longer an admin, so this can't be saved." : "You've been signed out. Sign in again to save your changes.";

export function registerReauthPrompt(p: Prompt | null): () => void {
  if (!p) {
    prompts = [];
    return () => {};
  }
  prompts = [...prompts, p];
  return () => {
    prompts = prompts.filter((x) => x !== p);
  };
}

// Ask the admin to confirm their credentials. Concurrent callers (two
// autosaves in flight) share one dialog. False when there's no dialog
// mounted or the admin cancelled.
export function requestReauth(
  totpRequired = false,
  mode: ReauthMode = "confirm",
  options: ReauthOptions = {}
): Promise<boolean> {
  const prompt = prompts.at(-1);
  if (!prompt) return Promise.resolve(false);
  if (!pending) {
    pending = prompt(totpRequired, mode, options).finally(() => {
      pending = null;
    });
  }
  return pending;
}

type ReauthBody = { reauthRequired?: boolean; totpRequired?: boolean; provider?: string; passkey?: boolean; password?: boolean; what?: string };

export async function fetchWithReauth(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const res = await fetch(input, init);
  // The session is gone (signed out elsewhere, idled out, #399): ask for the
  // password again through the same dialog and retry, so an edit made after
  // the timeout isn't lost on the next reload.
  if (res.status === 401) {
    const ok = await requestReauth(false, "signin");
    if (!ok) return res;
    return fetch(input, init);
  }
  return confirmIfAsked(res, input, init);
}

// What a caller that shows the answer says once the dialog was cancelled: the
// server's own "Confirm it's you to continue" read as one more thing to do, or
// as something that had failed.
export const NOT_CONFIRMED = "You didn't confirm it's you, so nothing was done.";

// A request's answer, or, where it asked for a recent confirmation (403
// reauthRequired), the answer once the admin has confirmed it's them and
// it's been sent again. An ended session (401) is left to the caller: a
// check says so in its own words, where a save offers to sign in again.
export async function confirmIfAsked(res: Response, input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  if (res.status !== 403) return res;
  const body = (await res
    .clone()
    .json()
    .catch(() => null)) as ReauthBody | null;
  if (!body?.reauthRequired) return res;
  const asked = prompts.length > 0;
  const ok = await requestReauth(body.totpRequired === true, "confirm", {
    ...(typeof body.provider === "string" ? { provider: body.provider } : {}),
    ...(body.passkey === true ? { passkey: true } : {}),
    ...(body.password === false ? { password: false } : {}),
    ...(typeof body.what === "string" ? { what: body.what } : {}),
  });
  if (!ok) {
    // Not Response.json(), which Safari 16 and Firefox 114 don't have.
    return asked ? new Response(JSON.stringify({ ...body, error: NOT_CONFIRMED }), { status: 403, headers: { "Content-Type": "application/json" } }) : res;
  }
  return fetch(input, init);
}

// fetch, confirming it's them where the answer asks (confirmIfAsked), and
// leaving an ended session to the caller: for a check that says so itself.
export async function fetchConfirming(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  return confirmIfAsked(await fetch(input, init), input, init);
}
