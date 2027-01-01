"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { browserSupportsWebAuthn, startAuthentication } from "@simplewebauthn/browser";
import { Button, TextField } from "./ui";
import { useFocusTrap } from "./useFocusTrap";
import { apiErrorMessage } from "./apiError";
import { noteNotAdmin, registerReauthPrompt, type ReauthMode, type ReauthOptions } from "./reauth";
import { useSignedInAs } from "@/components/PrefsProvider";
import { oidcFailureMessage, providerPopup } from "@/lib/oidc-messages";
import { isIpAddress } from "@/lib/passkey-obstacles";
import { BACKDROP, onBackdrop } from "@/components/backdrop";

// The "Confirm it's you" dialog (#366): mounted once per admin surface, it
// says what it's for (#960), collects the password, or with an authenticator
// on its code alone (#915), posts /api/reauth, and resolves the request that
// opened it so the original call retries. An account with a passkey for this
// address can confirm with it instead (#676), and a session from a provider
// there (#504). Signing in again takes either too, as the sign-in page does.
// Escape or Cancel resolves false.
// Asked to sign in again, it first sees who's signed in (#1403): an admin
// made a member while editing is refused as if signed out, and signing in
// again wouldn't save it either.

type Pending = { totpRequired: boolean; mode: ReauthMode | "demoted"; options: ReauthOptions; resolve: (ok: boolean) => void };

// Who this browser is signed in as now; null for nobody, or no answer soon.
const whoNow = (): Promise<{ id?: string; role?: string } | null> =>
  fetch("/api/account", { cache: "no-store", signal: AbortSignal.timeout(5000) })
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null);

export default function ReauthDialog() {
  const signedIn = useSignedInAs();
  const pageFor = useRef(signedIn);
  useEffect(() => {
    pageFor.current = signedIn;
  }, [signedIn]);
  const [pending, setPending] = useState<Pending | null>(null);
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [needsCode, setNeedsCode] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const codeField = useRef<HTMLInputElement>(null);
  const nextCode = useRef(false);
  useEffect(() => {
    if (!nextCode.current || !codeField.current) return;
    nextCode.current = false;
    codeField.current.focus();
  });
  // The provider's button (#504): "Confirm with Nextcloud" for a session
  // that came from it; "Sign in with Nextcloud" when the session ended and
  // the sign-in page offers it.
  const [providerButton, setProviderButton] = useState<string | null>(null);
  // Whether this browser can use a passkey at all, known after mount.
  const [webAuthn, setWebAuthn] = useState(false);
  const trapRef = useFocusTrap<HTMLFormElement>(pending !== null);
  const pendingRef = useRef<Pending | null>(null);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- what the browser can do, known only after mount
    setWebAuthn(browserSupportsWebAuthn());
  }, []);

  useEffect(() => {
    // Only this dialog goes when it does: another can be on the page. What
    // still waits on it is told no, or every save after would wait too.
    const waiting = new Set<(ok: boolean) => void>();
    const unregister = registerReauthPrompt(
      (totpRequired, mode, options) =>
        new Promise<boolean>((settled) => {
          const resolve = (ok: boolean) => {
            waiting.delete(resolve);
            settled(ok);
          };
          waiting.add(resolve);
          const open = (as: Pending["mode"]) => {
            const next = { totpRequired, mode: as, options, resolve };
            pendingRef.current = next;
            setPending(next);
            setNeedsCode(totpRequired);
            setProviderButton(options.provider ? `Confirm with ${options.provider}` : null);
          };
          if (mode !== "signin") return open(mode);
          void whoNow().then((now) => {
            if (!waiting.has(resolve)) return;
            const page = pageFor.current;
            const same = now !== null && page !== null && now.id === page.id;
            const demoted = same && page.admin && now.role !== "admin";
            noteNotAdmin(demoted);
            // Signed in as they were: the refusal is about what was asked (a
            // wrong code, say), which its own answer says.
            if (same && !demoted) return resolve(false);
            open(demoted ? "demoted" : "signin");
            if (!demoted) offerProvider();
          });
        })
    );
    return () => {
      unregister();
      for (const resolve of [...waiting]) resolve(false);
    };
  }, []);

  // The sign-in page's own provider, for signing in again.
  function offerProvider() {
    void fetch("/api/auth/providers")
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { oidc?: { label?: string } | null } | null) => setProviderButton(d?.oidc?.label ?? null))
      .catch(() => {});
  }

  function settle(ok: boolean) {
    pendingRef.current?.resolve(ok);
    pendingRef.current = null;
    setPending(null);
    setPassword("");
    setCode("");
    setError(null);
    setBusy(false);
    setProviderButton(null);
  }

  // Who signed in again, which only the provider or the browser asked:
  // somebody else's sign-in would save this page as theirs, now or at the next
  // save, so it's ended. What to say then.
  async function notThem(what: string): Promise<string | null> {
    if (!signedIn) return null;
    const now = await whoNow();
    if (now?.id === signedIn.id) return null;
    await fetch("/api/logout", { method: "POST" }).catch(() => null);
    return now ? `That ${what} is another account's, so it's signed out again. Sign in as yourself to save this.` : "Couldn't tell whose sign-in that was, so it's signed out again. Try once more.";
  }

  // Through the provider, in a popup: a fresh sign-in there confirms this
  // session, or starts a new one when it ended.
  async function viaProvider() {
    const signin = pendingRef.current?.mode === "signin";
    setBusy(true);
    setError(null);
    const result = await providerPopup(signin ? "signin" : "reauth");
    const wrong = result.ok && signin ? await notThem("sign-in") : null;
    if (result.ok && !wrong) {
      settle(true);
      return;
    }
    setBusy(false);
    if (wrong) return setError(wrong);
    if (result.error === "closed") return;
    setError(
      result.error === "blocked"
        ? "The provider's window couldn't open. Allow pop-ups for this site and try again."
        : oidcFailureMessage(result.error)
    );
  }

  // With one of the account's passkeys for this address (#676): the
  // browser's prompt, and its answer checked by /api/reauth/passkey, or by
  // the sign-in page's own route once the session is over.
  async function viaPasskey() {
    const signin = pendingRef.current?.mode === "signin";
    const route = signin ? "/api/auth/passkey" : "/api/reauth/passkey";
    setBusy(true);
    setError(null);
    const fail = (message: string | null) => {
      setBusy(false);
      setError(message);
    };
    const opts = await fetch(`${route}/options`, { method: "POST" }).catch(() => null);
    if (!opts?.ok) {
      const data = await opts?.json().catch(() => null);
      return fail(apiErrorMessage(data, signin ? "Couldn't start signing in with a passkey." : "Couldn't start confirming with a passkey."));
    }
    let response;
    try {
      response = await startAuthentication({ optionsJSON: await opts.json() });
    } catch (e) {
      // Cancelled at the browser's prompt: nothing to say.
      const name = (e as Error).name;
      return fail(name === "NotAllowedError" || name === "AbortError" ? null : "The browser couldn't use a passkey.");
    }
    const res = await fetch(route, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ response }),
    }).catch(() => null);
    if (res?.ok) {
      const wrong = signin ? await notThem("passkey") : null;
      if (wrong) return fail(wrong);
      settle(true);
      return;
    }
    fail(apiErrorMessage(await res?.json().catch(() => null), signin ? "Couldn't sign in with that passkey." : "Couldn't confirm with that passkey."));
  }

  useEffect(() => {
    if (!pending) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        // Handle Escape before the dialog underneath sees it.
        e.stopPropagation();
        settle(false);
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [pending]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const signin = pendingRef.current?.mode === "signin";
    setBusy(true);
    setError(null);
    try {
      // A sign-in takes the same body as a confirmation (#399).
      const res = await fetch(signin ? "/api/login" : "/api/reauth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // As whoever the page is for: without a name, it's the founding
        // admin's password that's checked.
        body: JSON.stringify(signin ? { ...(signedIn ? { username: signedIn.id } : {}), password, ...(code ? { totp: code } : {}) } : needsCode ? { totp: code } : { password }),
      });
      const data = (await res.json().catch(() => null)) as
        | { error?: string; totpRequired?: boolean; signedOut?: boolean }
        | null;
      if (res.ok) {
        settle(true);
        return;
      }
      // So many wrong codes ended the session: from here it's a sign-in.
      if (data?.signedOut && pendingRef.current) {
        pendingRef.current = { ...pendingRef.current, mode: "signin", options: { password: pendingRef.current.options.password } };
        setPending(pendingRef.current);
        setProviderButton(null);
        offerProvider();
      }
      if (data?.totpRequired) setNeedsCode(true);
      // Turned off on another device since: the password is what's asked for.
      else if (!signin && needsCode && data?.totpRequired === false) setNeedsCode(false);
      // It works no second time, right or wrong.
      if (data?.totpRequired) setCode("");
      // The password was right, and the code is asked for next, as the sign-in
      // page does: nothing's wrong yet, and the cursor goes to the new field.
      const next = signin && !data?.signedOut && data?.totpRequired === true && code === "";
      if (next) nextCode.current = true;
      setError(next ? null : apiErrorMessage(data, signin ? "Couldn't sign in" : "Couldn't confirm"));
    } catch {
      setError(signin ? "Couldn't sign in" : "Couldn't confirm");
    } finally {
      setBusy(false);
    }
  }

  if (!pending) return null;
  const demoted = pending.mode === "demoted";
  const signin = pending.mode === "signin";
  // With an authenticator, its code is what confirms, whether there's a
  // password or not (#915); a sign-in takes both.
  // An account a provider made has no password to confirm with (#504).
  const hasPassword = pending.options.password !== false;
  const withCode = !demoted && needsCode && (!signin || hasPassword);
  const withPassword = !demoted && (signin || !needsCode) && hasPassword;
  const typed = withPassword || withCode;
  // Whether there's one to sign in with, only the browser knows. At an IP
  // address there can be none (#573).
  const withPasskey = webAuthn && (signin ? !isIpAddress(window.location.hostname) : pending.options.passkey === true);
  // Offered first where it's known to be there, or is the way back in.
  const passkeyFirst = withPasskey && (!signin || !typed);
  // The ways in, named for the line under the heading: "with a passkey,
  // through Nextcloud or with your password".
  const ways = [
    withPasskey && "with a passkey",
    pending.options.provider && `through ${pending.options.provider}`,
    withCode ? "with a code from your authenticator" : withPassword && "with your password",
  ].filter((w): w is string => Boolean(w));
  const either = ways.length > 1 ? `${ways.slice(0, -1).join(", ")} or ${ways.at(-1)}` : ways[0];
  const what = pending.options.what ?? "This change";
  const guard = "so a session someone else got hold of can't do it.";
  // At the end of the page and in front of everything on it: what asks for it
  // can be a dialog of its own (#857).
  return createPortal(
    <div
      className={`${BACKDROP} z-[70] bg-black/60 p-4 pt-[10vh]`}
      onMouseDown={(e) => onBackdrop(e) && settle(false)}
      role="dialog"
      aria-modal="true"
      aria-labelledby="reauth-title"
    >
      {/* An opaque base under the glass card, as the confirmation's (#269):
          the glass alone takes its colour from the scrim, which left
          light-mode text unreadable (#680). */}
      <div className="w-full max-w-md rounded-[var(--surface-radius)] bg-background">
      <form
        ref={trapRef}
        onSubmit={submit}
        onMouseDown={(e) => e.stopPropagation()}
        className="glass-card flex flex-col gap-4 p-6 text-left [--surface-lift:0px]"
      >
        <h3 id="reauth-title" className="font-semibold">
          {demoted ? "You're no longer an admin" : signin ? "Your session ended" : "Confirm it's you"}
        </h3>
        <p className="text-sm text-ink-60">
          {demoted
            ? "Your account is a member's now, so this can't be saved. What you were editing is still on the page: copy what you want to keep before you leave it."
            : signin
            ? `Sign in again to keep working. What you were editing is still here and saves once you're back in${needsCode ? "; you'll need your authenticator code too" : ""}.`
            : withPasskey || pending.options.provider
              ? `${what} needs you to confirm it's you, ${either}, ${guard}${withCode ? " A recovery code works too." : ""}`
              : withCode
                ? `${what} needs a code from your authenticator, or a recovery code, ${guard}`
                : `${what} needs your password again, ${guard}`}
        </p>
        {withPasskey && (
          <Button type="button" variant={passkeyFirst ? undefined : "ghost"} autoFocus={passkeyFirst} onClick={() => void viaPasskey()} disabled={busy}>
            {signin ? "Sign in with a passkey" : "Confirm with a passkey"}
          </Button>
        )}
        {providerButton && (
          <Button type="button" variant={passkeyFirst ? "ghost" : undefined} onClick={() => void viaProvider()} disabled={busy}>
            {providerButton}
          </Button>
        )}
        {(providerButton || withPasskey) && typed && <p className="text-center text-xs text-ink-45">{withPassword ? "or with your password" : "or with a code"}</p>}
        {withPassword && (
        <TextField
          label="Password"
          type="password"
          autoFocus={!providerButton && !passkeyFirst}
          required
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        )}
        {withCode && (
          <TextField
            label="Authentication code"
            ref={codeField}
            autoFocus={!withPassword && !providerButton && !withPasskey}
            required
            // No number pad: a recovery code has letters, as at sign-in.
            autoComplete="one-time-code"
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
        )}
        {error && <p className="text-sm text-status-down">{error}</p>}
        <div className="flex gap-2">
          {typed && (
            <Button type="submit" variant={providerButton || passkeyFirst ? "ghost" : undefined} disabled={busy}>
              {busy ? (signin ? "Signing in…" : "Confirming…") : signin ? "Sign in" : "Confirm"}
            </Button>
          )}
          <Button type="button" variant={demoted ? undefined : "ghost"} autoFocus={demoted} onClick={() => settle(false)}>
            {demoted ? "Close" : "Cancel"}
          </Button>
        </div>
      </form>
      </div>
    </div>,
    document.body
  );
}
