"use client";

import { SERVICE_META, servicesByGroup, type TileChoice } from "@/lib/services/ids";
import { SelectField } from "../../ui";

// A renamed one says what it is: "Family recipes (Mealie)" (#1159).
const named = (i: TileChoice) => {
  const service = SERVICE_META[i.type].label;
  return i.label.toLowerCase().startsWith(service.toLowerCase()) ? i.label : `${i.label} (${service})`;
};

// One of the integrations set up: a tile's (#301), or an app's (#1231).
// `none` is what choosing none is called.
export default function IntegrationSelect({ value, integrations, none, onChange }: { value: string; integrations: TileChoice[]; none: string; onChange: (id: string) => void }) {
  return (
    <SelectField label="Integration" value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{none}</option>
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
      {value && !integrations.some((i) => i.id === value) && <option value={value}>{value} (gone)</option>}
    </SelectField>
  );
}
