import { NextRequest, NextResponse } from "next/server";
import { viewerOf } from "@/lib/api-auth";
import { noteChannelChanges } from "@/lib/channel-changes";
import { readConfigInternal, replaceConfig } from "@/lib/config";
import { requireRecentAuth } from "@/lib/reauth";
import { migrateConfig, NewerConfigError } from "@/lib/config-migrate";
import { bundledOutageNotesSchema, configSchema, importListError, type AuthConfig, type Settings, type WidgetInstance } from "@/lib/schema";
import { flush, importOutageNotes, loadHistory } from "@/lib/status-history";
import { isBackup, NOT_A_BACKUP } from "@/lib/backup-file";
import { bundledIconsProblem, leftOutWords, sanitizeBundledFonts, sanitizeBundledIcons, writeBundledFiles } from "@/lib/uploads";
import { accountsOf } from "@/lib/accounts";
import { instanceLabels } from "@/lib/widgets/labels";
import { importAccountPrefs, parseBundledPrefs, pruneAccountPrefs } from "@/lib/account-prefs";
import { importMemberNotifications, parseBundledNotifications, pruneMemberNotifications } from "@/lib/member-notifications";
import { parseBundledIgnored, replaceIgnored } from "@/lib/discovery-server";
import { importTodoLists, keepTodoLists, parseBundledTodoLists, pruneTodoLists } from "@/lib/todo-lists";
import { andList } from "@/lib/format";
import { errorReason, log } from "@/lib/log";
import { noteUnreadable } from "@/lib/unreadable-config";

// Puts a backup back: the file ../route.ts exports replaces the config, once
// all of it has been checked.
//
// The one address the proxy leaves alone (proxy.ts, its matcher), and the
// reason it's apart from the export (#1338): Next keeps a copy of a request's
// body for the proxy, 10 MB of it at most, and hands the route no more than
// that, so a backup with a few wallpapers arrived cut short. Nothing stands in
// front of the checks here, then: an admin, from this site's own pages, who
// confirmed it's them lately, before any of the file is looked at.
export const dynamic = "force-dynamic";

// The feed cards that came back with no address: a backup without secrets
// leaves the addresses blank, and one whose card is gone here has none to
// take them from. "" when there's none.
function feedsLeftBlank(widgets: WidgetInstance[]): string {
  const labels = instanceLabels(widgets);
  const blank = widgets.filter((w) => w.type === "feed" && w.urls.length > 0 && w.urls.every((u) => u === "")).map((w) => labels[w.id]);
  if (blank.length === 0) return "";
  return `${blank.length === 1 ? "A feed card" : `${blank.length} feed cards`} came back without addresses, as the backup leaves them out: ${blank.join(", ")}. Enter them again under Boards & widgets.`;
}

// What the backup has at another address than here, whose passwords weren't
// put in for it. "" when there's none.
const movedWords = (moved: string[]): string =>
  moved.length === 0 ? "" : `The file has ${andList(moved)} at another address than here, so ${moved.length === 1 ? "its stored password wasn't" : "their stored passwords weren't"} put in. Enter ${moved.length === 1 ? "it" : "them"} again where ${moved.length === 1 ? "it's" : "each is"} set up.`;

// A disk, or an account's share of one, with no room left.
const FULL = new Set(["ENOSPC", "EDQUOT"]);

// Lets an admin's upload finish, a piece at a time and none of it kept: a
// browser may show no answer until the file has gone, and this one asks them
// to confirm it's them.
async function letFinish(request: NextRequest) {
  const reader = request.body?.getReader();
  try {
    while (reader && !(await reader.read()).done);
  } catch {
    // They left.
  }
}

export async function POST(request: NextRequest) {
  let auth: AuthConfig;
  let before: Settings;
  try {
    ({ auth, settings: before } = await readConfigInternal());
  } catch (e) {
    // What the proxy would have said, and as seldom in the log (#264).
    await noteUnreadable(e);
    return NextResponse.json({ error: "The configuration couldn't be read" }, { status: 503 });
  }
  const viewer = await viewerOf(request, auth);
  if (!viewer?.isAdmin) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  // Step-up (#366): a restore replaces everything, credentials included.
  const recent = await requireRecentAuth(request, "Restoring a backup", auth);
  if (!recent.ok) {
    await letFinish(request);
    return recent.response;
  }
  // Only now is any of the file looked at.
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "That file didn't arrive whole, so nothing was changed. Try again, and if a reverse proxy is in front of CtrlCenter, check how large a request it lets through." },
      { status: 400 }
    );
  }
  if (!isBackup(body)) return NextResponse.json({ error: NOT_A_BACKUP }, { status: 400 });
  // Upgrade a pre-2.0 backup BEFORE validating: zod strips keys it doesn't
  // know, so parsing the raw body first would silently launder the legacy
  // fields (single feed url, width/spaceBelow rows, 12-column spans) out of
  // the file instead of migrating them.
  let migrated: unknown;
  try {
    migrated = migrateConfig(body).value;
  } catch (error) {
    // A backup from a newer release (#288): say so rather than "invalid".
    if (error instanceof NewerConfigError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    throw error;
  }
  const parsed = configSchema.safeParse(migrated);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "That doesn't look like a valid ctrlcenter config file." },
      { status: 400 }
    );
  }
  // The lists the schema reads leniently (#403): a row this file would lose,
  // or a list past a cap, is refused with the reason rather than imported
  // without it.
  const listError = importListError(migrated);
  if (listError) {
    return NextResponse.json({ error: listError }, { status: 400 });
  }
  // Bundled icons ride beside the config fields (the schema ignores the extra
  // key). Validate them before replacing anything so a bad file is rejected
  // whole instead of half-applied.
  const { uploads } = body as Record<string, unknown>;
  const tooMany = bundledIconsProblem(uploads);
  if (tooMany) return NextResponse.json({ error: tooMany }, { status: 400 });
  const left: string[] = [];
  const icons = sanitizeBundledIcons(uploads, left);
  if (icons === null) {
    return NextResponse.json(
      { error: "The icons bundled in that file are invalid." },
      { status: 400 }
    );
  }
  const fontFiles = await sanitizeBundledFonts((body as Record<string, unknown>).fontFiles, parsed.data.fonts);
  if ("error" in fontFiles) return NextResponse.json({ error: fontFiles.error }, { status: 400 });
  const rawNotes = (body as Record<string, unknown>).outageNotes;
  const notes = bundledOutageNotesSchema.safeParse(rawNotes ?? []);
  if (!notes.success) {
    return NextResponse.json(
      { error: "The incident notes bundled in that file are invalid." },
      { status: 400 }
    );
  }
  const prefs = parseBundledPrefs((body as Record<string, unknown>).accountPrefs);
  if (prefs === null) {
    return NextResponse.json(
      { error: "The account preferences bundled in that file are invalid." },
      { status: 400 }
    );
  }
  const memberNotifications = parseBundledNotifications((body as Record<string, unknown>).memberNotifications);
  if (memberNotifications === null) {
    return NextResponse.json(
      { error: "The notification choices bundled in that file are invalid." },
      { status: 400 }
    );
  }
  const rawIgnored = (body as Record<string, unknown>).discoveryIgnored;
  const ignored = rawIgnored === undefined ? undefined : parseBundledIgnored(rawIgnored);
  if (ignored === null) {
    return NextResponse.json(
      { error: "The ignored services bundled in that file are invalid." },
      { status: 400 }
    );
  }
  const todoLists = parseBundledTodoLists((body as Record<string, unknown>).todoLists);
  if (todoLists === null) {
    return NextResponse.json({ error: "The to-do lists bundled in that file are invalid." }, { status: 400 });
  }
  // The files first: with no room for them on the disk, or for the config
  // after them, nothing is replaced and nothing stays behind.
  let config: Awaited<ReturnType<typeof replaceConfig>>;
  let keptLists: boolean;
  const moved: string[] = [];
  try {
    const undo = await writeBundledFiles(fontFiles.fonts, icons);
    try {
      // As they are, before the ones it brings: replaceConfig keeps the
      // config's own copy.
      keptLists = await keepTodoLists();
      config = await replaceConfig(parsed.data, moved);
    } catch (e) {
      await undo();
      throw e;
    }
  } catch (e) {
    if (!FULL.has((e as NodeJS.ErrnoException).code ?? "")) throw e;
    log.error(`A backup wasn't restored, as the disk is full: ${errorReason(e)}`);
    return NextResponse.json({ error: "There's no room on the server's disk for that backup, so nothing was changed. Free some space, then import it again." }, { status: 507 });
  }
  // The channels as they were are told what the file changed about them.
  await noteChannelChanges(request, viewer.account.id, config.settings, before);
  const ids = accountsOf(config.auth).map((u) => u.id);
  await importAccountPrefs(prefs, ids);
  // An account the file doesn't have takes its preferences with it (#654).
  await pruneAccountPrefs(ids);
  await pruneMemberNotifications(ids);
  await importMemberNotifications(memberNotifications, ids);
  if (ignored) await replaceIgnored(ignored);
  const lists = config.widgets.flatMap((w) => (w.type === "todo" ? [w.id] : []));
  await pruneTodoLists(lists);
  await importTodoLists(todoLists, lists);
  if (notes.data.length > 0) {
    await loadHistory();
    importOutageNotes(notes.data);
    await flush();
  }
  const leftOut = [leftOutWords(left), feedsLeftBlank(config.widgets), movedWords(moved)].filter(Boolean).join(" ");
  return NextResponse.json({ ok: true, ...(leftOut ? { leftOut } : {}), ...(keptLists ? { keptLists } : {}) });
}
