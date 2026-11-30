// What needs the admin across the site, worst first (#591): the Overview
// page's content and the counts beside the sidebar's items. Built from what
// the app already knows — the poller's latest checks, the integrations'
// snapshot, the security checklist, the accounts — so the page adds no
// probing of its own.
//
// `buildOverview` is the whole of the judgement, as a plain function of
// facts, tested without a server. The facts are collected in
// ./admin-overview-server.ts, kept apart so the pages can import this one.
import type { AppItem, StatusAnnouncement } from "./schema";
import { isOutage, type AppStatus } from "./status";
import { announcementWindowLabel, visibleAnnouncements } from "./status-announcements";
import type { ChecklistRow } from "./security-checklist";

export type OverviewLevel = "bad" | "warn" | "info";
export type OverviewArea = "apps" | "integrations" | "people" | "security";

// One thing to act on, with where it is fixed.
export type AttentionItem = {
  id: string;
  level: OverviewLevel;
  area: OverviewArea;
  title: string;
  detail: string;
  // The page it is fixed on, by name, and what the link says.
  where: string;
  action: string;
  href: string;
};

// One of the four tiles across the top: how an area stands, in a line.
export type OverviewStat = {
  id: OverviewArea;
  label: string;
  value: string;
  detail: string;
  level: OverviewLevel | "ok" | "off";
  href: string;
};

// Something on its way or running now: a maintenance window, a notice, a
// certificate near its end.
export type UpcomingItem = {
  id: string;
  level: OverviewLevel;
  what: string;
  detail: string;
  // When, in the site's time zone ("Sat, Jul 11, 8:00 – 10:00 AM"), or a
  // word for an item with no window ("Showing now").
  when: string;
};

// A count beside a sidebar item, keyed by the page's id.
export type NavBadge = { text: string; level: OverviewLevel };

export type Overview = {
  checkedAt: number;
  stats: OverviewStat[];
  attention: AttentionItem[];
  upcoming: UpcomingItem[];
  badges: Record<string, NavBadge>;
};

export type OverviewFacts = {
  now: number;
  checksOn: boolean;
  // The apps that are checked, each with its latest result, if it has one.
  apps: {
    app: Pick<AppItem, "id" | "name" | "url">;
    status: AppStatus | null;
  }[];
  // The integrations that are switched on; null while their first reading
  // is still out (see admin-overview-server.ts).
  integrations: { id: string; label: string; error: string | null }[] | null;
  accounts: {
    id: string;
    name: string;
    enabled: boolean;
    requireTwoFactor: boolean;
    totp: boolean;
    passkeys: number;
  }[];
  checklist: ChecklistRow[];
  announcements: StatusAnnouncement[];
  // The site's time zone, for the windows' wording.
  timeZone: string;
};

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
const ORDER: Record<OverviewLevel, number> = { bad: 0, warn: 1, info: 2 };
const worst = (levels: OverviewLevel[]): OverviewLevel | null => (levels.length ? levels.reduce((a, b) => (ORDER[b] < ORDER[a] ? b : a)) : null);
const edit = (page: string, id: string, section?: string) => `/admin/${page}?edit=${encodeURIComponent(id)}${section ? `&section=${section}` : ""}`;

const SIGN_IN = {
  where: "Sign-in methods",
  action: "Open",
  href: "/admin/sign-in",
};
const CHECKLIST_FIX: Record<string, Pick<AttentionItem, "where" | "action" | "href">> = {
  totp: { where: "Your account", action: "Set up", href: "/account" },
  provider: SIGN_IN,
  forward: SIGN_IN,
};

export function buildOverview(f: OverviewFacts): Overview {
  const attention: AttentionItem[] = [];
  const upcoming: UpcomingItem[] = [];

  // Apps: a real outage is the worst there is; a warning (a certificate
  // near its end) is on its way, not broken.
  const down = f.checksOn ? f.apps.filter((a) => a.status && isOutage(a.status)) : [];
  for (const { app, status } of down) {
    attention.push({
      id: `app:${app.id}`,
      level: "bad",
      area: "apps",
      title: `${app.name} is down`,
      detail: status?.status ? `Its last check got HTTP ${status.status}.` : "Its last check got no answer.",
      where: "Checks",
      action: "Open its check",
      href: edit("apps", app.id, "monitoring"),
    });
  }
  if (f.checksOn) {
    for (const { app, status } of f.apps) {
      if (status?.up && status.warning) {
        upcoming.push({
          id: `warning:${app.id}`,
          level: "warn",
          what: app.name,
          detail: status.warning,
          when: "Soon",
        });
      }
    }
  }

  // Integrations that are on and answering with an error.
  const connected = f.integrations ?? [];
  const failing = connected.filter((i) => i.error);
  for (const i of failing) {
    attention.push({
      id: `integration:${i.id}`,
      level: "bad",
      area: "integrations",
      title: `${i.label} can't be reached`,
      detail: i.error ?? "",
      where: "Integrations",
      action: "Configure",
      href: edit("integrations", i.id),
    });
  }

  // Accounts an admin requires a second factor of, that have none: until
  // they do, they reach only their own page. A passkey counts (#575).
  const unprotected = f.accounts.filter((a) => a.enabled && a.requireTwoFactor && !a.totp && a.passkeys === 0);
  for (const a of unprotected) {
    const who = a.name.trim() || a.id;
    attention.push({
      id: `account:${a.id}`,
      level: "warn",
      area: "people",
      title: `${who} hasn't set up two-factor`,
      detail: "It is required of the account, so until then it can open only its own account page.",
      where: "Accounts & groups",
      action: "Open account",
      href: edit("people", a.id, "sign-in"),
    });
  }

  // The security checklist's red and amber rows, each where it is fixed:
  // your own second factor on your account page, a sign-in method on its
  // page, the rest where the checklist is.
  const flagged = f.checklist.filter((r) => r.level !== "ok");
  for (const r of flagged) {
    const fix = CHECKLIST_FIX[r.id] ?? {
      where: "Security",
      action: "Open checklist",
      href: "/admin/security",
    };
    attention.push({
      id: `security:${r.id}`,
      level: r.level === "bad" ? "bad" : "warn",
      area: "security",
      title: r.title,
      detail: r.detail,
      ...fix,
    });
  }
  attention.sort((a, b) => ORDER[a.level] - ORDER[b.level]);

  // Maintenance windows and notices, running now or still to come.
  const KIND = {
    maintenance: "Maintenance",
    incident: "Incident",
    info: "Notice",
  } as const;
  for (const { announcement: a, state } of visibleAnnouncements(f.announcements, f.now)) {
    const kind = KIND[a.kind];
    const holds = a.kind === "maintenance" && a.apps.length > 0;
    upcoming.push({
      id: `announcement:${a.id}`,
      level: "info",
      what: a.title.trim() || kind,
      detail: holds ? `${kind}: holds alerts for ${plural(a.apps.length, "app")} while it runs.` : `${kind} on the status page.`,
      when: announcementWindowLabel(a, state, f.timeZone) || (state === "active" ? "Showing now" : "Scheduled"),
    });
  }

  // An app counts as up once a check has said so: one not checked yet, or
  // down inside a maintenance window, is neither up nor an outage.
  const checked = f.apps.length;
  const ups = f.apps.filter((a) => a.status?.up).length;
  const waiting = f.apps.filter((a) => !a.status).length;
  const held = f.apps.filter((a) => a.status && !a.status.up && a.status.maintenance).length;
  const enabled = f.accounts.filter((a) => a.enabled).length;
  const bad = flagged.filter((r) => r.level === "bad").length;
  const stats: OverviewStat[] = [
    {
      id: "apps",
      label: "Apps",
      value: !f.checksOn ? "Checks are off" : checked === 0 ? "None checked" : waiting === checked ? "Checking" : `${ups} of ${checked} up`,
      detail: !f.checksOn
        ? "Turn them on to see what is up."
        : checked === 0
          ? "No app has a check."
          : down.length === 1
            ? `${down[0].app.name} is down`
            : down.length > 1
              ? `${down.length} are down`
              : waiting === checked
                ? "Waiting on the first checks."
                : held > 0
                  ? `${held} under maintenance`
                  : waiting > 0
                    ? `${waiting} not checked yet`
                    : "Everything is answering.",
      level: !f.checksOn || checked === 0 || waiting === checked ? "off" : down.length > 0 ? "bad" : "ok",
      href: "/admin/checks",
    },
    {
      id: "integrations",
      label: "Integrations",
      value: !f.integrations
        ? "Checking"
        : connected.length === 0
          ? "None connected"
          : `${connected.length - failing.length} of ${connected.length} healthy`,
      detail: !f.integrations
        ? "Waiting on the services to answer."
        : connected.length === 0
          ? "Connect a service to watch it here."
          : failing.length === 1
            ? `${failing[0].label}: ${failing[0].error}`
            : failing.length > 1
              ? `${failing.length} can't be reached`
              : "Every service is answering.",
      level: !f.integrations || connected.length === 0 ? "off" : failing.length > 0 ? "bad" : "ok",
      href: "/admin/integrations",
    },
    {
      id: "people",
      label: "People",
      value: plural(enabled, "account"),
      detail:
        unprotected.length === 1
          ? `${unprotected[0].name.trim() || unprotected[0].id} has no second factor yet`
          : unprotected.length > 1
            ? `${unprotected.length} have no second factor yet`
            : "Nobody is waiting on anything.",
      level: unprotected.length > 0 ? "warn" : "ok",
      href: "/admin/people",
    },
    {
      id: "security",
      label: "Security",
      value: flagged.length === 0 ? "Nothing to fix" : bad > 0 ? `${bad} to fix` : `${flagged.length} worth a look`,
      detail:
        flagged.length === 0
          ? "The checklist is all green."
          : bad > 0 && flagged.length > bad
            ? `and ${flagged.length - bad} worth a look`
            : (flagged.find((r) => r.level === "bad") ?? flagged[0]).title,
      level: bad > 0 ? "bad" : flagged.length > 0 ? "warn" : "ok",
      href: "/admin/security",
    },
  ];

  // The same counts beside the sidebar's items, so a problem shows from any
  // page.
  const badges: Record<string, NavBadge> = {};
  const overall = worst(attention.map((a) => a.level));
  if (overall) badges.overview = { text: String(attention.length), level: overall };
  if (down.length > 0) badges.checks = { text: `${down.length} down`, level: "bad" };
  if (failing.length > 0)
    badges.integrations = {
      text: plural(failing.length, "error"),
      level: "bad",
    };
  if (unprotected.length > 0) badges.people = { text: String(unprotected.length), level: "warn" };
  if (flagged.length > 0)
    badges.security = {
      text: String(flagged.length),
      level: bad > 0 ? "bad" : "warn",
    };

  return { checkedAt: f.now, stats, attention, upcoming, badges };
}

// Whether an answer from /api/overview has the shape the page reads. A
// stale or foreign answer leaves the page as it was.
export function isOverview(v: unknown): v is Overview {
  const o = v as Partial<Overview> | null;
  return (
    !!o && Array.isArray(o.attention) && Array.isArray(o.stats) && Array.isArray(o.upcoming) && typeof o.badges === "object" && o.badges !== null
  );
}
