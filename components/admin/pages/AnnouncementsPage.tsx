"use client";

import AdminPageFrame from "../AdminPageFrame";
import AnnouncementsManager from "../announcements/AnnouncementsManager";

// The banner, the status page's announcements and its maintenance windows,
// as one list that edits in place (#589). Each saves from its own editor.
export default function AnnouncementsPage({ edit, add, about }: { edit?: string; add?: string; about?: { app: string; since: number } }) {
  return (
    <AdminPageFrame page="announcements">
      <AnnouncementsManager initialEdit={edit} initialAdd={add} about={about} />
    </AdminPageFrame>
  );
}
