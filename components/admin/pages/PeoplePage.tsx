"use client";

import AdminPageFrame from "../AdminPageFrame";
import UsersSection from "../settings/UsersSection";

export default function PeoplePage() {
  return (
    <AdminPageFrame page="people" cards="two">
      <UsersSection />
    </AdminPageFrame>
  );
}
