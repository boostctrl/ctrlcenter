"use client";

import { useState } from "react";
import Icon from "@/components/Icon";
import { isCustomIconUrl } from "@/lib/icons";
import { TextField } from "./ui";
import IconPicker from "./IconPicker";

// Icon input with a live preview and a "Browse" button that opens the searchable
// icon picker. Shared by the apps and bookmarks forms.
export default function IconField({
  value,
  onChange,
  name,
  label = "Icon (slug or image URL)",
}: {
  value: string;
  onChange: (value: string) => void;
  name: string;
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  // The value whose icon couldn't be loaded (#732): a name that isn't one
  // showed its letter with no word why, and saved that way.
  const [missing, setMissing] = useState<string | null>(null);
  const typed = value.trim();
  const isUrl = isCustomIconUrl(typed);

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-end gap-3">
        <div className="flex-1">
          <TextField
            label={label}
            placeholder="e.g. nextcloud"
            value={value}
            onChange={(e) => onChange(e.target.value)}
          />
        </div>
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-fg/5 ring-1 ring-fg/10">
          <Icon icon={value} name={name || "?"} size={22} onMissing={() => setMissing(value)} />
        </div>
      </div>
      <p role="status" className="text-xs text-ink-60 empty:hidden">
        {typed && missing === value
          ? isUrl
            ? "Couldn't load that image, so it shows a letter. Check the address, or browse the icons."
            : `No icon called “${typed}” could be found, so it shows a letter. Browse the icons to find its name.`
          : ""}
      </p>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="self-start text-xs text-ink-50 underline transition-colors hover:text-ink-80"
      >
        Browse icons
      </button>
      {open && (
        <IconPicker onPick={onChange} onClose={() => setOpen(false)} />
      )}
    </div>
  );
}
