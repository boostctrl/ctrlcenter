"use client";

// How long a card or row named in the address is looked for, as the page
// it's on fills in.
const LANDING_WAIT_MS = 5000;

// Lands on the part of the page with this id: scrolled to, marked for a
// moment, and with the keyboard on it, once it's there. "Jump to a setting"
// (#591), and a search for one of your own settings.
export function landOn(card: string) {
  // A checklist row comes once the page has read the checklist in, which
  // can be a while on a slow server: it's looked for by the clock, where
  // 180 frames ran out in 1.5 s on a 120 Hz screen.
  const until = performance.now() + LANDING_WAIT_MS;
  const attempt = () => {
    const el = document.getElementById(card);
    if (!el) {
      if (performance.now() < until) requestAnimationFrame(attempt);
      return;
    }
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.dataset.motion === "off";
    // No further than it takes to show the card: one already on screen
    // stays where it is, under the page's heading. One taller than the
    // window shows from its top, and so does a heading, which stands for
    // the list under it (Apps' own, #1101).
    let mine = true;
    const show = () => {
      if (!mine || !el.isConnected) return;
      const fits = el.tagName !== "H2" && el.getBoundingClientRect().height <= window.innerHeight - 96;
      el.scrollIntoView({ block: fits ? "nearest" : "start", behavior: still ? "auto" : "smooth" });
    };
    show();
    // The page may still be filling in (a card above reading its list),
    // which moves the card after the first look: it is shown again as the
    // page settles, unless the admin has taken the scrolling over.
    const settle = [300, 700, 1200].map((ms) => window.setTimeout(show, ms));
    const taken = () => {
      mine = false;
    };
    const signs = ["wheel", "touchstart", "pointerdown", "keydown"] as const;
    // From the next turn: the Enter that chose this is still on its way
    // up the page.
    window.setTimeout(() => {
      for (const type of signs) window.addEventListener(type, taken, { once: true, passive: true });
    }, 0);
    // The keyboard goes with it, so Tab carries on into the card's fields
    // and not back through the sidebar.
    el.tabIndex = -1;
    el.focus({ preventScroll: true });
    el.setAttribute("data-jump-landed", "");
    window.setTimeout(() => {
      el.removeAttribute("data-jump-landed");
      settle.forEach((t) => window.clearTimeout(t));
      for (const type of signs) window.removeEventListener(type, taken);
    }, 2000);
  };
  attempt();
}
