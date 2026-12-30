"use client";

import Link from "next/link";
import { Hint, SelectField, TextField } from "../../ui";
import { CARD_AUDIENCES } from "@/lib/schema";
import { setsOf, type ResolvedSets } from "@/lib/permissions";
import { onEachBoard, type InstanceEditorProps } from "./index";

type Audience = (typeof CARD_AUDIENCES)[number];
const LABELS: Record<Audience, string> = { admin: "Admins only", members: "Members", public: "Everyone" };
const DEFAULTS = setsOf({ auth: {}, settings: { media: { who: "members" } } });

// Who gets the card, and what's on theirs: an integration's line is of a tile
// or figures they get, which takes Counts and states (#1183). It said they
// got them with that taken from everyone (#1490).
export function attentionWords(who: Audience, sets: ResolvedSets): string {
  if (who === "admin") return "Only admins get this card, with every app and integration, the worst of what’s wrong with each and how much more there is, and any alert channel that isn’t getting through.";
  const gets = who === "members" ? "Anyone signed in gets this card" : "Everyone gets this card";
  const all = "It tells them no more than those do, where an admin’s has everything.";
  const member = sets.members.includes("counts");
  if (who === "public" ? sets.everyone.includes("counts") : member) return `${gets}, with the apps they see and the integrations whose tile or figures they get. ${all}`;
  if (member) return `${gets}, with the apps they see. Those signed in get the integrations whose tile or figures they get too; a visitor doesn’t have Counts and states, under Permissions.`;
  return `${gets}, with the apps they see and no integrations: ${who === "public" ? "neither visitors nor members" : "members don’t"} have Counts and states, under Permissions. An admin’s has everything.`;
}
const link = "underline underline-offset-2 hover:text-ink-80";

// A Needs a look card's fields in its editor (Admin → Boards & widgets)
// (#1230). What's worth a look is each check's and integration's to say.
export default function AttentionSettings({ w, onChange, boards, checksOn = true, permissions }: InstanceEditorProps<"attention">) {
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label="Card title" placeholder="Needs a look" maxLength={60} value={w.title} onChange={(e) => onChange({ title: e.target.value })} />
        <SelectField label="Who sees it" value={w.visibility} onChange={(e) => onChange({ visibility: e.target.value as Audience })}>
          {CARD_AUDIENCES.map((v) => (
            <option key={v} value={v}>
              {LABELS[v]}
            </option>
          ))}
        </SelectField>
      </div>
      <Hint>
        {attentionWords(w.visibility, permissions ?? DEFAULTS)}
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
