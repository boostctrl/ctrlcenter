// Plain text with the web addresses in it told apart, so an event's notes
// and place can link them (#1150). http and https only; everything else is
// text. One cut short, "…" right after it, isn't linked: it would lead
// somewhere else. Curly quotes and a dash end one, as word processors write
// them against it. One written "www.example.com" is a link too, and an email
// address (#1244).
export type TextPart = { text: string; href?: string };

const REST = "[^\\s<>\"`“”„«»‘—…\\u200b-\\u200f\\u2060]+";
const ADDRESS = new RegExp(`https?://${REST}|(?<![\\w.@/-])www\\.(?=[\\w-]+\\.)${REST}|(?<![\\w.+@/-])(?:mailto:)?[\\w.+-]+@[\\w-]+(?:\\.[\\w-]+)+`, "gi");
const hrefOf = (address: string) => (/^(https?|mailto):/i.test(address) ? address : address.includes("@") ? `mailto:${address}` : `https://${address}`);

export function linkParts(text: string): TextPart[] {
  const parts: TextPart[] = [];
  let pos = 0;
  for (const m of text.matchAll(ADDRESS)) {
    if (text[m.index + m[0].length] === "…") continue;
    const said = trimmed(m[0].replace(/’s$/, ""));
    const href = hrefOf(said);
    if (!URL.canParse(href)) continue;
    if (m.index > pos) parts.push({ text: text.slice(pos, m.index) });
    parts.push({ text: said, href });
    pos = m.index + said.length;
  }
  if (pos < text.length) parts.push({ text: text.slice(pos) });
  return parts;
}

// An address in a sentence, without the sentence's own full stop or closing
// bracket. A bracket the address opened is its own.
function trimmed(address: string): string {
  let end = address.length;
  let open = 0;
  for (const c of address) open += c === "(" ? 1 : c === ")" ? -1 : 0;
  for (; end > 0; end--) {
    const c = address[end - 1];
    if (c === ")" && open < 0) open++;
    else if (!".,;:!?'’。，、*]}".includes(c)) break;
  }
  return address.slice(0, end);
}
