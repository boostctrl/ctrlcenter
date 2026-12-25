"use client";

import { useEffect, useState } from "react";
import { useLocalePrefs } from "./PrefsProvider";
import { greetingFor, hourIn } from "@/lib/datetime";

// The "Good evening, Name!" heading. Seeded with the server-computed greeting
// (admin default tz) and updated after mount to the visitor's effective tz. The
// name is the signed-in account's display name (#637), with none for one
// without (#1029), or a visitor's own greeting name, which appears once
// prefs hydrate on mount.
export default function Greeting({
  initialGreeting,
}: {
  initialGreeting: string;
}) {
  const { timezone, greetingName, accountName } = useLocalePrefs();
  const name = accountName || greetingName;
  const [now, setNow] = useState<Date | null>(null);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      setNow(new Date());
      timer = setTimeout(tick, 60_000);
    };
    timer = setTimeout(tick, 0);
    return () => clearTimeout(timer);
  }, []);

  const greeting = now ? greetingFor(hourIn(now, timezone)) : initialGreeting;

  return (
    <h1
      // A long name breaks inside itself rather than run off a phone (#1036).
      className="on-page-plain text-4xl font-bold tracking-tight [overflow-wrap:anywhere] off-small:text-5xl"
      suppressHydrationWarning
    >
      {greeting}
      {name ? `, ${name}` : ""}
      <span className="gradient-text">!</span>
    </h1>
  );
}
