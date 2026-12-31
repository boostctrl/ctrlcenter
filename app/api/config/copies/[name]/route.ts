import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { viewerOf } from "@/lib/api-auth";
import { noteChannelChanges } from "@/lib/channel-changes";
import { ChangedMeanwhileError, NotFoundError, previewCopy, readConfigInternal, restoreCopy, UnreadableCopyError } from "@/lib/config";
import { copyFromName } from "@/lib/config/copies";
import { NewerConfigError } from "@/lib/config-migrate";
import { formatInZone, normalizeIntlSpaces, timeOpts, withZone, zoneName, type TimeFormat } from "@/lib/datetime";
import { errorReason, log } from "@/lib/log";
import { requireRecentAuth } from "@/lib/reauth";
import { notifySecurityEvent } from "@/lib/security-alerts";
import { eventMeta, recordSecurityEvent } from "@/lib/security-events";

// One dated copy of config.yaml (#1413): what going back to it would change,
// by name and never by value, and going back to it. As with a backup
// (../../restore), that's for an admin, from this site's own pages, who
// confirmed it's them lately; the accounts and whatever else lets someone in
// stay as they are now (lib/config/going-back.ts).
type Params = { params: Promise<{ name: string }> };

// Which one, for Recent activity: in the site's zone, by name, as whoever
// reads it may be in another.
const words = (name: string, { timezone, timeFormat }: { timezone: string; timeFormat: TimeFormat }): string => {
  const c = copyFromName(name);
  if (!c) return name;
  const at = normalizeIntlSpaces(formatInZone(new Date(c.at), timezone, { month: "short", day: "numeric", year: "numeric", ...timeOpts(timeFormat) }));
  return `from ${withZone(at, zoneName(timezone))}, kept before ${{ save: "a save", import: "an import", upgrade: "an upgrade", restore: "going back" }[c.before]}`;
};

// Why there's nothing to go back to, or null for an error of another kind.
function refusal(e: unknown): NextResponse | null {
  const say = (error: string, status: number) => NextResponse.json({ error }, { status });
  if (e instanceof NotFoundError) return say("That version isn't there any more: only the last ten are kept.", 404);
  if (e instanceof UnreadableCopyError) return say("CtrlCenter can't read that version, so there's nothing to go back to in it.", 422);
  if (e instanceof NewerConfigError) return say("A newer CtrlCenter wrote that version, in a format this one doesn't know.", 422);
  if (e instanceof ChangedMeanwhileError) return say("The configuration changed meanwhile, so nothing was restored. Look at what would change again.", 409);
  return null;
}

export async function GET(request: NextRequest, { params }: Params) {
  const viewer = await viewerOf(request);
  if (!viewer?.isAdmin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    return NextResponse.json(await previewCopy((await params).name), { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    const refused = refusal(e);
    if (refused) return refused;
    throw e;
  }
}

// `seen`: which preview the admin said yes to.
const bodySchema = z.object({ seen: z.string().min(1).max(64) });
// A disk, or an account's share of one, with no room left.
const FULL = new Set(["ENOSPC", "EDQUOT"]);

export async function POST(request: NextRequest, { params }: Params) {
  const { auth } = await readConfigInternal();
  const viewer = await viewerOf(request, auth);
  if (!viewer?.isAdmin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const recent = await requireRecentAuth(request, auth);
  if (!recent.ok) return recent.response;

  const { name } = await params;
  let done: Awaited<ReturnType<typeof restoreCopy>>;
  try {
    done = await restoreCopy(name, parsed.data.seen);
  } catch (e) {
    const refused = refusal(e);
    if (refused) return refused;
    if (!FULL.has((e as NodeJS.ErrnoException).code ?? "")) throw e;
    log.error(`An earlier version of config.yaml wasn't restored, as the disk is full: ${errorReason(e)}`);
    return NextResponse.json({ error: "There's no room on the server's disk, so nothing was changed. Free some space, then try again." }, { status: 507 });
  }
  notifySecurityEvent(await recordSecurityEvent("copy.restored", eventMeta(request, viewer.account.id), words(name, done.config.settings)));
  // The channels as they were are told what this changed about them.
  await noteChannelChanges(request, viewer.account.id, done.config.settings, done.before.settings);
  return NextResponse.json({ ok: true, kept: done.kept });
}
