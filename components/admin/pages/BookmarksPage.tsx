"use client";

import { useAdmin } from "../AdminContext";
import AdminPageFrame from "../AdminPageFrame";
import BookmarksManager from "../BookmarksManager";

export default function BookmarksPage() {
  const { items, groupsState } = useAdmin();
  return (
    <AdminPageFrame page="bookmarks">
      <BookmarksManager items={items} groupsState={groupsState} />
    </AdminPageFrame>
  );
}
