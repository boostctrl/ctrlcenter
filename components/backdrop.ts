import type { MouseEvent } from "react";

// What's behind a dialog, dimming the page: it scrolls where the dialog is
// taller than the window, as on a phone, where two-factor's Activate was off
// the foot of the screen with no way to get to it. The dialog in it is
// placed by its margins, not `items-center`, which would put the top of a tall
// one out of reach.
export const BACKDROP = "fixed inset-0 flex items-start justify-center overflow-y-auto overscroll-contain backdrop-blur-sm";

// Whether a press was on the backdrop, not on its scroll bar.
export const onBackdrop = (e: MouseEvent<HTMLElement>): boolean => {
  const { clientWidth, offsetWidth } = e.currentTarget;
  return !(offsetWidth > clientWidth && e.clientX >= clientWidth);
};
