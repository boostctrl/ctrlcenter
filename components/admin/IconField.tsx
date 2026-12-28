"use client";

import { useEffect, useState } from "react";
import Icon from "@/components/Icon";
import { isCustomIconUrl } from "@/lib/icons";
import { TextField } from "./ui";
import IconPicker from "./IconPicker";

// How long the name rests before its icon is looked up.
const NAMED_MS = 500;

// The icon the set has for a name, for one with none chosen (#1400: renamed
// from "Cloud" to "Nextcloud", an app kept its letter and nothing was
// offered). Asked only once the name has changed since the editor opened.
function useIconFor(name: string): string {
  const [first] = useState(name);
  const [found, setFound] = useState({ name: "", icon: "" });
  useEffect(() => {
    if (name.length < 2 || name === first) return;
    let live = true;
    const timer = setTimeout(async () => {
      const res = await fetch("/api/setup/icons", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ names: [name.slice(0, 200)] }),
      }).catch(() => null);
      const body = (await res?.json().catch(() => null)) as { icons?: unknown } | null;
      const icon = res?.ok && Array.isArray(body?.icons) ? body.icons[0] : "";
      if (live) setFound({ name, icon: typeof icon === "string" ? icon : "" });
    }, NAMED_MS);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [name, first]);
  return found.name === name ? found.icon : "";
}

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
  const suggested = useIconFor(typed ? "" : name.trim());

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-end gap-3">
        {/* min-w-0: a text field is as wide as twenty of its letters unless
            told otherwise, which large text in a wide font made wider than
            a 320px phone's card (#824). */}
        <div className="min-w-0 flex-1">
          <TextField
            label={label}
            placeholder="e.g. nextcloud"
            value={value}
            onChange={(e) => onChange(e.target.value)}
          />
        </div>
        <div className="flex h-11 w-11 shrink-0 items-center md:not-pointer-coarse:h-10 md:not-pointer-coarse:w-10 justify-center rounded-lg bg-fg/5 ring-1 ring-fg/10">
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
      {suggested && (
        <button
          type="button"
          data-suggested-icon
          onClick={() => onChange(suggested)}
          className="flex items-center gap-2 self-start text-xs text-ink-60 underline transition-colors hover:text-ink-80"
        >
          <Icon icon={suggested} name={name} size={18} />
          Use {name.trim()}&apos;s icon
        </button>
      )}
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
