"use client";

import { downloadText } from "@/lib/download";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { TextField, Button } from "./ui";
import { buttonClasses } from "@/lib/buttons";
import { useToast } from "./Toast";
import { useFocusTrap } from "./useFocusTrap";
import { apiErrorMessage } from "./apiError";
import { fetchWithReauth } from "./reauth";
import { BACKDROP, onBackdrop } from "@/components/backdrop";
import { useSignedInAs } from "@/components/PrefsProvider";

// The admin Security section's two-factor card (#198). Opt-in TOTP: enroll by
// scanning a QR (or entering the secret) and confirming a code, which then
// reveals one-time recovery codes; disable by confirming a current code. While
// it's on, how many of the codes are left, and new ones in their place (#915).
// Existing password-only setups see only the "Enable" affordance.

type SetupData = { secret: string; qr: string; uri: string };
// "enroll" collects the confirmation code against a fresh secret; "recovery"
// shows the one-time codes after activation; "renew" says what new ones do
// before making them; "disable" confirms a code to turn 2FA off.
type Step = "enroll" | "recovery" | "renew" | "disable";

// Few enough to say so before the last is spent.
const FEW_CODES = 3;
const codesLine = (left: number) =>
  left === 0 ? "No recovery codes left: make new ones, or you can't get in without the app." : `${left} recovery ${left === 1 ? "code" : "codes"} left.`;

// Group the base32 secret into fours for legible manual entry.
const formatSecret = (secret: string) =>
  secret.match(/.{1,4}/g)?.join(" ") ?? secret;

export default function TwoFactor({
  enabled,
  onChange,
  required = false,
  codesLeft,
}: {
  // Controlled by the parent (#384): the card unmounts with its settings
  // section or setup step, and a state of its own came back as the page-load
  // value — offering "Enable" over an active factor.
  enabled: boolean;
  // Told when the factor turns on or off, so the parent can keep what depends
  // on it in step: the security checklist, the actions opt-in (#367).
  onChange: (enabled: boolean) => void;
  // An admin requires it of this account (#449): once on, it stays on.
  required?: boolean;
  // How many recovery codes it had left as the page was drawn, where that's
  // known.
  codesLeft?: number;
}) {
  // Named in the codes' file: two people's looked alike.
  const signedIn = useSignedInAs();
  const [step, setStep] = useState<Step | null>(null);
  const [setup, setSetup] = useState<SetupData | null>(null);
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [left, setLeft] = useState(codesLeft);
  // The codes shown took the place of others, rather than coming with the
  // factor.
  const [renewed, setRenewed] = useState(false);
  // How many of the account's other sessions turning it on ended (#1112).
  const [signedOut, setSignedOut] = useState(0);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [codesCopied, setCodesCopied] = useState(false);
  // What Copy all and Download did, said where a screen reader hears it
  // and a phone shows it (#790): "Copied" on the button alone went by.
  const [codesSaved, setCodesSaved] = useState<{ ok: boolean; text: string } | null>(null);
  const toast = useToast();
  const open = step !== null;
  const trapRef = useFocusTrap<HTMLDivElement>(open);
  // After Activate the form goes, and the focus with it, to the page
  // (#915): it goes to the codes' heading, which says what they are, so a
  // screen reader is told they've appeared.
  const codesHeading = useRef<HTMLHeadingElement>(null);
  // The one code field shown. After a wrong code the cursor is back in it, with
  // the code selected, as it is at sign-in (#1400).
  const codeField = useRef<HTMLInputElement>(null);
  const wrongCode = (message: string) => {
    setError(message);
    codeField.current?.focus();
    codeField.current?.select();
  };
  const codesId = useId();
  useEffect(() => {
    if (step === "recovery") codesHeading.current?.focus();
  }, [step]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      // Don't let Escape abandon the recovery-code screen — the codes won't be
      // shown again, so require an explicit acknowledgement.
      if (e.key === "Escape" && step !== "recovery") close();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, step]);

  function close() {
    setStep(null);
    setSetup(null);
    setRecoveryCodes([]);
    setRenewed(false);
    setSignedOut(0);
    setCodesSaved(null);
    setCode("");
    setError(null);
    setBusy(false);
    setCopied(false);
  }

  // The recovery codes as a file or the clipboard holds them: one a line,
  // under a line saying what they are.
  // Whose they are, for which site and from when, so a saved file says (#790).
  const codesText = () =>
    `CtrlCenter two-factor recovery codes for ${signedIn ? `${signedIn.id} on ` : ""}${window.location.host}, made ${new Date().toLocaleDateString("en-US", { dateStyle: "medium" })}. Each works once.\n\n${recoveryCodes.join("\n")}\n`;
  async function copyCodes() {
    try {
      await navigator.clipboard.writeText(codesText());
      setCodesCopied(true);
      setCodesSaved({ ok: true, text: `Copied all ${recoveryCodes.length} codes. Paste them somewhere safe.` });
      setTimeout(() => setCodesCopied(false), 1500);
    } catch {
      // Clipboard blocked: say so, so nobody presses "I've saved" with
      // nothing saved.
      setCodesSaved({ ok: false, text: "Couldn't copy them: the browser didn't allow it. Download them, or select them by hand." });
    }
  }
  function downloadCodes() {
    downloadText(`ctrlcenter-recovery-codes-${signedIn ? `${signedIn.id}-` : ""}${window.location.hostname}.txt`, codesText());
    setCodesSaved({ ok: true, text: "Downloaded as a text file. Keep it somewhere safe." });
  }

  // The key, without the spaces it's shown with, for an app on this device.
  async function copyKey() {
    if (!setup) return;
    try {
      await navigator.clipboard.writeText(setup.secret);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard blocked: the key stays selectable to copy by hand.
    }
  }

  async function startEnroll() {
    setBusy(true);
    setError(null);
    setStep("enroll");
    try {
      const res = await fetchWithReauth("/api/2fa/setup", { method: "POST" });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        toast(apiErrorMessage(data, "Couldn't start setup"), "error");
        close();
        // 409: the factor is already on (#384) — another tab turned it on, or
        // this card was out of date. Show it on rather than offer it again.
        if (res.status === 409) onChange(true);
        return;
      }
      setSetup({ secret: data.secret, qr: data.qr, uri: data.otpauthUri });
    } catch {
      toast("Couldn't start setup", "error");
      close();
    } finally {
      setBusy(false);
    }
  }

  // The dialog's forms are its own: React would pass their submit up to a
  // form the card sits in, though the dialog is portaled out of it (#699).
  async function activate(e: FormEvent) {
    e.preventDefault();
    e.stopPropagation();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/2fa/activate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        wrongCode(apiErrorMessage(data, "Couldn't activate"));
        if (res.status === 409) onChange(true);
        return;
      }
      showCodes(data.recoveryCodes ?? []);
      setSignedOut(typeof data.signedOut === "number" ? data.signedOut : 0);
      setCode("");
    } catch {
      setError("Couldn't activate");
    } finally {
      setBusy(false);
    }
  }

  function showCodes(codes: string[]) {
    setRecoveryCodes(codes);
    setLeft(codes.length);
    setStep("recovery");
  }

  // New codes for the ones that weren't saved, or are used up (#915). The
  // server asks to confirm it's them first, whenever that last was.
  async function renew(e: FormEvent) {
    e.preventDefault();
    e.stopPropagation();
    setBusy(true);
    setError(null);
    try {
      const res = await fetchWithReauth("/api/2fa/recovery-codes", { method: "POST" });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(apiErrorMessage(data, "Couldn't make new codes"));
        return;
      }
      setRenewed(true);
      showCodes(data.recoveryCodes ?? []);
    } catch {
      setError("Couldn't make new codes. The ones you have may still work.");
    } finally {
      setBusy(false);
    }
  }

  async function disable(e: FormEvent) {
    e.preventDefault();
    e.stopPropagation();
    setBusy(true);
    setError(null);
    try {
      const res = await fetchWithReauth("/api/2fa/disable", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        wrongCode(apiErrorMessage(data, "Couldn't disable"));
        return;
      }
      onChange(false);
      toast("Two-factor authentication disabled");
      close();
    } catch {
      setError("Couldn't disable");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
      <div className="min-w-0 flex-1 basis-56">
        <span className="text-sm text-ink-70">Two-factor authentication</span>
        <p className="text-xs text-ink-40">
          {enabled
            ? required
              ? "On, and required for your account by an admin — a code from your authenticator app is needed at sign-in."
              : "On — a code from your authenticator app is required at sign-in."
            : "Require a time-based code from an authenticator app in addition to your password."}
        </p>
        {enabled && left !== undefined && (
          <p className={`mt-1 text-xs ${left <= FEW_CODES ? "text-status-warning" : "text-ink-40"}`}>{codesLine(left)}</p>
        )}
      </div>
      <div className="flex shrink-0 flex-wrap gap-2">
        {enabled && (
          <Button type="button" variant="ghost" onClick={() => setStep("renew")}>
            New recovery codes
          </Button>
        )}
        {!(enabled && required) && (
          <Button type="button" variant="ghost" onClick={() => (enabled ? setStep("disable") : startEnroll())}>
            {enabled ? "Disable" : "Enable"}
          </Button>
        )}
      </div>

      {/* The setup, recovery-code and disable dialog goes to <body> (#409):
          this card is a glass surface (backdrop-filter, a hover lift), which
          makes it the containing block for anything fixed inside it, so a
          dialog left here covered only the card and the next card covered its
          buttons. */}
      {open && createPortal(
        <div
          className={`${BACKDROP} z-50 bg-black/60 p-4 sm:pt-[10vh]`}
          onMouseDown={(e) => step !== "recovery" && onBackdrop(e) && close()}
          role="dialog"
          aria-modal="true"
          aria-label="Two-factor authentication"
        >
          {/* An opaque base under the glass card, as the confirmation's (#269):
              the glass alone takes its colour from the scrim, which left
              light-mode text unreadable (#680). */}
          <div className="w-full max-w-md rounded-[var(--surface-radius)] bg-background">
          <div
            ref={trapRef}
            onMouseDown={(e) => e.stopPropagation()}
            className="glass-card flex flex-col gap-4 p-6 text-left [--surface-lift:0px]"
          >
            {step === "enroll" && (
              <form onSubmit={activate} className="flex flex-col gap-4">
                <h3 className="font-semibold">Set up two-factor authentication</h3>
                <p className="text-sm text-ink-60">
                  Scan this QR code with your authenticator app. With the app
                  on this device, open it from the link or copy the key into
                  it instead. Then type the 6-digit code it shows.
                </p>
                {setup ? (
                  <>
                    <div className="flex justify-center">
                      {/* Server-generated PNG data-URI (qrcode); img-src allows data:. */}
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={setup.qr}
                        alt="Two-factor QR code"
                        width={200}
                        height={200}
                        className="rounded-lg bg-white p-2"
                      />
                    </div>
                    {/* For a phone that can't scan its own screen (#731):
                        the otpauth:// link opens the authenticator app, and
                        the key can be copied whole. */}
                    <div className="flex flex-col items-center gap-2">
                      <a href={setup.uri} className={buttonClasses("ghost", "md")}>
                        Open in an authenticator app
                      </a>
                      <div className="flex flex-wrap items-center justify-center gap-2">
                        <span id="two-factor-key" className="text-xs tracking-wider text-ink-60 select-all">
                          {formatSecret(setup.secret)}
                        </span>
                        <Button type="button" variant="ghost" onClick={copyKey} aria-describedby="two-factor-key">
                          {copied ? "Copied" : "Copy the key"}
                        </Button>
                      </div>
                    </div>
                    <TextField
                      label="6-digit code"
                      ref={codeField}
                      autoFocus
                      required
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      value={code}
                      onChange={(e) => setCode(e.target.value)}
                    />
                    {error && <p role="alert" className="text-sm text-status-down">{error}</p>}
                    <div className="flex gap-2">
                      <Button type="submit" disabled={busy}>
                        {busy ? "Verifying…" : "Activate"}
                      </Button>
                      <Button type="button" variant="ghost" onClick={close}>
                        Cancel
                      </Button>
                    </div>
                  </>
                ) : (
                  <p className="text-sm text-ink-40">Preparing…</p>
                )}
              </form>
            )}

            {step === "recovery" && (
              <div className="flex flex-col gap-4">
                <h3 ref={codesHeading} tabIndex={-1} aria-describedby={`${codesId}-about`} className="font-semibold outline-none">
                  {renewed ? "Save your new recovery codes" : "Save your recovery codes"}
                </h3>
                <p id={`${codesId}-about`} className="text-sm text-ink-60">
                  Each code works once, to sign in if you lose your
                  authenticator. Store them somewhere safe — they won&apos;t be
                  shown again. There are {recoveryCodes.length}, listed below.
                  {renewed && " The ones you had no longer work."}
                </p>
                {signedOut > 0 && (
                  <p className="text-sm text-ink-60">
                    {signedOut === 1 ? "Your other session was" : `Your ${signedOut} other sessions were`} signed out. Sign in
                    there again, with a code from now on.
                  </p>
                )}
                <ul
                  aria-label={`Your ${recoveryCodes.length} recovery codes`}
                  className="grid grid-cols-2 gap-x-6 gap-y-1 rounded-lg border border-fg/10 bg-fg/5 p-4 text-sm tracking-wider"
                >
                  {/* In the page's own font, as the setup key is (#1101):
                      the system's monospaced one looked like a different
                      page's. In capitals, as an "l" there reads as an
                      "I"; signing in takes either case. A code is letters
                      and 2 to 7, so no O is taken for a 0. It isn't a
                      number, so a theme's font for those (#824) stays off
                      it. */}
                  {recoveryCodes.map((rc) => (
                    <li key={rc} className="even-figures uppercase select-all">
                      {rc}
                    </li>
                  ))}
                </ul>
                {/* On a phone a list is a screenshot or a fiddly
                    selection (#790): the codes copy or save in one go. */}
                <div className="flex flex-wrap items-center gap-2">
                  <Button type="button" variant="ghost" onClick={copyCodes}>
                    {codesCopied ? "Copied" : "Copy all"}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={downloadCodes}
                  >
                    Download
                  </Button>
                  {/* Beside the buttons, so an empty one leaves no gap over
                      the main button (#1101). */}
                  <p role="status" className={`text-sm ${codesSaved && !codesSaved.ok ? "text-status-down" : "text-ink-60"}`}>
                    {codesSaved?.text}
                  </p>
                </div>
                <Button
                  type="button"
                  onClick={() => {
                    onChange(true);
                    toast(renewed ? "Your old recovery codes no longer work" : "Two-factor authentication enabled");
                    close();
                  }}
                >
                  I&apos;ve saved my recovery codes
                </Button>
              </div>
            )}

            {step === "renew" && (
              <form onSubmit={renew} className="flex flex-col gap-4">
                <h3 className="font-semibold">Make new recovery codes?</h3>
                <p className="text-sm text-ink-60">
                  You get ten new ones, and the ones you have stop working. Your
                  authenticator app stays as it is.
                </p>
                {error && <p role="alert" className="text-sm text-status-down">{error}</p>}
                <div className="flex gap-2">
                  <Button type="submit" autoFocus disabled={busy}>
                    {busy ? "Making them…" : "Make new codes"}
                  </Button>
                  <Button type="button" variant="ghost" onClick={close}>
                    Cancel
                  </Button>
                </div>
              </form>
            )}

            {step === "disable" && (
              <form onSubmit={disable} className="flex flex-col gap-4">
                <h3 className="font-semibold">Turn off two-factor authentication</h3>
                <p className="text-sm text-ink-60">
                  Enter a current authenticator code (or a recovery code) to
                  confirm.
                </p>
                <TextField
                  label="Authentication code"
                  ref={codeField}
                  autoFocus
                  required
                  autoComplete="one-time-code"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                />
                {error && <p role="alert" className="text-sm text-status-down">{error}</p>}
                <div className="flex gap-2">
                  <Button type="submit" disabled={busy}>
                    {busy ? "Disabling…" : "Disable"}
                  </Button>
                  <Button type="button" variant="ghost" onClick={close}>
                    Cancel
                  </Button>
                </div>
              </form>
            )}
          </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
