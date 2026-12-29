"use client";

import Link from "next/link";
import { Hint, SelectField, TextField } from "../../ui";
import { TILE_VISIBILITIES } from "@/lib/schema";
import { onEachBoard, type InstanceEditorProps } from "./index";

type Audience = (typeof TILE_VISIBILITIES)[number];
const AUDIENCES: Record<Audience, { label: string; says: string }> = {
  admin: { label: "Admins only", says: "Only admins get this card, with every app and integration, the worst of what’s wrong with each and how much more there is." },
  members: { label: "Members", says: "Anyone signed in gets this card, with the apps they see and the integrations whose tile or figures they get. It tells them no more than those do, where an admin’s has everything." },
  public: { label: "Everyone", says: "Everyone gets this card, with the apps they see and the integrations whose tile or figures they get. It tells them no more than those do, where an admin’s has everything." },
};
const link = "underline underline-offset-2 hover:text-ink-80";

// A Needs a look card's fields in its editor (Admin → Boards & widgets)
// (#1230). What's worth a look is each check's and integration's to say.
export default function AttentionSettings({ w, onChange, boards, checksOn = true }: InstanceEditorProps<"attention">) {
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label="Card title" placeholder="Needs a look" maxLength={60} value={w.title} onChange={(e) => onChange({ title: e.target.value })} />
        <SelectField label="Who sees it" value={w.visibility} onChange={(e) => onChange({ visibility: e.target.value as Audience })}>
          {TILE_VISIBILITIES.map((v) => (
            <option key={v} value={v}>
              {AUDIENCES[v].label}
            </option>
          ))}
        </SelectField>
      </div>
      <Hint>
        {AUDIENCES[w.visibility].says}
        {onEachBoard(boards)}
      </Hint>
      <Hint>
        It lists what{" "}
        <Link href="/admin/integrations" className={link}>
          Integrations
        </Link>{" "}
        has in red or amber, and{" "}
        {checksOn ? (
          "the apps that are down or need a look"
        ) : (
          <>
            the apps too, once{" "}
            <Link href="/admin/checks" className={link}>
              status checks
            </Link>{" "}
            are on
          </>
        )}
        .
      </Hint>
    </>
  );
}
