"use client";

import { useAdmin } from "../AdminContext";
import AdminPageFrame from "../AdminPageFrame";
import AnnouncementsSection from "../settings/AnnouncementsSection";

export default function AnnouncementsPage() {
  const { draft, monitored } = useAdmin();
  return (
    <AdminPageFrame page="announcements" save={draft} cards="two">
      <AnnouncementsSection d={draft} apps={monitored} />
    </AdminPageFrame>
  );
}
