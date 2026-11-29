"use client";

import { useAdmin } from "../AdminContext";
import AdminPageFrame from "../AdminPageFrame";
import MonitoringSection from "../settings/MonitoringSection";

export default function AlertsPage() {
  const { draft, monitored } = useAdmin();
  return (
    <AdminPageFrame page="alerts" save={draft} cards="one">
      <MonitoringSection d={draft} apps={monitored} only="alerts" />
    </AdminPageFrame>
  );
}
