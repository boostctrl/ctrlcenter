"use client";

import { useAdmin } from "../AdminContext";
import AdminPageFrame from "../AdminPageFrame";
import ThemesManager from "../themes/ThemesManager";

export default function ThemesPage({ edit }: { edit?: string }) {
  const { themesSave } = useAdmin();
  return (
    <AdminPageFrame page="themes" save={themesSave}>
      <ThemesManager initialEdit={edit} />
    </AdminPageFrame>
  );
}
