"use client";

import { useEffect, useId, useRef, useState } from "react";
import { EmptyState } from "@/components/kit/states";
import { buttonClasses } from "@/lib/buttons";
import { askForServiceHref } from "@/lib/docs-site";
import { findServices } from "@/lib/services/find";
import { SERVICE_META, type ServiceId } from "@/lib/services/ids";
import { Button, Hint, controlClasses, fieldLabelClasses } from "../ui";
import { showIn, useScrollFade } from "../useScrollFade";

// Which service to connect (#1505): a box to type a name in, or what the
// service does, over the list of them, which narrows. It was a drop-down of 56
// to read through, where typing "gro" for Grocy picked Grafana, and nothing
// said what to do about a service that isn't there.
//
// A combobox, as the city search is (CitySearch): the box keeps the keyboard,
// the arrows move through the list, Enter picks and Escape takes back what was
// typed. Until a service is chosen the list stays open, as there's nothing else
// on the form; then it's under the box again at a press, an arrow or a letter.
export default function ServicePicker({
  value,
  connected,
  onChoose,
  onApiCard,
}: {
  value: ServiceId | null;
  // How many of a type are connected already (#916).
  connected: (type: ServiceId) => number;
  onChoose: (type: ServiceId) => void;
  // Makes an API card, for a service that isn't listed.
  onApiCard: () => void;
}) {
  const id = useId();
  const listId = `${id}-list`;
  const optionId = (type: ServiceId) => `${id}-${type}`;
  // What's typed; null while the box shows the service chosen.
  const [query, setQuery] = useState<string | null>(null);
  const [opened, setOpened] = useState(false);
  const [active, setActive] = useState<ServiceId | null>(null);
  // Said once it's chosen here: the box fills in and the form comes, which a
  // screen reader has no other word of.
  const [chosen, setChosen] = useState("");
  const box = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const opening = useRef(false);

  // Chosen from outside, by a link that names one: what was typed here goes.
  const [shown, setShown] = useState(value);
  if (value !== shown) {
    setShown(value);
    setQuery(null);
    setOpened(false);
    setActive(null);
  }

  const typed = (query ?? "").trim();
  const groups = findServices(typed);
  const types = groups.flatMap((g) => g.types);
  const none = types.length === 0;
  const open = value === null || opened;
  const listed = open && !none;
  useScrollFade(list, listed);
  useEffect(() => {
    const el = list.current;
    const at = active && document.getElementById(`${id}-${active}`);
    if (!el || !at) return;
    // The one chosen comes near the top as the list opens: its foot can be
    // under the screen's bar on a phone, or under the keyboard.
    if (opening.current) el.scrollTop += at.getBoundingClientRect().top - el.getBoundingClientRect().top - 80;
    else showIn(el, at);
    opening.current = false;
  }, [active, listed, id]);

  const close = () => {
    setQuery(null);
    setOpened(false);
    setActive(null);
  };
  const show = () => {
    opening.current = true;
    setOpened(true);
    setActive(value);
  };
  const type = (text: string) => {
    setQuery(text);
    setOpened(true);
    setChosen("");
    // The likeliest, for Enter; none while nothing is typed, so Enter alone
    // chooses nothing.
    setActive(text.trim() === "" ? null : (findServices(text)[0]?.types[0] ?? null));
    if (list.current) list.current.scrollTop = 0;
  };
  const choose = (next: ServiceId) => {
    close();
    setChosen(`${SERVICE_META[next].label} chosen.`);
    if (next !== value) onChoose(next);
  };

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (none) return;
      e.preventDefault();
      if (!open) return show();
      const step = e.key === "ArrowDown" ? 1 : -1;
      const at = active === null ? -1 : types.indexOf(active);
      setActive(types[at < 0 ? (step > 0 ? 0 : types.length - 1) : (at + step + types.length) % types.length]);
    } else if (e.key === "Enter" && listed && active !== null && !e.nativeEvent.isComposing) {
      e.preventDefault();
      choose(active);
    } else if (e.key === "Escape" && (query || (open && value !== null))) {
      // What was typed goes, and the list with it where a service is chosen;
      // the next Escape is the form's.
      e.preventDefault();
      close();
    }
  }

  const said = !open || typed === "" ? chosen : none ? `Nothing found for “${typed}”. Below: show a figure from its API, or ask for it.` : `${types.length} found.`;

  return (
    <div
      ref={box}
      className="flex flex-col gap-1.5 text-sm"
      onBlur={(e) => {
        if (value !== null && !box.current?.contains(e.relatedTarget)) close();
      }}
    >
      <label htmlFor={id} className={fieldLabelClasses}>
        Service
      </label>
      <input
        id={id}
        role="combobox"
        aria-expanded={listed}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={listed && active !== null ? optionId(active) : undefined}
        aria-describedby={`${id}-hint`}
        autoComplete="off"
        autoCapitalize="off"
        spellCheck={false}
        placeholder="Type its name, or what it does"
        value={query ?? (value === null ? "" : SERVICE_META[value].label)}
        onChange={(e) => type(e.target.value)}
        // The name of the one chosen is typed over, not added to.
        onFocus={(e) => value !== null && query === null && e.currentTarget.select()}
        onClick={() => !open && show()}
        onKeyDown={onKeyDown}
        className={`${controlClasses} w-full`}
      />
      <div hidden={!listed} className="overflow-hidden rounded-lg border border-fg/10 bg-fg/[0.03]">
        <div ref={list} id={listId} role="listbox" aria-label="Services" className="max-h-[min(24rem,55dvh)] overflow-y-auto overscroll-contain p-1">
          {groups.map(({ group, types: inGroup }) => (
            <div key={group} role="group" aria-labelledby={`${id}-${group}`} className="pb-1">
              <div id={`${id}-${group}`} role="presentation" className="px-2.5 pt-2 pb-1 text-xs font-semibold text-ink-60">
                {group}
              </div>
              {inGroup.map((t) => {
                const n = connected(t);
                return (
                  <div
                    key={t}
                    id={optionId(t)}
                    role="option"
                    aria-selected={t === active}
                    // The box keeps the keyboard: the list is read from it.
                    onMouseDown={(e) => e.preventDefault()}
                    onMouseMove={() => setActive(t)}
                    onClick={(e) => {
                      choose(t);
                      // By touch, the screen's own keyboard would stay over the
                      // form that comes.
                      if ((e.nativeEvent as PointerEvent).pointerType === "touch") (document.activeElement as HTMLElement | null)?.blur();
                    }}
                    className={`marks-chosen flex cursor-pointer rounded-md px-2.5 py-1.5 max-sm:flex-col max-md:min-h-11 sm:items-center sm:gap-x-3 pointer-coarse:min-h-11 ${t === active ? "bg-fg/10" : ""}`}
                  >
                    <span className="font-medium text-ink-90 sm:w-52 sm:shrink-0">{SERVICE_META[t].label}</span>{" "}
                    <span className="text-xs text-ink-60">
                      {SERVICE_META[t].tagline}
                      {n > 0 && ` · ${n} connected`}
                    </span>
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>
      {open && none && (
        <EmptyState
          inset
          title={`Nothing found for “${typed}”`}
          action={
            <>
              <Button type="button" variant="ghost" size="sm" onMouseDown={(e) => e.preventDefault()} onClick={onApiCard}>
                Show a figure from its API
              </Button>
              <a href={askForServiceHref(typed)} target="_blank" rel="noopener noreferrer" onMouseDown={(e) => e.preventDefault()} className={buttonClasses("ghost", "sm")}>
                Ask for it <span className="sr-only">on GitHub (opens in a new tab)</span>
              </a>
            </>
          }
        >
          If it has an API, a card on your board can show a figure from it. Or ask for it on GitHub, for a later version.
        </EmptyState>
      )}
      <Hint id={`${id}-hint`}>
        {value !== null && !open ? SERVICE_META[value].intro : "By name, or by what it does: “jellyfin”, “dns”, “backup”."}
      </Hint>
      <p role="status" className="sr-only">
        {said}
      </p>
    </div>
  );
}
