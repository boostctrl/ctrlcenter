// Uptime Kuma's backup (#544), the JSON its Settings → Backup exports
// (version 1): its monitors become apps checked the same way, in the group
// Kuma had them in, and its notifications alert channels. A monitor is a
// check, not a tile: each comes in on no board (#662).
import { parseJsonQuery } from "../json-query";
import { DNS_PROBE_NAME, isDnsName, type CheckType } from "../status";
import { CHECK_MAX_MINUTES, PUSH_MAX_MINUTES } from "../schema/apps-bookmarks";
import { cutText, groupName, iconFor, isObject, text, webAddress, withRedirects, type ReadContext } from "./common";
import { emptyItems, type ImportCheck, type ImportItems, type ImportedChannel } from "./types";

type Read = { as: string; items: ImportItems; notes: string[] };

const DAY_MINUTES = 24 * 60;
// A weekly job's monitor is often given some slack, which a push check here
// has of its own: up to half a day past the week, it's still weekly.
const WEEKLY_MINUTES = PUSH_MAX_MINUTES + DAY_MINUTES / 2;

const int = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? Math.round(v) : null);
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

// An address for a monitor that checks a host: the tile opens it.
const hostAddress = (host: string): string | null => webAddress(`http://${host.includes(":") && !host.startsWith("[") ? `[${host}]` : host}`);

// Kuma's JSON query is JSONata ("status", "data.items[0].ok") and an
// expected value; CtrlCenter's is a path and a comparison. A plain dotted
// path carries over; anything cleverer doesn't. Kuma compares the answer
// as text, so an expected true, null or number is written bare, to match
// the JSON value (#657): quoted, "true" never equals a JSON true.
// With no expected value, the path alone, which holds while the field is
// there and not empty (#874): `== ""` held only for an empty one, and came
// in down.
function jsonQueryOf(path: string, expected: string): string | null {
  if (!/^[A-Za-z_$][\w$]*(\.[A-Za-z_$][\w$]*|\[\d+\])*$/.test(path)) return null;
  const at = path.startsWith("$") ? path : `$.${path}`;
  const bare = /^(true|false|null|-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?)$/.test(expected);
  const query = expected === "" ? at : `${at} == ${bare ? expected : JSON.stringify(expected)}`;
  return "error" in parseJsonQuery(query) ? null : query;
}

export function readUptimeKuma(doc: unknown, ctx: ReadContext): Read | null {
  if (!isObject(doc) || !Array.isArray(doc.monitorList)) return null;
  const out = emptyItems();
  const monitors = doc.monitorList.filter(isObject);
  const groups = new Map(monitors.filter((m) => m.type === "group").map((m) => [m.id, groupName(m.name, ctx)]));
  for (const m of monitors) {
    if (m.type === "group") continue;
    monitor(m, groups, out, ctx);
  }
  for (const n of Array.isArray(doc.notificationList) ? doc.notificationList.filter(isObject) : []) notification(n, out);
  // What every ping check needs, said once rather than on each of them
  // (#874).
  const pings = out.apps.filter((a) => a.check.checkType === "icmp").length;
  const notes =
    pings > 0
      ? [`${pings === 1 ? "Its ping check needs" : `Its ${pings} ping checks need`} CtrlCenter's container to be allowed to ping, as Docker allows by default; where it isn't, set the net.ipv4.ping_group_range sysctl.`]
      : [];
  // A push monitor's job calls Kuma until it's given its address here (#775).
  const pushes = out.apps.filter((a) => a.check.checkType === "push" && a.check.monitor).length;
  if (pushes > 0) {
    notes.push(
      pushes === 1
        ? "Its push check gets a new address, for its job to call in place of Uptime Kuma's: it's shown here once it's added."
        : `Its ${pushes} push checks get new addresses, for their jobs to call in place of Uptime Kuma's: they're shown here once they're added.`
    );
  }
  // Kuma tells of the first check that fails, past its retries (#1536). Status
  // has it as down from the first one here too: it's the alert that waits.
  const others = out.apps.filter((a) => a.check.monitor && a.check.checkType !== "push").length;
  const need = ctx.confirmations ?? 1;
  if (others > 0 && need > 1) {
    notes.push(`${ctx.alertsOff ? "With alerts on, one goes" : "An alert goes"} out here once ${need} checks in a row fail, each past its own retries: that's Confirmations before down, on Alerts.`);
  }
  return { as: "Uptime Kuma backup", items: out, notes };
}

function monitor(m: Record<string, unknown>, groups: Map<unknown, string>, out: ImportItems, ctx: ReadContext) {
  const type = text(m.type, 40);
  const name = cutText(m.name, 80);
  if (!name) {
    out.skipped.push({ what: `A ${type ? `${type} ` : ""}monitor with no name`, why: "An app needs one: name it in Uptime Kuma and export again." });
    return;
  }
  const skip = (why: string) => out.skipped.push({ what: name, why });
  if (m.upsideDown === true) return skip("It's up when the service is down, and CtrlCenter has no check the wrong way round.");
  const host = text(m.hostname, 255);
  let url: string | null = null;
  let checkType: CheckType;
  const extra: Partial<ImportCheck> = {};
  const notes: string[] = [];
  switch (type) {
    case "http":
    case "keyword":
    case "json-query": {
      url = webAddress(m.url);
      checkType = type === "keyword" ? "keyword" : "http";
      // Kuma follows up to 10 redirects unless told none, and judges the
      // page they land on (#657).
      const follows = m.maxredirects !== 0;
      const codes = Array.isArray(m.accepted_statuscodes) ? m.accepted_statuscodes.map((c) => text(c, 20)).filter(Boolean) : [];
      if (codes.length > 0) extra.expectStatus = follows ? withRedirects(codes.join(", ")) : codes.join(", ");
      // Kuma's certificate expiry warning, at CtrlCenter's 14 days (#779).
      if (m.expiryNotification === true && url && /^https:/i.test(url)) extra.certWarnDays = 14;
      if (type === "keyword") {
        if (m.invertKeyword === true) return skip("It's up when its keyword is missing, and CtrlCenter's keyword check is up when it's there.");
        extra.keyword = text(m.keyword, 500);
      }
      let queryNote = "";
      if (type === "json-query") {
        const expected = text(m.expectedValue, 200);
        const query = jsonQueryOf(text(m.jsonPath, 500), expected);
        if (query) {
          checkType = "json";
          extra.jsonQuery = query;
          delete extra.expectStatus;
          if (expected === "") queryNote = "Uptime Kuma expected no value, so it's up while the field is there and not empty.";
        } else queryNote = "Its JSON query is beyond CtrlCenter's, so it's checked over HTTP: write the query on its Monitoring section.";
      }
      // Why the codes gained 300-399, on every kind of check that has them
      // (#874), and for a page's words or a JSON answer, where to point it.
      const redirects = follows && extra.expectStatus !== undefined && extra.expectStatus !== codes.join(", ");
      if (follows && type !== "http") {
        notes.push(
          `Uptime Kuma followed redirects; CtrlCenter reads the address itself. If it redirects${redirects ? ", which its codes allow (300-399)" : ""}, it's down until its Address to check is the page it lands on.`
        );
      } else if (redirects) {
        notes.push("Uptime Kuma followed redirects to the page they lead to; CtrlCenter reads the address itself, so a redirect (300-399) counts as up too.");
      }
      if (queryNote) notes.push(queryNote);
      if (m.ignoreTls === true) notes.push("Uptime Kuma ignored its certificate's errors; CtrlCenter doesn't.");
      break;
    }
    case "port": {
      const port = int(m.port);
      url = host ? hostAddress(host) : null;
      checkType = "tcp";
      if (port && port > 0 && port < 65536) extra.port = port;
      break;
    }
    case "ping":
      // What ping needs is said once, under the file (#874).
      url = host ? hostAddress(host) : null;
      checkType = "icmp";
      break;
    case "dns": {
      // Kuma asks a resolver (the first it lists) for the monitor's name;
      // CtrlCenter's DNS check asks the server at the app's address (#700)
      // for its name to look up (#780). So the address is the resolver's, on
      // Kuma's port, and the name is the monitor's.
      const server = text(m.dns_resolve_server, 255).split(/[\s,]+/).find(Boolean) ?? "";
      if (!server) return skip("It names no DNS server to ask, and CtrlCenter's DNS check asks the server at the app's address.");
      url = hostAddress(server);
      checkType = "dns";
      const port = int(m.port);
      if (port && port !== 53 && port > 0 && port < 65536) extra.port = port;
      // CtrlCenter asks for an address; Kuma can ask for other records (an
      // SRV, MX or PTR name often has no address), and those keep the probe.
      const kind = text(m.dns_resolve_type, 10).toUpperCase() || "A";
      const address = kind === "A" || kind === "AAAA" || kind === "CNAME";
      if (host && isDnsName(host) && address) extra.dnsName = host;
      else if (host && !address) {
        notes.push(
          // CtrlCenter's own probe name is named once (#874).
          host.toLowerCase() === DNS_PROBE_NAME
            ? `Uptime Kuma asked this server for ${host}'s ${kind} record; CtrlCenter asks for its addresses instead, and shows whether the server answers.`
            : `Uptime Kuma asked this server for ${host}'s ${kind} record; CtrlCenter asks for addresses, so it asks for ${DNS_PROBE_NAME} and shows whether the server answers.`
        );
      } else if (host) {
        notes.push(`Uptime Kuma asked this server for ${host}, which isn't a name CtrlCenter can look up, so it asks for ${DNS_PROBE_NAME} and shows whether the server answers.`);
      } else notes.push(`CtrlCenter asks this server for ${DNS_PROBE_NAME}, so it shows whether the server answers.`);
      break;
    }
    case "push":
      // It waits for its job, so there's no address to check or open (#775).
      url = "";
      checkType = "push";
      break;
    default:
      return skip(`CtrlCenter has no ${type || "such"} check.`);
  }
  if (url === null) return skip("It has no web address or host to check.");
  // Kuma counts in seconds; CtrlCenter's interval is minutes, and both cap
  // what they take.
  const interval = int(m.interval);
  const timeout = int(m.timeout);
  const retries = int(m.maxretries);
  const minutes = interval ? Math.round(interval / 60) : null;
  // A push monitor's is how often its job runs, up to a week (#775). One
  // that runs less often would be down most of the time, so it isn't ticked.
  const push = checkType === "push";
  const most = push ? PUSH_MAX_MINUTES : CHECK_MAX_MINUTES;
  const checked = push ? "expected" : "checked";
  const held = push && !!minutes && minutes > WEEKLY_MINUTES;
  // How often it's checked is nothing to say of one that isn't: "every minute"
  // stood beside "isn't checked here either" (#1402).
  const runs = m.active !== 0 && m.active !== false;
  if (held) {
    notes.push(`Uptime Kuma expected it every ${Math.round(minutes / DAY_MINUTES)} days; CtrlCenter waits a week at most, so it would read as down between runs.`);
  } else if (push && minutes && minutes > most) {
    notes.push("Uptime Kuma waited a little over a week for it; CtrlCenter waits a week at most, and a minute more.");
  } else if (runs && minutes && minutes > most) {
    notes.push(`Uptime Kuma checked it every ${minutes} minutes; CtrlCenter checks at least hourly, so it's every ${CHECK_MAX_MINUTES}.`);
  }
  // Rounded to a minute as a long one is cut, and said as that is (#874).
  if (runs && interval && interval > 0 && interval % 60 !== 0 && (!minutes || minutes <= most)) {
    const every = Math.max(1, Math.min(most, Math.round(interval / 60)));
    notes.push(
      `Uptime Kuma ${checked} it every ${interval < 120 ? `${interval} seconds` : `${Math.floor(interval / 60)} min ${interval % 60} s`}; CtrlCenter counts in minutes, so it's every ${every === 1 ? "minute" : `${every} min`}.`
    );
  }
  // What CtrlCenter can't take as it was, said (#874).
  if (!push && timeout && timeout > 60) notes.push(`Uptime Kuma gave it ${timeout} seconds to answer; CtrlCenter gives a check 60 at most.`);
  if (push && retries !== null && retries > 0) {
    notes.push(`Uptime Kuma waited ${retries === 1 ? "once more" : `${retries} more times`} before calling it down; CtrlCenter does after one missed run.`);
  } else if (retries !== null && retries > 5) notes.push(`Uptime Kuma retried it ${retries} times; CtrlCenter retries 5 at most.`);
  const check: ImportCheck = {
    monitor: runs,
    checkType,
    ...extra,
    ...(interval ? { interval: clamp(Math.round(interval / 60), 1, most) } : {}),
    // A push check sends nothing, so it has nothing to time or retry.
    ...(!push && timeout && timeout > 0 ? { timeout: clamp(Math.round(timeout), 1, 60) } : {}),
    ...(!push && retries !== null && retries > 0 ? { retries: clamp(retries, 0, 5) } : {}),
  };
  if (!check.monitor) notes.push("It was paused in Uptime Kuma, and isn't checked here either.");
  out.apps.push({
    ref: "",
    name,
    subtitle: text(m.description, 120),
    url,
    icon: iconFor("", [name], ctx.icons),
    group: groups.get(m.parent) ?? "Uptime Kuma",
    check,
    onBoards: false,
    ...(held ? { held: true } : {}),
    ...(notes.length > 0 ? { note: notes.join(" ") } : {}),
  });
}

// ntfy reads a sign-in from the topic's address (?auth=), so a channel that
// needs one keeps it.
function ntfyAuth(c: Record<string, unknown>): string {
  const token = text(c.ntfyaccesstoken, 500);
  const user = text(c.ntfyusername, 200);
  const pass = text(c.ntfypassword, 500);
  const header = token ? `Bearer ${token}` : user ? `Basic ${Buffer.from(`${user}:${pass}`).toString("base64")}` : "";
  return header ? Buffer.from(header).toString("base64url") : "";
}

function notification(n: Record<string, unknown>, out: ImportItems) {
  let c: Record<string, unknown> = {};
  try {
    const parsed: unknown = typeof n.config === "string" ? JSON.parse(n.config) : n.config;
    if (isObject(parsed)) c = parsed;
  } catch {
    // An unreadable config is skipped below.
  }
  const name = cutText(n.name, 80) || cutText(c.name, 80) || "Notification";
  const type = text(c.type, 40).toLowerCase();
  const channel = (ch: Omit<ImportedChannel, "ref" | "name">) => out.channels.push({ ref: "", name, ...ch });
  switch (type) {
    case "telegram":
      return channel({ type: "telegram", token: text(c.telegramBotToken, 200), chatId: text(c.telegramChatID, 100) });
    case "discord":
      return channel({ type: "webhook", format: "discord", url: text(c.discordWebhookUrl, 1000) });
    case "slack":
      return channel({ type: "webhook", format: "slack", url: text(c.slackwebhookURL, 1000) });
    case "webhook":
      return channel({ type: "webhook", format: "generic", url: text(c.webhookURL, 1000) });
    case "gotify":
      return channel({ type: "gotify", url: text(c.gotifyserverurl, 1000), token: text(c.gotifyapplicationToken, 200) });
    case "pushover":
      return channel({ type: "pushover", token: text(c.pushoverapptoken, 200), userKey: text(c.pushoveruserkey, 200) });
    case "ntfy": {
      const server = text(c.ntfyserverurl, 1000).replace(/\/+$/, "") || "https://ntfy.sh";
      const topic = text(c.ntfytopic, 200);
      const auth = ntfyAuth(c);
      return channel({ type: "webhook", format: "ntfy", url: `${server}/${encodeURIComponent(topic)}${auth ? `?auth=${auth}` : ""}` });
    }
    case "smtp": {
      const port = int(c.smtpPort);
      return channel({
        type: "email",
        smtp: {
          host: text(c.smtpHost, 255),
          port: port && port > 0 && port < 65536 ? port : 587,
          secure: c.smtpSecure === true,
          user: text(c.smtpUsername, 255),
          pass: text(c.smtpPassword, 500),
          from: text(c.smtpFrom, 255),
          to: text(c.smtpTo, 1000),
        },
      });
    }
    case "apprise":
      out.skipped.push({ what: name, why: "Uptime Kuma runs Apprise itself; CtrlCenter's Apprise channel sends to an Apprise API server: add one there." });
      return;
    default:
      out.skipped.push({ what: name, why: `CtrlCenter has no ${type || "such"} channel.` });
  }
}
