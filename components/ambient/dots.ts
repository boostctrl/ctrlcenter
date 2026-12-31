// How near the wall screen's dots a tap is one on them: they're far smaller than
// a fingertip.
const DOTS_NEAR_PX = 24;

// The dots a tap there is on, if it's on any: the stage turns by them, and the
// kiosk doesn't take the tap for one that came to nothing.
export function dotsAt(x: number, y: number, within: ParentNode = document): Element | undefined {
  return [...within.querySelectorAll("[data-ambient-dots], [data-ambient-list-dots]")].find((d) => {
    if (d.closest('[data-ambient-page="off"]')) return false;
    const box = d.getBoundingClientRect();
    return box.width > 0 && x > box.left - DOTS_NEAR_PX && x < box.right + DOTS_NEAR_PX && y > box.top - DOTS_NEAR_PX && y < box.bottom + DOTS_NEAR_PX;
  });
}
