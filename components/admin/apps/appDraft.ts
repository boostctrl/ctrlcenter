import { CHECK_MAX_MINUTES, PUSH_MAX_MINUTES, RESPONSE_FIGURE, type AppItem, type Audience, type Group } from "@/lib/schema";
import { shownKeys } from "@/components/monitor/figures";
import type { TileChoice } from "@/lib/services/ids";
import { CHECK_TYPES, WAITING_WORDS, dnsNameProblem, isDnsName, type AppStatus, type CheckType } from "@/lib/status";
import { STATE_WORDS, stateOf } from "@/lib/status-style";
import { groupName } from "@/lib/groups";
import { parseJsonQuery } from "@/lib/json-query";
import { addressProblem, checkedUrl, isWebAddress, withHttpScheme } from "@/lib/urls";
import { isIpv4, isMac, normalizeMac } from "@/lib/mac";
import { NEW_ITEM_VISIBILITY, storedAudience, visibilityOf } from "../editor/visibility";
import type { FoundService } from "@/lib/discovery";

// An app as its in-place editor holds it (#585): every field as typed, and
// how that becomes what is stored. Plain functions, so what is sent, what
// counts as valid and what each section says of itself are tested without a
// browser.

// The "up when" mode, held apart from the value so "Custom" can be chosen
// even when the value happens to equal a preset.
export type UpMode = "any" | "ok" | "signin" | "custom";

// The codes the one-click choices save (#569): a success or a redirect, and
// the same plus the 401 or 403 an app behind a sign-in page or a proxy's
// access list answers with.
export const UP_OK = "200-399";
export const UP_SIGNIN = "200-399, 401, 403";

// Order and spacing don't change what a list of codes means.
const codeKey = (v: string): string =>
  v
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean)
    .sort()
    .join(",");

export type AppDraft = {
  name: string;
  subtitle: string;
  // The group's name (#299): an existing group, a new one, or "" for none.
  groupName: string;
  // Comma-separated tags.
  tags: string;
  url: string;
  icon: string;
  // Whether its icon was chosen by hand, a letter among them. Until it is, a
  // new app has the icon of its name (#1370).
  iconChosen: boolean;
  private: boolean;
  // Who else sees it while private (#423); null for admins only.
  audience: Audience | null;
  // "Admins and the people you choose" is picked, whether or not anyone is.
  some: boolean;
  // Whether an Applications card shows it (#662).
  onBoards: boolean;
  expectStatus: string;
  upMode: UpMode;
  checkType: CheckType;
  // Whether the check method was chosen by hand. Until it is, a new app's
  // method follows its URL (guessCheckType, #296).
  methodChosen: boolean;
  // Where its check asks (#1406); "" for the app's own address.
  checkUrl: string;
  port: string;
  keyword: string;
  // The name a DNS check asks for (#780); "" for example.com.
  dnsName: string;
  jsonQuery: string;
  // Days before a TLS certificate's expiry to warn (#294); "" = default/off.
  certWarnDays: string;
  // Whether the app gets status checks at all (#296).
  monitor: boolean;
  // Per-app check overrides (#292); "" = the global setting.
  interval: string;
  // The interval it had under the other kind of check, a job's (Push) or one
  // CtrlCenter runs, for going back to (withMethod); never stored.
  otherInterval?: string;
  timeout: string;
  retries: string;
  // Wake-on-LAN (#546): the machine's MAC address and the broadcast its
  // packet goes to, "" for none and for the local one.
  mac: string;
  wakeAddress: string;
  // The integration its card shows figures of (#1231), "" for none; which
  // ones, none being the kind's own first few; and who gets them.
  integration: string;
  figures: string[];
  figuresFor: "admin" | "members" | "public";
};

export const BLANK_APP: AppDraft = {
  name: "",
  subtitle: "",
  groupName: "",
  tags: "",
  url: "",
  icon: "",
  iconChosen: false,
  // Every signed-in account, to start (#720).
  ...NEW_ITEM_VISIBILITY,
  onBoards: true,
  // A new app starts on a success or a redirect (#569): behind a reverse
  // proxy something always answers, and the proxy's 502 for a stopped app
  // should read as down. Apps already stored keep what they have.
  expectStatus: UP_OK,
  upMode: "ok",
  checkType: "http",
  methodChosen: false,
  checkUrl: "",
  port: "",
  keyword: "",
  dnsName: "",
  jsonQuery: "",
  certWarnDays: "",
  monitor: true,
  interval: "",
  timeout: "",
  retries: "",
  mac: "",
  wakeAddress: "",
  integration: "",
  figures: [],
  figuresFor: "admin",
};

export function modeFromExpect(v: string): UpMode {
  const key = codeKey(v);
  if (key === "") return "any";
  if (key === codeKey(UP_OK)) return "ok";
  if (key === codeKey(UP_SIGNIN)) return "signin";
  return "custom";
}

// The codes a choice saves. Custom starts from what the app had, so
// switching to it to add one code keeps the rest (#569).
export function expectForMode(mode: UpMode, current: string): string {
  switch (mode) {
    case "any":
      return "";
    case "ok":
      return UP_OK;
    case "signin":
      return UP_SIGNIN;
    case "custom":
      return current.trim() || UP_OK;
  }
}

const num = (v: number | null | undefined) => (v != null ? String(v) : "");

export function draftOfApp(app: AppItem, groups: Group[]): AppDraft {
  return {
    name: app.name,
    subtitle: app.subtitle,
    groupName: app.group ? groupName(groups, app.group) : "",
    tags: app.tags.join(", "),
    url: app.url,
    icon: app.icon,
    iconChosen: true,
    ...visibilityOf(app),
    onBoards: app.onBoards !== false,
    expectStatus: app.expectStatus ?? "",
    upMode: modeFromExpect(app.expectStatus ?? ""),
    checkType: app.checkType ?? "http",
    methodChosen: true,
    checkUrl: app.checkUrl ?? "",
    port: num(app.port),
    keyword: app.keyword ?? "",
    dnsName: app.dnsName ?? "",
    jsonQuery: app.jsonQuery ?? "",
    certWarnDays: num(app.certWarnDays),
    monitor: app.monitor !== false,
    interval: num(app.interval),
    timeout: num(app.timeout),
    retries: num(app.retries),
    mac: app.mac ?? "",
    wakeAddress: app.wakeAddress ?? "",
    integration: app.integration ?? "",
    figures: app.figures ?? [],
    figuresFor: app.figuresFor ?? "admin",
  };
}

// A service found on the admin's servers (#542), as a new app: its name,
// address, icon and group, and the check suggested for it.
export function draftOfFound(f: FoundService): AppDraft {
  return {
    ...BLANK_APP,
    name: f.name,
    subtitle: f.subtitle,
    groupName: f.group,
    url: f.url,
    icon: f.icon,
    iconChosen: f.icon !== "",
    checkType: f.check.type,
    // A port's check was chosen for it, and stays whatever the address says.
    methodChosen: f.check.type === "tcp",
    port: f.check.type === "tcp" ? String(f.check.port) : "",
    // Behind a proxy's access list, its sign-in page means it's up (#653).
    ...(f.check.type === "http" && f.check.signIn ? { expectStatus: UP_SIGNIN, upMode: "signin" as const } : {}),
  };
}

// The HTTP-family checks can watch an https site's certificate alongside
// (#294); the TLS check does nothing else.
export const watchesCert = (t: CheckType) => t === "http" || t === "keyword" || t === "json";
export const isHttps = (url: string) => /^https:\/\//i.test(withHttpScheme(url));

// Whether a field applies to the draft's check method.
const applies = {
  port: (d: AppDraft) => d.checkType === "tcp" || d.checkType === "dns",
  certWarnDays: (d: AppDraft) => d.checkType === "tls" || (watchesCert(d.checkType) && isHttps(checkedUrl(d))),
  // A push check sends nothing, so it has nothing to time or retry, and its
  // editor doesn't ask (#873).
  attempts: (d: AppDraft) => d.checkType !== "push",
};

// The tags typed, one by one.
export const tagsOf = (d: Pick<AppDraft, "tags">): string[] =>
  d.tags
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean);

// What is sent to store the draft. Only the fields the chosen check method
// uses go; the others are cleared, so switching method doesn't leave a stale
// keyword or status list applying. Optional numbers go as numbers when
// entered; a blank one is null when `editing`, which clears it back to the
// default (an omitted field would keep the stored value).
export function appPayload(d: AppDraft, editing: boolean) {
  const optional = (v: string, on = true) => (on && v.trim() ? Number(v) : editing ? null : undefined);
  return {
    name: d.name.trim(),
    subtitle: d.subtitle.trim(),
    groupName: d.groupName.trim(),
    tags: tagsOf(d),
    url: withHttpScheme(d.url),
    icon: d.icon.trim(),
    private: d.private,
    // Only a private app has an audience; null clears a stored one.
    audience: storedAudience(d),
    onBoards: d.onBoards,
    monitor: d.monitor,
    checkType: d.checkType,
    // One written by hand that isn't an address is left as stored while the
    // check is off, as a DNS check's name is.
    checkUrl: d.checkType === "push" || !d.checkUrl.trim() ? "" : isWebAddress(withHttpScheme(d.checkUrl)) ? withHttpScheme(d.checkUrl) : undefined,
    expectStatus: d.checkType === "http" ? d.expectStatus.trim() : "",
    keyword: d.checkType === "keyword" ? d.keyword : "",
    // A hand-edited name that isn't one is left as stored while the check
    // is off, so an unrelated edit still saves (validateApp asks for a fix
    // while it's on).
    dnsName: d.checkType !== "dns" ? "" : isDnsName(d.dnsName.trim()) || !d.dnsName.trim() ? d.dnsName.trim() : undefined,
    jsonQuery: d.checkType === "json" ? d.jsonQuery : "",
    port: optional(d.port, applies.port(d)),
    certWarnDays: optional(d.certWarnDays, applies.certWarnDays(d)),
    interval: optional(d.interval),
    timeout: optional(d.timeout, applies.attempts(d)),
    retries: optional(d.retries, applies.attempts(d)),
    mac: d.mac.trim(),
    wakeAddress: d.wakeAddress.trim(),
    // Left out where there's nothing to say, so an app without figures has
    // none of the three in config.yaml.
    integration: d.integration || (editing ? null : undefined),
    figures: d.figures.length > 0 ? d.figures : editing ? null : undefined,
    figuresFor: hasFigures(d) && d.figuresFor !== "admin" ? d.figuresFor : editing ? null : undefined,
  };
}

// Whether a card of it has any: of an integration, or its own response time.
export const hasFigures = (d: Pick<AppDraft, "integration" | "figures">): boolean => d.integration !== "" || d.figures.includes(RESPONSE_FIGURE);

// Whether its check has a time to show: a push check asks nothing.
export const isTimed = (d: Pick<AppDraft, "monitor" | "checkType">, checksOn: boolean): boolean => checksOn && d.monitor && d.checkType !== "push";

function numberProblem(label: string, v: string, min: number, max: number): string | null {
  if (!v.trim()) return null;
  const n = Number(v);
  return Number.isInteger(n) && n >= min && n <= max ? null : `${label} must be a whole number from ${min} to ${max}.`;
}

export function webAddressProblem(url: string): string | null {
  return url.trim() ? addressProblem("The URL", url) : "It needs a URL.";
}

// How often a push check's job runs (#775), by its everyday names. A new one
// starts at daily, a backup's: at the site's five minutes it had gone down
// before its first night.
export const JOB_RUNS = [
  { value: "60", label: "Hourly" },
  { value: "1440", label: "Daily" },
  { value: "10080", label: "Weekly" },
] as const;

// The draft with another check method. How often a job runs and how often
// CtrlCenter checks are two things, so each keeps its own: a new push check
// starts at Daily, and another check at the site's interval.
export function withMethod(d: AppDraft, checkType: CheckType): AppDraft {
  const next = { ...d, methodChosen: true, checkType };
  if ((checkType === "push") === (d.checkType === "push")) return next;
  return { ...next, interval: d.otherInterval ?? (checkType === "push" ? "1440" : ""), otherInterval: d.interval };
}

// Why the draft can't be stored as it is, or null. The server checks again;
// this is what keeps a half-typed address from being sent, and tells the
// admin what is missing.
export function validateApp(d: AppDraft): string | null {
  if (!d.name.trim()) return "It needs a name.";
  // Only a push check goes without one (#775). Said with where it goes, as
  // it's asked for from the Monitoring section too, on leaving Push there.
  if (!d.url.trim()) {
    if (d.checkType !== "push") return "It needs a URL, under Details. Only a push check can go without one.";
  } else {
    const address = webAddressProblem(d.url);
    if (address) return address;
  }
  if (d.monitor) {
    const checked = d.checkType !== "push" && d.checkUrl.trim() ? addressProblem("The address to check", d.checkUrl) : null;
    if (checked) return checked;
    if (d.checkType === "dns" && d.dnsName.trim()) {
      const problem = dnsNameProblem(d.dnsName.trim());
      if (problem) return `Name to look up: ${problem}`;
    }
    if (d.checkType === "json") {
      // Without one, the check could never pass: it read as down, "The
      // JSON query isn't valid".
      if (!d.jsonQuery.trim()) return 'It needs a JSON query, such as $.status == "ok".';
      const parsed = parseJsonQuery(d.jsonQuery);
      if ("error" in parsed) return `JSON query: ${parsed.error}`;
    }
    const problem =
      (applies.port(d) ? numberProblem("Port", d.port, 1, 65535) : null) ??
      (applies.certWarnDays(d) ? numberProblem("The certificate warning", d.certWarnDays, 1, 365) : null) ??
      numberProblem("Interval", d.interval, 1, d.checkType === "push" ? PUSH_MAX_MINUTES : CHECK_MAX_MINUTES) ??
      (applies.attempts(d) ? numberProblem("Timeout", d.timeout, 1, 60) : null) ??
      (applies.attempts(d) ? numberProblem("Retries", d.retries, 0, 5) : null);
    if (problem) return problem;
  }
  if (d.mac.trim() && !isMac(normalizeMac(d.mac))) return "The MAC address is six pairs of hex digits, like aa:bb:cc:dd:ee:ff.";
  if (d.wakeAddress.trim() && !isIpv4(d.wakeAddress)) return "The broadcast address is an IPv4 address, like 192.168.1.255.";
  return null;
}

export const host = (url: string): string => {
  try {
    return new URL(withHttpScheme(url)).host;
  } catch {
    return url.trim();
  }
};

// A push check left without an address (#775): nothing for a board to open.
export const isBare = (d: Pick<AppDraft, "url" | "checkType">): boolean => d.checkType === "push" && !d.url.trim();

// Where an app is, for its row and its editor's line: its host, or that it
// has no address (#775).
export const whereabouts = (url: string): string => host(url) || "No URL";

export const checkLabel = (t: CheckType) => CHECK_TYPES.find((c) => c.key === t)?.label ?? t;

// A row's and the editor's one-word read of a live status. A push app has
// none until its first ping (#766), and its waiting reads as every page
// says it (#873). `loaded`: whether the statuses have come; until then an
// app without one is being checked (#1074), as the status pages say, or can't
// be while nothing answers. The words are every page's (#1332).
export type Loaded = boolean | "failing";
export function stateWord(status: AppStatus | undefined, loaded: Loaded): string {
  const state = stateOf(status);
  return state ? STATE_WORDS[state] : loaded === "failing" ? "Can’t check now" : loaded ? WAITING_WORDS : "Checking";
}

// What the last check got, beside the word: the HTTP code, up or down, so
// it's clear which "counts as up" choice an app needs (#569), or why it got
// no answer (#666) or needs a look (#1332), and the time a check that got
// through took. A keyword
// or JSON check that got the code it expected but not what it looks for
// says that first (#1071): "Keyword not found · HTTP 200".
export function stateDetail(status: AppStatus | undefined): string {
  if (!status) return "";
  const why = (status.up ? status.warning : status.reason) ?? null;
  const code = status.status != null ? `HTTP ${status.status}` : null;
  // A push check times nothing (#766): no "0 ms".
  return [why, code, status.up && status.ms != null && !status.untimed ? `${status.ms} ms` : null]
    .filter(Boolean)
    .join(" · ");
}

// The line under each section's name: what it holds as it stands.
export function appSummaries(d: AppDraft, checksOn: boolean, status: AppStatus | undefined, loaded: Loaded = false, integrations: readonly TileChoice[] = []) {
  const details = [d.subtitle.trim(), d.groupName.trim()].filter(Boolean).join(" · ") || host(d.url) || "Name and address";
  const monitoring = !d.monitor
    ? "Not checked"
    : !checksOn
      ? `${checkLabel(d.checkType)} · checks are off`
      : `${checkLabel(d.checkType)} · ${stateWord(status, loaded).toLowerCase()}`;
  const wake = d.mac.trim() ? normalizeMac(d.mac) : "Off";
  const of = integrations.find((i) => i.id === d.integration);
  const keys = shownKeys(of?.type ?? null, d.figures);
  const count = `${keys.length} figure${keys.length === 1 ? "" : "s"}`;
  const figures = of ? `${of.label} · ${count}` : keys.length > 0 ? "Its response time" : "None";
  return { details, monitoring, wake, figures };
}
