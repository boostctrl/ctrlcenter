"use client";

import { useAdmin } from "../AdminContext";
import AdminPageFrame from "../AdminPageFrame";
import ThemesManager from "../ThemesManager";

export default function ThemesPage() {
  const { themes, themesSave } = useAdmin();
  return (
    <AdminPageFrame page="themes" save={themesSave}>
      <ThemesManager themes={themes} />
    </AdminPageFrame>
  );
}
