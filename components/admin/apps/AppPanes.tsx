"use client";

import Link from "next/link";
import { useCallback, useState } from "react";
import { CHECK_MAX_MINUTES, PUSH_MAX_MINUTES, type Group } from "@/lib/schema";
import { countsFrom, CHECK_TYPES, DNS_PROBE_NAME, dnsNameProblem, isDnsName, passingOnGateway, type AppStatus, type BarPoint, type CheckType } from "@/lib/status";
import { DOCS_PLACES } from "@/lib/docs-site";
import { DNS_REASONS, PING_REASONS, PORT_REFUSED } from "@/lib/check-failure";
import { ChipGroup } from "@/components/ChipGroup";
import { StateDot, StatusTimeline } from "@/components/StatusTimeline";
import { useLocalePrefs } from "@/components/PrefsProvider";
import { usePolling } from "@/components/usePolling";
import { guessCheckType, withHttpScheme } from "@/lib/urls";
import { parseJsonQuery } from "@/lib/json-query";
import { Hint, SelectField, TextField, ToggleRow, controlClasses, fieldLabelClasses } from "../ui";
import IconField from "../IconField";
import { CopyUrlField, useOrigin } from "../CopyUrlField";
import { AddressField, GroupField } from "../editor/fields";
import { useNow } from "@/components/useNow";
import { PushTimes } from "./PushTimes";
import { usePushReadings } from "./usePushReadings";
import { expectForMode, isHttps, stateDetail, stateWord, watchesCert, type AppDraft } from "./appDraft";

// The sections of an app's in-place editor (#585). Each edits the draft it
// is handed; the editor decides when that is stored.

type PaneProps = { d: AppDraft; set: (next: AppDraft) => void };

export function AppDetails({ d, set, groups, tags }: PaneProps & { groups: Group[]; tags: string[] }) {
  return (
    <>
      <div className="grid gap-4 @[520px]:grid-cols-2">
        <TextField label="Name" required value={d.name} onChange={(e) => set({ ...d, name: e.target.value })} />
        <TextField label="Subtitle" value={d.subtitle} onChange={(e) => set({ ...d, subtitle: e.target.value })} />
      </div>
      <AddressField
        value={d.url}
        onChange={(url) => set({ ...d, url })}
        // The check method is guessed from what was typed, before the scheme
        // is added.
        onBlur={(typed) =>
          set({ ...d, url: withHttpScheme(typed), checkType: d.methodChosen ? d.checkType : guessCheckType(typed) })
        }
      />
      <IconField value={d.icon} onChange={(icon) => set({ ...d, icon })} name={d.name} />
      <div className="grid gap-4 @[520px]:grid-cols-2">
        <GroupField
          optional
          groups={groups}
          value={d.groupName}
          onChange={(groupName) => set({ ...d, groupName })}
          hint="An apps widget can show one group."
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
      return "Asks the DNS server at the URL's host for a name. For DNS servers like Pi-hole, AdGuard Home or your router.";
    case "icmp":
      return "Pings the URL's host. Docker allows it; elsewhere a container may need the ping_group_range sysctl.";
    case "json":
      return "Fetches the URL as JSON; up only if the query below holds.";
    case "push":
      return "Your job calls a secret URL each time it runs; up while those calls keep arriving.";
    case "tls":
      return "Reads the site's TLS certificate; warns before it expires and is down once it has.";
    case "http":
    default:
      return "Sends an HTTP request to the URL and checks the response code.";
  }
}

// A push-checked app's secret URL (#294), once the app is stored (the server
// mints the token). How to set its interval shows before then too (#873),
// while the app is being added.
function PushUrl({ token }: { token: string }) {
  const origin = useOrigin();
  const url = origin && token ? `${origin}/api/push/${token}` : "";
  return (
    <div className="flex flex-col gap-2">
      {token && <CopyUrlField label="Push URL" ariaLabel="Push URL" url={url} />}
      <Hint>
        {token ? (
          <>
            Have your job call it each time it runs — e.g. <code>curl -fsS &lt;url&gt;</code> at the end of a backup script —
            and set
          </>
        ) : (
          <>
            Add the app to get its push URL, for your job to call each time it runs. Set
          </>
        )}{" "}
        the interval under Advanced to how often it runs, in minutes, up to a week (1440 for once a day). Missing a run plus
        a minute counts as down.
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
function Uptime({ id, status, loaded, checkType }: { id: string; status: AppStatus | undefined; loaded: boolean; checkType: CheckType }) {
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
  usePolling(load, 60_000);
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-fg/10 bg-fg/[0.03] px-3 py-3">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-sm">
        <span className="flex items-center gap-2 font-medium text-ink-90">
          <StateDot status={status} />
          {stateWord(status, loaded)}
          {stateDetail(status) && <span className="font-normal text-ink-50">· {stateDetail(status)}</span>}
        </span>
        <span className="text-xs text-ink-50">
          {history?.uptime != null ? `${history.uptime.toFixed(history.uptime === 100 ? 0 : 2)}% up over 30 days` : "Last 30 days"}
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
      {history && history.points.length > 0 ? (
        <StatusTimeline points={history.points} timeZone={timezone} zoneTag={zoneTag} range="d30" uptimePct={history.uptime} since={history.since} />
      ) : (
        <p className="text-xs text-ink-40">{history ? "No recorded history yet." : "Loading its history…"}</p>
      )}
    </div>
  );
}

export function AppMonitoring({
  d,
  set,
  id,
  status,
  statusLoaded,
  pushToken,
  checksOn,
  defaultInterval,
  advancedOpen,
  onAdvancedOpen,
}: PaneProps & {
  // The stored app's id, or null for one being added.
  id: string | null;
  status: AppStatus | undefined;
  // Whether the statuses have come (#1074): until then, no state is
  // "Checking", not waiting for a first check.
  statusLoaded: boolean;
  pushToken: string;
  // Whether status checks are on at all, and their interval (minutes).
  checksOn: boolean;
  defaultInterval: number;
  // Held by the editor, so clearing a field doesn't snap the panel shut
  // (#495).
  advancedOpen: boolean;
  onAdvancedOpen: (open: boolean) => void;
}) {
  return (
    <>
      <ToggleRow
        label="Monitor this app"
        hint="Check it with the status checks: whether it's up on the boards, a row on the status page, and alerts. Off for things that don't need watching."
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
            id && <Uptime id={id} status={status} loaded={statusLoaded} checkType={d.checkType} />
          )}
          <SelectField
            label="Check method"
            hint={checkTypeHint(d.checkType)}
            value={d.checkType}
            onChange={(e) => set({ ...d, methodChosen: true, checkType: e.target.value as CheckType })}
          >
            {CHECK_TYPES.map((c) => (
              <option key={c.key} value={c.key}>
                {c.label}
              </option>
            ))}
          </SelectField>

          {(d.checkType === "tcp" || d.checkType === "dns") && (
            <TextField
              label="Port"
              type="number"
              min={1}
              max={65535}
              placeholder={d.checkType === "dns" ? "53" : "Defaults to the URL's port (or 443/80)"}
              value={d.port}
              onChange={(e) => set({ ...d, port: e.target.value })}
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
              onChange={(e) => set({ ...d, dnsName: e.target.value })}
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
            <TextField
              label="Warn before expiry (days)"
              type="number"
              min={1}
              max={365}
              placeholder="14 (default)"
              value={d.certWarnDays}
              onChange={(e) => set({ ...d, certWarnDays: e.target.value })}
              hint="The app shows a warning this many days before its certificate expires. Uses the URL's port, or 443."
            />
          )}

          {d.checkType === "push" && <PushUrl token={pushToken} />}

          {d.checkType === "json" && (
            <TextField
              label="JSON query"
              placeholder='$.status == "ok"'
              value={d.jsonQuery}
              onChange={(e) => set({ ...d, jsonQuery: e.target.value })}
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
              onChange={(e) => set({ ...d, keyword: e.target.value })}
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
                  onChange={(e) => set({ ...d, expectStatus: e.target.value })}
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
                    ? "Up on a success or a redirect (2xx or 3xx)."
                    : d.upMode === "signin"
                      ? "Up on a success, a redirect, or a sign-in page (401 or 403): for an app behind a login or a proxy's access list."
                      : "Up only when the response code is in these codes or ranges, e.g. 200-299, 401."}
              </Hint>
            </div>
          )}
          {/* Per-app overrides of the global check settings (#292), tucked
              away: the defaults suit almost every app. */}
          <details
            className="rounded-lg border border-fg/10 px-3 py-2"
            open={advancedOpen}
            onToggle={(e) => onAdvancedOpen(e.currentTarget.open)}
          >
            <summary className="cursor-pointer text-sm text-ink-70 select-none">Advanced check settings</summary>
            <div className="mt-3 grid gap-3 @[520px]:grid-cols-3">
              <TextField
                label="Interval (min)"
                type="number"
                min={1}
                max={d.checkType === "push" ? PUSH_MAX_MINUTES : CHECK_MAX_MINUTES}
                placeholder={`${defaultInterval} (default)`}
                value={d.interval}
                onChange={(e) => set({ ...d, interval: e.target.value })}
              />
              {/* A push check sends nothing, so it has nothing to time or
                  retry (#873). */}
              {d.checkType !== "push" && (
                <>
                  <TextField
                    label="Timeout (s)"
                    type="number"
                    min={1}
                    max={60}
                    placeholder="5 (default)"
                    value={d.timeout}
                    onChange={(e) => set({ ...d, timeout: e.target.value })}
                  />
                  <TextField
                    label="Retries"
                    type="number"
                    min={0}
                    max={5}
                    placeholder="0 (default)"
                    value={d.retries}
                    onChange={(e) => set({ ...d, retries: e.target.value })}
                  />
                </>
              )}
            </div>
            <Hint>
              {d.checkType === "push"
                ? "How often your job runs, in minutes, up to a week (1440 for once a day): a run missed by more than a minute counts as down. Leave blank to use the site's interval."
                : "How often this app is checked, how long a check may take, and how many quick retries a failed check gets. A check makes one try plus its Retries, and Confirmations before down, under Admin → Alerts, counts whole checks, so they multiply: Retries 2 with Confirmations 2 is six failed tries before the alert. Leave blank to use the defaults."}
            </Hint>
            {watchesCert(d.checkType) && isHttps(d.url) && (
              <div className="mt-3">
                <TextField
                  label="Certificate warning (days)"
                  type="number"
                  min={1}
                  max={365}
                  placeholder="Off"
                  value={d.certWarnDays}
                  onChange={(e) => set({ ...d, certWarnDays: e.target.value })}
                  hint="Also watch this site's TLS certificate, and show a warning this many days before it expires."
                />
              </div>
            )}
          </details>
        </>
      )}
    </>
  );
}
