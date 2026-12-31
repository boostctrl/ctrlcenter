"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { Button, Switch, TextField } from "@/components/admin/ui";
import { fetchWithReauth, refusedWords } from "@/components/admin/reauth";
import { useToast } from "@/components/admin/Toast";
import { Row } from "./Row";

// What your bell tells you about (#635), while an admin has members'
// notifications on: the apps you follow going down and coming back (only
// ones you can see that have a status check), and the site's maintenance
// and announcements. Each change saves at once. Email is a second way, off
// until you confirm an address and turn it on, while an admin offers it.
export type EmailState = { address: string; confirmed: boolean; on: boolean; pending: boolean };
export type QuietState = { enabled: boolean; start: string; end: string };

export type NotificationChoices = {
  apps: { id: string; name: string }[];
  following: string[];
  announcements: boolean;
  // Whether status checks are on at all: without them nothing goes down.
  checks: boolean;
  emailOffered: boolean;
  email: EmailState;
  quiet: QuietState;
  // The zone quiet hours are told in: theirs, else the site's.
  zone: string;
  ownZone: boolean;
};

const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;
const LINK = "font-medium text-ink-90 underline decoration-[var(--accent-from)] decoration-2 underline-offset-4";

type Answer = { ok: true; email: EmailState; quiet: QuietState } | { ok: false; error: string };

async function patch(body: Record<string, unknown>): Promise<Answer> {
  const res = await fetchWithReauth("/api/account/notifications", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }).catch(() => null);
  const data = (await res?.json().catch(() => null)) as { error?: string; email?: EmailState; quiet?: QuietState } | null;
  if (res?.ok && data?.email && data.quiet) return { ok: true, email: data.email, quiet: data.quiet };
  return { ok: false, error: res?.status === 401 ? refusedWords() : (data?.error ?? "Couldn't reach the server. Try again.") };
}

export default function NotificationsSection({ initial, onCount }: { initial: NotificationChoices; onCount?: (n: number) => void }) {
  const toast = useToast();
  const [following, setFollowing] = useState(() => new Set(initial.following));
  const [announcements, setAnnouncements] = useState(initial.announcements);
  const [email, setEmail] = useState(initial.email);

  async function save(body: { apps?: string[]; announcements?: boolean }): Promise<boolean> {
    if ((await patch(body)).ok) return true;
    toast("Couldn't save that just now. Try again.", "error");
    return false;
  }

  async function follow(id: string, on: boolean) {
    const before = following;
    const next = new Set(following);
    if (on) next.add(id);
    else next.delete(id);
    setFollowing(next);
    onCount?.(next.size);
    if (!(await save({ apps: [...next] }))) {
      setFollowing(before);
      onCount?.(before.size);
    }
  }

  async function announce(on: boolean) {
    setAnnouncements(on);
    if (!(await save({ announcements: on }))) setAnnouncements(!on);
  }

  return (
    <>
      <Row
        label="Apps you follow"
        hint="When one goes down or comes back, your bell says so. Only apps you can see that have a status check are listed."
        stacked
      >
        {!initial.checks ? (
          <p className="text-sm text-ink-60">Status checks are off on this site, so there&apos;s nothing to follow yet.</p>
        ) : initial.apps.length === 0 ? (
          <p className="text-sm text-ink-60">None of the apps you can see has a status check yet.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-fg/10 rounded-xl border border-fg/10">
            {initial.apps.map((a) => (
              <li key={a.id}>
                <label className="flex min-h-11 cursor-pointer items-center justify-between gap-4 px-4 py-2">
                  <span className="min-w-0 truncate text-sm text-ink-90">{a.name}</span>
                  <Switch label={`Follow ${a.name}`} checked={following.has(a.id)} onChange={(on) => void follow(a.id, on)} />
                </label>
              </li>
            ))}
          </ul>
        )}
      </Row>
      <Row
        label="Maintenance and announcements"
        hint="The site's maintenance and its announcements. Maintenance on an app you follow always comes."
      >
        {/* A label the height of a fair tap target on a phone, around a
            switch that's smaller. */}
        <label className="inline-flex min-h-11 cursor-pointer items-center">
          <Switch label="Maintenance and announcements" checked={announcements} onChange={(on) => void announce(on)} />
        </label>
      </Row>
      {initial.emailOffered && (
        <>
          <Row
            label="Email"
            hint="The same notifications by email too, off until you turn it on. It only goes to an address you've confirmed with a code."
            stacked
          >
            <EmailControls email={email} onEmail={setEmail} />
          </Row>
          {email.confirmed && <QuietControls initial={initial.quiet} zone={initial.zone} own={initial.ownZone} />}
        </>
      )}
      <Row>
        <p className="text-sm text-ink-60">
          What you&apos;ve been told is under{" "}
          <Link href="/notifications" className={LINK}>
            Notifications
          </Link>
          , kept for 30 days.
        </p>
      </Row>
    </>
  );
}

// An address, then the code sent to it, then on or off. Each step says what
// went wrong in its own words, from the server.
function EmailControls({ email, onEmail }: { email: EmailState; onEmail: (e: EmailState) => void }) {
  const [address, setAddress] = useState(email.address);
  const [code, setCode] = useState("");
  // Typing another address while one is confirmed or waiting for its code.
  const [changing, setChanging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function step(body: Record<string, unknown>): Promise<boolean> {
    setBusy(true);
    setError(null);
    const answer = await patch(body);
    setBusy(false);
    if (!answer.ok) {
      setError(answer.error);
      return false;
    }
    onEmail(answer.email);
    return true;
  }

  async function sendCode(e?: FormEvent) {
    e?.preventDefault();
    if (await step({ email: { address } })) {
      setChanging(false);
      setCode("");
    }
  }

  async function confirm(e: FormEvent) {
    e.preventDefault();
    if (await step({ code })) setCode("");
  }

  async function remove() {
    if (await step({ email: null })) {
      setAddress("");
      setChanging(false);
    }
  }

  const said = error && (
    <p role="alert" className="text-sm text-status-down">
      {error}
    </p>
  );
  const mode = changing ? "address" : email.confirmed ? "confirmed" : email.pending ? "code" : "address";

  if (mode === "confirmed") {
    return (
      <div className="flex flex-col gap-3">
        <label className="flex min-h-11 cursor-pointer items-center justify-between gap-4 rounded-xl border border-fg/10 px-4 py-2 sm:max-w-md">
          <span className="min-w-0 text-sm text-ink-70">
            Email me these too, at <strong className="break-all font-medium text-ink-90">{email.address}</strong>
          </span>
          <Switch label="Email me these too" checked={email.on} disabled={busy} onChange={(on) => void step({ emailOn: on })} />
        </label>
        {said}
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => setChanging(true)}>
            Change address
          </Button>
          <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => void remove()}>
            Remove
          </Button>
        </div>
      </div>
    );
  }

  if (mode === "code") {
    return (
      <form onSubmit={(e) => void confirm(e)} className="flex flex-col gap-3 sm:max-w-md">
        <p className="text-sm text-ink-70">
          A code went to <strong className="break-all font-medium text-ink-90">{email.address}</strong>. Enter it here; it works for 30 minutes.
        </p>
        <div className="flex flex-wrap items-end gap-2">
          <div className="w-40">
            <TextField
              label="Code"
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="\d{6}"
              required
            />
          </div>
          <Button type="submit" disabled={busy || code.length !== 6}>
            Confirm
          </Button>
        </div>
        {said}
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => void sendCode()}>
            Send another code
          </Button>
          <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => setChanging(true)}>
            Use another address
          </Button>
        </div>
      </form>
    );
  }

  return (
    <form onSubmit={(e) => void sendCode(e)} className="flex flex-col gap-3 sm:max-w-md">
      <TextField
        label="Email address"
        type="email"
        autoComplete="email"
        value={address}
        onChange={(e) => setAddress(e.target.value)}
        maxLength={254}
        required
        hint={changing && email.confirmed ? "Nothing goes to the new address until you enter its code, or to the old one from now on." : undefined}
      />
      {said}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" disabled={busy || !address.trim()}>
          Send a code
        </Button>
        {changing && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={() => {
              setChanging(false);
              setAddress(email.address);
              setError(null);
            }}
          >
            Cancel
          </Button>
        )}
      </div>
    </form>
  );
}

// Your quiet hours: email waits through a daily window, by your own clock,
// and what waited comes in one email when it ends. The bell isn't held.
function QuietControls({ initial, zone, own }: { initial: QuietState; zone: string; own: boolean }) {
  const toast = useToast();
  const [quiet, setQuiet] = useState(initial);

  async function set(change: Partial<QuietState>) {
    const before = quiet;
    const next = { ...quiet, ...change };
    setQuiet(next);
    const answer = await patch({ quiet: next });
    if (!answer.ok) {
      setQuiet(before);
      toast("Couldn't save that just now. Try again.", "error");
    }
  }

  // A time half typed, or cleared, reads as nothing: the saved one stays.
  const time = (key: "start" | "end") => (e: { target: { value: string } }) => {
    if (CLOCK.test(e.target.value) && e.target.value !== quiet[key]) void set({ [key]: e.target.value });
  };

  return (
    <Row
      label="Quiet hours"
      hint={
        <>
          Email waits through a daily window, and what waited comes in one email when it ends. Your bell still counts them. It goes
          by {own ? "your time zone" : "the site's time zone"}, {zone}
          {own ? ", from " : ", until you choose your own under "}
          <Link href="/account?section=preferences" className={LINK}>
            Preferences
          </Link>
          .
        </>
      }
      stacked
    >
      <div className="flex flex-col gap-3 sm:max-w-md">
        <label className="flex min-h-11 cursor-pointer items-center justify-between gap-4 rounded-xl border border-fg/10 px-4 py-2">
          <span className="text-sm text-ink-70">Hold email back each day</span>
          <Switch label="Quiet hours" checked={quiet.enabled} onChange={(enabled) => void set({ enabled })} />
        </label>
        {quiet.enabled && (
          <div className="grid grid-cols-2 gap-3">
            {/* Each saved as it's changed (whenFree.ts). */}
            <TextField label="From" type="time" value={quiet.start} onChange={time("start")} data-text-kept="true" />
            <TextField
              label="Until"
              type="time"
              data-text-kept="true"
              value={quiet.end}
              onChange={time("end")}
              hint={quiet.end < quiet.start ? "The next morning." : quiet.end === quiet.start ? "The same time is no window." : undefined}
            />
          </div>
        )}
      </div>
    </Row>
  );
}
