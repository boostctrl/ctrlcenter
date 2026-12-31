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
import { isOutage, passingOnGateway, type AppStatus } from "./status";
import { reasonInSentence } from "./check-failure";
import { sayError, TIMED_OUT, troubleTitle } from "./service-errors";
import { announcementWindowLabel, visibleAnnouncements } from "./status-announcements";
import type { TimeFormat } from "./datetime";
import type { ChecklistRow } from "./security-checklist";
import { GAVE_UP, TOO_MANY, type DeliveryEntry } from "./delivery-log-shape";
import { DOCS_PLACES } from "./docs-site";
import { checklistRowId } from "./nav";
import { integrationPath, PROBLEMS_HREF } from "./admin-nav";
import { unknownLine } from "./config/near";
import type { Mismatch } from "./config/mismatch";
import type { UnknownKey } from "./config/unknown";
import type { UnreadEntry } from "./config/unread";

export type OverviewLevel = "bad" | "warn" | "info";
// `checks`: an app whose check passes on a proxy's error (#667); `alerts`:
// a channel whose alerts aren't getting through (#753).
// `config`: what config.yaml holds that couldn't be read (#885), or that
// this version doesn't know (#1459), or a newer version having run on it (#1458).
export type OverviewArea = "apps" | "checks" | "integrations" | "alerts" | "people" | "security" | "discovery" | "config";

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
  // A second place to look (#742): a down app's outage history.
  more?: { label: string; href: string };
  // What it's about, by name, where there can be many (#1459): the page shows
  // the first few and the rest at a press.
  names?: string[];
  // On a fold (#603): the rows it stands for, which the page opens in place.
  folded?: AttentionItem[];
};

// Past a few rows of one kind, the rest fold into one (#603): a host that
// stops takes eight apps and ten integrations with it, and eighteen rows
// saying the same thing pushed the ones still worth reading two screens
// down. The first FOLD_KEEP of each kind stay, so a single outage still
// names the app; the fold names the rest and opens them in place. One more
// than that isn't folded: a fold of one saves nothing.
export const FOLD_KEEP = 3;
const FOLDS: Partial<
  Record<OverviewArea, { title: (n: number, rows: AttentionItem[]) => string } & Pick<AttentionItem, "where" | "action" | "href">>
> = {
  apps: { title: (n) => `${n} more ${n === 1 ? "app is" : "apps are"} down`, where: "Monitors", action: "Open Monitors", href: "/admin/checks" },
  // A host behind a proxy that stops takes every app on it.
  checks: {
    title: (n) => `${n} more ${n === 1 ? "app passes" : "apps pass"} on a proxy's error`,
    where: "Monitors",
    action: "Open Monitors",
    href: "/admin/checks",
  },
  integrations: {
    // Ones that answer with a problem (#743) are fixed in the service, on
    // the deck, not in their settings: they aren't "not working".
    title: (n, rows) =>
      rows.every((r) => r.action === "Configure")
        ? `${n} more ${n === 1 ? "integration isn't" : "integrations aren't"} working`
        : rows.every((r) => r.level === "warn")
          ? `${n} more ${n === 1 ? "integration is" : "integrations are"} worth a look`
          : `${n} more ${n === 1 ? "integration needs" : "integrations need"} attention`,
    where: "Integrations",
    action: "Open Integrations",
    href: PROBLEMS_HREF,
  },
};

// A message as a sentence of a detail: TrueNAS's alerts end in a full stop
// already, the deck's trouble lines don't.
const sentence = (s: string) => (/[.!?]$/.test(s.trim()) ? s.trim() : `${s.trim()}.`);

// "a, b, c, d and e", or the first four "and 3 more".
function namesLine(names: string[]): string {
  if (names.length <= 5) return names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
  return `${names.slice(0, 4).join(", ")} and ${names.length - 4} more`;
}

// What an item says of the keys it's about (#1459): one in the sentence, more
// as names of their own under it.
function unknownWords(keys: Pick<UnknownKey, "what" | "like" | "seen">[]): Pick<AttentionItem, "detail" | "names"> {
  if (keys.length > 1)
    return {
      detail: keys.every((k) => k.like)
        ? "Each does nothing until its name is fixed in the file. Saving keeps them there as they are."
        : "A newer version may have written them, or their names are misspelled. They do nothing here, and saving keeps them in the file.",
      names: keys.map(unknownLine),
    };
  const [key] = keys;
  if (key.seen) return { detail: `${unknownLine(key)}. Saving keeps it in the file.` };
  return { detail: `${unknownLine(key)}${key.like ? " As written, it" : ". A newer version may have written it, or its name is misspelled. It"} does nothing here, and saving keeps it in the file.` };
}

// What in config.yaml doesn't match up (#1525), each kind as one item: where
// it is in the sentence, or under it for more than one.
function mismatchItems(all: Mismatch[]): AttentionItem[] {
  const cards = all.flatMap((m) => (m.of === "card" ? [m] : []));
  // One card removed by hand can be on many boards.
  const gone = new Set(cards.map((m) => m.card)).size;
  const item = (id: string, level: OverviewLevel, title: string, lines: string[], rest: string): AttentionItem => ({
    id,
    level,
    area: "config",
    title,
    ...(lines.length === 1 ? { detail: `${lines[0].charAt(0).toUpperCase()}${sentence(lines[0].slice(1))} ${rest}` } : { detail: rest, names: lines }),
    where: "config.yaml",
    action: "Open the reference",
    href: DOCS_PLACES.configFile,
  });
  const out: AttentionItem[] = [];
  for (const [of, what] of [["app", "app"], ["bookmark", "bookmark"], ["widget", "card"]] as const) {
    const same = all.flatMap((m) => (m.of === of ? [m] : []));
    if (same.length === 0) continue;
    const isPair = same.length === 1 && same[0].rows === 2;
    out.push(
      item(
        `config:${of}-ids`,
        "warn",
        same.length > 1 ? `${same.length} ${what} ids in config.yaml are used more than once` : `${isPair ? "Two" : same[0].rows} ${what}s in config.yaml have the same id`,
        same.map((m) => m.line),
        // As lib/config/items.ts finds one by its id, and a board and
        // lib/config/widgets.ts a card.
        of === "widget"
          ? `Boards show only the last with an id, and an edit is written over ${isPair ? "both" : "all of them"}. Give each an id of its own in the file, and name it on its board.`
          : isPair
            ? "Both show, but an edit changes the first, and deleting either deletes both. Give one an id of its own in the file."
            : "They all show, but an edit changes the first, and deleting one deletes all with its id. Give each an id of its own in the file."
      )
    );
  }
  if (cards.length > 0)
    out.push(
      item(
        "config:no-card",
        // A slip away from a card there is, it was meant for that one. Any
        // other may only be left from a card that was removed.
        cards.some((m) => m.like) ? "warn" : "info",
        cards.length === 1 ? "A board in config.yaml names a card that isn't there" : `Boards in config.yaml name ${gone === 1 ? "a card that isn't there" : `${gone} cards that aren't there`}`,
        cards.map((m) => m.line),
        cards.length === 1
          ? "Nothing shows in its place. Correct the name in the file, or take the row out if the card was removed."
          : "Nothing shows in their places. Correct the names in the file, or take out the rows of cards that were removed."
      )
    );
  return out;
}

// A kind is an area at a level: what is worth a look isn't folded in with
// what needs fixing (#804).
export function foldAttention(items: AttentionItem[], names: ReadonlyMap<string, string>): AttentionItem[] {
  const kind = (a: AttentionItem) => `${a.area}:${a.level}`;
  const counts = new Map<string, number>();
  for (const a of items) counts.set(kind(a), (counts.get(kind(a)) ?? 0) + 1);
  const seen = new Map<string, number>();
  const folds = new Map<string, AttentionItem>();
  const out: AttentionItem[] = [];
  for (const a of items) {
    const fold = FOLDS[a.area];
    const total = counts.get(kind(a)) ?? 0;
    const n = (seen.get(kind(a)) ?? 0) + 1;
    seen.set(kind(a), n);
    // What's worth a look keeps no rows of its own beside red in its area,
    // so it never takes more room than what needs fixing (#804).
    const keep = a.level === "warn" && items.some((x) => x.area === a.area && x.level === "bad") ? 0 : FOLD_KEEP;
    if (!fold || (keep > 0 && total <= keep + 1) || total <= 1 || n <= keep) {
      out.push(a);
      continue;
    }
    let row = folds.get(kind(a));
    if (!row) {
      // Titled once it holds its rows, below.
      const { where, action, href } = fold;
      // An id per level that never moves to another row (#804): what needs
      // fixing is "<area>:more", what's worth a look "<area>:warn:more".
      row = { id: a.level === "warn" ? `${a.area}:warn:more` : `${a.area}:more`, level: a.level, area: a.area, title: "", detail: "", where, action, href, folded: [] };
      folds.set(kind(a), row);
      out.push(row);
    }
    row.folded!.push(a);
  }
  for (const row of folds.values()) {
    row.title = FOLDS[row.area]!.title(row.folded!.length, row.folded!);
    row.detail = `${namesLine(row.folded!.map((a) => names.get(a.id) ?? a.title))}.`;
  }
  return out;
}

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
  // An announcement's window, for the page to word in the admin's own zone
  // and name it where that isn't the site's (#747).
  window?: { startsAt: string; endsAt: string; state: "active" | "scheduled" };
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
    // Its check's type and codes tell a proxy's error passing as up (#667).
    app: Pick<AppItem, "id" | "name" | "url"> & Partial<Pick<AppItem, "checkType" | "expectStatus">>;
    status: AppStatus | null;
    // When its open outage began, when the history has it (#742).
    downSince?: number | null;
  }[];
  // The integrations that are switched on; null while their first reading
  // is still out (see admin-overview-server.ts). `trouble` is what the
  // Integrations deck lists for one that answers (#743): a red tile, a
  // tripped VPN guard, TrueNAS's alerts, errored torrents.
  integrations:
    | {
        id: string;
        label: string;
        error: string | null;
        trouble?: { tone: "down" | "warn"; message: string }[];
      }[]
    | null;
  accounts: {
    id: string;
    name: string;
    enabled: boolean;
    requireTwoFactor: boolean;
    totp: boolean;
    passkeys: number;
  }[];
  checklist: ChecklistRow[];
  // The alert channels switched on, while alerts are (#753): what each
  // still needs before it can send, and its latest deliveries, newest
  // first. Left out when nothing is sent.
  channels?: { id: string; name: string; missing: string[]; recent: DeliveryEntry[] }[];
  // What waits in the Apps page's inbox of services found (#663), by name;
  // null when nothing is read for it.
  found?: string[] | null;
  announcements: StatusAnnouncement[];
  // The site's time zone, for the windows' wording.
  timeZone: string;
  timeFormat?: TimeFormat;
  // What config.yaml holds that the read left out (#885): where, and why.
  unread?: Pick<UnreadEntry, "what" | "why" | "kind">[];
  // The keys in it this version doesn't know (#1459), by name alone.
  unknownKeys?: Pick<UnknownKey, "what" | "like" | "first" | "seen">[];
  // What in it doesn't match up (#1525): a card that isn't there, an app id
  // used twice.
  mismatched?: Mismatch[];
  // The newer version that ran on this config folder before this one (#1458),
  // and this one, by name.
  wentBack?: { newer: string; here: string } | null;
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
  totp: { where: "My account → Sign-in", action: "Set up", href: "/account?section=sign-in" },
  // The admin password from .env is set where the item says (#791), not on
  // the checklist's page.
  password: { where: "My account → Sign-in", action: "Set a password", href: "/account?section=sign-in" },
  provider: SIGN_IN,
  forward: SIGN_IN,
};

// How long an outage has lasted, in a few words.
function downFor(ms: number): string {
  const mins = Math.max(1, Math.round(ms / 60_000));
  if (mins < 60) return `${mins} min`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return mins % 60 ? `${hrs} hr ${mins % 60} min` : `${hrs} hr`;
  const days = Math.floor(hrs / 24);
  const d = `${days} day${days === 1 ? "" : "s"}`;
  return hrs % 24 ? `${d} ${hrs % 24} hr` : d;
}

// How a channel's deliveries stand (#753), from its log, newest first: by
// its latest try. Held and skipped lines aren't tries, and nor is a line
// dropped because the channel no longer wanted it (switched off, narrowed).
// A line waiting behind one being tried again reads as that one; waiting
// lines happen only while the channel has a queue, so one with none to
// read is still a channel that isn't taking alerts.
export function deliveryTrouble(recent: readonly DeliveryEntry[]): { level: "bad" | "warn"; entry: DeliveryEntry } | null {
  let waiting: DeliveryEntry | null = null;
  for (const e of recent) {
    if (e.outcome === "failed" || (e.outcome === "dropped" && (e.detail.startsWith(GAVE_UP) || e.detail === TOO_MANY)))
      return { level: "bad", entry: e };
    if (e.outcome === "retrying") return { level: "warn", entry: e };
    if (e.outcome === "waiting") waiting ??= e;
    if (e.outcome === "sent") break;
  }
  return waiting ? { level: "warn", entry: waiting } : null;
}

// What became of a failing channel's latest try, as a sentence or two.
// `brief`: what happened alone, for a card with a line to say it in.
function troubleDetail(e: DeliveryEntry, now: number, brief = false): string {
  // A test that failed a moment ago didn't fail "1 min ago".
  const ago = now - e.at < 60_000 ? "just now" : `${downFor(now - e.at)} ago`;
  // One that's kept (#875; a test isn't) goes out after the test.
  const fix = brief ? "" : ` Fix the channel, then send it a test${e.kept ? ": what it missed goes out once that gets through" : ""}.`;
  if (e.detail.startsWith(GAVE_UP)) return `The last one was given up on ${ago}, after an hour of tries: ${sentence(e.detail.slice(GAVE_UP.length))}${fix}`;
  if (e.outcome === "failed") return `The last one failed ${ago}: ${sentence(e.detail)}${fix}`;
  if (e.outcome === "dropped") return `Alerts were dropped ${ago}: too many were waiting to be tried again.${fix}`;
  if (e.outcome === "retrying") return `The last try failed ${ago}: ${sentence(e.detail.split(";")[0])} It's tried again for up to an hour.`;
  return `An alert has waited ${downFor(Math.max(0, now - e.at))}: ${sentence(e.detail)}`;
}

// What's wrong with an alert channel, here and on an admin's Needs a look card
// (lib/widgets/attention.ts), or null when its alerts get through.
export function channelItem(ch: NonNullable<OverviewFacts["channels"]>[number], now: number, brief = false): AttentionItem | null {
  const trouble = ch.missing.length === 0 ? deliveryTrouble(ch.recent) : null;
  if (ch.missing.length === 0 && !trouble) return null;
  return {
    id: `alert:${ch.id}`,
    level: trouble?.level ?? "bad",
    area: "alerts",
    title:
      ch.missing.length > 0
        ? `Alerts to ${ch.name} can't be sent`
        : trouble!.level === "bad"
          ? `Alerts to ${ch.name} aren't getting through`
          : `Alerts to ${ch.name} are being tried again`,
    detail: ch.missing.length > 0 ? `It needs ${namesLine(ch.missing)} before it can send anything.` : troubleDetail(trouble!.entry, now, brief),
    where: "Alerts",
    action: "Open channel",
    href: edit("alerts", ch.id),
  };
}

export function buildOverview(f: OverviewFacts): Overview {
  const attention: AttentionItem[] = [];
  const upcoming: UpcomingItem[] = [];
  // What each app's and integration's row is about, for a fold's wording.
  const names = new Map<string, string>();

  // Apps: a real outage is the worst there is; a warning (a certificate
  // near its end) is on its way, not broken.
  // Each says how long, and leads to its check on the Apps page, which it
  // names (#742: it said Monitors), and to its outage history.
  const down = f.checksOn ? f.apps.filter((a) => a.status && isOutage(a.status)) : [];
  for (const { app, status, downSince } of down) {
    names.set(`app:${app.id}`, app.name);
    const lasted = typeof downSince === "number" && downSince <= f.now ? `Down for ${downFor(f.now - downSince)}. ` : "";
    attention.push({
      id: `app:${app.id}`,
      level: "bad",
      area: "apps",
      title: `${app.name} is down`,
      detail: `${lasted}${
        status?.status
          ? // A keyword or JSON check's miss says what was missing (#1071).
            status.reason
            ? `Its last check got HTTP ${status.status}: ${reasonInSentence(status.reason)}.`
            : `Its last check got HTTP ${status.status}.`
          : status?.reason
            ? // A push check asks nothing: its reason is the whole story (#873).
              app.checkType === "push"
              ? `${status.reason}.`
              : `Its last check got no answer: ${reasonInSentence(status.reason)}.`
            : "Its last check got no answer."
      }`,
      where: "Apps",
      action: "Open its check",
      href: edit("apps", app.id, "monitoring"),
      more: { label: "Its outages", href: `/status/${encodeURIComponent(app.id)}` },
    });
  }
  if (f.checksOn) {
    for (const { app, status } of f.apps) {
      // Passing on a proxy's 502 or 504 under "Any response" (#667) isn't on
      // its way: the app behind the proxy isn't answering now.
      if (passingOnGateway(app, status)) {
        names.set(`gateway:${app.id}`, app.name);
        attention.push({
          id: `gateway:${app.id}`,
          level: "warn",
          area: "checks",
          title: `${app.name}'s proxy answered HTTP ${status!.status}`,
          detail: "The app behind the proxy isn't responding, but its check counts any response as up. Choose 2xx & 3xx to count this as down.",
          where: "Apps",
          action: "Open its check",
          href: edit("apps", app.id, "monitoring"),
        });
      } else if (status?.up && status.warning) {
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
    names.set(`integration:${i.id}`, i.label);
    attention.push({
      id: `integration:${i.id}`,
      level: "bad",
      area: "integrations",
      title: troubleTitle(i.label, i.error ?? ""),
      // A slow one's title already says what its error does.
      detail: i.error === TIMED_OUT ? "It may be busy, or not running" : i.error ? sayError(i.error) : "",
      where: "Integrations",
      action: "Configure",
      href: edit("integrations", i.id),
    });
  }
  // Integrations that answer and say something is wrong (#743): the same
  // judgement as the Integrations deck's list, so "healthy" here means the
  // deck's ring is green. Red is the deck's "Attention needed", amber what
  // it notes beside it. The fix is in the service, so the link is its page
  // (#1400).
  const troubled = connected
    .filter((i) => !i.error && i.trouble?.length)
    .map((i) => ({ ...i, level: (i.trouble?.some((t) => t.tone === "down") ? "bad" : "warn") as OverviewLevel }));
  for (const i of troubled) {
    names.set(`integration:${i.id}`, i.label);
    attention.push({
      id: `integration:${i.id}`,
      level: i.level,
      area: "integrations",
      title: i.level === "bad" ? `${i.label} needs attention` : `${i.label} is worth a look`,
      detail: (i.trouble ?? []).map((t) => sentence(t.message)).join(" "),
      where: "Integrations",
      action: "Open integration",
      href: integrationPath(i.id),
    });
  }
  const unhealthy = failing.length + troubled.filter((i) => i.level === "bad").length;
  // Worth a look isn't healthy either, as the deck's ring is amber for it
  // (#804): healthy, red and amber add up to the whole.
  const amber = troubled.length - (unhealthy - failing.length);

  // Alert channels whose alerts aren't getting through (#753): one that
  // can't send for want of a field, or whose latest try failed. Without
  // this the Overview could say All clear while no alert would reach
  // anyone. Each opens in its editor, where it is fixed and tested.
  const channelsOut = (f.channels ?? []).flatMap((ch) => channelItem(ch, f.now) ?? []);
  attention.push(...channelsOut);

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
  // page, the rest on the checklist, at the row itself (#960): it opened at
  // the checklist's top, with an old copy's row a phone's screen and more
  // further down.
  const flagged = f.checklist.filter((r) => r.level !== "ok");
  for (const r of flagged) {
    const fix = CHECKLIST_FIX[r.id] ?? {
      where: "Security",
      action: "Open checklist",
      href: `/admin/security#${checklistRowId(r.id)}`,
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
  // What config.yaml holds that couldn't be read (#885): left out of the
  // site, and kept in the file at a save here, until it's fixed there.
  const unread = f.unread ?? [];
  if (unread.length > 0) {
    const one = unread.length === 1;
    attention.push({
      id: "config:unread",
      level: "warn",
      area: "config",
      title: one ? "An entry in config.yaml can't be read" : `${unread.length} entries in config.yaml can't be read`,
      detail: `${sentence(
        `${unread
          .slice(0, 5)
          .map((e) => `${e.what}: ${e.why}`)
          .join("; ")}${unread.length > 5 ? `; and ${unread.length - 5} more, in the log` : ""}`
      )} ${one ? "It's" : "They're"} left out of the site ${
        // A newer version's cards aren't for fixing (#1459).
        unread.every((e) => e.kind) ? "by this version" : "until fixed in the file"
      }, and saving here keeps ${one ? "it" : "them"} there as written.`,
      where: "config.yaml",
      action: "Open the reference",
      href: DOCS_PLACES.configFile,
    });
  }
  // A newer version ran on the same folder before this one (#1458), whether or
  // not someone meant to go back. Before the rest of what's worth a look, as
  // that can follow from it.
  if (f.wentBack) {
    const { newer, here } = f.wentBack;
    const left = unread.length > 0 || (f.unknownKeys ?? []).length > 0;
    attention.unshift({
      id: "config:newer",
      level: "warn",
      area: "config",
      title: "A newer CtrlCenter ran here before this one",
      detail: `It was ${newer}, and this is ${here}. ${left ? "What the newer one added does nothing here, and stays in config.yaml for when you're back on it. " : ""}If you didn't mean to go back, start ${newer} again.`,
      where: "Upgrade CtrlCenter",
      action: "Read about going back",
      href: DOCS_PLACES.goingBack,
    });
  }
  // The keys in it that aren't this version's (#1459): kept at a save, so
  // there's nothing to do unless one is a slip. Those to say first go before
  // everything else that's worth a look.
  const unknown = f.unknownKeys ?? [];
  const slips = unknown.filter((k) => k.first);
  if (slips.length > 0)
    attention.unshift({
      id: "config:misspelled",
      level: "warn",
      area: "config",
      title: slips.length === 1 ? "A setting in config.yaml looks misspelled" : `${slips.length} settings in config.yaml look misspelled`,
      ...unknownWords(slips),
      where: "config.yaml",
      action: "Open the reference",
      href: DOCS_PLACES.configFile,
    });
  const others = unknown.filter((k) => !k.first);
  if (others.length > 0)
    attention.push({
      id: "config:unknown",
      level: "info",
      area: "config",
      title: others.length === 1 ? "A setting in config.yaml isn't one this version knows" : `${others.length} settings in config.yaml aren't ones this version knows`,
      ...unknownWords(others),
      where: "config.yaml",
      action: "Open the reference",
      href: DOCS_PLACES.configFile,
    });
  attention.push(...mismatchItems(f.mismatched ?? []));
  // Services found on the admin's servers that wait in the Apps page's
  // inbox (#663): news, not a fault, so it sits below everything that is.
  // The ones ignored there aren't counted.
  const found = f.found ?? [];
  if (found.length > 0) {
    attention.push({
      id: "discovery:new",
      level: "info",
      area: "discovery",
      title: found.length === 1 ? `${found[0]} was found on your servers` : `${found.length} services were found on your servers`,
      detail: `${found.length === 1 ? "It's" : `${namesLine(found)} are`} waiting under Found on your servers, on the Apps page.`,
      where: "Apps",
      action: "Review",
      href: "/admin/apps#found",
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
      detail: holds
        ? `${kind}: holds alerts for ${plural(a.apps.length, "app")} while it runs.`
        : a.kind === "maintenance"
          ? `${kind} on the status page. No apps chosen, so no alerts are held.`
          : `${kind} on the status page.`,
      when: announcementWindowLabel(a, state, f.timeZone, f.timeFormat) || (state === "active" ? "Showing now" : "Scheduled"),
      window: { startsAt: a.startsAt, endsAt: a.endsAt, state },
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
          : `${connected.length - unhealthy - amber} of ${connected.length} healthy`,
      detail: !f.integrations
        ? "Waiting on the services to answer."
        : connected.length === 0
          ? "Connect a service to watch it here."
          : failing.length === 1 && troubled.length === 0
            ? `${failing[0].label}: ${sayError(failing[0].error!)}`
            : failing.length > 0 && troubled.length === 0
              ? `${failing.length} aren't working`
              : failing.length + troubled.length === 1
                ? `${troubled[0].label}: ${troubled[0].trouble?.[0]?.message}`
                : failing.length + troubled.length > 1
                  ? // Red and amber apart (#757), each left out of the
                    // value's healthy, so the counts add up (#804).
                    [
                      unhealthy > 0 && `${unhealthy} ${unhealthy === 1 ? "needs" : "need"} attention`,
                      amber > 0 && `${amber} worth a look`,
                    ]
                      .filter(Boolean)
                      .join(", ")
                  : "Every service is answering.",
      level:
        !f.integrations || connected.length === 0 ? "off" : unhealthy > 0 ? "bad" : troubled.length > 0 ? "warn" : "ok",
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
  if (failing.length > 0 && troubled.length === 0)
    badges.integrations = {
      text: plural(failing.length, "error"),
      level: "bad",
    };
  // Red and amber, as Integrations' Problems filter counts them (#804);
  // red when any is.
  else if (troubled.length > 0)
    badges.integrations = { text: plural(failing.length + troubled.length, "problem"), level: unhealthy > 0 ? "bad" : "warn" };
  const channelsWorst = worst(channelsOut.map((a) => a.level));
  if (channelsWorst) badges.alerts = { text: String(channelsOut.length), level: channelsWorst };
  if (found.length > 0) badges.apps = { text: `${found.length} new`, level: "info" };
  if (unprotected.length > 0) badges.people = { text: String(unprotected.length), level: "warn" };
  if (flagged.length > 0)
    badges.security = {
      text: String(flagged.length),
      level: bad > 0 ? "bad" : "warn",
    };

  // The badges above count every item; the page's list folds long runs.
  return { checkedAt: f.now, stats, attention: foldAttention(attention, names), upcoming, badges };
}

// Whether an answer from /api/overview has the shape the page reads. A
// stale or foreign answer leaves the page as it was.
export function isOverview(v: unknown): v is Overview {
  const o = v as Partial<Overview> | null;
  return (
    !!o && Array.isArray(o.attention) && Array.isArray(o.stats) && Array.isArray(o.upcoming) && typeof o.badges === "object" && o.badges !== null
  );
}
