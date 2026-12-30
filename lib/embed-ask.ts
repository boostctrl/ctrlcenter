// What a page an embed card shows says about being framed (#1439). A browser
// tells nobody when a page refuses: the frame is left blank, or has the
// browser's own words in it. So the server asks the page, as a browser would,
// and reads the answer's headers and nothing after them.
//
// The address is the one an admin gave the card, asked without anything of
// whoever's looking. A redirect is followed only as far as the frame follows
// it; where else it leads is said, not opened.
import { timeoutSignal } from "./fetch-body";
import { embedFollows, letsFrame, type FramingHeaders } from "./embed";
import { hostOf, errorReason, log } from "./log";
import { swrCache } from "./swr-cache";

const ASK_MS = 6_000;
const MOST_REDIRECTS = 5;
// A page just set to allow it is shown within a minute or so.
const answers = swrCache<Answer>("embed", 60_000);

// `sentTo`: it's sent on to another address, which the frame won't open.
type Answer = { at: string; said: FramingHeaders } | { sentTo: string } | Record<string, never>;

export type EmbedAnswer = { refuses: boolean; sentTo: string | null };

// `by`: this site's address, as whoever's looking has it.
export async function askEmbed(url: string, by: string): Promise<EmbedAnswer> {
  const answer = await answers.get(url, () => ask(url));
  return {
    // One that didn't answer here may answer the browser, so it's framed.
    refuses: !!answer && "said" in answer && URL.canParse(by) && !letsFrame(answer.said, answer.at, by),
    sentTo: answer && "sentTo" in answer ? answer.sentTo : null,
  };
}

async function ask(url: string): Promise<Answer> {
  try {
    const signal = timeoutSignal(ASK_MS);
    let at = new URL(url);
    for (let hops = 0; hops <= MOST_REDIRECTS; hops++) {
      const res = await fetch(at, { redirect: "manual", signal, headers: { accept: "text/html,application/xhtml+xml,*/*;q=0.8" } });
      void res.body?.cancel().catch(() => {});
      const location = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
      if (location === null) {
        return { at: at.origin, said: { policy: res.headers.get("content-security-policy"), frameOptions: res.headers.get("x-frame-options") } };
      }
      const next = new URL(location, at);
      if (!embedFollows(at, next)) return { sentTo: next.origin };
      at = next;
    }
  } catch (e) {
    log.debug("embed: no answer", { host: hostOf(url), reason: errorReason(e) });
  }
  return {};
}
