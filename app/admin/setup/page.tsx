import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { readConfigInternal, settingsForAdmin } from "@/lib/config";
import { requireAdminViewer } from "@/lib/api-auth";
import { resolveThemePacks } from "@/lib/theme";
import { needsSetup } from "@/lib/setup";
import { addressKey } from "@/lib/discovery";
import SetupWizard from "@/components/admin/SetupWizard";
import { ToastProvider } from "@/components/admin/Toast";
import { ConfirmProvider } from "@/components/admin/Confirm";

export const dynamic = "force-dynamic";

// Its own tab title (#770), not the dashboard's.
export const metadata: Metadata = { title: "Set up CtrlCenter" };

// The first-run setup (#304). Only while it's due: once finished or skipped
// (or once anything has been added), this goes to the admin page instead.
export default async function SetupPage() {
  const config = await readConfigInternal();
  const viewer = await requireAdminViewer("/admin/setup", config.auth);
  if (!needsSetup(config)) redirect("/admin");
  // The same toast and confirm hosts the admin dashboard has (#399): the
  // two-factor card reports through toasts, and the icon picker asks before
  // deleting an upload. The settings with placeholders for credentials, as
  // every admin page has them (#382): a started setup stays until it's
  // finished (#681), with the alert webhook its own step stored (#712).
  return (
    <ToastProvider>
      <ConfirmProvider>
        <SetupWizard
          settings={settingsForAdmin(config.settings)}
          packs={resolveThemePacks(config.themes)}
          twoFactorEnabled={viewer.account.totp.enabled}
          apps={config.apps.flatMap((app) => {
            const address = addressKey(app.url);
            return address === null ? [] : [{ name: app.name, address }];
          })}
        />
      </ConfirmProvider>
    </ToastProvider>
  );
}
