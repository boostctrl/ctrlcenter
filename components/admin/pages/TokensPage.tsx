"use client";

import Link from "next/link";
import AdminPageFrame from "../AdminPageFrame";
import ApiTokens from "../ApiTokens";
import McpCard from "../McpCard";
import { useAdmin } from "../AdminContext";
import { Card } from "../ui";

export default function TokensPage() {
  // The MCP endpoint's switch (#547) saves with the settings.
  const { draft } = useAdmin();
  return (
    <AdminPageFrame page="tokens" save={draft} cards="one">
      <Card
        title="Every account's tokens"
        intro={
          <>
            Each account makes its own under{" "}
            <Link href="/you?section=tokens" className="underline underline-offset-2 hover:text-ink-80">
              You
            </Link>
            ; revoke any here.
          </>
        }
      >
        <ApiTokens all />
      </Card>
      <McpCard d={draft} />
    </AdminPageFrame>
  );
}
