// Uptime Kuma's backup (#544), the JSON its Settings → Backup exports
// (version 1): its monitors become apps checked the same way, in the group
// Kuma had them in, and its notifications alert channels. A monitor is a
// check, not a tile: each comes in on no board (#662).
import { parseJsonQuery } from "../json-query";
import { DNS_PROBE_NAME, isDnsName, type CheckType } from "../status";
import { CHECK_MAX_MINUTES } from "../schema/apps-bookmarks";
import { iconFor, isObject, text, webAddress, withRedirects, type ReadContext } from "./common";
import { emptyItems, type ImportCheck, type ImportItems, type ImportedChannel } from "./types";

type Read = { as: string; items: ImportItems };

const int = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? Math.round(v) : null);
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

// An address for a monitor that checks a host: the tile opens it.
const hostAddress = (host: string): string | null => webAddress(`http://${host.includes(":") && !host.startsWith("[") ? `[${host}]` : host}`);

// Kuma's JSON query is JSONata ("status", "data.items[0].ok") and an
// expected value; CtrlCenter's is a path and a comparison. A plain dotted
// path carries over; anything cleverer doesn't. Kuma compares the answer
// as text, so an expected true, null or number is written bare, to match
// the JSON value (#657): quoted, "true" never equals a JSON true.
function jsonQueryOf(path: string, expected: string): string | null {
  if (!/^[A-Za-z_$][\w$]*(\.[A-Za-z_$][\w$]*|\[\d+\])*$/.test(path)) return null;
  const bare = /^(true|false|null|-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?)$/.test(expected);
  const query = `${path.startsWith("$") ? path : `$.${path}`} == ${bare ? expected : JSON.stringify(expected)}`;
  return "error" in parseJsonQuery(query) ? null : query;
}

export function readUptimeKuma(doc: unknown, ctx: ReadContext): Read | null {
  if (!isObject(doc) || !Array.isArray(doc.monitorList)) return null;
  const out = emptyItems();
  const monitors = doc.monitorList.filter(isObject);
  const groups = new Map(monitors.filter((m) => m.type === "group").map((m) => [m.id, text(m.name, 60)]));
  for (const m of monitors) {
    if (m.type === "group") continue;
    monitor(m, groups, out, ctx);
  }
  for (const n of Array.isArray(doc.notificationList) ? doc.notificationList.filter(isObject) : []) notification(n, out);
  return { as: "Uptime Kuma backup", items: out };
}

function monitor(m: Record<string, unknown>, groups: Map<unknown, string>, out: ImportItems, ctx: ReadContext) {
  const name = text(m.name, 80);
  if (!name) return;
  const type = text(m.type, 40);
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
      if (follows && type !== "http") {
        notes.push("Uptime Kuma followed redirects; CtrlCenter reads the address itself, so if it redirects, check the address it lands on.");
      }
      if (type === "keyword") {
        if (m.invertKeyword === true) return skip("It's up when its keyword is missing, and CtrlCenter's keyword check is up when it's there.");
        extra.keyword = text(m.keyword, 500);
      }
      if (type === "json-query") {
        const query = jsonQueryOf(text(m.jsonPath, 500), text(m.expectedValue, 200));
        if (query) {
          checkType = "json";
          extra.jsonQuery = query;
          delete extra.expectStatus;
        } else notes.push("Its JSON query is beyond CtrlCenter's, so it's checked over HTTP: write the query on its Monitoring section.");
      }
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
      url = host ? hostAddress(host) : null;
      checkType = "icmp";
      notes.push("A ping check needs CtrlCenter's container to be allowed to ping: add NET_RAW to its cap_add.");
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
        notes.push(`Uptime Kuma asked this server for ${host}'s ${kind} record; CtrlCenter asks for addresses, so it asks for ${DNS_PROBE_NAME} and shows whether the server answers.`);
      } else if (host) {
        notes.push(`Uptime Kuma asked this server for ${host}, which isn't a name CtrlCenter can look up, so it asks for ${DNS_PROBE_NAME} and shows whether the server answers.`);
      } else notes.push(`CtrlCenter asks this server for ${DNS_PROBE_NAME}, so it shows whether the server answers.`);
      break;
    }
    case "push":
      return skip("A push check here is an app's: add the app, then choose Push on its Monitoring section for a new address to send to.");
    default:
      return skip(`CtrlCenter has no ${type || "such"} check.`);
  }
  if (!url) return skip("It has no web address or host to check.");
  // Kuma counts in seconds; CtrlCenter's interval is minutes, and both cap
  // what they take.
  const interval = int(m.interval);
  const timeout = int(m.timeout);
  const retries = int(m.maxretries);
  const minutes = interval ? Math.round(interval / 60) : null;
  if (minutes && minutes > CHECK_MAX_MINUTES) {
    notes.push(`Uptime Kuma checked it every ${minutes} minutes; CtrlCenter checks at least hourly, so it's every ${CHECK_MAX_MINUTES}.`);
  }
  const check: ImportCheck = {
    monitor: m.active !== 0 && m.active !== false,
    checkType,
    ...extra,
    ...(interval ? { interval: clamp(Math.round(interval / 60), 1, CHECK_MAX_MINUTES) } : {}),
    ...(timeout && timeout > 0 ? { timeout: clamp(Math.round(timeout), 1, 60) } : {}),
    ...(retries !== null && retries > 0 ? { retries: clamp(retries, 0, 5) } : {}),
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
  const name = text(n.name, 80) || text(c.name, 80) || "Notification";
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
