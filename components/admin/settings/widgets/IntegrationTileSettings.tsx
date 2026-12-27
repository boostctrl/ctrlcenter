"use client";

import Link from "next/link";
import type { InstanceOf } from "@/lib/schema";
import { SERVICE_META, servicesByGroup, type TileChoice } from "@/lib/services/ids";
import { Hint, SelectField } from "../../ui";
import { onEachBoard, type InstanceEditorProps } from "./index";

// An integration tile's fields in its editor (Admin → Boards & widgets) (#301): which
// integration, and who gets it. Each sees it at their level, whatever it's
// set to (#1178): an admin the Monitor's tile, anyone signed in counts and
// states with a few safe details (#1165), a visitor counts and states.
// A renamed one says what it is: "Family recipes (Mealie)" (#1159).
const named = (i: TileChoice) => {
  const service = SERVICE_META[i.type].label;
  return i.label.toLowerCase().startsWith(service.toLowerCase()) ? i.label : `${i.label} (${service})`;
};

export default function IntegrationTileSettings({ w, onChange, integrations, boards }: InstanceEditorProps<"integration">) {
  const tile: InstanceOf<"integration"> = w;
  const chosen = integrations.find((i) => i.id === tile.integration);
  const known = chosen !== undefined;
  // What anyone signed in sees besides a visitor's counts (#1165, #1178).
  const signedIn = chosen?.plays
    ? "what's playing, how many streams and whether they're transcoding, never who's watching or the server's name"
    : chosen?.health
      ? "counts and states, and how many health problems, never what they are"
      : "counts and states, and how many things are worth a look, naming none";
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField
          label="Integration"
          value={tile.integration}
          onChange={(e) => onChange({ integration: e.target.value })}
        >
          <option value="">Choose one…</option>
          {/* Grouped as Connect a service lists them, each service's in
              the order they were connected (#1159: 53 in one list). */}
          {servicesByGroup().map(({ group, types }) => {
            const inGroup = types.flatMap((t) => integrations.filter((i) => i.type === t));
            return inGroup.length === 0 ? null : (
              <optgroup key={group} label={group}>
                {inGroup.map((i) => (
                  <option key={i.id} value={i.id}>
                    {named(i)}
                  </option>
                ))}
              </optgroup>
            );
          })}
          {tile.integration && !known && <option value={tile.integration}>{tile.integration} (gone)</option>}
        </SelectField>
        <SelectField
          label="Who sees it"
          value={tile.visibility}
          onChange={(e) => onChange({ visibility: e.target.value === "public" || e.target.value === "members" ? e.target.value : "admin" })}
        >
          <option value="admin">Admins only</option>
          <option value="members">Members</option>
          <option value="public">Everyone</option>
        </SelectField>
      </div>
      <Hint>
        {tile.visibility === "public"
          ? `Everyone gets this tile, each at their level: a visitor counts and states only — no names, titles, hosts or errors; anyone signed in ${signedIn}; an admin all of it.`
          : tile.visibility === "members"
            ? `Anyone signed in gets this tile: ${signedIn}. An admin sees all of it; a visitor doesn't get it.`
            : // A lighter one has no page: its tile leads to the service (#916).
              chosen?.lite
              ? `Only admins, signed in, see this tile; it opens ${chosen.label} itself.`
              : "Only admins, signed in, see this tile; it opens the integration's page."}
        {onEachBoard(boards)}
        {integrations.length === 0 && " Set up an integration under Admin → Integrations first."}
      </Hint>
      {tile.visibility !== "admin" && (
        <Hint>
          That&apos;s what they see unless you&apos;ve changed it, under{" "}
          <Link href="/admin/people?view=permissions" className="underline underline-offset-2 hover:text-ink-80">
            Permissions
          </Link>
          .
        </Hint>
      )}
    </>
  );
}
