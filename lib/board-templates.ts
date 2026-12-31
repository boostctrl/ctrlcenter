import type { CardAudience } from "./schema";

// What a new board can start from (#827), as the forms that make one offer
// it. The words alone, safe on any page: what each puts on the board is
// worked out on the server from what the site has (lib/board-template-plan).
export const BOARD_TEMPLATE_IDS = ["empty", "media", "lab", "family", "office"] as const;
export type BoardTemplateId = (typeof BOARD_TEMPLATE_IDS)[number];

// What Media adds while the Media page is on.
const MEDIA_ROWS = "what's new and coming from the Media page, ";

export const BOARD_TEMPLATES: readonly { id: BoardTemplateId; label: string; blurb: string }[] = [
  { id: "empty", label: "Empty", blurb: "No cards: show or add them yourself." },
  { id: "media", label: "Media", blurb: `Up to six tiles for your media servers and downloads, ${MEDIA_ROWS}and your media apps. Everyone can open it until you change that.` },
  { id: "lab", label: "Lab", blurb: "Your apps' status, this server's CPU, memory and disks, and up to six tiles for your storage, containers, network and smart home. Private, so only admins open it until you change that." },
  { id: "family", label: "Family", blurb: "The days' weather, the time, a calendar, favorites, a card for notes and your apps, less the lab's. Everyone can open it until you change that." },
  { id: "office", label: "Office", blurb: "A card for announcements, a clock for each office, a calendar, whether everything is up, and your bookmarks. Everyone can open it until you change that." },
];

export const templateOf = (id: string) => BOARD_TEMPLATES.find((t) => t.id === id) ?? BOARD_TEMPLATES[0];

// Who can be let see its services' tiles as it's made, narrowest first as
// every Who sees it runs.
export const TILE_VIEWERS: readonly { who: CardAudience; label: string }[] = [
  { who: "admin", label: "Admins only" },
  { who: "members", label: "Members" },
  { who: "public", label: "Everyone" },
];

// A template as this site has it (#1294): its cards by name, each at its
// width; whose calendar it takes, or why it takes none; and how many tiles it
// makes, whose Who sees it is asked with it. Of a board only an admin opens,
// that's none to ask. `waits`: a card with nothing on it yet, so not on the page.
export type TemplateLook = { cards: { name: string; span: number; waits?: true }[]; calendarOn?: string; noCalendar?: NoCalendar; tiles?: number };
// No calendar has an address; or the one that has is for some alone, or signs
// in, and which board it's on.
export type NoCalendar = { why: "none" | "notForAll" | "signsIn"; on?: string };
export type TemplateLooks = Record<BoardTemplateId, TemplateLook>;

// What it says it puts on the board, on this site: with the Media page off,
// none of its rows; and that its calendar is one everyone sees already, which
// only the Help said, or why it has nobody's events (#1294).
export function templateBlurb(id: string, mediaPage: boolean, look?: Pick<TemplateLook, "calendarOn" | "noCalendar">): string {
  const { blurb } = templateOf(id);
  const words = mediaPage ? blurb : blurb.replace(MEDIA_ROWS, "");
  if (look?.calendarOn) return `${words} Its calendar has the events of the one on ${look.calendarOn}, which everyone can see already.`;
  return look?.noCalendar ? `${words} ${withoutEvents(look.noCalendar)}` : words;
}

function withoutEvents({ why, on }: NoCalendar): string {
  if (why === "none") return "Its calendar has no events until you give it an address, in its settings.";
  const other = on ? `The calendar on ${on}` : "Your calendar";
  const reason = why === "signsIn" ? "signs in, and its password isn't copied" : "isn't shown to everyone, as this board is";
  return `${other} ${reason}, so this board's starts without its events: give it an address in its settings.`;
}

// The name a template offers: its own, numbered when a board has it.
function ownName(id: BoardTemplateId, taken: readonly string[]): string {
  if (id === "empty") return "";
  const { label } = templateOf(id);
  const used = new Set(taken.map((t) => t.trim().toLowerCase()));
  let name = label;
  for (let n = 2; used.has(name.toLowerCase()); n++) name = `${label} ${n}`;
  return name;
}

// The name field as a template is picked: its own, until one is typed.
export function nameForTemplate(name: string, from: BoardTemplateId, to: BoardTemplateId, taken: readonly string[] = []): string {
  const untouched = name.trim() === "" || (from !== "empty" && name === ownName(from, taken));
  return untouched ? ownName(to, taken) : name;
}
