"use client";

import { useAdmin } from "../AdminContext";
import AdminPageFrame from "../AdminPageFrame";
import MonitoringSection from "../settings/MonitoringSection";
import AlertsManager from "../alerts/AlertsManager";

// Alerts (#589): the switch and how sure a failure has to be, then the
// channels as a list that edits in place. The status in the heading is the
// card's autosave; a channel saves from its own editor.
export default function AlertsPage({ edit, add }: { edit?: string; add?: string }) {
  const { draft } = useAdmin();
  return (
    <AdminPageFrame page="alerts" save={draft}>
      <MonitoringSection d={draft} only="alerts" />
      <AlertsManager initialEdit={edit} initialAdd={add} />
    </AdminPageFrame>
  );
}
