"use client";

import { useAdmin } from "../AdminContext";
import AdminPageFrame from "../AdminPageFrame";
import WebhooksManager from "../webhooks/WebhooksManager";

export default function WebhooksPage() {
  const { draft } = useAdmin();
  return (
    <AdminPageFrame page="webhooks" save={draft} cards="one">
      <WebhooksManager d={draft} />
    </AdminPageFrame>
  );
}
