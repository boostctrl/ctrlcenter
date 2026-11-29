"use client";

import { useAdmin } from "../AdminContext";
import AdminPageFrame from "../AdminPageFrame";
import AppsManager from "../AppsManager";

export default function AppsPage() {
  const { items, groupsState, draft } = useAdmin();
  return (
    <AdminPageFrame page="apps">
      <AppsManager
        items={items}
        groupsState={groupsState}
        statusChecksEnabled={draft.settings.statusChecks}
        statusInterval={draft.settings.statusInterval}
      />
    </AdminPageFrame>
  );
}
