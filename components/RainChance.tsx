// The chance of rain or snow, an hour's or a day's: a drop and its share, on
// the weather card, on the calendar page and on a wall screen's week. `drop`:
// how large the drop is.
export default function RainChance({ chance, className = "", drop = "size-[9px]" }: { chance: number; className?: string; drop?: string }) {
  return (
    <span className={`flex items-center gap-0.5 tabular-nums text-ink-55 ${className}`}>
      <svg className={`flex-none fill-sky-600 ${drop}`} viewBox="0 0 24 24" aria-hidden>
        <path d="M12 2s7.5 8.6 7.5 13a7.5 7.5 0 0 1-15 0C4.5 10.6 12 2 12 2z" />
      </svg>
      {chance}%<span className="sr-only"> chance of rain or snow</span>
    </span>
  );
}
