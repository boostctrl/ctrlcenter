"use client";

import { useEffect, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { TextField, Button } from "./ui";
import { useToast } from "./Toast";
import { useFocusTrap } from "./useFocusTrap";
import { apiErrorMessage } from "./apiError";
import { fetchWithReauth } from "./reauth";

// The signed-in account changing the password it signs in with (#423), on
// its account page, which is the one place for it, admins included (#578).
// `envPassword` is true only for the account ADMIN_PASSWORD stands in for
// right now (#576): the founding admin, while it has no stored password.
export default function ChangePassword({ envPassword = false }: { envPassword?: boolean } = {}) {
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [saving, setSaving] = useState(false);
  const toast = useToast();
  const trapRef = useFocusTrap<HTMLFormElement>(open);

  // Every way out clears the fields, Escape included (#489), so no password
  // is left typed into a closed popover for the next person at the screen.
  function close() {
    setOpen(false);
    setCurrent("");
    setNext("");
    setConfirm("");
  }

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      setCurrent("");
      setNext("");
      setConfirm("");
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (next !== confirm) {
      toast("New passwords don't match", "error");
      return;
    }
    setSaving(true);
    try {
      const res = await fetchWithReauth("/api/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ current, next }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        toast(apiErrorMessage(data, "Couldn't change password"), "error");
        return;
      }
      toast("Password changed");
      close();
    } catch {
      toast("Couldn't change password", "error");
    } finally {
      setSaving(false);
    }
  }

  return (
    // Wraps on a phone, the button under the words: ADMIN_PASSWORD can't
    // break, and the words would otherwise push the button off the screen.
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <div className="min-w-0 flex-1 basis-56">
        <span className="text-sm text-ink-70">Your password</span>
        {envPassword ? (
          <p className="text-xs text-ink-40">
            You sign in with the
            <code className="mx-1 rounded bg-fg/10 px-1">ADMIN_PASSWORD</code>
            environment variable for now. Set a password here and it is stored with the app, where it can be changed without a restart.
          </p>
        ) : (
          <p className="text-xs text-ink-40">Change the password you sign in with.</p>
        )}
      </div>
      <Button
        type="button"
        variant="ghost"
        className="shrink-0"
        onClick={() => setOpen(true)}
      >
        {envPassword ? "Set a password" : "Change password"}
      </Button>

      {/* The dialog goes to <body> (#409): this card is a glass surface
          (backdrop-filter, a hover lift), which makes it the containing block
          for anything fixed inside it, so a dialog left here covered only the
          card and the next card covered its buttons. */}
      {open && createPortal(
        <div
          className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 p-4 pt-[12vh] backdrop-blur-sm"
          onMouseDown={close}
          role="dialog"
          aria-modal="true"
          aria-label="Change password"
        >
          {/* An opaque base under the glass card, as the confirmation's (#269):
              the glass alone takes its colour from the scrim, which left
              light-mode text unreadable (#680). */}
          <div className="w-full max-w-md rounded-[var(--surface-radius)] bg-background">
          <form
            ref={trapRef}
            onSubmit={handleSubmit}
            onMouseDown={(e) => e.stopPropagation()}
            className="glass-card flex flex-col gap-4 p-6 text-left hover:transform-none"
          >
            <h3 className="font-semibold">{envPassword ? "Set a password" : "Change password"}</h3>
            <TextField
              label="Current password"
              type="password"
              autoComplete="current-password"
              autoFocus
              required
              value={current}
              onChange={(e) => setCurrent(e.target.value)}
            />
            <TextField
              label="New password (min 12 characters)"
              type="password"
              autoComplete="new-password"
              required
              value={next}
              onChange={(e) => setNext(e.target.value)}
            />
            <TextField
              label="Confirm new password"
              type="password"
              autoComplete="new-password"
              required
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
            />
            <div className="flex gap-2">
              <Button type="submit" disabled={saving}>
                {saving ? "Changing…" : "Change password"}
              </Button>
              <Button type="button" variant="ghost" onClick={close}>
                Cancel
              </Button>
            </div>
          </form>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
