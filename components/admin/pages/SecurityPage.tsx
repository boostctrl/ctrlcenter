"use client";

import type { ChecklistRow } from "@/lib/security-checklist";
import { useAdmin } from "../AdminContext";
import AdminPageFrame from "../AdminPageFrame";
import SecuritySection from "../settings/SecuritySection";

export default function SecurityPage({ checklist }: { checklist: ChecklistRow[] }) {
  const { me } = useAdmin();
  return (
    <AdminPageFrame page="security" cards>
      <SecuritySection me={me} checklist={checklist} />
    </AdminPageFrame>
  );
}
