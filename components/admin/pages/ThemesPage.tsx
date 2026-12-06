"use client";

import { useAdmin } from "../AdminContext";
import AdminPageFrame from "../AdminPageFrame";
import ThemesManager from "../themes/ThemesManager";

export default function ThemesPage({ edit, add }: { edit?: string; add?: string }) {
  const { themesSave } = useAdmin();
  return (
    <AdminPageFrame page="themes" save={themesSave}>
      <ThemesManager initialEdit={edit} initialAdd={add} />
    </AdminPageFrame>
  );
}
