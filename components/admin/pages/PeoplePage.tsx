"use client";

import AdminPageFrame from "../AdminPageFrame";
import PeopleManager, { type View } from "../people/PeopleManager";

// Who can sign in (#590): accounts as rows that edit in place, the groups
// they belong to, and what each kind of person sees (#1183).
export default function PeoplePage({ edit, section, add, view }: { edit?: string; section?: string; add?: string; view?: View }) {
  return (
    <AdminPageFrame page="people">
      <PeopleManager initialEdit={edit} initialSection={section} initialAdd={add} initialView={view} />
    </AdminPageFrame>
  );
}
