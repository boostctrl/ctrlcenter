"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { CHECK_MAX_MINUTES, PUSH_MAX_MINUTES, type Group } from "@/lib/schema";
import { alertDelay, delayWords, failuresNeeded } from "@/lib/alert-delay";
import { countsFrom, CHECK_TYPES, DNS_PROBE_NAME, dnsNameProblem, downOnSignIn, isDnsName, passingOnGateway, uptimeWords, type AppStatus, type BarPoint, type CheckType } from "@/lib/status";
import { DOCS_PLACES } from "@/lib/docs-site";
import { DNS_REASONS, PING_REASONS, PORT_REFUSED } from "@/lib/check-failure";
import { ChipGroup } from "@/components/ChipGroup";
import { StateDot, StatusTimeline } from "@/components/StatusTimeline";
import { useLocalePrefs } from "@/components/PrefsProvider";
import { usePolling } from "@/components/usePolling";
import { checkedUrl, guessCheckType, withHttpScheme } from "@/lib/urls";
import { parseJsonQuery } from "@/lib/json-query";
import { Hint, NumberField, SelectField, TextField, ToggleRow, controlClasses, fieldLabelClasses } from "../ui";
import IconField from "../IconField";
import { CopyUrlField, useOrigin } from "../CopyUrlField";
import { AddressField, GroupField } from "../editor/fields";
import { useNow } from "@/components/useNow";
import { PushTimes } from "./PushTimes";
import { usePushReadings } from "./usePushReadings";
import { JOB_RUNS, expectForMode, isBare, isHttps, stateDetail, stateWord, watchesCert, withMethod, type AppDraft, type Loaded } from "./appDraft";
import { Loading } from "@/components/kit/states";

// The sections of an app's in-place editor (#585). Each edits the draft it
// is handed; the editor decides when that is stored.

type PaneProps = { d: AppDraft; set: (next: AppDraft, how?: { typing?: boolean }) => void };

// What's typed about its check saves once the field is left (#1474): a pause
// partway through an address saved and checked half of it, and the app read
// as down until the rest was in.
const TYPING = { typing: true };

// The draft holds a check's numbers as typed, "" for the default.
const numberOf = (v: string) => (v.trim() ? Number(v) : undefined);

// One of them. Out of its range it says so under itself, and isn't taken
// (#1144): that was only at the editor's foot, as Not saved.
function DraftNumber({
  d,
  set,
  field,
  ...props
}: PaneProps & {
  field: "port" | "certWarnDays" | "interval" | "timeout" | "retries";
  label: string;
  hint?: string;
  placeholder: string;
  min: number;
  max: number;
}) {
  return (
    <NumberField
      {...props}
      optional
      value={numberOf(d[field]) ?? null}
      onChange={(n: number | null) => set({ ...d, [field]: n === null ? "" : String(n) }, TYPING)}
    />
  );
}

// How long the app can be down before anyone hears, for the settings as they
// stand (#1144).
function HeardAfter({ d, defaultInterval, confirmations }: { d: AppDraft; defaultInterval: number; confirmations: number }) {
  const check = {
    checkType: d.checkType,
    interval: numberOf(d.interval),
    timeout: numberOf(d.timeout),
    retries: numberOf(d.retries),
  };
  const delay = delayWords(alertDelay(check, { interval: defaultInterval, confirmations }));
  return (
    <Hint>
      {d.checkType === "push"
        ? `As set, an alert goes out ${delay} after a missed run was due: `
        : `As set, it can be down for ${delay} before an alert goes out: `}
      {failuresNeeded(check, confirmations)}. Confirmations before down, on{" "}
      <Link href="/admin/alerts" className="underline underline-offset-2 hover:text-ink-80">
        Alerts
      </Link>
      , sets how many.
    </Hint>
  );
}

export function AppDetails({
  d,
  set,
  groups,
  tags,
  groupNote,
}: Omit<PaneProps, "set"> & {
  // By a function of the latest draft too: an icon's name comes back late.
  set: (next: AppDraft | ((prev: AppDraft) => AppDraft), how?: { typing?: boolean }) => void;
  groups: Group[];
  tags: string[];
  groupNote: ReactNode;
}) {
  return (
    <>
      <div className="grid gap-4 @[520px]:grid-cols-2">
        <TextField label="Name" required value={d.name} onChange={(e) => set({ ...d, name: e.target.value })} />
        <TextField label="Subtitle" value={d.subtitle} onChange={(e) => set({ ...d, subtitle: e.target.value })} />
      </div>
      <AddressField
        value={d.url}
        // A push check waits for its job to call (#775): a backup has no
        // page to open.
        required={d.checkType !== "push"}
        hint={d.checkType === "push" ? "Optional for a push check. Without one there's nothing to open, so no Applications card shows it." : undefined}
        onChange={(url) => set({ ...d, url }, TYPING)}
        // The check method is guessed from what was typed, before the scheme
        // is added.
        onBlur={(typed) =>
          set({ ...d, url: withHttpScheme(typed), checkType: d.methodChosen ? d.checkType : guessCheckType(typed) }, TYPING)
        }
      />
      <IconField
        value={d.icon}
        onChange={(icon) => set({ ...d, icon, iconChosen: true })}
        name={d.name}
        own={{ follows: !d.iconChosen, onFound: (icon) => set((prev) => (prev.iconChosen ? prev : { ...prev, icon })) }}
      />
      <div className="grid gap-4 @[520px]:grid-cols-2">
        <GroupField
          optional
          groups={groups}
          value={d.groupName}
          onChange={(groupName) => set({ ...d, groupName })}
          hint="An apps widget can show one group."
          note={groupNote}
        />
        <TextField
          label="Tags"
          list="app-tags"
          placeholder="e.g. video, admin"
          hint="Comma-separated."
          value={d.tags}
          onChange={(e) => set({ ...d, tags: e.target.value })}
        />
      </div>
      <datalist id="app-tags">
        {tags.map((t) => (
          <option key={t} value={t} />
        ))}
      </datalist>
    </>
  );
}

// Wake-on-LAN (#546): with a MAC address, the admin's search offers to wake
// the machine ("wake nas").
export function AppWake({ d, set }: PaneProps) {
  return (
    <>
      <div className="grid gap-4 @[520px]:grid-cols-2">
        <TextField
          label="MAC address"
          placeholder="aa:bb:cc:dd:ee:ff"
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          hint="The machine's network card, which must have Wake-on-LAN on. Empty for none."
          value={d.mac}
          onChange={(e) => set({ ...d, mac: e.target.value })}
        />
        <TextField
          label="Broadcast address"
          placeholder="255.255.255.255"
          autoComplete="off"
          inputMode="decimal"
          hint="Where the packet goes; empty for the local network's."
          value={d.wakeAddress}
          onChange={(e) => set({ ...d, wakeAddress: e.target.value })}
        />
      </div>
      <p className="text-xs leading-relaxed text-ink-55">
        With a MAC address, an admin&apos;s search offers &ldquo;Wake {d.name.trim() || "this app"}&rdquo;. It sends a magic packet and
        says so; nothing answers one, so it can&apos;t say the machine woke. From a container, the packet reaches the network only with
        host networking, or through a relay that forwards it.
      </p>
    </>
  );
}

// One-line description of what each check method does, shown under the picker.
function checkTypeHint(t: CheckType): string {
  switch (t) {
    case "tcp":
      return "Up when a TCP connection to the host & port opens.";
    case "keyword":
      return "Fetches the page; up only if the text below appears in the response.";
    case "dns":
      return "Asks the DNS server at the address's host for a name. For DNS servers like Pi-hole, AdGuard Home or your router.";
    case "icmp":
      return "Pings the address's host. Docker allows it; elsewhere a container may need the ping_group_range sysctl.";
    case "json":
      return "Fetches the address as JSON; up only if the query below holds.";
    case "push":
      return "Your job calls a secret URL each time it runs; up while those calls keep arriving.";
    case "tls":
      return "Reads the site's TLS certificate; warns before it expires and is down once it has.";
    case "http":
    default:
      return "Sends an HTTP request to the address and checks the response code.";
  }
}

// How often a push check's job runs (#775): what makes a missed run one. It
// was the interval, under Advanced, at the site's five minutes: a nightly
// backup went red before its first night.
function JobRuns({ d, set, defaultInterval, children }: PaneProps & { defaultInterval: number; children?: ReactNode }) {
  const named = JOB_RUNS.find((r) => r.value === d.interval)?.value;
  // Custom stays open on a number that has a name of its own.
  const [own, setOwn] = useState(!named);
  const custom = own || !named;
  return (
    <div className="flex flex-col gap-2">
      <span className={fieldLabelClasses}>How often its job runs</span>
      <ChipGroup
        label="How often its job runs"
        equal
        options={[...JOB_RUNS, { value: "custom", label: "Custom" }] as { value: string; label: string }[]}
        value={custom ? "custom" : named}
        onChange={(v) => {
          setOwn(v === "custom");
          if (v !== "custom") set({ ...d, interval: v });
        }}
      />
      {custom && (
        <DraftNumber
          d={d}
          set={set}
          field="interval"
          label="Minutes between runs"
          min={1}
          max={PUSH_MAX_MINUTES}
          placeholder={`${defaultInterval} (the site's interval)`}
          hint="Up to a week, 10080."
        />
      )}
      <Hint>It counts as down when a run is missed by more than a minute.</Hint>
      {children}
    </div>
  );
}

// A push-checked app's secret URL (#294), once the app is stored (the server
// mints the token).
function PushUrl({ token, stored }: { token: string; stored: boolean }) {
  const origin = useOrigin();
  const url = origin && token ? `${origin}/api/push/${token}` : "";
  return (
    <div className="flex flex-col gap-2">
      {token && <CopyUrlField label="Push URL" ariaLabel="Push URL" url={url} />}
      <Hint>
        {token ? (
          <>
            Have your job call it each time it runs, such as with <code>curl -fsS &lt;url&gt;</code> at the end of a backup
            script. A job that failed can say so: add <code>?status=down</code>.
          </>
        ) : stored ? (
          "Its push URL is here once this is saved, for your job to call each time it runs."
        ) : (
          "Add the app to get its push URL, for your job to call each time it runs."
        )}
      </Hint>
    </div>
  );
}

// A failed ping's next step (#875), by its reason (#781); a name not found
// has the DNS note above.
function pingNextStep(reason: string | undefined): string | null {
  if (reason === PING_REASONS.missing) {
    return "CtrlCenter's server has no ping command to run. CtrlCenter's image has one; run elsewhere, install your system's ping, or use a TCP check.";
  }
  if (reason === PING_REASONS.notAllowed) {
    return "The container may not send pings: set the net.ipv4.ping_group_range sysctl to \"0 2147483647\" in docker-compose.yml, or use a TCP check.";
  }
  if (reason && /^No reply in /.test(reason)) {
    return "The host may be off, or set not to answer pings, as many firewalls and Windows are: a TCP check on a port it serves tells which.";
  }
  return null;
}

// How the app stands now and how it has held up: the live state, and the
// last 30 days as the status page draws them.
function Uptime({ id, status, loaded, checkType, asks }: { id: string; status: AppStatus | undefined; loaded: Loaded; checkType: CheckType; asks: string }) {
  const { timezone, zoneTag, timeFormat } = useLocalePrefs();
  const ping = usePushReadings(checkType === "push")[id];
  const now = useNow(15_000);
  const [history, setHistory] = useState<{ points: BarPoint[]; uptime: number | null; since: number | null; changed: number | null } | null>(null);
  const load = useCallback(
    async (signal: AbortSignal) => {
      try {
        const res = await fetch(`/api/status/history/${encodeURIComponent(id)}?tz=${encodeURIComponent(timezone)}`, {
          cache: "no-store",
          signal,
        });
        if (!res.ok) return;
        const body = await res.json();
        if (signal.aborted) return;
        const points = body?.app?.series?.d30;
        setHistory({
          points: Array.isArray(points) ? points : [],
          uptime: body?.app?.uptime?.d30 ?? null,
          since: typeof body?.app?.since === "number" ? body.app.since : null,
          changed: typeof body?.app?.changed === "number" ? body.app.changed : null,
        });
      } catch {
        // The state line still reads; the strip waits for the next try.
      }
    },
    [id, timezone]
  );
  const refresh = usePolling(load, 60_000);
  // Read again as its check is changed, which marks where, and once the new
  // one has answered: the old one's figures stood beside the new one's state
  // for up to a minute (#1342's try-out).
  const shown = `${asks}\n${status !== undefined}`;
  const read = useRef(shown);
  useEffect(() => {
    if (read.current === shown) return;
    read.current = shown;
    void refresh();
  }, [shown, refresh]);
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-fg/10 bg-fg/[0.03] px-3 py-3">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-sm">
        <span className="flex items-center gap-2 font-medium text-ink-90">
          <StateDot status={status} />
          {stateWord(status, loaded)}
          {stateDetail(status) && <span className="font-normal text-ink-50">· {stateDetail(status)}</span>}
        </span>
        <span className="text-xs text-ink-50">
          {history?.uptime != null ? `${uptimeWords(history.uptime)} up over 30 days` : "Last 30 days"}
          {/* It counts from there (#1196). */}
          {history?.changed != null && countsFrom(history, "d30", now, timezone, zoneTag, timeFormat) && ` · ${countsFrom(history, "d30", now, timezone, zoneTag, timeFormat)}`}
        </span>
      </div>
      {ping && <PushTimes reading={ping} now={now} className="flex-wrap gap-x-4" />}
      {/* A name CtrlCenter's server can't resolve, though a browser may
          (#666). A DNS check's own failure is about the server it tests. */}
      {status && !status.up && status.reason && DNS_REASONS.has(status.reason) && checkType !== "dns" && (
        <p className="text-xs text-ink-60">
          CtrlCenter&apos;s server couldn&apos;t look up this address, even if your browser can: the two may ask different DNS
          servers.{" "}
          <a href={DOCS_PLACES.splitDns} target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:text-fg">
            The documentation
          </a>{" "}
          explains the fix.
        </p>
      )}
      {/* A ping that couldn't be sent, or got no reply: what to do next
          (#875). */}
      {status && !status.up && checkType === "icmp" && pingNextStep(status.reason) && (
        <p className="text-xs text-ink-60">
          {pingNextStep(status.reason)}{" "}
          <a href={DOCS_PLACES.ping} target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:text-fg">
            The documentation
          </a>{" "}
          says more.
        </p>
      )}
      {/* A port the server won't make web requests to: the check method
          that can, beside the reason (#974's try-out). */}
      {status && !status.up && status.reason === PORT_REFUSED && (
        <p className="text-xs text-ink-60">
          CtrlCenter doesn&apos;t make web requests to this port. Pick <strong>TCP port</strong> as the check method to see
          that it answers, or move the app to another port.
        </p>
      )}
      {!history ? (
        <Loading what="its history" rows={1} />
      ) : history.points.length > 0 ? (
        <StatusTimeline points={history.points} timeZone={timezone} zoneTag={zoneTag} range="d30" uptimePct={history.uptime} since={history.since} />
      ) : (
        <p className="text-xs text-ink-60">No recorded history yet.</p>
      )}
    </div>
  );
}

export function AppMonitoring({
  d,
  set,
  id,
  asks = "",
  status,
  statusLoaded,
  pushToken,
  checksOn,
  defaultInterval,
  confirmations,
  advancedOpen,
  onAdvancedOpen,
}: PaneProps & {
  // The stored app's id, or null for one being added.
  id: string | null;
  // What the stored app is checked for (checkSignature), for its history to
  // be read again once that changes.
  asks?: string;
  status: AppStatus | undefined;
  // Whether the statuses have come (#1074): until then, no state is
  // "Checking", not waiting for a first check.
  statusLoaded: Loaded;
  pushToken: string;
  // Whether status checks are on at all, and their interval (minutes).
  checksOn: boolean;
  defaultInterval: number;
  // How many failed checks in a row send an alert, or null with alerts off.
  confirmations: number | null;
  // Held by the editor, so clearing a field doesn't snap the panel shut
  // (#495).
  advancedOpen: boolean;
  onAdvancedOpen: (open: boolean) => void;
}) {
  return (
    <>
      <ToggleRow
        label="Monitor this app"
        // One with no tile has nowhere on the boards to say it (#775).
        hint={`Check it with the status checks: ${isBare(d) ? "" : "whether it's up on the boards, "}a row on the status page, and alerts. Off for things that don't need watching.`}
        checked={d.monitor}
        onChange={(monitor) => set({ ...d, monitor })}
      />
      {d.monitor && (
        <>
          {/* The per-app check settings only matter once checks are on; say
              so rather than let them look live (#277). */}
          {!checksOn ? (
            <p className="rounded-lg border border-fg/10 bg-fg/5 px-3 py-2 text-xs text-ink-70">
              Status checks are off, so these settings won&apos;t run yet. Turn them on under{" "}
              <Link href="/admin/checks" className="underline underline-offset-2 hover:text-fg">
                Monitors
              </Link>
              .
            </p>
          ) : (
            id && <Uptime id={id} asks={asks} status={status} loaded={statusLoaded} checkType={d.checkType} />
          )}
          <SelectField
            label="Check method"
            hint={checkTypeHint(d.checkType)}
            value={d.checkType}
            onChange={(e) => set(withMethod(d, e.target.value as CheckType))}
          >
            {CHECK_TYPES.map((c) => (
              <option key={c.key} value={c.key}>
                {c.label}
              </option>
            ))}
          </SelectField>

          {d.checkType !== "push" && (
            <TextField
              label="Address to check"
              inputMode="url"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              placeholder={withHttpScheme(d.url) || "The app's own"}
              value={d.checkUrl}
              onChange={(e) => set({ ...d, checkUrl: e.target.value }, TYPING)}
              onBlur={(e) => e.target.value.trim() && set({ ...d, checkUrl: withHttpScheme(e.target.value) }, TYPING)}
              hint="Empty checks where the app opens. Behind a proxy, give the app's address on your network, such as http://192.168.1.20:2283, to check the app and not the proxy. Only admins see it."
            />
          )}

          {(d.checkType === "tcp" || d.checkType === "dns") && (
            <DraftNumber
              d={d}
              set={set}
              field="port"
              label="Port"
              min={1}
              max={65535}
              placeholder={d.checkType === "dns" ? "53" : "The address's port, or 443 or 80"}
            />
          )}

          {d.checkType === "dns" && (
            <TextField
              label="Name to look up"
              placeholder={DNS_PROBE_NAME}
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              value={d.dnsName}
              onChange={(e) => set({ ...d, dnsName: e.target.value }, TYPING)}
              hint={
                d.dnsName.trim() && !isDnsName(d.dnsName.trim()) ? (
                  <span className="text-status-down">{dnsNameProblem(d.dnsName.trim())}</span>
                ) : d.dnsName.trim() ? (
                  <span className="[overflow-wrap:anywhere]">
                    Up when the server gives {d.dnsName.trim()} an address (IPv4, or IPv6 when there&apos;s none).
                  </span>
                ) : (
                  `Empty asks for ${DNS_PROBE_NAME}: up whenever the server answers. Name one of yours, such as home.lan, to check it resolves.`
                )
              }
            />
          )}

          {d.checkType === "tls" && (
            <DraftNumber
              d={d}
              set={set}
              field="certWarnDays"
              label="Warn before expiry (days)"
              min={1}
              max={365}
              placeholder="14 (default)"
              hint="The app shows a warning this many days before its certificate expires. Uses the address's port, or 443."
            />
          )}

          {/* Where a push app just added, or one opened from an import's
              note, shows from: its address is what's wanted. */}
          {d.checkType === "push" && (
            <div data-editor-start className="flex flex-col gap-4">
              <PushUrl token={pushToken} stored={id !== null} />
              <JobRuns d={d} set={set} defaultInterval={defaultInterval}>
                {checksOn && confirmations !== null && (
                  <HeardAfter d={d} defaultInterval={defaultInterval} confirmations={confirmations} />
                )}
              </JobRuns>
            </div>
          )}

          {d.checkType === "json" && (
            <TextField
              label="JSON query"
              placeholder='$.status == "ok"'
              value={d.jsonQuery}
              onChange={(e) => set({ ...d, jsonQuery: e.target.value }, TYPING)}
              hint={
                d.jsonQuery.trim() && "error" in parseJsonQuery(d.jsonQuery) ? (
                  <span className="text-status-down">{(parseJsonQuery(d.jsonQuery) as { error: string }).error}</span>
                ) : (
                  "A path from $, then optionally ==, !=, <, >, <= or >= and a value. Without a comparison the field just has to be there and truthy."
                )
              }
            />
          )}

          {d.checkType === "keyword" && (
            <TextField
              label="Keyword in response"
              placeholder="e.g. Welcome"
              value={d.keyword}
              onChange={(e) => set({ ...d, keyword: e.target.value }, TYPING)}
            />
          )}

          {d.checkType === "http" && (
            <div className="flex flex-col gap-2">
              <span className={fieldLabelClasses}>Counts as up when</span>
              <ChipGroup
                label="Counts as up when"
                equal
                options={
                  [
                    { value: "any", label: "Any response" },
                    { value: "ok", label: "2xx & 3xx" },
                    { value: "signin", label: "2xx & 3xx + sign-in" },
                    { value: "custom", label: "Custom" },
                  ] as const
                }
                value={d.upMode}
                onChange={(upMode) => set({ ...d, upMode, expectStatus: expectForMode(upMode, d.expectStatus) })}
              />
              {d.upMode === "custom" && (
                <input
                  aria-label="Response codes that count as up"
                  value={d.expectStatus}
                  onChange={(e) => set({ ...d, expectStatus: e.target.value }, TYPING)}
                  placeholder="e.g. 200-299, 401"
                  className={`${controlClasses} text-sm`}
                />
              )}
              <Hint>
                {d.upMode === "any"
                  ? passingOnGateway(d, status)
                    ? `Its last check got HTTP ${status!.status} from a proxy, which counts as up here, though the app behind the proxy isn't responding. Choose 2xx & 3xx to count this as down.`
                    : "Any reachable host counts as up, even a 4xx or 5xx, such as a proxy's 502 for an app that has stopped."
                  : d.upMode === "ok"
                    ? downOnSignIn(d, status)
                      ? `Its last check got HTTP ${status!.status}, which an app behind a sign-in answers. Choose 2xx & 3xx + sign-in to count that as up.`
                      : "Up on a success or a redirect (2xx or 3xx)."
                    : d.upMode === "signin"
                      ? "Up on a success, a redirect, or a sign-in page (401 or 403): for an app behind a login or a proxy's access list."
                      : "Up only when the response code is in these codes or ranges, e.g. 200-299, 401."}
              </Hint>
            </div>
          )}
          {/* Per-app overrides of the global check settings (#292), tucked
              away: the defaults suit almost every app. A push check sends
              nothing, so it has nothing to time or retry (#873). */}
          {d.checkType !== "push" && <details
            className="rounded-lg border border-fg/10 px-3 py-2"
            open={advancedOpen}
            onToggle={(e) => onAdvancedOpen(e.currentTarget.open)}
          >
            <summary className="cursor-pointer text-sm text-ink-70 select-none">Advanced check settings</summary>
            <div className="mt-3 mb-1 flex flex-col gap-3">
                <div className="grid gap-3 @[520px]:grid-cols-3">
                  <DraftNumber
                    d={d}
                    set={set}
                    field="interval"
                    label="Interval (min)"
                    min={1}
                    max={CHECK_MAX_MINUTES}
                    placeholder={`${defaultInterval} (default)`}
                    hint="How often it's checked."
                  />
                  <DraftNumber
                    d={d}
                    set={set}
                    field="timeout"
                    label="Timeout (s)"
                    min={1}
                    max={60}
                    placeholder="5 (default)"
                    hint="How long a try waits for an answer."
                  />
                  <DraftNumber
                    d={d}
                    set={set}
                    field="retries"
                    label="Retries"
                    min={0}
                    max={5}
                    placeholder="0 (default)"
                    hint="Quick extra tries before a check fails."
                  />
                </div>
              {checksOn && confirmations !== null && (
                <HeardAfter d={d} defaultInterval={defaultInterval} confirmations={confirmations} />
              )}
              {watchesCert(d.checkType) && isHttps(checkedUrl(d)) && (
                <DraftNumber
                  d={d}
                  set={set}
                  field="certWarnDays"
                  label="Certificate warning (days)"
                  min={1}
                  max={365}
                  placeholder="Off"
                  hint="Also watch this site's TLS certificate, and show a warning this many days before it expires."
                />
              )}
            </div>
          </details>}
        </>
      )}
    </>
  );
}
