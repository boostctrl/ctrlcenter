import { NextRequest, NextResponse } from "next/server";
import { readConfigInternal } from "@/lib/config";
import { WEBHOOK_SERVICES, type WebhookService } from "@/lib/schema";
import { keyForLog, parseWebhook, reportOptions } from "@/lib/webhooks";
import { holdForDigest } from "@/lib/webhook-digest";
import { relayDigest } from "@/lib/webhook-relay";
import { sendNotification, anyChannelReady } from "@/lib/alerts";
import { rateLimit, pruneRateLimit, clientKey } from "@/lib/rate-limit";
import { log } from "@/lib/log";
import { recordWebhookEvent } from "@/lib/webhook-events";
import { findWebhookSource } from "@/lib/webhook-sources";

// Inbound webhooks (#204): Sonarr/Radarr/Seerr POST an event here and we
// relay it out through the configured alert channels. Public by design — this
// path sits outside the proxy's admin gate so an external app can reach it — but
// gated by a token, each integration's own (#801), so it's never an open
// relay. Runs on Node (it
// reads the config file and uses node:crypto); force-dynamic so it never caches.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// A webhook body is one event's JSON — a season pack's import lists every
// file, with artwork and genres — so cap it generously, but cap it, so a
// bad/hostile caller can't stream an unbounded body into memory.
const MAX_BYTES = 256 * 1024;
// Generous per-source rate limit — one misbehaving source shouldn't be able to
// hammer the relay — but a season upgrade is a burst in its own right: Sonarr
// fires a delete and an import per episode, seconds apart, and never retries
// a 429, so the limit sits well above the largest honest burst (#346).
const MAX_PER_WINDOW = 300;
const WINDOW_MS = 60 * 1000;

function isWebhookService(v: string): v is WebhookService {
  return (WEBHOOK_SERVICES as readonly string[]).includes(v);
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ service: string }> }
) {
  const { service } = await params;
  if (!isWebhookService(service)) {
    return NextResponse.json({ error: "Unknown service" }, { status: 404 });
  }

  // Throttle per source + service before any config read or delivery work.
  pruneRateLimit();
  const limit = rateLimit(
    clientKey(request, `hook:${service}`),
    MAX_PER_WINDOW,
    WINDOW_MS
  );
  if (!limit.allowed) {
    return NextResponse.json(
      { error: "Too many requests" },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } }
    );
  }

  const token = new URL(request.url).searchParams.get("token") ?? "";
  const config = await readConfigInternal();
  const { settings } = config;
  // Which integration posted: the token says (#801). One uniform 401 whether
  // the master switch is off, its webhook is off, or the token is wrong — the
  // endpoint never reveals which services exist or are wired up.
  const source = findWebhookSource(config, service, token);
  if (!source) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // Size guard: reject an oversized declared body, and re-check after reading in
  // case the header lied.
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (Number.isFinite(declared) && declared > MAX_BYTES) {
    return NextResponse.json({ error: "Payload too large" }, { status: 413 });
  }
  const text = await request.text();
  if (text.length > MAX_BYTES) {
    return NextResponse.json({ error: "Payload too large" }, { status: 413 });
  }

  let payload: unknown = null;
  try {
    payload = JSON.parse(text);
  } catch {
    payload = null;
  }

  // The saved address (#352) stands in for the URL the payload lacks:
  // Seerr's always, an Arr's until its applicationUrl is set. The
  // integration's name heads the report, and its id keeps its bursts its
  // own (#801).
  const notification = parseWebhook(service, payload, { url: source.url, app: source.name, label: source.label, source: source.id });
  // Unrecognized/empty event: accept it so the sender's test doesn't error, but
  // there's nothing to relay.
  if (!notification) {
    return NextResponse.json({ ok: true, ignored: true });
  }
  // Kept for the MCP endpoint's recent events (#547), relayed or not.
  await recordWebhookEvent(service, notification);

  // Delivered independently of the uptime-alert master switch (that gates the
  // poller); this only needs a channel to send through. Accept-but-note when
  // none is set so the sender's Test still succeeds instead of 5xx-ing.
  if (!anyChannelReady(settings.alerts)) {
    log.info("webhook received but no alert channel configured", { service });
    return NextResponse.json({ ok: true, delivered: false });
  }

  // An event that may be one of a burst waits for the burst to go quiet and
  // goes out merged with its fellows (#346, lib/webhook-digest.ts) — like
  // events, or under a wider scope everything its app or every service
  // posted meanwhile (#359); a Test, a health issue or anything else the
  // parser left out of a digest, and every event while the window is off,
  // is relayed at once as before — as is one the store has no room to hold.
  // The delivery (lib/webhook-relay.ts) reads the config afresh when the
  // group goes out, and a group still pending at a restart is spooled and
  // sent once the process is back (#351).
  const windowMs = settings.webhooks.digestSeconds * 1000;
  if (windowMs > 0 && notification.digest) {
    const key = keyForLog(notification.digest.key);
    const held = holdForDigest(notification, {
      windowMs,
      scope: settings.webhooks.digestScope,
      send: relayDigest,
    });
    if (held) {
      log.debug("webhook held for digest", { service, key });
      return NextResponse.json({ ok: true, queued: true });
    }
    log.debug("webhook digest store full, relaying at once", { service, key });
  }

  const outcomes = await sendNotification(settings.alerts, notification, {
    at: Date.now(),
    timeZone: settings.timezone,
    timeFormat: settings.timeFormat,
    siteTitle: settings.title,
    options: reportOptions(settings.webhooks),
  });
  const integration = source.id ? { integration: source.id } : {};
  // Delivered only when a channel took it (#928): "delivered": true when
  // every channel failed told a sender's Test all was well.
  if (outcomes.includes("sent")) {
    log.info("webhook relayed", { service, ...integration });
    return NextResponse.json({ ok: true, delivered: true });
  }
  log.warn("webhook not delivered by any channel", { service, ...integration, outcomes: outcomes.join(", ") });
  // Still to go out: held for quiet hours, or kept to try again for an hour.
  const queued = outcomes.some((o) => o === "held" || o === "retrying" || o === "waiting");
  // A sender's Test fails when no channel could send it, so its Test button
  // says so; quiet hours don't hold one (#1398). A real event is still answered
  // 200: Sonarr and Radarr switch a notification off for a while after
  // errors, which would lose the events after it, and the channel's log
  // (Admin → Alerts) shows what went wrong.
  const couldnt = outcomes.every((o) => o === "failed" || o === "retrying" || o === "waiting");
  if (notification.report?.event === "Test" && couldnt) {
    return NextResponse.json(
      { ok: false, delivered: false, queued, error: "No alert channel could send it. Admin → Alerts shows why." },
      { status: 502 }
    );
  }
  return NextResponse.json({ ok: true, delivered: false, ...(queued ? { queued } : {}) });
}
