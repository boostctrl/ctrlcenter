// The heading above a home-page dashboard section (Applications, Bookmarks,
// Favorites, the calendar widget, …). Shared so every section's title reads
// identically. `action` is an optional right-aligned control (e.g. the calendar
// widget's "View calendar" link).
export default function SectionTitle({
  children,
  action,
  className = "",
}: {
  children: React.ReactNode;
  action?: React.ReactNode;
  // On the title itself, not a wrapper: a widget at a set height reaches its
  // tile box into this title's bottom margin (#353).
  className?: string;
}) {
  return (
    <div className={`mb-5 flex items-baseline justify-between gap-4 ${className}`}>
      <h2 className="text-sm font-semibold tracking-[0.2em] text-ink-60 uppercase">
        {children}
      </h2>
      {action}
    </div>
  );
}
