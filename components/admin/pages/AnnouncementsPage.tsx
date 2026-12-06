"use client";

import AdminPageFrame from "../AdminPageFrame";
import AnnouncementsManager from "../announcements/AnnouncementsManager";

// The banner, the status page's announcements and its maintenance windows,
// as one list that edits in place (#589). Each saves from its own editor.
export default function AnnouncementsPage({ edit, add }: { edit?: string; add?: string }) {
  return (
    <AdminPageFrame page="announcements">
      <AnnouncementsManager initialEdit={edit} initialAdd={add} />
    </AdminPageFrame>
  );
}
