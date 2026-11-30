"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { buttonClasses } from "@/lib/buttons";
import { apiErrorMessage } from "@/components/admin/apiError";
import { TextField, fieldLabelClasses } from "@/components/admin/ui";
import { SaveStatus, useAutosave } from "@/components/admin/useAutosave";

// An account's own profile (#581): the name it is shown by, which is its own
// to change, and the name it signs in with, which is fixed. The display name
// saves as it is typed, with Save now beside it, like the admin's pages.
export default function ProfileCard({ id, name: initial }: { id: string; name: string }) {
  const router = useRouter();
  const [name, setName] = useState(initial);
  const stored = useRef(initial);
  const { status, error, saveNow, canSaveNow } = useAutosave(name, async (next, opts) => {
    const res = await fetch("/api/account", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: next }),
      keepalive: opts?.keepalive,
    });
    if (!res.ok) throw new Error(apiErrorMessage(await res.json().catch(() => null), "Couldn't save your name"));
    stored.current = next.trim();
    // The page's "Signed in as" line, and the menus, are rendered on the server.
    router.refresh();
  });
  return (
    <>
      <TextField
        label="Display name"
        placeholder="How your name appears"
        maxLength={80}
        autoComplete="name"
        value={name}
        onChange={(e) => setName(e.target.value)}
        hint="Shown in place of your sign-in name. Leave it empty to show the sign-in name."
      />
      <div className="flex flex-col gap-1.5 text-sm">
        <span className={fieldLabelClasses}>Sign-in name</span>
        <span className="font-mono text-ink-80">{id}</span>
        <span className="text-xs text-ink-40">What you type to sign in. It can&apos;t be changed.</span>
      </div>
      <div className="flex min-h-8 items-center justify-between gap-3 text-xs">
        <span className="text-ink-50">{status === "idle" ? "Your name saves as you type" : <SaveStatus status={status} error={error} />}</span>
        <button type="button" onClick={saveNow} disabled={!canSaveNow} className={buttonClasses("ghost", "sm")}>
          Save now
        </button>
      </div>
    </>
  );
}
