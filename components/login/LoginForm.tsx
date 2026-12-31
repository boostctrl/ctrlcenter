"use client";

import { afterSignIn, type SignedIn } from "@/lib/after-sign-in";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { browserSupportsWebAuthn, browserSupportsWebAuthnAutofill, startAuthentication } from "@simplewebauthn/browser";
import { useSearchParams } from "next/navigation";
import { TextField, Button } from "@/components/admin/ui";
import { safeNextPath } from "@/lib/urls";
import { buttonClasses } from "@/lib/buttons";
import { oidcFailureMessage } from "@/lib/oidc-messages";
import { isIpAddress } from "@/lib/passkey-obstacles";

// The sign-in name last used in this browser (#423), so it needn't be
// retyped; until one is, `admin` while that is the only account (#450),
// nothing once there are more.
const NAME_KEY = "ctrlcenter:signin-name";
const DEFAULT_NAME = "admin";

// `passwordConfigured` and `singleAccount` are decided on the server
// (LoginScreen): with no stored hash and no ADMIN_PASSWORD nobody can sign
// in, so explain that instead of showing a form that can only ever answer
// "Invalid password" (#275). `fallback` is where a sign-in with no `next`
// lands.
export default function LoginForm({
  passwordConfigured,
  singleAccount,
  fallback = "/admin",
  provider = null,
  forwardUser = null,
  signedIn = false,
}: {
  passwordConfigured: boolean;
  singleAccount: boolean;
  fallback?: string;
  // The provider's button (#504): "Sign in with Nextcloud", or null.
  provider?: string | null;
  // Who the reverse proxy says this is (#504), to continue as; or null.
  forwardUser?: string | null;
  // Someone is signed in already (#1048): the page says so above the form,
  // which is then for signing in as someone else, and doesn't take focus
  // from what it says.
  signedIn?: boolean;
}) {
  const searchParams = useSearchParams();
  // Back from the provider with the account's own second factor to enter
  // (#504): that step alone.
  if (searchParams.get("code") === "provider") return <ProviderCodeForm fallback={fallback} />;
  return (
    <PasswordForm
      passwordConfigured={passwordConfigured}
      singleAccount={singleAccount}
      fallback={fallback}
      provider={provider}
      forwardUser={forwardUser}
      focus={!signedIn}
    />
  );
}

function PasswordForm({
  passwordConfigured,
  singleAccount,
  fallback,
  provider,
  forwardUser,
  focus,
}: {
  passwordConfigured: boolean;
  singleAccount: boolean;
  fallback: string;
  provider: string | null;
  forwardUser: string | null;
  focus: boolean;
}) {
  const searchParams = useSearchParams();
  // Back from the provider without a session: why (#504).
  const providerError = searchParams.get("error") ? oidcFailureMessage(searchParams.get("error"), searchParams.get("name")) : null;
  const [username, setUsername] = useState(singleAccount ? DEFAULT_NAME : "");
  const [password, setPassword] = useState("");
  // Focus starts in the password field when the name is known (prefilled
  // or remembered), else in the username field.
  const nameRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  // Read after mount, not in the initial state: the server renders the
  // default, and a remembered name would otherwise mismatch at hydration.
  useEffect(() => {
    // What was typed (or autofilled) before the page came alive (#763):
    // hydration leaves it in the fields, and the next render would put
    // back the empty state over it. It wins over a remembered name.
    const typedName = nameRef.current?.value ?? "";
    const typedPassword = passwordRef.current?.value ?? "";
    if (typedPassword) setPassword(typedPassword);
    if (typedName && typedName !== (singleAccount ? DEFAULT_NAME : "")) {
      setUsername(typedName);
      return;
    }
    try {
      const remembered = window.localStorage.getItem(NAME_KEY);
      if (remembered) {
        setUsername(remembered);
        if (focus) passwordRef.current?.focus();
      }
    } catch {
      // Private mode / blocked storage — the default stands.
    }
    // Once, at mount: what the server rendered is all the fields started with.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [code, setCode] = useState("");
  // The password checked out and the server is asking for the second factor
  // (#198): swap the form to the code step, keeping the password to resend.
  const [needCode, setNeedCode] = useState(false);
  const codeRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  // Signing in with a passkey (#537): a button, and the browser's own
  // offer in the username field where it can make one. Known after mount.
  const [passkeys, setPasskeys] = useState(false);
  const signInWithPasskey = useCallback(
    async (autofill: boolean): Promise<string | null> => {
      const opts = await fetch("/api/auth/passkey/options", { method: "POST" }).catch(() => null);
      if (!opts?.ok) {
        if (autofill) return null;
        if (!opts) return "Couldn't reach CtrlCenter. Check the connection and try again.";
        // Why a passkey can't work from this address (#573), or a lockout.
        const data = (await opts.json().catch(() => null)) as { error?: string } | null;
        return data?.error || "Couldn't start signing in with a passkey.";
      }
      let response;
      try {
        response = await startAuthentication({ optionsJSON: await opts.json(), useBrowserAutofill: autofill });
      } catch (e) {
        // Cancelled, or set aside for the other way of asking.
        const name = (e as Error).name;
        return autofill || name === "NotAllowedError" || name === "AbortError" ? null : "The browser couldn't use a passkey.";
      }
      const res = await fetch("/api/auth/passkey", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ response }),
      }).catch(() => null);
      const data = (await res?.json().catch(() => null)) as ({ error?: string } & SignedIn) | null;
      if (!res?.ok) return data?.error || "Couldn't sign in with that passkey.";
      window.location.assign(afterSignIn(data, safeNextPath(searchParams.get("next"), window.location.origin, fallback)));
      return null;
    },
    [searchParams, fallback]
  );
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- what the browser can do, known only after mount
    setPasskeys(browserSupportsWebAuthn());
    // At an IP address no browser can offer a passkey (#573), so it isn't
    // asked unprompted; the button, pressed, says why.
    if (isIpAddress(window.location.hostname)) return;
    let live = true;
    void browserSupportsWebAuthnAutofill().then((ok) => {
      if (ok && live) void signInWithPasskey(true).then((err) => err && setError(err));
    });
    return () => {
      live = false;
    };
  }, [signInWithPasskey]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    let res: Response;
    try {
      res = await fetch("/api/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password, totp: code }),
      });
    } catch {
      // The request never got an answer (the server restarting, the network
      // gone): say so rather than leave the button on "Signing in…" (#462).
      setLoading(false);
      setError("Couldn't reach CtrlCenter. Check the connection and try again.");
      return;
    }
    setLoading(false);
    if (!res.ok) {
      const data = await res.json().catch(() => null);
      // A 429 carries Retry-After (seconds); turn the lockout into an
      // instruction instead of the body's bare "try again later".
      const retryAfter = Number(res.headers.get("Retry-After"));
      if (res.status === 429 && Number.isFinite(retryAfter) && retryAfter > 0) {
        const minutes = Math.ceil(retryAfter / 60);
        setError(
          `Too many attempts. Try again in ${
            minutes === 1 ? "1 minute" : `${minutes} minutes`
          }.`
        );
        return;
      }
      if (data?.totpRequired) {
        // Password was accepted; move to (or stay on) the code step. Only
        // surface an error once the admin has actually submitted a code.
        setNeedCode(true);
        setError(code.trim() === "" ? null : data?.error || "Invalid code");
        retype(codeRef);
        return;
      }
      setError(data?.error || "Wrong username or password");
      retype(passwordRef);
      return;
    }
    try {
      window.localStorage.setItem(NAME_KEY, username.trim().toLowerCase());
    } catch {
      // Not remembered, then.
    }
    // A second factor an admin requires is set up first (#449), then a
    // new account's welcome (#644), and a password an admin set or reset
    // is replaced (#423): lib/after-sign-in.ts.
    const signedIn = (await res.json().catch(() => null)) as SignedIn | null;
    const first = afterSignIn(signedIn, "");
    if (first) {
      window.location.href = first;
      return;
    }
    // Hard navigation (not router.push): a full document load re-runs the auth
    // middleware with the freshly-set session cookie, so the protected route
    // loads on the first try. A client navigation can resolve against a stale
    // Router Cache entry from before login and bounce back here. Only a path
    // on this origin is followed (#23).
    window.location.assign(
      safeNextPath(searchParams.get("next"), window.location.origin, fallback)
    );
  }

  if (!passwordConfigured) {
    return (
      <div role="alert" className="glass-card flex w-full max-w-sm flex-col gap-3 p-8">
        <h1 className="text-2xl font-bold">Sign in</h1>
        <p className="text-sm text-ink-80">
          No admin password is set, so nobody can sign in yet.
        </p>
        <p className="text-sm text-ink-80">
          Set <code className="whitespace-nowrap rounded bg-fg/10 px-1 py-0.5">ADMIN_PASSWORD</code>{" "}
          in the container&apos;s environment (for example in{" "}
          <code className="whitespace-nowrap rounded bg-fg/10 px-1 py-0.5">docker-compose.yml</code>)
          and restart it. You can change the password from the admin portal
          afterwards.
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="glass-card flex w-full max-w-sm flex-col gap-4 p-8">
      <h1 className="text-2xl font-bold">Sign in</h1>
      {!needCode ? (
        <>
          <TextField
            ref={nameRef}
            label="Username"
            // Said only while it's the one account (#715): with members,
            // every one of them would read it.
            hint={singleAccount ? <>The founding account is <strong>admin</strong>.</> : undefined}
            autoFocus={focus && !singleAccount}
            autoComplete="username webauthn"
            autoCapitalize="off"
            spellCheck={false}
            required
            value={username}
            onChange={(e) => setUsername(e.target.value)}
          />
          <TextField
            ref={passwordRef}
            label="Password"
            type="password"
            autoComplete="current-password"
            autoFocus={focus && singleAccount}
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </>
      ) : (
        <>
          <p className="text-sm text-ink-60">
            Enter the 6-digit code from your authenticator app, or a recovery
            code.
          </p>
          <TextField
            // Its own key (#764): unkeyed, it would take over the password
            // field's input in place, and autoFocus only works on a new one.
            key="code"
            ref={codeRef}
            label="Authentication code"
            autoFocus
            required
            autoComplete="one-time-code"
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
        </>
      )}
      {error && (
        <p role="alert" className="text-sm text-status-down">
          {error}
        </p>
      )}
      {!error && providerError && (
        <p role="alert" className="text-sm text-status-down">
          {providerError}
        </p>
      )}
      <Button type="submit" disabled={loading}>
        {loading ? "Signing in..." : needCode ? "Verify" : "Sign in"}
      </Button>
      {(provider || forwardUser || passkeys) && !needCode && <p className="text-center text-xs text-ink-45">or</p>}
      {passkeys && !needCode && (
        <Button
          type="button"
          variant="ghost"
          disabled={loading}
          onClick={async () => {
            setError(null);
            setError(await signInWithPasskey(false));
          }}
        >
          Sign in with a passkey
        </Button>
      )}
      {forwardUser && !needCode && (
        <a
          href={`/api/auth/forward${searchParams.get("next") ? `?next=${encodeURIComponent(searchParams.get("next") ?? "")}` : ""}`}
          className={`${buttonClasses("ghost")} text-center`}
        >
          Continue as {forwardUser}
        </a>
      )}
      {provider && !needCode && (
        <a
          href={`/api/auth/oidc/start${searchParams.get("next") ? `?next=${encodeURIComponent(searchParams.get("next") ?? "")}` : ""}`}
          className={`${buttonClasses("ghost")} text-center`}
        >
          {provider}
        </a>
      )}
    </form>
  );
}

// After a wrong code the cursor is back in its field, with the code selected
// (#1400): the next one typed takes its place, and a recovery code with a
// slip in it can still be put right. A wrong password goes the same way.
function retype(field: { current: HTMLInputElement | null }) {
  field.current?.focus();
  field.current?.select();
}

// The second step of a provider sign-in (#504): the provider vouched for
// who it is, and the account's own authenticator code (or a recovery code)
// finishes it. In a popup, the page that opened it is told and the popup
// closes; else on to where the sign-in was going.
function ProviderCodeForm({ fallback }: { fallback: string }) {
  const searchParams = useSearchParams();
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [expired, setExpired] = useState(false);
  const codeRef = useRef<HTMLInputElement>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ totp: code }),
      });
      const data = (await res.json().catch(() => null)) as { error?: string; expired?: boolean; next?: string; popup?: boolean } | null;
      if (!res.ok) {
        setExpired(data?.expired === true);
        setError(data?.error || "Invalid code");
        retype(codeRef);
        return;
      }
      if (data?.popup) {
        const message = { type: "ctrlcenter:oidc", ok: true };
        try {
          new BroadcastChannel("ctrlcenter-oidc").postMessage(message);
        } catch {
          // postMessage alone, then.
        }
        window.opener?.postMessage(message, window.location.origin);
        window.close();
        return;
      }
      window.location.assign(safeNextPath(data?.next ?? searchParams.get("next"), window.location.origin, fallback));
    } catch {
      setError("Couldn't reach CtrlCenter. Check the connection and try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="glass-card flex w-full max-w-sm flex-col gap-4 p-8">
      <h1 className="text-2xl font-bold">Sign in</h1>
      <p className="text-sm text-ink-60">
        Signed in through the provider. Your account here also has two-factor authentication: enter the 6-digit code
        from your authenticator app, or a recovery code.
      </p>
      <TextField
        ref={codeRef}
        label="Authentication code"
        autoFocus
        required
        autoComplete="one-time-code"
        value={code}
        onChange={(e) => setCode(e.target.value)}
      />
      {error && (
        <p role="alert" className="text-sm text-status-down">
          {error}
        </p>
      )}
      {expired ? (
        <a href="/login" className={`${buttonClasses("ghost")} text-center`}>
          Start again
        </a>
      ) : (
        <Button type="submit" disabled={loading}>
          {loading ? "Signing in..." : "Verify"}
        </Button>
      )}
    </form>
  );
}
