import Link from "next/link";

// The standard "return to the dashboard" control, on the sign-in screens:
// an auth gate wants a way out, not a menu. Everywhere else the site bar
// (#640) and the phone's bottom bar (#641) lead home. The arrow is a drawn
// glyph (not the "←" character) so it renders the same under every selectable
// font.
export default function BackHome({
  className = "",
  label = "Back to dashboard",
  compact = false,
}: {
  className?: string;
  label?: string;
  // Icon-only on phones (the label stays for screen readers), where room is
  // short (#272).
  compact?: boolean;
}) {
  return (
    <Link
      href="/"
      // Icon-only on a phone, it gets a tap area beyond the 16px arrow,
      // padded out and pulled back so nothing around it moves.
      className={`inline-flex items-center gap-1.5 text-sm text-ink-50 transition-colors hover:text-ink-80 ${compact ? "max-sm:-m-2 max-sm:p-2" : ""} ${className}`}
    >
      <svg
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden
      >
        <path d="M19 12H5" />
        <path d="m12 19-7-7 7-7" />
      </svg>
      <span className={compact ? "max-sm:sr-only" : undefined}>{label}</span>
    </Link>
  );
}
