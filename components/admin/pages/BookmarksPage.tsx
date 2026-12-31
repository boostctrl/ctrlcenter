"use client";

import { useAdmin } from "../AdminContext";
import AdminPageFrame from "../AdminPageFrame";
import BookmarksManager from "../bookmarks/BookmarksManager";

export default function BookmarksPage({ edit, add, filter }: { edit?: string; add?: string; filter?: string }) {
  const { items, groupsState, draft } = useAdmin();
  return (
    <AdminPageFrame page="bookmarks">
      <BookmarksManager items={items} groupsState={groupsState} widgets={draft.widgets} boards={draft.boards} initialEdit={edit} initialAdd={add} initialFilter={filter} />
    </AdminPageFrame>
  );
}
