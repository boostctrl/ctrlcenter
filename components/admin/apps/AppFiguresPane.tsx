"use client";

import { useRef } from "react";
import Link from "next/link";
import { figuresOf, shownKeys } from "@/components/monitor/figures";
import { integrationOf } from "@/lib/integration-open";
import { setsOf, type ResolvedSets } from "@/lib/permissions";
import { MAX_FIGURES, RESPONSE_FIGURE, type AppItem, type Integration } from "@/lib/schema";
import type { ServiceId, TileChoice } from "@/lib/services/ids";
import { Button, Hint, SelectField } from "../ui";
import IntegrationSelect from "../settings/widgets/IntegrationSelect";
import { isTimed, type AppDraft } from "./appDraft";
import { figureWords } from "./figureWords";

const DEFAULTS = setsOf({ auth: {}, settings: { media: { who: "members" } } });

// The keys as they're kept: none of them for the kind's own first few, so
// those follow it.
const kept = (type: ServiceId | null, keys: string[]): string[] => (type && keys.join() === shownKeys(type).join() ? [] : keys);

// The draft with another integration. What was picked and the new one has
// too stays, and the app's own response time goes beside the new one's.
function withIntegration(d: AppDraft, integration: string, type: ServiceId | null): AppDraft {
  const all = type ? figuresOf(type).map((f) => f.key) : [];
  const own = d.figures.includes(RESPONSE_FIGURE) ? [RESPONSE_FIGURE] : [];
  const same = d.figures.filter((k) => all.includes(k));
  const keys = same.length > 0 ? [...same, ...own] : own.length > 0 && type ? [...shownKeys(type), ...own] : own;
  return { ...d, integration, figures: kept(type, keys.slice(0, MAX_FIGURES)) };
}

// The figures an app's card shows (#1231): which integration reads the app's
// service, which of its figures, and who gets them.
export default function AppFiguresPane({
  d,
  set,
  integrations,
  choices,
  others,
  checksOn,
  permissions,
}: {
  d: AppDraft;
  set: (next: AppDraft) => void;
  integrations: Integration[];
  // The same by name, as a tile's editor lists them.
  choices: TileChoice[];
  // The other apps, one of which may be a better match for an integration.
  others: AppItem[];
  checksOn: boolean;
  permissions?: ResolvedSets | null;
}) {
  const typeOf = (id: string) => choices.find((c) => c.id === id)?.type ?? null;
  const type = typeOf(d.integration);
  const choose = (id: string) => set(withIntegration(d, id, typeOf(id)));
  const select = useRef<HTMLDivElement>(null);
  const match = d.integration === "" && d.url.trim() ? integrationOf({ name: d.name, url: d.url, checkUrl: d.checkUrl }, integrations, others) : null;
  const offered = match && choices.find((c) => c.id === match.id);
  const keys = shownKeys(type, d.figures);
  const timed = isTimed(d, checksOn);
  const options = [
    ...(type ? figuresOf(type).map((f) => ({ key: f.key, label: f.label, short: f.short })) : []),
    ...(timed || keys.includes(RESPONSE_FIGURE) ? [{ key: RESPONSE_FIGURE, label: "Response time of its check", short: "response" }] : []),
  ];
  const tick = (key: string, on: boolean) => set({ ...d, figures: kept(type, on ? [...keys, key] : keys.filter((k) => k !== key)) });
  const order = keys.map((k) => options.find((o) => o.key === k)?.short ?? k).join(", ");
  return (
    <>
      <Hint>A row of figures under the app&apos;s name on its card, from the integration that reads the service: some of what its own tile and page show.</Hint>
      {offered && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-fg/10 bg-fg/[0.03] px-3 py-3">
          <p className="min-w-0 flex-[1_1_14rem] text-sm text-ink-80 [overflow-wrap:anywhere]">{offered.label} looks like this app&apos;s service.</p>
          {/* It goes with the press: the keyboard goes on from what it set. */}
          <Button
            onClick={() => {
              choose(offered.id);
              select.current?.querySelector("select")?.focus();
            }}
          >
            Show its figures
          </Button>
        </div>
      )}
      <div ref={select} className="grid gap-4 @[520px]:grid-cols-2">
        <IntegrationSelect value={d.integration} integrations={choices} none="None" onChange={choose} />
        {keys.length > 0 && (
          <SelectField
            label="Who sees them"
            value={d.figuresFor}
            onChange={(e) => set({ ...d, figuresFor: e.target.value === "public" || e.target.value === "members" ? e.target.value : "admin" })}
          >
            <option value="admin">Admins only</option>
            <option value="members">Members</option>
            <option value="public">Everyone</option>
          </SelectField>
        )}
      </div>
      {integrations.length === 0 && (
        <Hint>
          Set up an integration under{" "}
          <Link href="/admin/integrations" className="underline underline-offset-2 hover:text-ink-80">
            Integrations
          </Link>{" "}
          first.
        </Hint>
      )}
      {keys.length > 0 && <Hint>{figureWords(d.figuresFor, type, keys, permissions ?? DEFAULTS)}</Hint>}
      {options.length > 0 && (
        <fieldset className="flex flex-col gap-1">
          <legend className="text-[13px] font-medium text-ink-60">Figures</legend>
          <div className="grid gap-x-5 @[420px]:grid-cols-2">
            {options.map((o) => {
              const on = keys.includes(o.key);
              // The last one of an integration's stays: a card with none has
              // no use for it, which None says.
              const held = on ? type !== null && keys.length === 1 : keys.length >= MAX_FIGURES;
              return (
                <label key={o.key} className={`inline-flex min-h-11 items-center gap-2 text-sm ${held ? "cursor-not-allowed text-ink-50" : "cursor-pointer text-ink-80"}`}>
                  <input type="checkbox" checked={on} disabled={held} onChange={(e) => tick(o.key, e.target.checked)} className="accent-focus h-4 w-4" />
                  {o.label}
                </label>
              );
            })}
          </div>
          {keys.length > 0 && (
            <Hint>
              On the card: {order}. Up to {MAX_FIGURES}, in the order they&apos;re ticked; a narrow card, as on a phone, shows the first one or two.
              {type !== null && keys.length === 1 && " For none, choose None as the integration."}
            </Hint>
          )}
        </fieldset>
      )}
    </>
  );
}
