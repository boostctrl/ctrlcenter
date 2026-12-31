"use client";

// First Tab stop on every page (#274); every page's <main> carries
// id="main-content", and tabIndex -1 so the focus moves there (#947). Visible
// only while focused. On a kiosk it's tucked into the corner, small
// (.skip-link, #905).
//
// It moves the focus itself, and leaves the address as it is: with
// #main-content in it, closing an editor went back to that address, and the
// browser took the keyboard to the top of the page again, away from the row
// the editor was opened from. Without scripts it's the plain link.
export default function SkipLink() {
  return (
    <a
      href="#main-content"
      onClick={(e) => {
        const main = document.getElementById("main-content");
        if (!main || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        main.focus({ preventScroll: true });
        main.scrollIntoView({ block: "start", behavior: "instant" });
      }}
      className="skip-link sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[60] focus:rounded-lg focus:bg-[var(--background)] focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:shadow-lg"
    >
      Skip to content
    </a>
  );
}
