"use client";

import type { MonitorSnapshot } from "@/lib/monitor";
import { useAdmin } from "../AdminContext";
import AdminPageFrame from "../AdminPageFrame";
import IntegrationsManager, { type FoundConnection } from "../integrations/IntegrationsManager";

export default function IntegrationsPage({
  snapshot,
  edit,
  section,
  add,
  connect,
}: {
  snapshot: MonitorSnapshot;
  edit?: string;
  section?: string;
  add?: string;
  connect?: FoundConnection;
}) {
  // The status in the heading is for what saves outside an editor: a
  // service's place among the others, and the boards its tile is on (#588).
  const { draft } = useAdmin();
  return (
    <AdminPageFrame page="integrations" save={draft}>
      <IntegrationsManager initial={snapshot} initialEdit={edit} initialSection={section} initialAdd={add} connect={connect} />
    </AdminPageFrame>
  );
}
