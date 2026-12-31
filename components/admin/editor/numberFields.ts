"use client";

import { createContext, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useToast } from "../Toast";

// The number fields of an open editor, as its foot and its Close need them
// (#1536). A number out of a field's range is never stored, so the editor
// itself knew nothing of it: the foot went on saying "Saved" under the
// field's error, and closing the editor settled the field on the nearest
// number it takes, said beside a field that was gone.
type Field = {
  // What's wrong with the number as typed.
  error: string;
  // Settles it, as leaving the field does.
  settle: () => void;
};

export type NumberFields = {
  // A field's number is wrong, or, with null, no longer.
  tell: (id: string, field: Field | null) => void;
  // What a field was settled on: "Every (minutes): set to 60, the most it
  // takes." With null, that it's been changed since.
  settled: (id: string, said: string | null) => void;
};

export const NumberFieldsContext = createContext<NumberFields | null>(null);

// How long before the editor goes a field can have been left for it to be the
// press that closed it that left it: Close, or a link to another page, which
// takes a moment to come.
const SAME_PRESS_MS = 3000;
type Settled = { id: string; said: string; at: number };
const fresh = (s: Settled | null): s is Settled => s !== null && Date.now() - s.at < SAME_PRESS_MS;

export function useNumberFields() {
  const push = useToast();
  const wrong = useRef(new Map<string, Field>());
  const last = useRef<Settled | null>(null);
  const [error, setError] = useState<string | null>(null);

  const fields = useMemo<NumberFields>(
    () => ({
      tell: (id, field) => {
        if (field) wrong.current.set(id, field);
        else wrong.current.delete(id);
        setError(wrong.current.values().next().value?.error ?? null);
      },
      settled: (id, said) => {
        if (said) last.current = { id, said, at: Date.now() };
        else if (last.current?.id === id) last.current = null;
      },
    }),
    []
  );
  // Asked to close: a field that still has the keyboard is settled (Escape),
  // and what one was settled on waits for the editor to go, however long a
  // save or a question takes.
  const leave = useCallback(() => {
    for (const field of [...wrong.current.values()]) field.settle();
    last.current = fresh(last.current) ? { ...last.current, at: Infinity } : null;
  }, []);
  // It stays open after all, or goes with nothing of it kept.
  const forget = useCallback(() => {
    last.current = null;
  }, []);
  // Said once it's gone, where it can still be read: by Close, a link, or
  // another item opened in its place, whose press left the field.
  useEffect(
    () => () => {
      if (fresh(last.current)) push(last.current.said);
      last.current = null;
    },
    [push]
  );

  return { fields, error, leave, forget };
}
