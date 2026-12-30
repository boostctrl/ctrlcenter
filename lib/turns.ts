import { globalSingleton } from "./singleton";

// Runs of one kind of work, so many at once whoever asks for them, the rest
// waiting their turn: first come, first served. `name` is what the count is
// shared by across the server's bundles (lib/singleton.ts). With `line`, no
// more than that many wait: one more is turned away with a Busy. With `each`,
// no one of those it's done for (`who`) has more than that many places, and
// those behind it in the line go ahead of what it has waiting.
export class Busy extends Error {}

type Waiting = { who: string; go: () => void };
export function turns(name: string, atOnce: number, { line = Infinity, each = atOnce }: { line?: number; each?: number } = {}): <T>(run: () => Promise<T>, who?: string) => Promise<T> {
  const state = globalSingleton(`__ctrlcenterTurns:${name}`, () => ({ running: new Map<string, number>(), waiting: [] as Waiting[] }));
  const places = (who: string) => state.running.get(who) ?? 0;
  const isFree = (who: string) => places(who) < each && [...state.running.values()].reduce((a, b) => a + b, 0) < atOnce;
  return async (run, who = "") => {
    if (isFree(who)) state.running.set(who, places(who) + 1);
    else if (state.waiting.length >= line) throw new Busy(name);
    else await new Promise<void>((go) => state.waiting.push({ who, go }));
    try {
      return await run();
    } finally {
      if (places(who) > 1) state.running.set(who, places(who) - 1);
      else state.running.delete(who);
      // The place goes straight to the next in line that may have one.
      const next = state.waiting.findIndex((w) => isFree(w.who));
      if (next !== -1) {
        const [{ who: theirs, go }] = state.waiting.splice(next, 1);
        state.running.set(theirs, places(theirs) + 1);
        go();
      }
    }
  };
}
