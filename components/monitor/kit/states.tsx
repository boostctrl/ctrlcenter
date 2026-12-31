// The states an integration's page can be in besides "here's the data"
// (#508): it can't be reached, or it answered with data from before a
// failed refresh. Each fills the page as a designed state, not a stray line.
import Link from "next/link";
import type { ReactNode } from "react";
import { buttonClasses } from "@/lib/buttons";
import { INTEGRATIONS_PATH } from "@/lib/admin-nav";
import { useMonitorIntegration, useNeedsTwoFactor } from "../actions";
import { Glyph } from "./glyphs";
import { STATE_DOT, sinceLabel, type ServiceState } from "../state";
import { sayError, serviceTrouble, TIMED_OUT, troubleTitle } from "@/lib/service-errors";
import { SERVICE_META, credentialWord, type ServiceId } from "@/lib/services/ids";

// How often its page asks, in words: a lighter one's can be five minutes
// (#1442).
const every = (ms: number): string => (ms < 20_000 ? "few seconds" : ms < 60_000 ? `${Math.round(ms / 1000)} seconds` : ms < 120_000 ? "minute" : `${Math.round(ms / 60_000)} minutes`);

// Can't be reached, and nothing to show from before. A service that answered
// and turned the key or password down says so (#704): it is reachable. One
// that asks no more with a refused key (Home Assistant, #651) says that,
// not that it tries again.
export function OfflineState({
  label,
  error,
  settingsHref,
  service,
}: {
  label: string;
  error: string | null;
  settingsHref: string;
  service?: ServiceId;
}) {
  const again = `This page tries again every ${every(service ? SERVICE_META[service].liveMs : 30_000)}.`;
  const trouble = error ? serviceTrouble(error) : "unreachable";
  // Which of a user and a password was wrong, the service doesn't say.
  const word = !service ? "key or password" : SERVICE_META[service].credentials === "apiKey" ? credentialWord(service) : `username or ${SERVICE_META[service].passwordLabel ?? "password"}`;
  return (
    <section className="glass-card flex flex-col items-center gap-5 px-6 py-16 text-center [--surface-lift:0px]">
      <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-status-down/12 text-status-down">
        <Glyph name="offline" className="h-7 w-7" />
      </span>
      <div className="flex flex-col gap-1.5">
        <h2 className="text-lg font-semibold text-ink-90">
          {error === TIMED_OUT
            ? troubleTitle(label, error)
            : trouble === "unreachable"
            ? `Can’t reach ${label}`
            : trouble === "refused"
              ? `${label} refused the sign-in`
              : `${label} isn’t working`}
        </h2>
        {error && error !== TIMED_OUT && <p className={sayError(error) === error ? "font-mono text-xs text-ink-55" : "text-sm text-ink-70"}>{sayError(error)}</p>}
      </div>
      <p className="max-w-md text-sm text-ink-55">
        {trouble === "refused" && service && SERVICE_META[service].asksOnce
          ? // Why it won't send it again is in the error above, once (#651's try-out).
            `${label} answered, and turned down the ${word}: change it in its settings, and CtrlCenter tries the new one.`
          : trouble === "refused"
          ? `${again} ${label} answered, and turned down the ${word}: check it in its settings.`
          : error === TIMED_OUT
          ? // It may well be running, only slow (#1138).
            `${again} CtrlCenter waits a few seconds for an answer: ${label} may be busy, or not running, or its address in its settings may be wrong.`
          : `${again} Check that ${label} is running, and that the address and credentials in its settings are right.`}
      </p>
      <Link href={settingsHref} className={buttonClasses("ghost", "sm")}>
        Check the settings
      </Link>
    </section>
  );
}

// The last refresh failed; the data shown is from the one before. With the
// way to its settings, as when there's no data to show: a key changed on the
// service is put right there.
export function StaleNotice({ error, since, settingsHref }: { error: string | null; since: string | null; settingsHref: string }) {
  return (
    <p className="flex items-start gap-2.5 rounded-xl border border-status-warning/30 bg-status-warning/10 px-4 py-3 text-sm text-ink-85">
      <span className="mt-0.5 shrink-0 text-status-warning">
        <Glyph name="alert" />
      </span>
      <span>
        {/* Read out once: the age beside it changes every few seconds. */}
        <span role="status">
          Couldn’t refresh.
          {error && <span className="text-ink-55"> {sayError(error)}{/[.!?]$/.test(error) ? "" : "."}</span>}
        </span>{" "}
        {since ? `Showing what came back ${since}. ` : ""}
        <Link href={settingsHref} className="whitespace-nowrap underline underline-offset-2 hover:text-fg">
          Check the settings
        </Link>
      </span>
    </p>
  );
}

// Where an integration's actions are turned on (#988): its settings, at
// Page and tile, where "Allow actions from the dashboard" is.
export const actionsHref = (integration: string) =>
  `${INTEGRATIONS_PATH}?edit=${encodeURIComponent(integration)}&section=dashboard`;

// Where an admin gets a second factor of their own, which actions need too: with
// them on for the integration, that's all that's missing (#985's try-out: the
// page said to turn on what was on).
const TWO_FACTOR_HREF = "/account?section=sign-in";

// What a read-only page says it would do with its actions on, linking to
// the switch by its name: "Turn on Allow actions from the dashboard to …".
export function TurnOnActions({ children }: { children: ReactNode }) {
  const integration = useMonitorIntegration();
  if (useNeedsTwoFactor())
    return (
      <>
        <Link href={TWO_FACTOR_HREF} className="underline underline-offset-2 hover:text-fg">
          Set up two-factor authentication
        </Link>{" "}
        for your account {children}
      </>
    );
  return (
    <>
      Turn on{" "}
      <Link href={actionsHref(integration)} className="underline underline-offset-2 hover:text-fg">
        Allow actions from the dashboard
      </Link>{" "}
      {children}
    </>
  );
}

// The status dot, pulsing while data is flowing so the page reads as live
// (stilled with the rest of the app's motion).
// `warn`: live, but worth a look (#804): amber, and still. `alert`: live,
// but with something that needs fixing (#936): red, and still.
export function LiveDot({ state, warn = false, alert = false }: { state: ServiceState; warn?: boolean; alert?: boolean }) {
  const red = alert && state === "live";
  const amber = warn && !red && state === "live";
  return (
    <span aria-hidden className="relative flex h-2 w-2">
      {state === "live" && !amber && !red && (
        <span className={`absolute inline-flex h-full w-full rounded-full opacity-60 motion-safe:animate-ping ${STATE_DOT[state]}`} />
      )}
      <span
        className={`relative inline-flex h-2 w-2 rounded-full ${red ? "bg-status-down" : amber ? "bg-status-warning-mark" : STATE_DOT[state]}`}
      />
    </span>
  );
}

// The masthead's live status pill: the same dot vocabulary the cockpit tiles
// use, a short health read, and — while data is flowing — how long ago it
// last refreshed. `now`/`updatedAt` are null until mount so the relative label
// can't mismatch on hydration. Live but in trouble, it says so as the deck
// does, in red or amber (#936): a green "Live" sat beside a Health card
// warning that nothing could be fetched.
export function StatusPill({
  state,
  level,
  updatedAt,
  now,
}: {
  state: ServiceState;
  level: "down" | "warn" | null;
  updatedAt: number | null;
  now: number | null;
}) {
  const label =
    state === "live"
      ? level === "down"
        ? "Needs fixing"
        : level === "warn"
          ? "Worth a look"
          : "Live"
      : state === "stale"
        ? "Stale"
        : "Offline";
  const since =
    state !== "unreachable" && updatedAt !== null && now !== null
      ? sinceLabel(now - updatedAt)
      : null;
  return (
    <span className="inline-flex items-center gap-2 rounded-full border border-fg/10 bg-fg/5 px-3.5 py-1.5 text-xs">
      <LiveDot state={state} alert={level === "down"} warn={level === "warn"} />
      <span className="font-medium text-ink-80">{label}</span>
      {since && <span className="text-ink-40">· updated {since}</span>}
    </span>
  );
}

// The same in one line, for Seerr's waiting requests (#800).
export function ActionsToApprove() {
  const integration = useMonitorIntegration();
  const needs = useNeedsTwoFactor();
  return (
    <Link href={needs ? TWO_FACTOR_HREF : actionsHref(integration)} className="underline underline-offset-2 hover:text-fg">
      {needs ? "Set up two-factor to approve here" : "Turn on actions to approve here"}
    </Link>
  );
}
