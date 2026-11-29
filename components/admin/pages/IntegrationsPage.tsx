"use client";

import type { MonitorSnapshot } from "@/lib/monitor";
import MonitorDashboard from "@/components/monitor/MonitorDashboard";
import { useAdmin } from "../AdminContext";
import AdminPageFrame, { CardGroup } from "../AdminPageFrame";
import IntegrationsSection from "../settings/IntegrationsSection";

// Each service live, then how each is connected: the Monitor page and the
// Integrations settings section until #584, which were two places for one
// subject. #586 folds each connection's settings into its own page.
export default function IntegrationsPage({ snapshot }: { snapshot: MonitorSnapshot }) {
  const { draft, twoFactorEnabled } = useAdmin();
  return (
    <AdminPageFrame page="integrations" save={draft}>
      <MonitorDashboard initial={snapshot} />
      <CardGroup title="Connections">
        <IntegrationsSection d={draft} twoFactorEnabled={twoFactorEnabled} />
      </CardGroup>
    </AdminPageFrame>
  );
}
