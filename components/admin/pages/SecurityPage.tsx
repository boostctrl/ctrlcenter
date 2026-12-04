"use client";

import { useAdmin } from "../AdminContext";
import AdminPageFrame from "../AdminPageFrame";
import SecuritySection from "../settings/SecuritySection";

export default function SecurityPage() {
  const { me } = useAdmin();
  return (
    <AdminPageFrame page="security" cards>
      <SecuritySection me={me} />
    </AdminPageFrame>
  );
}
