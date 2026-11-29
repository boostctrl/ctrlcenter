"use client";

import { useAdmin } from "../AdminContext";
import AdminPageFrame from "../AdminPageFrame";
import MonitoringSection from "../settings/MonitoringSection";

export default function WebhooksPage() {
  const { draft, monitored } = useAdmin();
  return (
    <AdminPageFrame page="webhooks" save={draft} cards="one">
      <MonitoringSection d={draft} apps={monitored} only="webhooks" />
    </AdminPageFrame>
  );
}
