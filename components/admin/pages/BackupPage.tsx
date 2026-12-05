"use client";

import AdminPageFrame from "../AdminPageFrame";
import Backup from "../Backup";
import { useAdmin } from "../AdminContext";

export default function BackupPage() {
  // Whether what the importer brings in does anything yet (#739).
  const { draft } = useAdmin();
  return (
    <AdminPageFrame page="backup" cards>
      <Backup checksOn={draft.settings.statusChecks} alertsOn={draft.settings.alerts.enabled} />
    </AdminPageFrame>
  );
}
