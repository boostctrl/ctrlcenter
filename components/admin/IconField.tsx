"use client";

import { useEffect, useRef, useState } from "react";
import Icon from "@/components/Icon";
import { isCustomIconUrl } from "@/lib/icons";
import { TextField } from "./ui";
import IconPicker from "./IconPicker";
import { ownIcon } from "./ownIcon";

// How long the name rests before its icon is looked up.
const NAMED_MS = 500;

// The icon the sets have for a name, "" for none, or null till it's known.
// Without `atOnce`, only a name that has changed since the editor opened is
// looked up (#1400).
function useIconOf(name: string, look: boolean, atOnce: boolean): string | null {
  const [first] = useState(name);
  const [known, setKnown] = useState<{ name: string; icon: string } | null>(null);
  useEffect(() => {
    if (!look || (!atOnce && name === first)) return;
    let live = true;
    const timer = setTimeout(async () => {
      const icon = await ownIcon(name);
      if (live) setKnown({ name, icon });
    }, NAMED_MS);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [name, look, atOnce, first]);
  return known?.name === name ? known.icon : null;
}

// Icon input with a live preview and a "Browse" button that opens the searchable
// icon picker. Shared by the apps and bookmarks forms.
//
// `own` is for a thing that can have the icon of its name (#1370). Until one is
// chosen for a new one (`follows`), it has that icon, and `onFound` is told
// which as the name changes. One already added keeps what it has, and is
// offered it in place of a letter.
export default function IconField({
  value,
  onChange,
  name,
  label = "Icon (slug or image URL)",
  own,
}: {
  value: string;
  onChange: (value: string) => void;
  name: string;
  label?: string;
  own?: { follows: boolean; onFound: (icon: string) => void };
}) {
  const [open, setOpen] = useState(false);
  // An upload is picked once it's there, by when the form may have more in it
  // than it had (#1529).
  const latest = useRef(onChange);
  useEffect(() => {
    latest.current = onChange;
  });
  // The value whose icon couldn't be loaded (#732): a name that isn't one
  // showed its letter with no word why, and saved that way.
  const [missing, setMissing] = useState<string | null>(null);
  const typed = value.trim();
  const isUrl = isCustomIconUrl(typed);
  const follows = own?.follows === true;
  const named = name.trim();
  const found = useIconOf(named, follows || !typed, own !== undefined);
  useEffect(() => {
    if (follows && found !== null && found !== typed) own?.onFound(found);
  }, [follows, found, typed, own]);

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
          : follows && typed && typed === found
            ? `${named}'s own icon, by its name.`
            : ""}
      </p>
      {/* One button for the two, so the keyboard stays on it. */}
      {found && (!typed || (own && typed === found)) && (
        <button
          type="button"
          data-suggested-icon
          onClick={() => onChange(typed ? "" : found)}
          className="flex items-center gap-2 self-start text-xs text-ink-60 underline transition-colors hover:text-ink-80"
        >
          <Icon icon={typed ? "" : found} name={name} size={18} />
          {typed ? "Use a letter instead" : `Use ${named}'s icon`}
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
        <IconPicker onPick={(icon) => latest.current(icon)} onClose={() => setOpen(false)} />
      )}
    </div>
  );
}
