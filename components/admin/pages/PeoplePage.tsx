"use client";

import AdminPageFrame from "../AdminPageFrame";
import PeopleManager from "../people/PeopleManager";

// Who can sign in (#590): accounts as rows that edit in place, and the
// groups they belong to.
export default function PeoplePage({ edit, section }: { edit?: string; section?: string }) {
  return (
    <AdminPageFrame page="people">
      <PeopleManager initialEdit={edit} initialSection={section} />
    </AdminPageFrame>
  );
}
