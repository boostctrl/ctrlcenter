import type { ReactNode } from "react";
import type { HaIcon } from "@/lib/services/homeassistant-words";

// What kind of thing a row of a sensors card is about (#1491), drawn as the
// kit's glyphs are (components/monitor/kit/glyphs.tsx): lines on a 24 grid.
const PATHS: Record<HaIcon, ReactNode> = {
  door: <path d="M6 20.5V4.5A1 1 0 0 1 7 3.5h10a1 1 0 0 1 1 1v16M3.5 20.5h17M14.5 12v1" />,
  window: <path d="M5 4.5h14v15H5zM12 4.5v15M5 12h14" />,
  locked: <path d="M6 10.5h12a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1ZM8.5 10.5v-3a3.5 3.5 0 0 1 7 0v3" />,
  unlocked: <path d="M6 10.5h12a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1ZM8.5 10.5v-3a3.5 3.5 0 0 1 6.7-1.4" />,
  temperature: <path d="M14 14.2V5.5a2 2 0 1 0-4 0v8.7a4 4 0 1 0 4 0ZM12 9.5v7" />,
  water: <path d="M12 3.5c3.6 4.2 5.5 7.3 5.5 10a5.5 5.5 0 0 1-11 0c0-2.7 1.9-5.8 5.5-10Z" />,
  battery: <path d="M4 8h14a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1ZM21.5 10.8v2.4M6.5 11v2" />,
  power: <path d="M13 3.5 5.5 13.5H12l-1 7 7.5-10H12z" />,
  person: <path d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4.5 20.5c.6-3.8 3.6-5.5 7.5-5.5s6.9 1.7 7.5 5.5" />,
  motion: <path d="M12 13.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3ZM8 16a5.7 5.7 0 0 1 0-8M16 8a5.7 5.7 0 0 1 0 8M5 19a10 10 0 0 1 0-14M19 5a10 10 0 0 1 0 14" />,
  light: <path d="M9 17.5h6M10 20.5h4M12 3.5a6 6 0 0 0-3.5 10.9c.4.3.5.7.5 1.1v2h6v-2c0-.4.1-.8.5-1.1A6 6 0 0 0 12 3.5Z" />,
  alarm: <path d="M6 16.5v-5.5a6 6 0 0 1 12 0v5.5l1.5 2h-15zM10 20.5h4" />,
  clock: <path d="M12 20.5a8.5 8.5 0 1 0 0-17 8.5 8.5 0 0 0 0 17ZM12 7.5v5l3 2" />,
  switch: <path d="M8 7h8a5 5 0 0 1 0 10H8A5 5 0 0 1 8 7ZM16 14a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z" />,
};
// One Home Assistant says nothing of the kind of: a dial.
const OTHER = <path d="M4.5 17a8.5 8.5 0 1 1 15 0M12 13.5l3.5-4" />;

export default function SensorGlyph({ icon, className }: { icon?: HaIcon; className: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden className={className}>
      {icon ? PATHS[icon] : OTHER}
    </svg>
  );
}
