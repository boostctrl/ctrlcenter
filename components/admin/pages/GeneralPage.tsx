"use client";

import { useAdmin } from "../AdminContext";
import AdminPageFrame from "../AdminPageFrame";
import GeneralSection from "../settings/GeneralSection";

export default function GeneralPage() {
  const { draft, themePacks } = useAdmin();
  return (
    <AdminPageFrame page="general" save={draft} cards="one">
      <GeneralSection d={draft} themePacks={themePacks} only="site" />
    </AdminPageFrame>
  );
}
