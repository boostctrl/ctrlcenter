import type { CalendarSource } from "@/lib/calendar-page";

export const sourceColor = (source: CalendarSource | undefined) => `var(--cal-${source?.color ?? 1})`;

// A source's colour as a mark: a dot beside a title, a swatch on its chip.
export function SourceDot({ source, className = "h-2 w-2" }: { source: CalendarSource | undefined; className?: string }) {
  return <span aria-hidden className={`inline-block shrink-0 rounded-full forced-color-adjust-none ${className}`} style={{ background: sourceColor(source) }} />;
}
