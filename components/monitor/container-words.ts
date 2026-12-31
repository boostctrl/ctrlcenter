// What's said of a host's containers, the same on their pages, the cards, the
// deck and the Overview: how many fail their health check, and how many keep
// restarting (#1528: lib/services/restarts.ts).

type Counts = { unhealthy: number; restarting?: number };

export const keepRestarting = (n: number): string => `${n} ${n === 1 ? "keeps" : "keep"} restarting`;

// "1 unhealthy · 2 keep restarting", or nothing where neither is so.
export const containersWrong = ({ unhealthy, restarting = 0 }: Counts): string =>
  [unhealthy > 0 && `${unhealthy} unhealthy`, restarting > 0 && keepRestarting(restarting)].filter(Boolean).join(" · ");

// The same as a sentence: "A container is unhealthy, and 2 keep restarting".
export function containersTrouble({ unhealthy, restarting = 0 }: Counts): string | undefined {
  const sick = unhealthy === 0 ? "" : unhealthy === 1 ? "A container is unhealthy" : `${unhealthy} containers are unhealthy`;
  if (restarting === 0) return sick || undefined;
  if (sick) return `${sick}, and ${restarting === 1 ? "one keeps" : `${restarting} keep`} restarting`;
  return restarting === 1 ? "A container keeps restarting" : `${restarting} containers keep restarting`;
}

// Docker's line for one that keeps restarting, beside words that say so: when
// it last stopped and with what, while it waits for the next try.
export const sinceRestart = (status: string): string => status.replace(/^Restarting \((-?\d+)\) /, "Exit code $1, ");
