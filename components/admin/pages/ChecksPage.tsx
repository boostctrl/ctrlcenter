"use client";

import { useAdmin } from "../AdminContext";
import AdminPageFrame from "../AdminPageFrame";
import MonitoringSection from "../settings/MonitoringSection";
import ChecksTable from "../checks/ChecksTable";
import { SavedAsTyped } from "../useAutosave";
import { usePushReadings } from "../apps/usePushReadings";
import { useAppStatuses } from "../apps/useAppStatuses";

// The status checks (#589): the switch and the site's defaults, then every
// app's check in one table. A row leads to that app's editor, which is still
// the one place a check is edited.
export default function ChecksPage() {
  const { draft, items } = useAdmin();
  const { statusChecks, statusInterval } = draft.settings;
  const { statuses, loaded } = useAppStatuses(statusChecks);
  const pushes = usePushReadings(statusChecks && items.apps.some((a) => a.monitor && a.checkType === "push"));
  return (
    <AdminPageFrame page="checks" save={draft}>
      <SavedAsTyped status={draft.status}>
        <MonitoringSection d={draft} only="checks" />
      </SavedAsTyped>
      <ChecksTable apps={items.apps} statuses={statuses} loaded={loaded} pushes={pushes} checksOn={statusChecks} siteInterval={statusInterval} />
    </AdminPageFrame>
  );
}
