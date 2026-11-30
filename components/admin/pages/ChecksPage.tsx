"use client";

import { useAdmin } from "../AdminContext";
import AdminPageFrame from "../AdminPageFrame";
import MonitoringSection from "../settings/MonitoringSection";
import ChecksTable from "../checks/ChecksTable";
import { useAppStatuses } from "../apps/useAppStatuses";

// The status checks (#589): the switch and the site's defaults, then every
// app's check in one table. A row leads to that app's editor, which is still
// the one place a check is edited.
export default function ChecksPage() {
  const { draft, items } = useAdmin();
  const { statusChecks, statusInterval } = draft.settings;
  const statuses = useAppStatuses(statusChecks);
  return (
    <AdminPageFrame page="checks" save={draft}>
      <div className="flex max-w-3xl flex-col gap-4">
        <MonitoringSection d={draft} only="checks" />
      </div>
      <ChecksTable apps={items.apps} statuses={statuses} checksOn={statusChecks} siteInterval={statusInterval} />
    </AdminPageFrame>
  );
}
