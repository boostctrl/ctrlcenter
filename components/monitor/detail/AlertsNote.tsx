"use client";

import Link from "next/link";
import { INTEGRATIONS_PATH } from "@/lib/admin-nav";
import { SERVICE_META, type ServiceId } from "@/lib/services/ids";
import { lowerFirst } from "@/lib/services/catalog/schema";
import type { Standing } from "@/lib/integration-alerts";
import { Notices, Section } from "../kit";

// At the top of a full integration's page (#1443): which alerts it can send,
// with the way to them, as a lighter one's Health has. Where one of those that
// are on would say something now, it says it, as its page is where the alert
// leads.

// "You're sent an alert when the internet goes down, not when a device goes
// offline."
export function alertsSentence(type: ServiceId, on: readonly string[]): string {
  const conditions = SERVICE_META[type].alertConditions ?? [];
  const when = (are: boolean) =>
    conditions
      .filter((c) => on.includes(c.id) === are)
      .map((c) => lowerFirst(c.label))
      .join(" or ");
  const [sent, not] = [when(true), when(false)];
  if (!sent) return `No alert is sent when ${not}.`;
  return `You\u2019re sent an alert when ${sent}${not ? `, not when ${not}` : ""}.`;
}

// How many it says before counting the rest, which the page lists.
const SAID = 3;

export default function AlertsNote({ id, type, on, standing }: { id: string; type: ServiceId; on: readonly string[]; standing: readonly Standing[] }) {
  const says = (
    <>
      {alertsSentence(type, on)}{" "}
      <Link href={`${INTEGRATIONS_PATH}?edit=${encodeURIComponent(id)}&section=alerts`} className="underline underline-offset-2 hover:text-fg">
        {on.length > 0 ? "Change its alerts" : "Turn its alerts on"}
      </Link>
    </>
  );
  if (standing.length === 0) return <p className="on-page -mt-1 text-sm text-ink-50">{says}</p>;
  const rest = standing.slice(SAID);
  const row = (warn: boolean, message: string) => ({ tone: warn ? ("warn" as const) : ("down" as const), label: warn ? "Worth a look" : "Needs fixing", message });
  return (
    <Section title="Alerts" description={says} flush>
      <Notices items={[...standing.slice(0, SAID).map((s) => row(!!s.warn, s.text)), ...(rest.length > 0 ? [row(rest.every((s) => s.warn), `And ${rest.length} more, below`)] : [])]} />
    </Section>
  );
}
