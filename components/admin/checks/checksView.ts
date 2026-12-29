import type { AppItem } from "@/lib/schema";
import { CHECK_TYPES, intervalWords } from "@/lib/status";
import { checkedUrl, withHttpScheme } from "@/lib/urls";
import { addressPort, checkPort } from "@/lib/check-port";
import { modeFromExpect } from "../apps/appDraft";

// Every app's check as the Checks page lists it (#589): the method, what
// counts as up, and how often. Plain functions over the stored app, tested
// without a browser. The check itself is edited in the app's own editor.

export const methodLabel = (app: AppItem): string => CHECK_TYPES.find((c) => c.key === app.checkType)?.label ?? app.checkType;

const hostOf = (url: string): string => {
  try {
    return new URL(withHttpScheme(url)).hostname;
  } catch {
    return url.trim();
  }
};

// The same with its port, when the address gives one.
const placeOf = (url: string): string => {
  try {
    return new URL(withHttpScheme(url)).host;
  } catch {
    return url.trim();
  }
};

// The port a check contacts, as the check itself picks it (#902).
const portOf = (app: AppItem): number | null => checkPort(app.checkType, app.port, addressPort(withHttpScheme(checkedUrl(app))));

// What has to hold for the app to count as up, in a few words, with the
// certificate watch an https check adds (#779).
export function upRule(app: AppItem): string {
  // An app checked elsewhere than where it opens (#1406) says where. The
  // others' rules name the host asked already, but for a port's.
  const at = checkedUrl(app);
  const apart = Boolean(app.checkUrl?.trim()) && hostOf(at) !== hostOf(app.url);
  const where = !apart ? "" : ["http", "keyword", "json"].includes(app.checkType) ? `, asked at ${placeOf(at)}` : ["tcp", "tls"].includes(app.checkType) ? `, on ${hostOf(at)}` : "";
  const rule = `${baseRule(app)}${where}`;
  const watched =
    app.certWarnDays != null &&
    ["http", "keyword", "json"].includes(app.checkType) &&
    /^https:/i.test(checkedUrl(app).trim());
  return watched ? `${rule}; certificate watched, ${app.certWarnDays} days' warning` : rule;
}

function baseRule(app: AppItem): string {
  const expect = app.expectStatus.trim();
  const mode = modeFromExpect(expect);
  const codes =
    mode === "any"
      ? "any response"
      : mode === "ok"
        ? "a 2xx or 3xx response"
        : mode === "signin"
          ? "a 2xx or 3xx response, or a sign-in page"
          : `response ${expect}`;
  switch (app.checkType) {
    case "http":
      return codes.charAt(0).toUpperCase() + codes.slice(1);
    case "keyword":
      return app.keyword.trim() ? `The page contains “${app.keyword.trim()}”` : "No keyword set yet";
    case "json":
      return app.jsonQuery.trim() ? `${app.jsonQuery.trim()} holds` : "No query set yet";
    case "tcp":
      return `Port ${portOf(app)} accepts a connection`;
    case "dns": {
      // It asks the server at the app's address (#780), so the rule names
      // what it asks for there.
      // The server's port when it isn't 53, so two servers on one host
      // read apart.
      const name = (app.dnsName ?? "").trim();
      const port = portOf(app);
      const at = hostOf(checkedUrl(app));
      const server = port !== 53 ? `${at}:${port}` : at;
      return name ? `${server} resolves ${name}` : `${server} answers DNS`;
    }
    case "icmp":
      return `${hostOf(checkedUrl(app))} answers a ping`;
    case "push":
      return "Its heartbeat keeps arriving";
    case "tls": {
      // The port when it isn't 443, so two on one host read apart (#902).
      const port = portOf(app);
      const on = port !== 443 ? ` on port ${port}` : "";
      return `Its certificate${on} is valid, with ${app.certWarnDays ?? 14} days' warning`;
    }
  }
}

// How often it is checked: its own interval, or the site's.
export function intervalOf(app: AppItem, siteInterval: number): { minutes: number; own: boolean } {
  return app.interval != null ? { minutes: app.interval, own: true } : { minutes: siteInterval, own: false };
}

// The Checked column's words (#873): how often a check runs, or, for a push
// check, which CtrlCenter never runs, how often its job is to call.
export function everyText(app: AppItem, minutes: number): string {
  return `${app.checkType === "push" ? "Pinged every" : "Every"} ${intervalWords(minutes)}`;
}

// The app's editor, open on its Monitoring section.
export const checkHref = (id: string): string => `/admin/apps?edit=${encodeURIComponent(id)}&section=monitoring`;
