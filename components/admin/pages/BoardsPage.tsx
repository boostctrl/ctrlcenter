"use client";

import { allTags } from "@/lib/groups";
import { useAdmin } from "../AdminContext";
import AdminPageFrame, { CardGroup } from "../AdminPageFrame";
import LayoutSection from "../settings/LayoutSection";
import WidgetsSection from "../settings/WidgetsSection";

// The boards and how each is arranged, then what each widget on them shows:
// two Settings sections until #584, one page since. #588 turns the pair into
// one editor.
export default function BoardsPage() {
  const { draft, groupsState, items, themePacks } = useAdmin();
  return (
    <AdminPageFrame page="boards" save={draft}>
      <CardGroup title="Boards and layout">
        <LayoutSection d={draft} groupsState={groupsState} items={items} themePacks={themePacks} />
      </CardGroup>
      <CardGroup title="What each widget shows">
        <WidgetsSection d={draft} groups={groupsState.groups} tags={allTags(items.apps)} />
      </CardGroup>
    </AdminPageFrame>
  );
}
