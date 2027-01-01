import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAction } from "@/lib/services/guard";
import { invalidateService } from "@/lib/monitor";
import type { ResolvedIntegration } from "@/lib/services/resolve";
import {
  pauseTorrent,
  resumeTorrent,
  recheckTorrent,
  deleteTorrent,
  TORRENT_HASH_PATTERN,
} from "@/lib/services/qbittorrent";
import { approveRequest, approveRequestTo, declineRequest, requestMedia, type SeerrWent } from "@/lib/services/seerr";
import {
  startContainer,
  stopContainer,
  restartContainer,
  CONTAINER_ID_PATTERN,
} from "@/lib/services/portainer";
import { restartDockerContainer, startDockerContainer, stopDockerContainer } from "@/lib/services/docker";
import {
  UNRAID_CONTAINER_ID_PATTERN,
  restartUnraidContainer,
  startUnraidContainer,
  stopUnraidContainer,
} from "@/lib/services/unraid";
import { ServiceError } from "@/lib/services/http";
import { MAYBE_DONE, maybeDone } from "@/lib/service-errors";
import { log, hostOf, errorReason } from "@/lib/log";
import { requireRecentAuth } from "@/lib/reauth";
import { eventMeta, recordSecurityEvent } from "@/lib/security-events";

const DESTRUCTIVE: Partial<Record<string, string>> = {
  delete: "Deleting a download",
  decline: "Declining a request",
  stop: "Stopping a container",
  restart: "Restarting a container",
};

// The write-action data plane for the Monitor page (#201/#202/#203, #650): one POST
// dispatcher for every state-changing integration action. Admin-only twice over
// like the read routes (proxy prefix + the session re-check inside
// requireAction), plus the two write-only gates — the integration must be
// configured and have actions explicitly turned on (lib/services/guard.ts).
//
// The body names the integration (#300) and is a per-type discriminated
// union on `service`: distinct param shapes and verbs, so an explicit switch
// is clearer and more type-safe than a generic registry (unlike the uniform
// probes in /api/monitor/test). The guard only resolves an integration of the
// named type. The target ids go into the service's request — a Docker API
// path, qBittorrent's `hashes` selector — so each is held to its real shape
// (#379). Each action is logged host-only via lib/log.ts; credentials never
// appear.

const integration = z.string().min(1).max(64);
const bodySchema = z.discriminatedUnion("service", [
  z.object({
    integration,
    service: z.literal("qbittorrent"),
    action: z.enum(["pause", "resume", "recheck", "delete"]),
    hash: z.string().regex(TORRENT_HASH_PATTERN),
    // Only meaningful for delete; ignored otherwise. Defaults to keeping data.
    deleteFiles: z.boolean().optional(),
  }),
  z.object({
    integration,
    service: z.literal("seerr"),
    // Approve or decline a waiting request by its id; or ask for a title
    // from the command palette (#546) by its TMDB id.
    action: z.enum(["approve", "decline", "request"]),
    id: z.number().int().nonnegative().optional(),
    mediaType: z.enum(["movie", "tv"]).optional(),
    mediaId: z.number().int().positive().optional(),
    // Approved to a server and a quality profile of one's choosing (#985),
    // both or neither: Seerr's own ids, held to what it offers for the
    // request (approveRequestTo).
    server: z.number().int().nonnegative().optional(),
    profile: z.number().int().positive().optional(),
    // Or where the page said it goes (SeerrRequest's `to`): one that goes
    // elsewhere by now isn't sent there under that name.
    to: z.string().regex(/^(\d{1,9}:\d{0,9})?$/).optional(),
  }),
  z.object({
    integration,
    service: z.literal("portainer"),
    action: z.enum(["start", "stop", "restart"]),
    endpoint: z.number().int().positive(),
    container: z.string().regex(CONTAINER_ID_PATTERN),
  }),
  z.object({
    integration,
    service: z.literal("docker"),
    action: z.enum(["start", "stop", "restart"]),
    container: z.string().regex(CONTAINER_ID_PATTERN),
  }),
  // Unraid's containers (#1133), by the id its API gives them.
  z.object({
    integration,
    service: z.literal("unraid"),
    action: z.enum(["start", "stop", "restart"]),
    container: z.string().regex(UNRAID_CONTAINER_ID_PATTERN),
  }),
]);

type ActionBody = z.infer<typeof bodySchema>;

// Run one validated action with the integration's resolved credentials (the
// guard only resolved one of `body.service`'s type). An approved Seerr request
// comes back with where it went.
async function perform(body: ActionBody, c: ResolvedIntegration): Promise<SeerrWent | void> {
  switch (body.service) {
    case "qbittorrent": {
      if (body.action === "pause") return pauseTorrent(c, body.hash);
      if (body.action === "resume") return resumeTorrent(c, body.hash);
      if (body.action === "recheck") return recheckTorrent(c, body.hash);
      return deleteTorrent(c, body.hash, body.deleteFiles ?? false);
    }
    case "seerr": {
      if (body.action === "request") return requestMedia(c, body.mediaType!, body.mediaId!);
      if (body.action === "approve" && body.server !== undefined) return approveRequestTo(c, body.id!, { server: body.server, profile: body.profile! });
      if (body.action === "approve") return approveRequest(c, body.id!, body.to);
      return declineRequest(c, body.id!);
    }
    case "portainer": {
      if (body.action === "start")
        return startContainer(c, body.endpoint, body.container);
      if (body.action === "stop")
        return stopContainer(c, body.endpoint, body.container);
      return restartContainer(c, body.endpoint, body.container);
    }
    case "docker": {
      if (body.action === "start") return startDockerContainer(c, body.container);
      if (body.action === "stop") return stopDockerContainer(c, body.container);
      return restartDockerContainer(c, body.container);
    }
    case "unraid": {
      if (body.action === "start") return startUnraidContainer(c, body.container);
      if (body.action === "stop") return stopUnraidContainer(c, body.container);
      return restartUnraidContainer(c, body.container);
    }
  }
}

export async function POST(request: NextRequest) {
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Bad request" }, { status: 400 });
  }
  const body = parsed.data;
  // Each Seerr verb carries what it acts on.
  if (body.service === "seerr" && (body.action === "request" ? !body.mediaType || !body.mediaId : body.id === undefined)) {
    return NextResponse.json({ error: "Bad request" }, { status: 400 });
  }
  const chooses = body.service === "seerr" && (body.server !== undefined || body.profile !== undefined);
  if (chooses && (body.action !== "approve" || body.server === undefined || body.profile === undefined)) {
    return NextResponse.json({ error: "Bad request" }, { status: 400 });
  }

  const guard = await requireAction(request, body.integration, body.service);
  if (!guard.ok) {
    return NextResponse.json({ error: guard.error }, { status: guard.status });
  }
  // The destructive verbs also take a recent step-up confirmation (#366);
  // pause/resume, approve and start are reversible and pass on the session.
  const asks = DESTRUCTIVE[body.action];
  if (asks) {
    const recent = await requireRecentAuth(request, asks);
    if (!recent.ok) return recent.response;
  }

  const audit = (how = "") => recordSecurityEvent("action", eventMeta(request, guard.account), `${body.service} ${body.action} (${body.integration})${how}`);
  let went: SeerrWent | void;
  try {
    went = await perform(body, guard.cfg);
  } catch (e) {
    // What was asked for may have been done in part, or have been out of date
    // on the page: the next read is a fresh one.
    invalidateService(body.integration);
    // A ServiceError's message is written for the admin's eyes (short, no
    // internals); anything else is logged host-only and reported generically.
    if (!(e instanceof ServiceError)) {
      log.warn("integration action error", {
        integration: body.integration,
        service: body.service,
        action: body.action,
        reason: errorReason(e),
      });
    }
    const reason = e instanceof ServiceError ? e.message : "Action failed";
    // A container can take longer to stop than it's waited for, and is stopped
    // all the same. Seerr's own says which it is: it's asked again before one is.
    const unsure = !(e instanceof ServiceError) || (body.service === "seerr" ? reason === MAYBE_DONE : maybeDone(reason));
    if (unsure) await audit(", not confirmed");
    return NextResponse.json({ error: reason }, { status: 502 });
  }

  // Drop the cached snapshot so the card's refetch reflects the action at once
  // instead of serving stale data until the TTL lapses.
  invalidateService(body.integration);

  log.info("integration action", {
    integration: body.integration,
    service: body.service,
    action: body.action,
    host: hostOf(guard.cfg.url),
  });
  await audit();
  return NextResponse.json({ ok: true, ...(went ? { went } : {}) });
}
