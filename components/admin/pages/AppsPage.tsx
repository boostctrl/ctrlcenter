"use client";

import { useAdmin } from "../AdminContext";
import AdminPageFrame from "../AdminPageFrame";
import AppsManager from "../apps/AppsManager";

export default function AppsPage({ edit, section }: { edit?: string; section?: string }) {
  const { items, groupsState, draft } = useAdmin();
  return (
    <AdminPageFrame page="apps">
      <AppsManager
        items={items}
        groupsState={groupsState}
        statusChecksEnabled={draft.settings.statusChecks}
        statusInterval={draft.settings.statusInterval}
        widgets={draft.widgets}
        integrations={draft.integrations}
        initialEdit={edit}
        initialSection={section}
      />
    </AdminPageFrame>
  );
}
