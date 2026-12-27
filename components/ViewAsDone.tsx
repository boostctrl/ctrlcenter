"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";
import { viewAsFrom } from "@/lib/what-they-see";
import { buttonClasses } from "@/lib/buttons";

const never = () => () => {};

// View as's Done. From a visitor's pages it goes back to the editor or the
// Permissions that opened them (#1206, #1183), whichever page of theirs is on
// show by then; opened some other way, to `href`.
export default function ViewAsDone({ href, visitor }: { href: string; visitor: boolean }) {
  const from = useSyncExternalStore(never, () => (visitor ? viewAsFrom() : null), () => null);
  return (
    <Link href={from ?? href} className={`${buttonClasses("ghost")} inline-flex min-h-11 shrink-0 items-center`}>
      Done
    </Link>
  );
}
