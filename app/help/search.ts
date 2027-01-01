// Searching the help center: every word of the query, in a topic's title,
// its line, or one of its parts. On the server, from the topics' own trees
// (partsOf), so the search knows exactly the words the pages show and the
// browser runs no script for it. A viewer searches only the topics it sees.
import { visibleTopics, type HelpTopic } from "@/lib/help-topics";
import { TOPIC_BODIES } from "./topics";
import { forReader, partsOf } from "./ui";

export type HelpHit = {
  topic: HelpTopic;
  // The parts the words are in, best first, each with a few words around
  // the first match.
  parts: { id: string; title: string; snippet: { before: string; match: string; after: string } }[];
};

// What a question is put with, not what it's about: "something is down" found
// nothing on Status, whose words are "down" and "outage".
const FILLER = new Set("a an the is are was be am do does did how what why when where which who can could i me my we our you your it its it's to of on in for and or not with something anything someone thing things isn't doesn't won't can't".split(" "));

// At most this many words count, and this many parts show per topic.
const MAX_TERMS = 8;
const MAX_PARTS = 3;
const AROUND = 70;

export function searchTerms(query: string): string[] {
  const words = query.toLowerCase().replace(/’/g, "'").split(/\s+/).map((w) => w.replace(/^["'“(]+|["'”)?!.,:;]+$/g, "")).filter(Boolean);
  const telling = words.filter((w) => !FILLER.has(w));
  return (telling.length > 0 ? telling : words).slice(0, MAX_TERMS);
}

function snippetOf(text: string, term: string): HelpHit["parts"][number]["snippet"] {
  const flat = text.replace(/\s+/g, " ").trim();
  const at = flat.toLowerCase().indexOf(term);
  if (at < 0) return { before: flat.slice(0, AROUND * 2) + (flat.length > AROUND * 2 ? "…" : ""), match: "", after: "" };
  const start = Math.max(0, at - AROUND);
  const end = Math.min(flat.length, at + term.length + AROUND);
  return {
    before: (start > 0 ? "…" : "") + flat.slice(start, at),
    match: flat.slice(at, at + term.length),
    after: flat.slice(at + term.length, end) + (end < flat.length ? "…" : ""),
  };
}

export function searchHelp(query: string, isAdmin: boolean): HelpHit[] {
  const terms = searchTerms(query);
  if (terms.length === 0) return [];
  // The words together, when they appear so, are what a snippet marks.
  const phrase = terms.join(" ");
  const scored: { hit: HelpHit; score: number }[] = [];
  for (const topic of visibleTopics(isAdmin)) {
    const head = `${topic.title} ${topic.line}`.toLowerCase();
    const parts = partsOf(forReader(TOPIC_BODIES[topic.id](), isAdmin));
    const found = parts
      .map((p) => {
        const title = p.title.toLowerCase();
        const hay = `${head} ${title} ${p.text.toLowerCase()}`;
        if (!terms.every((t) => hay.includes(t))) return null;
        // A part whose own title holds a word comes first.
        const rank = terms.filter((t) => title.includes(t)).length;
        const lower = p.text.toLowerCase();
        const inText = lower.includes(phrase) ? phrase : (terms.find((t) => lower.includes(t)) ?? terms[0]);
        return { rank, own: rank > 0 || terms.some((t) => lower.includes(t)), part: { id: p.id, title: p.title, snippet: snippetOf(p.text, inText) } };
      })
      .filter((m): m is NonNullable<typeof m> => m !== null)
      .sort((a, b) => b.rank - a.rank);
    if (found.length === 0) continue;
    // A part with none of the words, in a topic whose own line has them, only
    // where no other part has any: "down" listed Weather above Status.
    const own = found.filter((m) => m.own);
    const matching = own.length > 0 ? own : found;
    const titleHits = terms.filter((t) => head.includes(t)).length;
    scored.push({
      hit: { topic, parts: matching.slice(0, MAX_PARTS).map((m) => m.part) },
      score: titleHits * 10 + matching[0].rank * 3 + matching.length,
    });
  }
  return scored.sort((a, b) => b.score - a.score).map((s) => s.hit);
}
