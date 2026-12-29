import type { ReactNode } from "react";

// What's in a card that can be given a height (#353): at one, the box that
// scrolls inside the card, so its rows fade at the edge there's more past
// (#1256) and the card's own fill, frost and border don't, whatever is behind
// them. At its own height it's nothing (.card-scroll in globals.css).
export default function CardScroll({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <div className="card-scroll">
      <div className={className}>{children}</div>
    </div>
  );
}
