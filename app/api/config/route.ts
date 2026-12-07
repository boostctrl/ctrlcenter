import { NextRequest, NextResponse } from "next/server";
import { isAdminRequest, viewerOf } from "@/lib/api-auth";
import { accountsForExport, readConfigInternal, replaceConfig, stripAuth, stripExportSecrets } from "@/lib/config";
import { requireRecentAuth } from "@/lib/reauth";
import { migrateConfig, NewerConfigError } from "@/lib/config-migrate";
import { bundledOutageNotesSchema, configSchema, importListError } from "@/lib/schema";
import { exportOutageNotes, flush, importOutageNotes, loadHistory } from "@/lib/status-history";
import {
  exportIcons,
  sanitizeBundledIcons,
  writeBundledIcons,
} from "@/lib/uploads";
import { eventMeta, recordSecurityEvent } from "@/lib/security-events";
import { accountsOf } from "@/lib/accounts";
import { exportAccountPrefs, importAccountPrefs, parseBundledPrefs, pruneAccountPrefs } from "@/lib/account-prefs";
import {
  exportMemberNotifications,
  importMemberNotifications,
  parseBundledNotifications,
  pruneMemberNotifications,
} from "@/lib/member-notifications";
import { parseBundledIgnored, readIgnored, replaceIgnored } from "@/lib/discovery-server";

// Admin-only: gated by the proxy matcher AND re-checked here, so a proxy
// bypass can't reach the export or the import on its own. GET exports the
// config for backup; POST imports/replaces it after validation. The admin
// credential never crosses this boundary in either direction (stripAuth on the
// way out; replaceConfig keeps the instance's own auth on the way in) — a
// backup file shouldn't leak a password hash or be able to change/wipe the
// password.
//
// Uploaded icons are bundled into the export as base64 `uploads` entries and
// re-materialized on import, so a backup restored on a different instance
// keeps its custom icons (#72). Backups from before bundling simply lack the
// field and import as before.
//
// Outage incident notes (#176) live with the uptime history, not the config,
// so they ride along the same way, as `outageNotes`: each recorded outage that
// carries a note (#309). The rest of the history rebuilds on its own.
//
// Each account's own preferences (#637) ride along as `accountPrefs`, by
// account id, and are put back for the accounts the instance has; and so do
// its notification choices (#635), as `memberNotifications` (#724), with
// its email address only when secrets are included.
//
// The services found that the admin ignored (#663) ride along as
// `discoveryIgnored`, and a file that has them replaces the list here, so a
// restore doesn't bring every one of them back to the Apps page.
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const config = await readConfigInternal();
  const viewer = await viewerOf(request, config.auth);
  if (!viewer?.isAdmin) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  // Secrets stay out of a backup unless asked for (#366): `?secrets=1`
  // includes the integration credentials and the other stored secrets, and
  // takes a recent step-up confirmation.
  const withSecrets = request.nextUrl.searchParams.get("secrets") === "1";
  if (withSecrets) {
    const recent = await requireRecentAuth(request, config.auth);
    if (!recent.ok) return recent.response;
    await recordSecurityEvent("export.secrets", eventMeta(request, viewer.account.id));
  }
  const uploads = await exportIcons();
  await loadHistory();
  const outageNotes = exportOutageNotes();
  const accountPrefs = await exportAccountPrefs(accountsOf(config.auth).map((u) => u.id));
  const memberNotifications = await exportMemberNotifications(
    accountsOf(config.auth).map((u) => u.id),
    withSecrets
  );
  const discoveryIgnored = [...(await readIgnored())];
  const body = {
    ...(withSecrets ? stripAuth(config) : stripExportSecrets(stripAuth(config))),
    // The accounts (#423): whole with secrets, the roster without; and the
    // groups list (#505), which holds no secret.
    auth: { users: accountsForExport(config.auth, withSecrets), groups: config.auth.groups },
    ...(uploads.length > 0 ? { uploads } : {}),
    ...(outageNotes.length > 0 ? { outageNotes } : {}),
    ...(Object.keys(accountPrefs).length > 0 ? { accountPrefs } : {}),
    ...(Object.keys(memberNotifications).length > 0 ? { memberNotifications } : {}),
    ...(discoveryIgnored.length > 0 ? { discoveryIgnored } : {}),
  };
  return NextResponse.json(body, {
    headers: {
      "Content-Disposition": `attachment; filename="ctrlcenter-config-${new Date().toISOString().slice(0, 10)}.json"`,
    },
  });
}

export async function POST(request: NextRequest) {
  if (!(await isAdminRequest(request))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  // Step-up (#366): a restore replaces everything, credentials included.
  const recent = await requireRecentAuth(request);
  if (!recent.ok) return recent.response;
  const body = await request.json().catch(() => null);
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
  const icons = sanitizeBundledIcons(
    (body as Record<string, unknown>).uploads
  );
  if (icons === null) {
    return NextResponse.json(
      { error: "The icons bundled in that file are invalid." },
      { status: 400 }
    );
  }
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
  const config = await replaceConfig(parsed.data);
  await writeBundledIcons(icons);
  const ids = accountsOf(config.auth).map((u) => u.id);
  await importAccountPrefs(prefs, ids);
  // An account the file doesn't have takes its preferences with it (#654).
  await pruneAccountPrefs(ids);
  await pruneMemberNotifications(ids);
  await importMemberNotifications(memberNotifications, ids);
  if (ignored) await replaceIgnored(ignored);
  if (notes.data.length > 0) {
    await loadHistory();
    importOutageNotes(notes.data);
    await flush();
  }
  return NextResponse.json(stripAuth(config));
}
