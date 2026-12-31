import type { ReactNode } from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import {
  integrationsForAdmin,
  readConfigInternal,
  readConfigSettled,
  readUpgradeNotice,
  settingsForAdmin,
  widgetForAdmin,
} from "@/lib/config";
import { accountGroups } from "@/lib/account-groups";
import { setsOf } from "@/lib/permissions";
import { needsSetup } from "@/lib/setup";
import { mayRunActions } from "@/lib/accounts";
import { readPublicConfig, requireAdminViewer } from "@/lib/api-auth";
import { ADMIN_HOME } from "@/lib/admin-nav";
import { overviewForRequest } from "@/lib/admin-overview-server";
import AdminShell from "@/components/admin/AdminShell";
import SiteBar from "@/components/site-bar/SiteBar";

export const dynamic = "force-dynamic";

// The admin's frame (#584): every page under it shares one sidebar and one
// copy of what they edit (AdminShell), read here once. A layout stays mounted
// while its pages change, which is what keeps an app added on one page there
// on the next, and an edit still saving after a look elsewhere (#317, #398).
//
// It is not re-rendered on a move between its pages, so it is not the gate:
// each page calls requireAdminPage itself. The check here covers what the
// layout hands its client tree, the full settings among it.
export default async function AdminLayout({ children }: { children: ReactNode }) {
  const config = await readConfigInternal();
  // The proxy records the address asked for, so signing in returns to it.
  const here = (await headers()).get("x-pathname") ?? ADMIN_HOME;
  const viewer = await requireAdminViewer(here, config.auth);
  // A fresh install starts with the first-run setup (#304).
  if (needsSetup(config)) redirect("/admin/setup");
  // The one-time "upgraded to 3.0" banner (#306), until dismissed.
  const upgradeNotice = await readUpgradeNotice();
  const overview = await overviewForRequest();
  // The site bar every other page has (#669), with the admin's own search.
  const site = await readPublicConfig();
  // What the pages edit, read last. A reload straight after an edit asks for
  // this page in the moment its save goes out (useItemEditor, useAutosave),
  // and drawn first, it had the old values, which the next edit stored again.
  const edited = await readConfigSettled();

  return (
    <AdminShell
      initial={{
        apps: edited.apps,
        bookmarks: edited.bookmarks,
        // Credentials stay on the server (#382): the forms get placeholders.
        settings: settingsForAdmin(edited.settings),
        widgets: edited.widgets.map(widgetForAdmin),
        boards: edited.boards,
        groups: edited.groups,
        integrations: integrationsForAdmin(edited.integrations),
        themes: edited.themes,
        // Whether this admin may run dashboard actions: their own second
        // factor (#1089), not the founding admin's. Only the boolean crosses
        // to the client, never a secret (#198).
        twoFactorEnabled: mayRunActions(viewer.account, viewer.session),
        me: { twoFactor: viewer.account.totp.enabled, passkeys: viewer.account.passkeys.length, twoFactorRequired: viewer.account.requireTwoFactor },
        // What needs attention (#591), for the sidebar's counts.
        overview,
        // What each permission set gives (#1183).
        permissions: setsOf(edited),
        // By name, for the search (#1536).
        accountGroups: accountGroups(edited),
      }}
      account={{ id: viewer.account.id, name: viewer.account.name }}
      upgradeNotice={upgradeNotice}
      siteBar={<SiteBar site={site} current="admin" here={here} />}
    >
      {children}
    </AdminShell>
  );
}
