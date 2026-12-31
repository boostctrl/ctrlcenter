"use client";

import Link from "next/link";
import { buttonClasses } from "@/lib/buttons";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import type { DetailResult } from "@/lib/monitor-detail";
import { MonitorIntegrationContext, MonitorLabelContext, MonitorStaleContext, NeedsTwoFactorContext } from "./actions";
import IconTile from "@/components/IconTile";
import { INTEGRATIONS_PATH } from "@/lib/admin-nav";
import { isLiteType, SERVICE_META } from "@/lib/services/ids";
import type { LiteSnapshot } from "@/lib/services/registry";
import type { TorrentSort } from "@/lib/torrent-sort";
import { LiveDot, OfflineState, StaleNotice } from "./kit";
import { detailLevel } from "./trouble";
import { usePolling } from "@/components/usePolling";
import { useNow } from "@/components/useNow";
import {
  serviceState,
  sinceLabel,
  type ServiceState,
} from "./state";
import QbittorrentDetail from "./detail/QbittorrentDetail";
import AdguardDetail from "./detail/AdguardDetail";
import TautulliDetail from "./detail/TautulliDetail";
import JellyfinDetail from "./detail/JellyfinDetail";
import PlexDetail from "./detail/PlexDetail";
import NpmDetail from "./detail/NpmDetail";
import UnifiDetail from "./detail/UnifiDetail";
import ArrDetail from "./detail/ArrDetail";
import SeerrDetail from "./detail/SeerrDetail";
import PortainerDetail from "./detail/PortainerDetail";
import DockerDetail from "./detail/DockerDetail";
import TruenasDetail from "./detail/TruenasDetail";
import UnraidDetail from "./detail/UnraidDetail";
import ProxmoxDetail from "./detail/ProxmoxDetail";
import HomeAssistantDetail from "./detail/HomeAssistantDetail";
import GluetunDetail from "./detail/GluetunDetail";
import LiteDetail from "./detail/LiteDetail";
import AlertsNote from "./detail/AlertsNote";

// The client shell for a service's page (#208): the shared header
// (breadcrumb, logo, name, status, #508) plus a poll of /api/monitor/[id]
// that keeps the body fresh, and hands the body a `refresh` so a completed
// action reflects at once. With no data it shows the offline state; else
// the body is picked per service from the discriminated result, each built
// on the page kit (components/monitor/kit). It renders inside the admin
// frame (#584), which supplies the page, the confirm dialog its actions ask
// through and the "Confirm it's you" dialog (#366).

// The page refreshes at its service's live rate (SERVICE_META's liveMs,
// #531), a few seconds for qBittorrent, half a minute for Sonarr. The
// masthead's "updated Xs ago" label re-ticks between polls.
const CLOCK_MS = 5_000;

// The masthead's live status pill: the same dot vocabulary the cockpit tiles
// use, a short health read, and — while data is flowing — how long ago it
// last refreshed. `now`/`updatedAt` are null until mount so the relative label
// can't mismatch on hydration. Live but in trouble, it says so as the deck
// does, in red or amber (#936): a green "Live" sat beside a Health card
// warning that nothing could be fetched.
function StatusPill({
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

function renderBody(result: DetailResult, refresh: () => void, torrentSort: TorrentSort | undefined): ReactNode {
  switch (result.service) {
    case "qbittorrent":
      return (
        result.data && (
          <QbittorrentDetail data={result.data} sort={torrentSort} actionsAllowed={result.actionsAllowed} onActed={refresh} />
        )
      );
    case "sonarr":
    case "radarr":
      return result.data && <ArrDetail kind={result.service} data={result.data} />;
    case "adguard":
      return result.data && <AdguardDetail data={result.data} />;
    case "tautulli":
      return result.data && <TautulliDetail data={result.data} />;
    case "jellyfin":
      return result.data && <JellyfinDetail id={result.id} data={result.data} />;
    case "plex":
      return result.data && <PlexDetail id={result.id} data={result.data} />;
    case "npm":
      return result.data && <NpmDetail data={result.data} />;
    case "seerr":
      return (
        result.data && <SeerrDetail data={result.data} actionsAllowed={result.actionsAllowed} onActed={refresh} />
      );
    case "portainer":
      return (
        result.data && <PortainerDetail data={result.data} actionsAllowed={result.actionsAllowed} onActed={refresh} />
      );
    case "docker":
      return result.data && <DockerDetail data={result.data} actionsAllowed={result.actionsAllowed} onActed={refresh} />;
    case "truenas":
      return result.data && <TruenasDetail data={result.data} />;
    case "unraid":
      return result.data && <UnraidDetail data={result.data} actionsAllowed={result.actionsAllowed} onActed={refresh} />;
    case "proxmox":
      return result.data && <ProxmoxDetail data={result.data} />;
    case "homeassistant":
      return result.data && <HomeAssistantDetail data={result.data} stale={result.error !== null} />;
    case "unifi":
      return result.data && <UnifiDetail data={result.data} />;
    case "gluetun":
      return result.data && <GluetunDetail data={result.data} />;
    // Every lighter integration's, made from its definition (#1442).
    default:
      return result.data && <LiteDetail service={result.service} data={result.data} alerts={result.alerts} overTime={result.overTime} stale={result.error !== null} />;
  }
}

// What the service is, and a lighter one's version (#1442): a full one's page
// has its own among its figures.
function subtitle(result: DetailResult): string {
  const { label, tagline } = SERVICE_META[result.service];
  const version = result.data && isLiteType(result.service) ? (result.data as LiteSnapshot).version : undefined;
  return [result.label === label ? null : label, tagline, version ? `version ${version}` : null].filter(Boolean).join(" · ");
}

// `torrentSort`: the order this browser last had qBittorrent's torrents in.
export default function MonitorDetail({ initial, torrentSort }: { initial: DetailResult; torrentSort?: TorrentSort }) {
  const [result, setResult] = useState(initial);
  const id = initial.id;
  // When the shown data last came back fresh, and a client clock that ticks
  // between polls — the label is hidden until mount so it can't mismatch on
  // hydration, then set on first paint and on every good refresh.
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);
  // Opened during an outage, its data is from before (#1138).
  const [firstReadAt] = useState(initial.readAt);
  const clock = useNow(CLOCK_MS);
  const now = updatedAt === null ? null : Math.max(clock, updatedAt);

  const load = useCallback(
    async (signal: AbortSignal) => {
      try {
        const res = await fetch(`/api/monitor/${encodeURIComponent(id)}`, { signal });
        if (!res.ok) return; // keep the last result; the body shows its own errors
        const next = (await res.json()) as DetailResult;
        if (signal.aborted) return;
        // A failed refresh keeps what the page already shows, marked stale
        // (#508), rather than blanking a page that was fine a moment ago.
        // The server sends the last data with it, when it has any (#1138).
        if (next.data === null) {
          setResult((prev) => (prev.data === null ? next : ({ ...prev, error: next.error } as DetailResult)));
          return;
        }
        setResult(next);
        setUpdatedAt(next.readAt ?? Date.now());
      } catch {
        // Network blip — the next poll will try again.
      }
    },
    [id]
  );
  // Seeded with server data, so the first poll waits a full interval; a card
  // action calls `refresh` to reflect its change right away.
  const refresh = usePolling(load, SERVICE_META[initial.service].liveMs, { immediate: false });

  useEffect(() => {
    // After paint (not synchronously) so the relative freshness label appears
    // without risking a hydration mismatch on the first render.
    const raf = requestAnimationFrame(() => setUpdatedAt(firstReadAt ?? Date.now()));
    return () => cancelAnimationFrame(raf);
  }, [firstReadAt]);

  // The live health read, from the same serviceState the cockpit tiles use. A
  // detail page only renders for a configured service, so those flags are fixed
  // true; data/error carry the live result.
  const state = serviceState({
    configured: true,
    enabled: true,
    urlSet: true,
    data: result.data,
    error: result.error,
  });

  const meta = SERVICE_META[result.service];
  // Its editor, on the Integrations page (#586).
  const settingsHref = `${INTEGRATIONS_PATH}?edit=${encodeURIComponent(id)}`;
  return (
    <>
      {/* The page header (#508): the way back, then the service's logo,
          name and what it is, with the live status pill across from them. */}
      <div className="flex flex-col gap-5">
        <nav aria-label="Breadcrumb" className="on-page text-sm text-ink-50">
          <Link href={INTEGRATIONS_PATH} className="transition-colors hover:text-ink-80">
            Integrations
          </Link>
          <span aria-hidden className="mx-2 text-ink-30">/</span>
          <span aria-current="page" className="text-ink-70">
            {result.label}
          </span>
        </nav>
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
          <div className="flex min-w-0 items-center gap-4">
            <span className="relative flex shrink-0">
              <span aria-hidden className="glass-card icon-plate absolute! inset-0 [--surface-lift:0px]" />
              <IconTile icon={meta.icon} name={meta.label} className="icon-tile-plated [--glyph:30px] [--tile:calc(var(--spacing)*14)]" />
            </span>
            <div className="on-page min-w-0">
              {/* Whole: a phone showed "Nginx Proxy Mana…" (#1442). */}
              <h1 className="text-3xl font-bold tracking-tight [overflow-wrap:anywhere]">{result.label}</h1>
              <p className="text-sm text-ink-50">
                {subtitle(result)}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {result.openUrl && (
              <a
                href={result.openUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={buttonClasses("ghost", "sm", { onPage: true })}
              >
                Open {result.label}
                <span className="sr-only"> in a new tab</span>
              </a>
            )}
            <StatusPill state={state} level={detailLevel(result, now)} updatedAt={updatedAt} now={now} />
          </div>
        </div>
      </div>
      {result.data === null ? (
        <OfflineState label={result.label} error={result.error} settingsHref={settingsHref} service={result.service} />
      ) : (
        <>
          {result.error && (
            <StaleNotice
              error={result.error}
              since={updatedAt !== null && now !== null ? sinceLabel(now - updatedAt) : null}
              settingsHref={settingsHref}
            />
          )}
          {result.alertsOn && <AlertsNote id={id} type={result.service} on={result.alertsOn} standing={result.standing ?? []} />}
          <MonitorIntegrationContext.Provider value={id}>
            <MonitorLabelContext.Provider value={result.label}>
              <MonitorStaleContext.Provider value={result.error !== null}>
                <NeedsTwoFactorContext.Provider value={result.needsTwoFactor === true}>{renderBody(result, refresh, torrentSort)}</NeedsTwoFactorContext.Provider>
              </MonitorStaleContext.Provider>
            </MonitorLabelContext.Provider>
          </MonitorIntegrationContext.Provider>
        </>
      )}
    </>
  );
}
