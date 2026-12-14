"use client";

import { SiteLink } from "./SiteHref";
import {
  createContext,
  useCallback,
  useContext,
  useState,
  type ReactNode,
} from "react";
import { inPlainWords, isOutage, statusMessage, type AppStatus, type StatusResponse } from "@/lib/status";
import { activeIncidents } from "@/lib/status-announcements";
import type { StatusAnnouncement } from "@/lib/schema";
import { useNow } from "./useNow";
import { usePolling } from "./usePolling";

const StatusContext = createContext<Map<string, AppStatus> | null>(null);
// Whether the viewer is an admin, for how much a dot's tooltip says.
const AdminContext = createContext(false);
// The site's incident announcements (#767), for the summaries to name one
// in force.
const IncidentsContext = createContext<readonly StatusAnnouncement[]>([]);

// The titles of the incident announcements in force now.
export function useActiveIncidents(): string[] {
  const incidents = useContext(IncidentsContext);
  const now = useNow(60_000);
  return activeIncidents(incidents, now);
}

const POLL_MS = 60_000;

// Polls /api/status and exposes the latest results by app id. Wraps the whole
// page (header status row + per-app dots) so a single fetch backs every
// indicator; pass enabled={false} to skip polling when status checks are off or
// there are no apps to monitor. `isAdmin`: the viewer is one (StatusDot).
export function StatusProvider({
  enabled = true,
  incidents = [],
  isAdmin = false,
  children,
}: {
  enabled?: boolean;
  incidents?: readonly StatusAnnouncement[];
  isAdmin?: boolean;
  children: ReactNode;
}) {
  const [statuses, setStatuses] = useState<Map<string, AppStatus>>(new Map());

  const load = useCallback(async (signal: AbortSignal) => {
    try {
      const res = await fetch("/api/status", { cache: "no-store", signal });
      if (!res.ok) return;
      const data: StatusResponse = await res.json();
      if (!signal.aborted) setStatuses(new Map(data.results.map((d) => [d.id, d])));
    } catch {
      // Network hiccups just leave the previous statuses in place.
    }
  }, []);
  usePolling(load, POLL_MS, { enabled });

  return (
    <StatusContext.Provider value={statuses}>
      <AdminContext.Provider value={isAdmin}>
        <IncidentsContext.Provider value={incidents}>{children}</IncidentsContext.Provider>
      </AdminContext.Provider>
    </StatusContext.Provider>
  );
}

// The latest statuses by app id, or null outside a provider: for a view
// that draws them its own way (the kiosk's status ring, #649).
export function useStatuses(): Map<string, AppStatus> | null {
  return useContext(StatusContext);
}

// Renders a small up/down dot for an app. Renders nothing when status
// checks are disabled (no provider) or before the first poll resolves. It
// says the state in the status page's words (#917), where it said "Online"
// and "Offline".
export function StatusDot({ id }: { id: string }) {
  const statuses = useContext(StatusContext);
  const isAdmin = useContext(AdminContext);
  const status = statuses?.get(id);
  if (!status) return null;

  const words = inPlainWords(status);
  // Why it's down: an admin reads a keyword or JSON check's miss over the
  // code it got (#1071). Everyone else reads what they did before, the code
  // first, while what the household sees here is the maintainer's to say
  // (#1075).
  const why =
    status.reason && (isAdmin || !status.status) ? ` · ${status.reason}` : status.status ? ` · HTTP ${status.status}` : "";
  const title = status.up
    ? status.warning
      ? `${words} · ${status.warning}`
      : `${words}${status.status ? ` · HTTP ${status.status}` : ""}${status.untimed ? "" : ` · ${status.ms}ms`}`
    : status.maintenance
      ? words
      : `${words}${why}`;
  // Up with a warning (a certificate near expiry, #294) shows amber; down for
  // maintenance (#293) a sky ring.
  const warn = status.up && Boolean(status.warning);
  const label = warn ? `${words}, ${status.warning}` : words;

  return (
    <span
      className="absolute top-3 right-3 flex h-2.5 w-2.5"
      title={title}
      role="img"
      aria-label={label}
    >
      {status.up && !warn && (
        <span className="absolute inline-flex h-full w-full motion-safe:animate-ping rounded-full bg-status-up/60" />
      )}
      {/* Up is a solid dot, down a hollow ring, so the state reads by shape
          as well as color for color-blind visitors (#273). */}
      <span
        className={`relative inline-flex h-2.5 w-2.5 rounded-full ${
          warn
            ? "bg-status-warning-mark"
            : status.up
              ? "bg-status-up"
              : status.maintenance
                ? "border-2 border-status-info"
                : "border-2 border-status-down"
        }`}
      />
    </span>
  );
}

// A health row linking to the /status page. As a "row" it renders beneath the
// time/weather row inside the header card (a hairline border separates them);
// as a "card" it stands alone on its own glass surface (the status widget).
// Shares the provider's context, so it renders nothing — and shows no divider —
// until the first poll resolves (avoiding a flash of "all systems operational").
const SUMMARY_VARIANTS: Record<"row" | "card", string> = {
  // In the header card; where the card is narrow enough to stack its
  // weather and clock at the right edge (TimeWeather), this follows them
  // there: the same padding, so the right edges meet, and as a line of
  // text, so the dot stays with the words when they wrap.
  // It spans the card, its line with it, keeping its words to the middle
  // 33rem past 36rem, under the weather and clock (#1027).
  row: "group flex items-center gap-2 border-t border-fg/10 px-6 py-3 text-sm text-ink-70 transition-colors hover:bg-fg/[0.03] hover:text-fg @max-[16rem]:block @max-[16rem]:px-4 @max-[16rem]:text-right @min-[36rem]:px-[calc(50%-16.5rem)]",
  card: "group glass-card flex w-full items-center gap-2 px-6 py-4 text-sm text-ink-70 transition-colors hover:text-fg sm:w-auto",
};

export function StatusSummary({
  apps,
  variant = "row",
}: {
  apps: { id: string; name: string }[];
  variant?: "row" | "card";
}) {
  const statuses = useContext(StatusContext);
  const incidents = useActiveIncidents();
  // Until the first poll, its room, with nothing said in it: the card is its
  // full height from the first paint, so the board's layout doesn't move
  // when the words come (#957).
  if (!statuses || statuses.size === 0)
    return apps.length > 0 ? (
      <div aria-hidden className={SUMMARY_VARIANTS[variant]}>
        <span className="invisible">{"\u00a0"}</span>
      </div>
    ) : null;
  const monitored = apps.filter((a) => statuses.has(a.id));
  if (monitored.length === 0) return null;
  const downNames = monitored
    .filter((a) => isOutage(statuses.get(a.id)!))
    .map((a) => a.name);
  const maintenanceNames = monitored
    .filter((a) => statuses.get(a.id)!.maintenance)
    .map((a) => a.name);
  const allUp = downNames.length === 0;
  const message = statusMessage(downNames, monitored.length, maintenanceNames, incidents);
  // An incident in force is no "all clear" (#767): amber, and no pulse.
  const incident = allUp && incidents.length > 0;

  return (
    <SiteLink
      href="/status"
      title={message}
      // No aria-label: the visible text ("All systems operational · Uptime &
      // outages") is the accessible name, so speech users can say what they
      // see (WCAG 2.5.3).
      className={SUMMARY_VARIANTS[variant]}
    >
      {/* In the header card's stacked row, a dot inline with the words. */}
      <span
        className={`relative flex h-2.5 w-2.5 ${variant === "row" ? "@max-[16rem]:mr-2 @max-[16rem]:inline-flex @max-[16rem]:align-[0.05em]" : ""}`}
        aria-hidden
      >
        {allUp && !incident && !maintenanceNames.length && (
          <span className="absolute inline-flex h-full w-full motion-safe:animate-ping rounded-full bg-status-up/60" />
        )}
        <span
          className={`relative inline-flex h-2.5 w-2.5 rounded-full ${
            !allUp ? "bg-status-down" : incident ? "bg-status-warning-mark" : maintenanceNames.length ? "bg-status-info" : "bg-status-up"
          }`}
        />
      </span>
      <span className="font-medium">{message}</span>
      {/* The glance is the home page's door to /status (#177): name the
          destination at rest so the row reads as a link, not just a status
          readout. Hidden on the narrowest widths — the combo card is the
          app's most fragile responsive surface (#78/#105/#154), and there
          the whole row already serves as the tap target. */}
      <span className="ml-auto hidden text-xs text-ink-40 transition-colors group-hover:text-ink-75 group-focus-visible:text-ink-75 sm:inline">
        Uptime & outages
      </span>
    </SiteLink>
  );
}
