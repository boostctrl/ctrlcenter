// The read-only MCP endpoint (#547): the Model Context Protocol's
// Streamable HTTP transport at /api/mcp, so an assistant can answer "what's
// down, since when, and what did I note?". JSON-RPC 2.0, one message a
// POST, each request answered as JSON; nothing is pushed, so there is no
// stream and no session. Signed in with a personal API token (#538), it
// sees what that token's account sees: an admin's token also reads the
// integrations and the relayed webhook events. There are no actions.
import pkg from "../package.json";
import type { Viewer } from "./api-auth";
import type { Config } from "./schema";
import { checkMinutes, monitoredApps } from "./schema";
import { visibleTo } from "./visibility";
import { publicApp } from "./widgets/public";
import { currentStatuses } from "./status-current";
import { getAppDetail, getHistory, loadHistory } from "./status-history";
import { visibleAnnouncements } from "./status-announcements";
import { checkQuestion, forHousehold } from "./status";
import { getMonitorSnapshot } from "./monitor";
import { tileContent } from "@/components/monitor/glances";
import { recentWebhookEvents } from "./webhook-events";
import { log, errorReason } from "./log";

// The protocol versions this server speaks, newest first. A client asking
// for one of them gets it; any other gets the newest.
export const MCP_PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26"] as const;

export type McpContext = { config: Config; viewer: Viewer; now: number };

type JsonRpcId = string | number;
export type JsonRpcResponse =
  | { jsonrpc: "2.0"; id: JsonRpcId | null; result: unknown }
  | { jsonrpc: "2.0"; id: JsonRpcId | null; error: { code: number; message: string } };

const PARSE_ERROR = -32700;
const INVALID_REQUEST = -32600;
const METHOD_NOT_FOUND = -32601;
const INVALID_PARAMS = -32602;
const INTERNAL_ERROR = -32603;

const fail = (id: JsonRpcId | null, code: number, message: string): JsonRpcResponse => ({ jsonrpc: "2.0", id, error: { code, message } });
const ok = (id: JsonRpcId, result: unknown): JsonRpcResponse => ({ jsonrpc: "2.0", id, result });

const iso = (ms: number | null | undefined) => (typeof ms === "number" && Number.isFinite(ms) ? new Date(ms).toISOString() : null);
const percent = (v: number | null) => (v === null ? null : Math.round(v * 100) / 100);

// --- The tools ---

type Tool = {
  name: string;
  title: string;
  description: string;
  inputSchema: { type: "object"; properties: Record<string, unknown>; additionalProperties: false };
  // Only an admin's token lists and runs it.
  admin?: true;
  run: (args: Record<string, unknown>, ctx: McpContext) => Promise<unknown>;
};

const intArg = (v: unknown, lo: number, hi: number, fallback: number) =>
  typeof v === "number" && Number.isInteger(v) ? Math.min(hi, Math.max(lo, v)) : fallback;

// The apps this token's account sees, with their status checks on.
function appsFor(ctx: McpContext) {
  return visibleTo(monitoredApps(ctx.config.apps), ctx.viewer);
}

const intervalOf = (ctx: McpContext, apps: ReturnType<typeof appsFor>) => (id: string) =>
  checkMinutes(apps.find((a) => a.id === id) ?? {}, ctx.config.settings.statusInterval);

const TOOLS: Tool[] = [
  {
    name: "app_status",
    title: "App status",
    description:
      "Each app's status now (up, warning, down, under maintenance), since when it has been down, and its uptime over the last day and 30 days. Only the apps this token's account can see.",
    inputSchema: {
      type: "object",
      properties: { name: { type: "string", description: "Only apps whose name contains this." } },
      additionalProperties: false,
    },
    run: async (args, ctx) => {
      const { settings, groups } = ctx.config;
      const want = typeof args.name === "string" ? args.name.trim().toLowerCase() : "";
      const apps = appsFor(ctx).filter((a) => !want || a.name.toLowerCase().includes(want));
      if (!settings.statusChecks) return { statusChecks: false, apps: apps.map((a) => ({ name: a.name, state: "unchecked" })) };
      await loadHistory();
      const [current, history] = [
        await currentStatuses(apps, settings, ctx.now),
        getHistory(
          apps.map((a) => a.id),
          settings.timezone || "UTC",
          intervalOf(ctx, apps),
          (id) => {
            const app = apps.find((a) => a.id === id);
            return app && checkQuestion(app);
          }
        ),
      ];
      return {
        statusChecks: true,
        apps: apps.map((a) => {
          const r = current.results.get(a.id);
          // As /api/status gives it: words rather than the code and the reason
          // for an account that isn't an admin's (#1183).
          const s = r && (ctx.viewer.isAdmin ? r : forHousehold(r));
          const h = history.apps.find((x) => x.id === a.id);
          const state = !s ? "waiting for its first check" : s.up ? (s.warning ? "warning" : "up") : s.maintenance ? "maintenance" : "down";
          return {
            name: a.name,
            group: groups.find((g) => g.id === a.group)?.name ?? null,
            // As the pages have it: a check alone's address is an admin's (#1190).
            url: (ctx.viewer.isAdmin ? a : publicApp(a)).url || null,
            state,
            ...(s?.warning ? { warning: s.warning } : {}),
            ...(s && !s.up && s.reason ? { reason: s.reason } : {}),
            ...(s?.answer ? { answer: s.answer } : {}),
            ...(s ? { ...(ctx.viewer.isAdmin ? { httpStatus: s.status } : {}), responseMs: s.ms } : {}),
            downSince: s && !s.up ? iso(h?.downSince) : null,
            // The poller's check, else the probe made for it just now.
            checkedAt: iso(current.checkedAt.get(a.id) ?? (s ? current.probedAt : null)),
            uptime24h: percent(h?.uptime.d1 ?? null),
            uptime30d: percent(h?.uptime.d30 ?? null),
          };
        }),
      };
    },
  },
  {
    name: "incidents",
    title: "Incidents and announcements",
    description:
      "The outages of the last days, newest first, with how long each lasted and the note written about it; the status page's maintenance windows and notices, active and scheduled; and the site's banner.",
    inputSchema: {
      type: "object",
      properties: { days: { type: "integer", minimum: 1, maximum: 90, description: "How many days back. 7 when left out." } },
      additionalProperties: false,
    },
    run: async (args, ctx) => {
      const { settings } = ctx.config;
      const days = intArg(args.days, 1, 90, 7);
      const from = ctx.now - days * 86_400_000;
      const apps = appsFor(ctx);
      const names = new Map(apps.map((a) => [a.id, a.name]));
      await loadHistory();
      const outages = settings.statusChecks
        ? apps
            .flatMap((a) =>
              getAppDetail(a.id, settings.timezone || "UTC", intervalOf(ctx, apps)(a.id))
                .outages.filter((o) => (o.endMs ?? ctx.now) >= from)
                .map((o) => ({ app: a.name, o }))
            )
            .sort((x, y) => y.o.startMs - x.o.startMs)
            .slice(0, 100)
            .map(({ app, o }) => ({
              app,
              start: iso(o.startMs),
              end: iso(o.endMs),
              ongoing: o.endMs === null,
              minutes: Math.round(o.downMs / 60_000),
              ...(o.note ? { note: o.note } : {}),
            }))
        : [];
      const announcements = visibleAnnouncements(settings.statusAnnouncements, ctx.now).map(({ announcement: a, state }) => ({
        title: a.title,
        kind: a.kind,
        state,
        startsAt: a.startsAt || null,
        endsAt: a.endsAt || null,
        body: a.body,
        apps: a.apps.flatMap((id) => (names.has(id) ? [names.get(id)!] : [])),
      }));
      const banner = settings.announcement.enabled && settings.announcement.message.trim() ? settings.announcement.message.trim() : null;
      return { days, statusChecks: settings.statusChecks, outages, announcements, banner };
    },
  },
  {
    name: "integrations",
    title: "Integrations",
    description:
      "A summary of each connected service from the Monitor (Sonarr, Jellyfin, TrueNAS, Portainer and the rest): whether it answers, and its headline numbers.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    admin: true,
    run: async (_args, ctx) => {
      // Read for status alone: a token runs no actions (#1089).
      const snapshot = await getMonitorSnapshot(ctx.config.integrations, false);
      return {
        integrations: snapshot.map((e) => {
          // An *arr's week by the site's days (#752).
          const c = tileContent(e, ctx.now, "admin", ctx.config.settings.timezone || "UTC");
          return {
            name: e.label,
            type: e.type,
            state: !e.enabled ? "off" : c.state,
            ...(e.error ? { error: e.error } : {}),
            headline: `${c.center} ${c.caption}`.trim(),
            summary: [...c.lines, ...(c.arc ? [c.arc] : [])].join(" · "),
          };
        }),
      };
    },
  },
  {
    name: "webhook_events",
    title: "Recent webhook events",
    description: "The latest events Sonarr, Radarr, Seerr and the other services posted to CtrlCenter's inbound webhooks, newest first.",
    inputSchema: {
      type: "object",
      properties: { limit: { type: "integer", minimum: 1, maximum: 50, description: "How many. 20 when left out." } },
      additionalProperties: false,
    },
    admin: true,
    run: async (args) => ({ events: (await recentWebhookEvents(intArg(args.limit, 1, 50, 20))).map((e) => ({ ...e, at: iso(e.at) })) }),
  },
];

const toolsFor = (viewer: Viewer) => TOOLS.filter((t) => !t.admin || viewer.isAdmin);

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };

// --- The protocol ---

export async function handleMcpMessage(message: unknown, ctx: McpContext): Promise<JsonRpcResponse | null> {
  if (!message || typeof message !== "object" || Array.isArray(message)) return fail(null, INVALID_REQUEST, "Send one JSON-RPC message");
  const m = message as { jsonrpc?: unknown; id?: unknown; method?: unknown; params?: unknown };
  const id = typeof m.id === "string" || typeof m.id === "number" ? m.id : null;
  if (m.jsonrpc !== "2.0" || typeof m.method !== "string") return fail(id, INVALID_REQUEST, "Not a JSON-RPC 2.0 message");
  // A notification (no id) is taken and not answered.
  if (m.id === undefined) return null;
  if (id === null) return fail(null, INVALID_REQUEST, "The id must be a string or a number");
  const params = m.params && typeof m.params === "object" && !Array.isArray(m.params) ? (m.params as Record<string, unknown>) : {};

  switch (m.method) {
    case "initialize": {
      const asked = typeof params.protocolVersion === "string" ? params.protocolVersion : "";
      return ok(id, {
        protocolVersion: (MCP_PROTOCOL_VERSIONS as readonly string[]).includes(asked) ? asked : MCP_PROTOCOL_VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "ctrlcenter", title: "CtrlCenter", version: pkg.version },
        instructions:
          "CtrlCenter is a self-hosted homelab dashboard. These tools read it: app_status for what's up or down now and since when, incidents for past outages with their notes and the maintenance windows; with an admin's token, integrations for the connected services and webhook_events for what they posted. Nothing here changes anything.",
      });
    }
    case "ping":
      return ok(id, {});
    case "tools/list":
      return ok(id, {
        tools: toolsFor(ctx.viewer).map((t) => ({
          name: t.name,
          title: t.title,
          description: t.description,
          inputSchema: t.inputSchema,
          annotations: { title: t.title, ...READ_ONLY },
        })),
      });
    case "tools/call": {
      const tool = toolsFor(ctx.viewer).find((t) => t.name === params.name);
      if (!tool) return fail(id, INVALID_PARAMS, `No such tool: ${String(params.name)}`);
      const args = params.arguments && typeof params.arguments === "object" && !Array.isArray(params.arguments) ? (params.arguments as Record<string, unknown>) : {};
      try {
        const data = await tool.run(args, ctx);
        return ok(id, { content: [{ type: "text", text: JSON.stringify(data) }], structuredContent: data, isError: false });
      } catch (e) {
        log.warn("mcp tool failed", { tool: tool.name, reason: errorReason(e) });
        return ok(id, { content: [{ type: "text", text: `${tool.title} couldn't be read just now.` }], isError: true });
      }
    }
    case "resources/list":
      return ok(id, { resources: [] });
    case "prompts/list":
      return ok(id, { prompts: [] });
    default:
      return fail(id, METHOD_NOT_FOUND, `No such method: ${m.method}`);
  }
}

export const MCP_PARSE_ERROR = fail(null, PARSE_ERROR, "That isn't JSON");
export const MCP_INTERNAL_ERROR = (id: JsonRpcId | null) => fail(id, INTERNAL_ERROR, "Something went wrong");
