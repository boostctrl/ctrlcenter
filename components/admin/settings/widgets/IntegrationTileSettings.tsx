"use client";

import Link from "next/link";
import type { InstanceOf } from "@/lib/schema";
import { SERVICE_META, servicesByGroup, type TileChoice } from "@/lib/services/ids";
import { setsOf } from "@/lib/permissions";
import { Hint, SelectField } from "../../ui";
import { onEachBoard, type InstanceEditorProps } from "./index";
import { tileWords } from "./tileWords";

const DEFAULTS = setsOf({ auth: {}, settings: { media: { who: "members" } } });

// An integration tile's fields in its editor (Admin → Boards & widgets) (#301): which
// integration, and who gets it. Each sees it at their level, whatever it's
// set to (#1178): an admin the Monitor's tile, anyone else what their
// permission set has (#1183).
// A renamed one says what it is: "Family recipes (Mealie)" (#1159).
const named = (i: TileChoice) => {
  const service = SERVICE_META[i.type].label;
  return i.label.toLowerCase().startsWith(service.toLowerCase()) ? i.label : `${i.label} (${service})`;
};

export default function IntegrationTileSettings({ w, onChange, integrations, boards, permissions }: InstanceEditorProps<"integration">) {
  const tile: InstanceOf<"integration"> = w;
  const chosen = integrations.find((i) => i.id === tile.integration);
  const known = chosen !== undefined;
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
        {tileWords(tile.visibility, chosen, permissions ?? DEFAULTS)}
        {onEachBoard(boards)}
        {integrations.length === 0 && " Set up an integration under Admin → Integrations first."}
      </Hint>
      {tile.visibility !== "admin" && (
        <Hint>
          What each of them sees on every tile is set under{" "}
          <Link href="/admin/people?view=permissions" className="underline underline-offset-2 hover:text-ink-80">
            Permissions
          </Link>
          .
        </Hint>
      )}
    </>
  );
}
