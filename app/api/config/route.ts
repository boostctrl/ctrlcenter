import { NextRequest, NextResponse } from "next/server";
import { viewerOf } from "@/lib/api-auth";
import { accountsForExport, readConfigInternal, stripAuth, stripExportSecrets } from "@/lib/config";
import { requireRecentAuth } from "@/lib/reauth";
import { exportOutageNotes, loadHistory } from "@/lib/status-history";
import { exportFontFiles, exportIcons, leftOutWords } from "@/lib/uploads";
import { notifySecurityEvent } from "@/lib/security-alerts";
import { eventMeta, recordSecurityEvent } from "@/lib/security-events";
import { accountsOf } from "@/lib/accounts";
import { exportAccountPrefs } from "@/lib/account-prefs";
import { exportMemberNotifications } from "@/lib/member-notifications";
import { exportTodoLists } from "@/lib/todo-lists";
import { readIgnored } from "@/lib/discovery-server";

// Admin-only: gated by the proxy matcher AND re-checked here, so a proxy
// bypass can't reach the export on its own. GET exports the config for
// backup; ./restore/route.ts puts one back, on an address of its own (#1338).
// The admin credential never crosses this boundary in either direction
// (stripAuth on the way out; replaceConfig keeps the instance's own auth on
// the way in) — a backup file shouldn't leak a password hash or be able to
// change/wipe the password.
//
// Uploaded icons are bundled into the export as base64 `uploads` entries and
// re-materialized on import, so a backup restored on a different instance
// keeps its custom icons (#72). Backups from before bundling simply lack the
// field and import as before. The fonts an admin uploaded (#825) ride the same
// way, as `fontFiles`; their names are the config's own `fonts`.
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
// restore doesn't bring every one of them back to the Apps page. What's on each
// to-do list card (#1438) rides along as `todoLists`, by the card's id.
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
    const recent = await requireRecentAuth(request, "Exporting with secrets", config.auth);
    if (!recent.ok) return recent.response;
    notifySecurityEvent(await recordSecurityEvent("export.secrets", eventMeta(request, viewer.account.id)));
  }
  const left: string[] = [];
  const uploads = await exportIcons(left);
  const fontFiles = await exportFontFiles(config.fonts.map((f) => f.id));
  await loadHistory();
  const outageNotes = exportOutageNotes();
  const accountPrefs = await exportAccountPrefs(accountsOf(config.auth).map((u) => u.id));
  const memberNotifications = await exportMemberNotifications(
    accountsOf(config.auth).map((u) => u.id),
    withSecrets
  );
  const discoveryIgnored = [...(await readIgnored())];
  const todoLists = await exportTodoLists(config.widgets.flatMap((w) => (w.type === "todo" ? [w.id] : [])));
  const body = {
    ...(withSecrets ? stripAuth(config) : stripExportSecrets(stripAuth(config))),
    // The accounts (#423): whole with secrets, the roster without; and the
    // groups list (#505), and the permission sets (#1183), which hold no secret:
    // an empty one says each is its default, for a restore to put that back.
    auth: {
      users: accountsForExport(config.auth, withSecrets),
      groups: config.auth.groups,
      permissions: config.auth.permissions ?? {},
    },
    ...(uploads.length > 0 ? { uploads } : {}),
    ...(fontFiles.length > 0 ? { fontFiles } : {}),
    ...(outageNotes.length > 0 ? { outageNotes } : {}),
    ...(Object.keys(accountPrefs).length > 0 ? { accountPrefs } : {}),
    ...(Object.keys(memberNotifications).length > 0 ? { memberNotifications } : {}),
    ...(discoveryIgnored.length > 0 ? { discoveryIgnored } : {}),
    ...(Object.keys(todoLists).length > 0 ? { todoLists } : {}),
    // Which of the two kinds of file it is, for whoever imports it: they were
    // alike until one was needed.
    withSecrets,
  };
  return NextResponse.json(body, {
    headers: {
      "Content-Disposition": `attachment; filename="ctrlcenter-config-${new Date().toISOString().slice(0, 10)}${withSecrets ? "-with-secrets" : ""}.json"`,
      // Beside the file, not in it: what it hasn't got, for the page to say.
      ...(left.length > 0 ? { "X-Left-Out": encodeURIComponent(leftOutWords(left)) } : {}),
    },
  });
}
