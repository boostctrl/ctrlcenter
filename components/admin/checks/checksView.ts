import type { AppItem } from "@/lib/schema";
import { CHECK_TYPES } from "@/lib/status";
import { withHttpScheme } from "@/lib/urls";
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

// The port a TCP check connects to, as the check itself picks it: the app's
// own, else the one in its address, else its scheme's.
function tcpPort(app: AppItem): number {
  if (app.port) return app.port;
  try {
    const url = new URL(withHttpScheme(app.url));
    return url.port ? Number(url.port) : url.protocol === "https:" ? 443 : 80;
  } catch {
    return 80;
  }
}

// What has to hold for the app to count as up, in a few words, with the
// certificate watch an https check adds (#779).
export function upRule(app: AppItem): string {
  const rule = baseRule(app);
  const watched =
    app.certWarnDays != null &&
    ["http", "keyword", "json"].includes(app.checkType) &&
    /^https:/i.test(app.url.trim());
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
      return `Port ${tcpPort(app)} accepts a connection`;
    case "dns": {
      // It asks the server at the app's address (#780), so the rule names
      // what it asks for there.
      // The server's port when it isn't 53, so two servers on one host
      // read apart.
      const name = (app.dnsName ?? "").trim();
      const server = app.port && app.port !== 53 ? `${hostOf(app.url)}:${app.port}` : hostOf(app.url);
      return name ? `${server} resolves ${name}` : `${server} answers DNS`;
    }
    case "icmp":
      return `${hostOf(app.url)} answers a ping`;
    case "push":
      return "Its heartbeat keeps arriving";
    case "tls":
      return `Its certificate is valid, with ${app.certWarnDays ?? 14} days' warning`;
  }
}

// How often it is checked: its own interval, or the site's.
export function intervalOf(app: AppItem, siteInterval: number): { minutes: number; own: boolean } {
  return app.interval != null ? { minutes: app.interval, own: true } : { minutes: siteInterval, own: false };
}

// The app's editor, open on its Monitoring section.
export const checkHref = (id: string): string => `/admin/apps?edit=${encodeURIComponent(id)}&section=monitoring`;
