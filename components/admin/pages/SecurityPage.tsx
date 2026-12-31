"use client";

import type { SecurityPageData } from "@/lib/security-page";
import { useAdmin } from "../AdminContext";
import AdminPageFrame from "../AdminPageFrame";
import SecuritySection from "../settings/SecuritySection";

export default function SecurityPage({ data }: { data: SecurityPageData }) {
  const { me } = useAdmin();
  return (
    <AdminPageFrame page="security" cards>
      <SecuritySection me={me} data={data} />
    </AdminPageFrame>
  );
}
