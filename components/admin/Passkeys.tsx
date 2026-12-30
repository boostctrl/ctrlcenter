"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { browserSupportsWebAuthn, startRegistration } from "@simplewebauthn/browser";
import { EmptyState, Loading } from "@/components/kit/states";
import { Button, ListPanel, TextField, subCardClasses } from "./ui";
import { useToast } from "./Toast";
import { useConfirm } from "./Confirm";
import { apiErrorMessage } from "./apiError";
import { fetchWithReauth } from "./reauth";
import { describeUserAgent } from "./Sessions";
import { relativeTime } from "@/components/StatusTimeline";
import { passkeyObstacle } from "@/lib/passkey-obstacles";

// An account's passkeys (#537), on its own page and in the admin portal's
// Security section: each with where it works and when it was last used, a
// way to add one through the browser's own prompt, and to remove one.
// Adding and removing ask for the password again. When a passkey can't be
// made from this address (plain http, an IP address, a proxy hiding the
// public address), the card says why instead of offering a button that
// can only fail (#573). An admin finds it in Security too (#572).
type Item = { id: string; name: string; rpId: string; createdAt: number; lastUsedAt: number | null };
// What the browser is and where it is, known only after mount.
type Here = { secure: boolean; supported: boolean; origin: string; device: string };

// `onCount` hears how many the account has, each time the list is read: the
// account page's two-factor summary counts a passkey (#575).
export default function Passkeys({ onCount }: { onCount?: (count: number) => void } = {}) {
  const [data, setData] = useState<{ host: string; origin?: string; passkeys: Item[] } | null>(null);
  const [here, setHere] = useState<Here | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const toast = useToast();
  const confirm = useConfirm();
  const onCountRef = useRef(onCount);
  useEffect(() => {
    onCountRef.current = onCount;
  });

  const load = useCallback(async () => {
    const res = await fetch("/api/passkeys").catch(() => null);
    const body = res?.ok ? await res.json().catch(() => null) : null;
    // An odd answer leaves it loading rather than taking the page down
    // with it (#572).
    if (Array.isArray(body?.passkeys)) {
      setData(body);
      onCountRef.current?.(body.passkeys.length);
    }
    setNow(Date.now());
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one read after mount, and what the browser can do
    setHere({
      secure: window.isSecureContext,
      supported: browserSupportsWebAuthn(),
      origin: window.location.origin,
      device: describeUserAgent(navigator.userAgent),
    });
    void load();
  }, [load]);

  const obstacle =
    data && here
      ? passkeyObstacle({ secure: here.secure, supported: here.supported, host: data.host, expectedOrigin: data.origin, origin: here.origin })
      : null;

  async function add(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const opts = await fetchWithReauth("/api/passkeys/options", { method: "POST" });
      if (!opts.ok) {
        toast(apiErrorMessage(await opts.json().catch(() => null), "Couldn't start adding a passkey"), "error");
        return;
      }
      let response;
      try {
        response = await startRegistration({ optionsJSON: await opts.json() });
      } catch (err) {
        const reason = (err as Error).name;
        // Cancelled at the browser's prompt: nothing to say.
        if (reason === "NotAllowedError" || reason === "AbortError") return;
        toast(
          reason === "InvalidStateError"
            ? "This device already has a passkey for your account here."
            : "The browser couldn't make a passkey",
          "error"
        );
        return;
      }
      const res = await fetchWithReauth("/api/passkeys", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // Unnamed, it's called after the browser it was made in, so two
        // passkeys don't both read "Passkey".
        body: JSON.stringify({ response, name: name.trim() || here?.device || "" }),
      });
      if (!res.ok) {
        toast(apiErrorMessage(await res.json().catch(() => null), "Couldn't add the passkey"), "error");
        return;
      }
      setName("");
      toast("Passkey added. Choose “Sign in with a passkey” next time you sign in.");
      await load();
    } finally {
      setBusy(false);
    }
  }
  async function remove(p: Item) {
    const ok = await confirm({
      title: `Remove ${p.name}?`,
      message: "It won't sign you in here any more. Remove it from your device or password manager too.",
      confirmLabel: "Remove",
      danger: true,
    });
    if (!ok) return;
    const res = await fetchWithReauth(`/api/passkeys/${encodeURIComponent(p.id)}`, { method: "DELETE" });
    if (!res.ok) toast("Couldn't remove the passkey", "error");
    await load();
  }

  if (!data) return <Loading what="your passkeys" rows={2} shape="rows" />;
  return (
    <div className="flex flex-col gap-3">
      {data.passkeys.length === 0 ? (
        <EmptyState inset title="No passkeys yet" />
      ) : (
        <ListPanel>
          {data.passkeys.map((p) => (
            <div key={p.id} className={`${subCardClasses} flex flex-wrap items-center justify-between gap-2 p-3`}>
              <div className="min-w-0">
                <p className="font-medium text-ink-90">{p.name}</p>
                <p className="text-xs text-ink-45">
                  {p.rpId === data.host ? "Works here" : `Works at ${p.rpId}`}
                  {` · ${p.lastUsedAt ? `Last used ${relativeTime(p.lastUsedAt, now)}` : "Never used"}`}
                </p>
              </div>
              <Button type="button" size="sm" variant="danger" onClick={() => void remove(p)}>
                Remove
              </Button>
            </div>
          ))}
        </ListPanel>
      )}
      {obstacle ? (
        <p className="rounded-xl border border-status-warning/40 bg-status-warning/10 px-4 py-3 text-sm text-ink-90">
          {obstacle}
        </p>
      ) : (
        <form onSubmit={add} className="flex flex-wrap items-end gap-2">
          <div className="min-w-0 flex-1 basis-48">
            <TextField
              label="Name it"
              placeholder={here?.device || "Phone"}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <Button type="submit" size="sm" disabled={busy || !here}>
            Add a passkey
          </Button>
        </form>
      )}
    </div>
  );
}
