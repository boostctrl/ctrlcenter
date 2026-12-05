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
    <AdminPageFrame page="tokens" save={draft} cards>
      <Card
        title="Every account's tokens"
        intro={
          <>
            Admins make their own under{" "}
            <Link href="/account?section=tokens" className="underline underline-offset-2 hover:text-ink-80">
              You
            </Link>
            . A member&apos;s, made before tokens were an admin&apos;s, still work; revoke any here.
          </>
        }
      >
        <ApiTokens all />
      </Card>
      <McpCard d={draft} />
    </AdminPageFrame>
  );
}
