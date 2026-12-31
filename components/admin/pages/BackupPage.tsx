"use client";

import AdminPageFrame from "../AdminPageFrame";
import Backup from "../Backup";
import { useAdmin } from "../AdminContext";

export default function BackupPage() {
  // Whether what the importer brings in does anything yet (#739), and which of
  // it has had its password or key since (#1419).
  const { draft } = useAdmin();
  return (
    <AdminPageFrame page="backup" cards>
      <Backup checksOn={draft.settings.statusChecks} alertsOn={draft.settings.alerts.enabled} integrations={draft.integrations} />
    </AdminPageFrame>
  );
}
