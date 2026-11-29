"use client";

import AdminPageFrame from "../AdminPageFrame";
import Backup from "../Backup";

export default function BackupPage() {
  return (
    <AdminPageFrame page="backup" cards="two">
      <Backup />
    </AdminPageFrame>
  );
}
