// What a new board can start from (#827), as the forms that make one offer
// it. The words alone, safe on any page: what each puts on the board is
// worked out on the server from what the site has (lib/board-template-plan).
export const BOARD_TEMPLATE_IDS = ["empty", "media", "lab", "family", "office"] as const;
export type BoardTemplateId = (typeof BOARD_TEMPLATE_IDS)[number];

export const BOARD_TEMPLATES: readonly { id: BoardTemplateId; label: string; blurb: string }[] = [
  { id: "empty", label: "Empty", blurb: "No cards: show or add them yourself." },
  { id: "media", label: "Media", blurb: "Up to six tiles for your media servers and downloads, what's new and coming from the Media page, and your media apps. Everyone can open it, but the tiles are for admins until you choose who sees each." },
  { id: "lab", label: "Lab", blurb: "Your apps' status, this server's CPU, memory and disks, and up to six tiles for your storage, containers, network and smart home. Private, so only admins open it until you change that." },
  { id: "family", label: "Family", blurb: "The days' weather, the time, a calendar, favorites, a card for notes and your apps, less the lab's. Everyone can open it until you change that." },
  { id: "office", label: "Office", blurb: "A card for announcements, a clock for each office, a calendar, whether everything is up, and your bookmarks. Everyone can open it until you change that." },
];

export const templateOf = (id: string) => BOARD_TEMPLATES.find((t) => t.id === id) ?? BOARD_TEMPLATES[0];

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
