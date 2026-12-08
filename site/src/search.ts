// The site's search: every word of the query, in a page's title or one of
// its parts. The same idea as the app's own Help (app/help/search.ts), run
// in the browser over search-index.json.
export type Page = {
  path: string;
  title: string;
  description: string;
  parts: { title: string; anchor: string; text: string }[];
};
export type Hit = { href: string; section: string; page: string; title: string; before: string; match: string; after: string };
// `instead` is what was looked for when nothing has the words as typed.
export type Results = { hits: Hit[]; more: boolean; instead: string | null };

const AROUND = 60;

// The sidebar's name for where a page is: two of them are "Integrations".
const SECTIONS: Record<string, string> = { start: "Start here", integrations: "Integrations", guide: "Guide", reference: "Reference", project: "Project" };

// Words people use for what the pages call something else.
const ALSO: Record<string, string[]> = {
  "2fa": ["two factor"],
  mfa: ["two factor"],
  otp: ["two factor"],
  totp: ["two factor"],
  sso: ["single sign on"],
  oidc: ["openid connect"],
  ldap: ["single sign on"],
  login: ["sign in", "signing in"],
  logout: ["sign out", "signing out"],
  notification: ["alert"],
  notifications: ["alert"],
  update: ["upgrad"],
  updating: ["upgrad"],
  env: ["environment"],
  ssl: ["https", "certificate"],
  tls: ["https", "certificate"],
  wol: ["wake on lan"],
  hass: ["home assistant"],
  npm: ["nginx proxy manager"],
  pihole: ["pi hole"],
  adguard: ["adguard home"],
  qbit: ["qbittorrent"],
  overseerr: ["seerr"],
  jellyseerr: ["seerr"],
  customize: ["theme"],
  customise: ["theme"],
  background: ["wallpaper"],
};

// Words that say nothing about what's wanted, unless they're all there is.
const SMALL = new Set(
  "a an and are be by can do does for from how i if in is it its me my not of on or s so t that the there this to use using was what when where why will with work working works you your".split(" ")
);

// A name is found by its words, however it's joined: "trusted proxies" finds
// TRUSTED_PROXIES, "two factor" two-factor. Same length either way, so a
// place in one is the same place in the other.
const plain = (text: string) => text.toLowerCase().replace(/[_-]/g, " ").replaceAll("’", "'");

const escaped = (word: string) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// A word of the query, with its other names.
type Term = { words: string[]; starts: RegExp[] };
function term(word: string): Term {
  const words = [word, ...(ALSO[word] ?? [])];
  return { words, starts: words.map((w) => new RegExp(`(?<![\\p{L}\\p{N}])${escaped(w)}`, "u")) };
}

// Where a term is in some text: at a word's start, inside one, or not.
function strength(t: Term, text: string): 0 | 1 | 2 {
  if (t.starts.some((s) => s.test(text))) return 2;
  // A short word is inside too many others to mean anything there.
  return t.words.some((w) => w.length > 3 && text.includes(w)) ? 1 : 0;
}

// The first of a term's names in some text, for the excerpt to show.
function found(t: Term, text: string): string {
  const i = t.starts.findIndex((s) => s.test(text));
  return t.words[i >= 0 ? i : t.words.findIndex((w) => w.length > 3 && text.includes(w))] ?? "";
}

export function search(pages: Page[], query: string, limit = 12): Results {
  const typed = plain(query)
    .split(/[\s"“”?!,;()]+/)
    .map((w) => w.replace(/^['‘.:]+|['‘.:]+$/g, ""))
    .filter(Boolean)
    .slice(0, 10);
  const telling = typed.filter((w) => !SMALL.has(w));
  const words = telling.length > 0 ? telling : typed;
  const none = { hits: [], more: false, instead: null };
  if (words.length === 0) return none;

  const as = run(pages, words, limit);
  if (as.hits.length > 0) return { ...as, instead: null };
  // Nothing has them all: a word no page has may be misspelt.
  const near = words.map((w) => nearest(pages, w));
  if (near.some((w) => w === null) || near.join(" ") === words.join(" ")) return none;
  const other = run(pages, near as string[], limit);
  return other.hits.length > 0 ? { ...other, instead: near.join(" ") } : none;
}

function run(pages: Page[], words: string[], limit: number): { hits: Hit[]; more: boolean } {
  const terms = words.map(term);
  const phrase = words.join(" ");
  const all: { hit: Hit; score: number }[] = [];
  for (const page of pages) {
    const pageTitle = plain(page.title);
    // The page's few best parts, so one long page can't fill the list.
    const best: { hit: Hit; score: number }[] = [];
    page.parts.forEach((part, i) => {
      const title = plain(part.title);
      const text = plain(part.text);
      const about = i === 0 ? `${pageTitle} ${plain(page.description)}` : pageTitle;
      if (!terms.every((t) => strength(t, `${about} ${title} ${text}`) > 0)) return;
      // Where a word is says how much it's about it. A part none of the
      // words are in is only on the list for its page's title, once.
      if (i > 0 && !terms.some((t) => strength(t, `${title} ${text}`) > 0)) return;
      // A page for getting started comes before the fuller one like it.
      let score = (i === 0 ? 8 : 0) + (page.path.startsWith("start/") ? 5 : 0);
      for (const t of terms) {
        if (t.words.includes(pageTitle)) score += i === 0 ? 90 : 60;
        else if (t.words.some((w) => pageTitle.startsWith(w))) score += 30;
        else score += 10 * strength(t, pageTitle);
        score += 8 * strength(t, title) + 2 * strength(t, text);
      }
      if (words.length > 1 && pageTitle.includes(phrase)) score += 30;
      if (title.includes(phrase)) score += 20;
      else if (words.length > 1 && text.includes(phrase)) score += 10;
      const word = text.includes(phrase) ? phrase : (terms.map((t) => found(t, text)).find(Boolean) ?? "");
      best.push({
        score,
        hit: {
          href: page.path + (part.anchor ? `#${part.anchor}` : ""),
          section: SECTIONS[page.path.split("/")[0]] ?? "",
          page: page.title,
          title: part.title || page.title,
          ...excerpt(part.text || page.description, word),
        },
      });
    });
    all.push(...best.sort((a, b) => b.score - a.score).slice(0, 3));
  }
  all.sort((a, b) => b.score - a.score);
  return { hits: all.slice(0, limit).map((f) => f.hit), more: all.length > limit };
}

// Every word on the site, and how often, for guessing at a misspelt one.
const vocabularies = new WeakMap<Page[], Map<string, number>>();
function vocabulary(pages: Page[]): Map<string, number> {
  let words = vocabularies.get(pages);
  if (!words) {
    words = new Map();
    for (const page of pages) {
      for (const part of page.parts) {
        for (const [w] of plain(`${page.title} ${part.title} ${part.text}`).matchAll(/\p{L}[\p{L}\p{N}]{2,}/gu)) words.set(w, (words.get(w) ?? 0) + 1);
      }
    }
    vocabularies.set(pages, words);
  }
  return words;
}

// The site's word most like this one: itself if it's there, null if none is
// close.
function nearest(pages: Page[], word: string): string | null {
  if (word.length < 4 || word in ALSO) return word;
  const words = vocabulary(pages);
  const t = term(word);
  for (const w of words.keys()) if (strength(t, w) > 0) return word;
  let best: string | null = null;
  let bestAt = word.length < 7 ? 1.5 : 2.5;
  let bestCount = 0;
  for (const [w, count] of words) {
    if (Math.abs(w.length - word.length) >= bestAt) continue;
    const d = distance(word, w);
    if (d < bestAt || (d === bestAt && count > bestCount)) [best, bestAt, bestCount] = [w, d, count];
  }
  return best;
}

// How many letters to add, drop, change or swap to make one word another.
function distance(a: string, b: string): number {
  const rows = [Array.from({ length: b.length + 1 }, (_, j) => j)];
  for (let i = 1; i <= a.length; i++) {
    rows[i] = [i];
    for (let j = 1; j <= b.length; j++) {
      rows[i][j] = Math.min(rows[i - 1][j] + 1, rows[i][j - 1] + 1, rows[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) rows[i][j] = Math.min(rows[i][j], rows[i - 2][j - 2] + 1);
    }
  }
  return rows[a.length][b.length];
}

function excerpt(text: string, word: string) {
  const start = word ? plain(text).search(new RegExp(`(?<![\\p{L}\\p{N}])${escaped(word)}`, "u")) : -1;
  const at = start >= 0 || !word ? start : plain(text).indexOf(word);
  if (at < 0) return { before: upTo(text, AROUND * 2), match: "", after: "" };
  // Cut between words, not through one.
  let from = Math.max(0, at - AROUND);
  if (from > 0) from = Math.min(at, text.indexOf(" ", from) + 1 || at);
  return {
    before: (from > 0 ? "…" : "") + text.slice(from, at),
    match: text.slice(at, at + word.length),
    after: upTo(text.slice(at + word.length), AROUND),
  };
}

function upTo(text: string, length: number) {
  if (text.length <= length) return text;
  const space = text.lastIndexOf(" ", length);
  return `${text.slice(0, space > 0 ? space : length)}…`;
}
