"use client";

import Link from "next/link";
import type { InstanceOf } from "@/lib/schema";
import { setsOf } from "@/lib/permissions";
import { Hint, SelectField } from "../../ui";
import { onEachBoard, type InstanceEditorProps } from "./index";
import IntegrationSelect from "./IntegrationSelect";
import { listOffer, listWords, tileWords } from "./tileWords";

const DEFAULTS = setsOf({ auth: {}, settings: { media: { who: "members" } } });

// An integration tile's fields in its editor (Admin → Boards & widgets) (#301): which
// integration, and who gets it. Each sees it at their level, whatever it's
// set to (#1178): an admin the Monitor's tile, anyone else what their
// permission set has (#1183). Of a kind that has a list (#1232), which of the
// two it is.
export default function IntegrationTileSettings({ w, onChange, integrations, boards, permissions }: InstanceEditorProps<"integration">) {
  const tile: InstanceOf<"integration"> = w;
  const chosen = integrations.find((i) => i.id === tile.integration);
  // One with no list is its tile, whatever the last one picked was.
  const pick = (integration: string) => onChange({ integration, ...(integrations.find((i) => i.id === integration)?.lists ? {} : { view: "glance" as const }) });
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <IntegrationSelect value={tile.integration} integrations={integrations} none="Choose one…" onChange={pick} />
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
      {chosen?.lists && (
        <SelectField
          label="Shows"
          value={tile.view}
          onChange={(e) => onChange({ view: e.target.value === "list" ? "list" : "glance" })}
          hint={tile.view === "list" ? listWords(tile.visibility, chosen) : "Its figures at a glance."}
        >
          <option value="glance">Its tile</option>
          <option value="list">{listOffer(chosen)}</option>
        </SelectField>
      )}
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
