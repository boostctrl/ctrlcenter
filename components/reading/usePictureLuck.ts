import { useCallback, useState } from "react";
import type { ReadingItem } from "@/lib/reading";

// How each feed's pictures have come (#1257). One that fails keeps its place
// beside its story, so nothing moves. In a feed none of whose pictures come
// (its host refuses them, say) that was a column of gaps with nothing to say
// why. So once all of a feed's have failed, or the first few with none come,
// a failed one of its takes no room, from then on: a row's pictures load as
// they're scrolled to, and the rows above mustn't open up again for one.
const ENOUGH = 3;

type Luck = { came: ReadonlySet<string>; failed: ReadonlyMap<string, ReadonlySet<string>>; without: ReadonlySet<string> };
const NONE: Luck = { came: new Set(), failed: new Map(), without: new Set() };

export function usePictureLuck(items: readonly ReadingItem[]): { without: ReadonlySet<string>; onPicture: (item: ReadingItem, came: boolean) => void } {
  const [luck, setLuck] = useState(NONE);
  const onPicture = useCallback(
    (item: ReadingItem, came: boolean) => {
      const [feed] = item.feeds;
      if (feed === undefined) return;
      setLuck((was) => {
        if (was.came.has(feed) || was.without.has(feed)) return was;
        if (came) return { ...was, came: new Set(was.came).add(feed) };
        const failed = new Set(was.failed.get(feed)).add(item.key);
        const of = items.filter((i) => i.picture && i.feeds[0] === feed).length;
        return { ...was, failed: new Map(was.failed).set(feed, failed), without: failed.size >= Math.min(ENOUGH, of) ? new Set(was.without).add(feed) : was.without };
      });
    },
    [items]
  );
  return { without: luck.without, onPicture };
}
