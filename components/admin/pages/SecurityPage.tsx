"use client";

import { useAdmin } from "../AdminContext";
import AdminPageFrame from "../AdminPageFrame";
import SecuritySection from "../settings/SecuritySection";

export default function SecurityPage() {
  const { twoFactorEnabled, changeTwoFactor } = useAdmin();
  return (
    <AdminPageFrame page="security" cards="two">
      <SecuritySection twoFactorEnabled={twoFactorEnabled} onTwoFactorChange={changeTwoFactor} />
    </AdminPageFrame>
  );
}
