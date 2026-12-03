"use client";

import Link from "next/link";
import AdminPageFrame from "../AdminPageFrame";
import ApiTokens from "../ApiTokens";
import { Card } from "../ui";

export default function TokensPage() {
  return (
    <AdminPageFrame page="tokens" cards="one">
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
    </AdminPageFrame>
  );
}
