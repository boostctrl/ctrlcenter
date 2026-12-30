import { globalSingleton } from "./singleton";

// Runs of one kind of work, so many at once whoever asks for them, the rest
// waiting their turn: first come, first served. `name` is what the count is
// shared by across the server's bundles (lib/singleton.ts). With `line`, no
// more than that many wait: one more is turned away with a Busy.
export class Busy extends Error {}

export function turns(name: string, atOnce: number, line = Infinity): <T>(run: () => Promise<T>) => Promise<T> {
  const state = globalSingleton(`__ctrlcenterTurns:${name}`, () => ({ running: 0, waiting: [] as (() => void)[] }));
  return async (run) => {
    if (state.running < atOnce) state.running++;
    else if (state.waiting.length >= line) throw new Busy(name);
    else await new Promise<void>((go) => state.waiting.push(go));
    try {
      return await run();
    } finally {
      // The place goes straight to the next in line, or is free.
      const next = state.waiting.shift();
      if (next) next();
      else state.running--;
    }
  };
}
