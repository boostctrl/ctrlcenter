// What a page an embed card shows says about being framed (#1439). A browser
// tells nobody when a page refuses: the frame is left blank, or has the
// browser's own words in it. So the server asks the page, as a browser would,
// and reads the answer's headers and nothing after them.
//
// The address is the one an admin gave the card, asked without anything of
// whoever's looking. A redirect is followed only as far as the frame follows
// it; where else it leads is said, not opened.
import { timeoutSignal } from "./fetch-body";
import { blankAnswer, embedFollows, letsFrame, type EmbedAnswer, type FramingHeaders } from "./embed";
import { hostOf, errorReason, log } from "./log";
import { swrCache } from "./swr-cache";

const ASK_MS = 6_000;
const MOST_REDIRECTS = 5;
// A page just set to allow it is shown within a minute or so.
const answers = swrCache<Answer>("embed", 60_000);

// What a page said, `signIn` where it's one the server was sent on to, to sign
// in; where it sends the server on to, another address, which the frame won't
// open; or neither, with whether anything answered.
type Answer = { at: string; said: FramingHeaders; signIn: boolean; blank: EmbedAnswer["blank"] } | { sentTo: string } | { answered: boolean };

// `by`: this site's address, as whoever's looking has it.
export async function askEmbed(url: string, by: string): Promise<EmbedAnswer> {
  const nothing: EmbedAnswer = { silent: false, refuses: null, sentTo: null, blank: null };
  const answer = await answers.get(url, () => ask(url));
  if (!answer) return nothing;
  if ("answered" in answer) return { ...nothing, silent: !answer.answered };
  if ("sentTo" in answer) return { ...nothing, sentTo: answer.sentTo };
  const refuses = URL.canParse(by) && !letsFrame(answer.said, answer.at, by);
  return { ...nothing, refuses: !refuses ? null : answer.signIn ? "signedOut" : "always", blank: answer.blank };
}

// Whether what somebody was sent on to is where they sign in, by its name.
const SIGN_IN = /(log|sign)[-_]?(in|on)|auth|sso|session/i;

async function ask(url: string): Promise<Answer> {
  try {
    const signal = timeoutSignal(ASK_MS);
    let at = new URL(url);
    // An app that lets nothing frame it says so with every answer it gives, a
    // redirect too: only one that hasn't can have a page past its sign-in.
    let open = false;
    for (let hops = 0; hops <= MOST_REDIRECTS; hops++) {
      const res = await fetch(at, { redirect: "manual", signal, headers: { accept: "text/html,application/xhtml+xml,*/*;q=0.8" } });
      void res.body?.cancel().catch(() => {});
      const location = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
      const said = (name: string) => res.headers.get(name);
      const framing = { policy: said("content-security-policy"), frameOptions: said("x-frame-options") };
      if (location === null) {
        return { at: at.origin, said: framing, signIn: open && (res.status === 401 || SIGN_IN.test(at.pathname)), blank: blankAnswer({ status: res.status, type: said("content-type"), disposition: said("content-disposition"), length: said("content-length") }) };
      }
      const next = new URL(location, at);
      if (!embedFollows(at, next)) return { sentTo: next.origin };
      // One that only makes it https is the proxy's, and says nothing of the app.
      open ||= next.origin === at.origin && framing.frameOptions === null && !/frame-ancestors/i.test(framing.policy ?? "");
      at = next;
    }
    // Round and round, as a page does that waits for its own cookie: it's there.
    return { answered: true };
  } catch (e) {
    const reason = errorReason(e);
    log.debug("embed: no answer", { host: hostOf(url), reason });
    // A certificate only this server doesn't trust came from something there.
    return { answered: /^(Certificate|TLS)/.test(reason) };
  }
}
