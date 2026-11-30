"use client";

import { useAdmin } from "../AdminContext";
import AdminPageFrame from "../AdminPageFrame";
import MonitoringSection from "../settings/MonitoringSection";
import AlertsManager from "../alerts/AlertsManager";

// Alerts (#589): the switch and how sure a failure has to be, then the
// channels as a list that edits in place. The status in the heading is the
// card's autosave; a channel saves from its own editor.
export default function AlertsPage({ edit }: { edit?: string }) {
  const { draft } = useAdmin();
  return (
    <AdminPageFrame page="alerts" save={draft}>
      <div className="flex max-w-3xl flex-col gap-4">
        <MonitoringSection d={draft} only="alerts" />
      </div>
      <AlertsManager initialEdit={edit} />
    </AdminPageFrame>
  );
}
