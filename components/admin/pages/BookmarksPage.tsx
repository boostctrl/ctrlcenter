"use client";

import { useAdmin } from "../AdminContext";
import AdminPageFrame from "../AdminPageFrame";
import BookmarksManager from "../bookmarks/BookmarksManager";

export default function BookmarksPage({ edit }: { edit?: string }) {
  const { items, groupsState, draft } = useAdmin();
  return (
    <AdminPageFrame page="bookmarks">
      <BookmarksManager items={items} groupsState={groupsState} widgets={draft.widgets} initialEdit={edit} />
    </AdminPageFrame>
  );
}
