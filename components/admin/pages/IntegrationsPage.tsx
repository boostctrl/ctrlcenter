"use client";

import type { MonitorSnapshot } from "@/lib/monitor";
import AdminPageFrame from "../AdminPageFrame";
import IntegrationsManager from "../integrations/IntegrationsManager";

export default function IntegrationsPage({ snapshot, edit }: { snapshot: MonitorSnapshot; edit?: string }) {
  return (
    <AdminPageFrame page="integrations">
      <IntegrationsManager initial={snapshot} initialEdit={edit} />
    </AdminPageFrame>
  );
}
