"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { reorder } from "../../useReorder";
import { apiErrorMessage } from "../../apiError";
import { Button, Hint, ListPanel, ListRow, MoveButtons, RemoveButton, SelectField, TextField, controlClasses } from "../../ui";
import { MAX_SENSORS, MAX_SENSOR_NAME, type InstanceOf } from "@/lib/schema";
import { setsOf, type ResolvedSets } from "@/lib/permissions";
import { nameFromId } from "@/lib/services/homeassistant-words";
import type { Pickable } from "@/lib/widgets/sensors";
import { onEachBoard, type InstanceEditorProps } from "./index";

type Sensors = InstanceOf<"sensors">;
const DEFAULTS = setsOf({ auth: {}, settings: { media: { who: "members" } } });

// What's listed at once of a home that can have thousands.
const LISTED = 50;
const matching = (all: Pickable[], query: string) => {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return all.filter((e) => words.every((x) => `${e.name} ${e.id}`.toLowerCase().includes(x)));
};

type Answer = { entities?: Pickable[]; others?: string[]; error?: string };

// Who reads what's on it, by its Who sees it and the permission sets: every
// state, as it is, so it's said of a lock before one is picked.
export function sensorWords(who: Sensors["visibility"], sets: ResolvedSets): string {
  const everything = "every state on it, as it is: whether a door is locked, too, or who’s home";
  const only = "Only admins, signed in, get this card";
  if (who === "admin") return `${only}.`;
  if (who === "public" && sets.everyone.includes("counts")) return `Anyone who reaches your site sees ${everything}. They don’t need to sign in.`;
  if (sets.members.includes("counts")) return `Anyone signed in who can open a board with it sees ${everything}.${who === "public" ? " A visitor doesn’t get it, as only members have Counts and states." : ""}`;
  return Object.values(sets.groups).some((g) => Array.isArray(g) && g.includes("counts"))
    ? "Only admins and the groups with Counts and states get this card: members don’t have it."
    : `${only} for now: nobody else has Counts and states.`;
}

// A card of sensors' fields in its editor (Admin → Boards & widgets) (#1233):
// which entities of the Home Assistant that's connected, in what order and
// under what names, and who gets them.
export default function SensorsSettings({ w, onChange, integrations, boards, permissions }: InstanceEditorProps<"sensors">) {
  const homes = integrations.filter((i) => i.type === "homeassistant");
  // The only one there is needs no choosing.
  const home = w.integration || (homes.length === 1 ? homes[0].id : "");
  const known = homes.some((i) => i.id === home);
  const [query, setQuery] = useState("");
  const [asked, setAsked] = useState(0);
  const [answer, setAnswer] = useState<({ of: string } & Answer) | null>(null);
  const reading = `${home}|${asked}`;
  useEffect(() => {
    if (!known) return;
    let left = false;
    const said = (a: Answer) => !left && setAnswer({ of: reading, ...a });
    fetch(`/api/integrations/entities?integration=${encodeURIComponent(home)}`)
      .then(async (res) => (res.ok ? said((await res.json()) as Answer) : said({ error: apiErrorMessage(await res.json().catch(() => null), "Couldn’t read its entities") })))
      .catch(() => said({ error: "Couldn’t read its entities" }));
    return () => {
      left = true;
    };
  }, [home, known, reading]);
  const now = answer?.of === reading ? answer : null;
  const all = now?.entities;
  const byId = new Map(all?.map((e) => [e.id, e]));
  const nameOf = (id: string) => byId.get(id)?.name ?? nameFromId(id);

  const setEntities = (update: (prev: Sensors["entities"]) => Sensors["entities"]) => onChange((prev) => ({ integration: home, entities: update(prev.entities) }));
  const pick = (id: string, on: boolean) =>
    setEntities((prev) => (!on ? prev.filter((e) => e.id !== id) : prev.length >= MAX_SENSORS || prev.some((e) => e.id === id) ? prev : [...prev, { id, name: "" }]));
  const full = w.entities.length >= MAX_SENSORS;
  const found = all ? matching(all, query) : [];
  const status = !all
    ? ""
    : found.length === 0
      ? query.trim() ? `Nothing matches “${query.trim()}”.` : "It has nothing to pick."
      : found.length > LISTED
        ? `The first ${LISTED} of ${found.length.toLocaleString("en-US")}. Search for the rest.`
        : now.others?.length && !query.trim()
          ? `${now.others.length === 1 ? "One more isn’t" : `${now.others.length} more aren’t`} listed: a password, or a button, a scene or the like that says nothing until it’s used.`
          : "";
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label="Card title" maxLength={60} placeholder="Home Assistant sensors" value={w.title} onChange={(e) => onChange({ title: e.target.value })} />
        <SelectField
          label="Who sees it"
          value={w.visibility}
          onChange={(e) => onChange({ visibility: e.target.value === "public" || e.target.value === "members" ? e.target.value : "admin" })}
        >
          <option value="admin">Admins only</option>
          <option value="members">Members</option>
          <option value="public">Everyone</option>
        </SelectField>
      </div>
      <Hint>
        {sensorWords(w.visibility, permissions ?? DEFAULTS)}
        {onEachBoard(boards)}
      </Hint>
      {homes.length > 0 && (homes.length > 1 || (home !== "" && !known)) && (
        <SelectField label="Home Assistant" value={home} onChange={(e) => onChange({ integration: e.target.value })}>
          <option value="">Choose one…</option>
          {homes.map((i) => (
            <option key={i.id} value={i.id}>
              {i.label}
            </option>
          ))}
          {!known && home && <option value={home}>{home} (gone)</option>}
        </SelectField>
      )}
      {homes.length === 0 ? (
        <Hint>
          Connect Home Assistant under{" "}
          <Link href="/admin/integrations" className="underline underline-offset-2 hover:text-ink-80">
            Integrations
          </Link>{" "}
          first, then pick from its entities here.
        </Hint>
      ) : !known ? (
        <Hint>Choose the Home Assistant to pick from.</Hint>
      ) : now?.error ? (
        <p role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-70">
          {now.error}.
          <Button variant="ghost" size="sm" onClick={() => setAsked(asked + 1)}>
            Try again
          </Button>
        </p>
      ) : !all ? (
        <p role="status" className="text-sm text-ink-60">
          Reading its entities…
        </p>
      ) : (
        <fieldset>
          <legend className="mb-2 text-sm text-ink-70">
            {full ? `${MAX_SENSORS} are picked, the most a card can have. Take one off to pick another.` : `Pick what it shows, up to ${MAX_SENSORS}`}
          </legend>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by name or entity ID…"
            aria-label="Search its entities"
            className={`${controlClasses} w-full text-sm`}
          />
          {/* Cut through a row, so it reads as one to scroll. */}
          <div className="-mx-1 mt-2 max-h-[15.5rem] overflow-y-auto px-1 pointer-coarse:max-h-[17.5rem]">
            {found.slice(0, LISTED).map((e) => {
              const on = w.entities.some((x) => x.id === e.id);
              return (
                <label key={e.id} className={`flex min-h-10 items-center gap-2.5 py-0.5 text-sm pointer-coarse:min-h-12 ${full && !on ? "opacity-45" : "cursor-pointer text-ink-80"}`}>
                  <input type="checkbox" className="accent-focus h-4 w-4 shrink-0 accent-[var(--accent-from)]" checked={on} disabled={full && !on} onChange={(ev) => pick(e.id, ev.target.checked)} />
                  <span className="min-w-0 flex-1 leading-snug [overflow-wrap:anywhere]">
                    {e.name}
                    <span className="block text-xs text-ink-60">{e.id}</span>
                  </span>
                  <span className="max-w-[45%] shrink-0 pr-1 text-right text-xs text-ink-60 [overflow-wrap:anywhere]">{e.says}</span>
                </label>
              );
            })}
          </div>
        </fieldset>
      )}
      {/* There before its words, for a screen reader to say them. */}
      <p role="status" className="text-xs text-ink-60 empty:sr-only">
        {status}
      </p>
      {/* Under what's ticked: over it, each one ticked pushed the next from
          under the pointer. */}
      {w.entities.length > 0 && (
        <ListPanel label="On the card">
          {w.entities.map((e, i) => (
            <ListRow
              // Its id, and which of them it is where one was written twice.
              key={`${e.id}|${w.entities.slice(0, i).filter((x) => x.id === e.id).length}`}
              move={w.entities.length > 1 && <MoveButtons index={i} count={w.entities.length} label={e.name || nameOf(e.id)} onMove={(from, to) => setEntities((prev) => reorder(prev, from, to))} />}
              // Its id under its name, not beside it: the panel over a board
              // is narrow, and cut the name short.
              first={
                <div className="min-w-0 flex-1">
                  <input
                    value={e.name}
                    maxLength={MAX_SENSOR_NAME}
                    onChange={(ev) => setEntities((prev) => prev.map((x, idx) => (idx === i ? { ...x, name: ev.target.value } : x)))}
                    placeholder={nameOf(e.id)}
                    aria-label={`Name for ${nameOf(e.id)}`}
                    className={`${controlClasses} w-full text-sm`}
                  />
                  <span className="mt-1 block text-xs text-ink-60 [overflow-wrap:anywhere]">
                    {e.id}
                    {all && !now.others?.includes(e.id) && ` · ${byId.get(e.id)?.says ?? "not in Home Assistant"}`}
                  </span>
                </div>
              }
              ruled={i < w.entities.length - 1}
              remove={<RemoveButton label={`Remove ${e.name || nameOf(e.id)}`} onClick={() => setEntities((prev) => prev.filter((_, idx) => idx !== i))} />}
            />
          ))}
        </ListPanel>
      )}
    </>
  );
}
