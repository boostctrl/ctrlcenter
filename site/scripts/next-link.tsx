// Next's Link, for reading the Help's trees outside Next: a plain link.
import type { ReactNode } from "react";

export default function Link({ href, children }: { href: string; children?: ReactNode }) {
  return <a href={href}>{children}</a>;
}
