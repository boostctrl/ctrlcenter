"use client";

import { useAdmin } from "../AdminContext";
import AdminPageFrame from "../AdminPageFrame";
import AppsManager from "../apps/AppsManager";

export default function AppsPage({ edit, section, add, filter }: { edit?: string; section?: string; add?: string; filter?: string }) {
  const { items, groupsState, draft, permissions } = useAdmin();
  return (
    <AdminPageFrame page="apps">
      <AppsManager
        items={items}
        groupsState={groupsState}
        statusChecksEnabled={draft.settings.statusChecks}
        statusInterval={draft.settings.statusInterval}
        // Members' notifications wait for the same checks as the channels'.
        confirmations={draft.alerts.enabled || draft.alerts.members.enabled ? draft.alerts.confirmations : null}
        widgets={draft.widgets}
        boards={draft.boards}
        integrations={draft.integrations}
        permissions={permissions}
        initialEdit={edit}
        initialSection={section}
        initialAdd={add}
        initialFilter={filter}
      />
    </AdminPageFrame>
  );
}
