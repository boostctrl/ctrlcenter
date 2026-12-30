"use client";

import { MAX_STAT_DISKS, STAT_PARTS, type StatPart } from "@/lib/schema";
import { AddButton, Hint, ListPanel, ListRow, MoveButtons, RemoveButton, TextField, ToggleRow, controlClasses } from "../../ui";
import { useKeyedRows } from "../useKeyedRows";
import type { InstanceEditorProps } from "./index";

type Disk = { label: string; path: string };

const PARTS: Record<StatPart, { label: string; hint?: string }> = {
  cpu: { label: "CPU" },
  load: { label: "Load average", hint: "How many programs were running or waiting to, over the last 1, 5 and 15 minutes." },
  temperature: { label: "CPU temperature", hint: "Left out where the server has no sensor to read, as most virtual machines haven’t." },
  memory: { label: "Memory" },
  disks: { label: "Disks", hint: "The data volume, and any you add below." },
  network: { label: "Network", hint: "What comes in and goes out each second." },
  uptime: { label: "Uptime", hint: "How long since the server started." },
};

// A System stats widget's fields in its editor (Admin → Boards & widgets) (#285, #297).
export default function SystemStatsSettings({ w, label, onChange }: InstanceEditorProps<"systemStats">) {
  const setDisks = (update: (prev: Disk[]) => Disk[]) => onChange((prev) => ({ disks: update(prev.disks) }));
  const rows = useKeyedRows(w.disks, setDisks);
  const updateDisk = (i: number, patch: Partial<Disk>) =>
    setDisks((disks) => disks.map((d, idx) => (idx === i ? { ...d, ...patch } : d)));
  return (
    <>
      <TextField
        label="Card title"
        placeholder="System stats"
        value={w.title}
        onChange={(e) => onChange({ title: e.target.value })}
      />
      <fieldset className="flex flex-col gap-3">
        <legend className="mb-2 text-sm text-ink-70">Shows</legend>
        {STAT_PARTS.map((part) => (
          <ToggleRow
            key={part}
            label={PARTS[part].label}
            hint={PARTS[part].hint}
            checked={w.parts.includes(part)}
            onChange={(on) => onChange((prev) => ({ parts: STAT_PARTS.filter((p) => (p === part ? on : prev.parts.includes(p))) }))}
          />
        ))}
      </fieldset>
      <p role="status" className="text-sm text-ink-70 empty:hidden">
        {w.parts.length === 0 && "Nothing is switched on, so the card isn't shown."}
      </p>
      <Hint>
        In a container, the load, the temperature and the uptime are the whole machine&apos;s, and the card says so. Whoever sees the card sees every row on it.
      </Hint>
      <ListPanel label="Extra disks">
        {w.disks.map((disk, i) => (
          <ListRow
            key={rows.keys[i] ?? i}
            move={w.disks.length > 1 && <MoveButtons index={i} count={w.disks.length} label={`${label} disk ${i + 1}`} onMove={rows.move} />}
            first={
              <input
                value={disk.label}
                onChange={(e) => updateDisk(i, { label: e.target.value })}
                placeholder="Label (optional)"
                aria-label={`${label} disk ${i + 1} label`}
                className={`${controlClasses} min-w-0 flex-1`}
              />
            }
            second={
              <input
                value={disk.path}
                onChange={(e) => updateDisk(i, { path: e.target.value })}
                placeholder="/mnt/media"
                aria-label={`${label} disk ${i + 1} path`}
                className={`${controlClasses} min-w-0 flex-1`}
              />
            }
            remove={<RemoveButton label={`Remove ${label} disk ${i + 1}`} onClick={() => rows.removeAt(i)} />}
          />
        ))}
        {w.disks.length < MAX_STAT_DISKS && (
          <AddButton onClick={() => rows.add({ label: "", path: "" })}>+ Add disk</AddButton>
        )}
      </ListPanel>
      <Hint>
        These go after the data volume, while Disks is on. A path here has to
        be mounted into the app&apos;s container to be measurable; a path that isn&apos;t is
        simply skipped. Leave the label blank and the card shows the
        folder&apos;s name, never the full mount path.
      </Hint>
    </>
  );
}
