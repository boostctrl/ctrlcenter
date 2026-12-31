import { templateBlurb, type BoardTemplateId, type TemplateLook as Look } from "@/lib/board-templates";

// What a board template makes, before the board is made (#1294): in words, and
// each of its cards at its width, as on this site. For both forms that start a
// board: the layout editor's Board menu and Admin → Boards & widgets.
export default function TemplateLook({
  id,
  template,
  look,
  mediaPage,
  more = "",
  className = "",
}: {
  // For the list of templates to be described by the words.
  id: string;
  template: BoardTemplateId;
  look?: Look;
  mediaPage: boolean;
  // Said after the template's own words.
  more?: string;
  className?: string;
}) {
  const cards = look?.cards ?? [];
  const waiting = [...new Set(cards.filter((c) => c.waits).map((c) => c.name))];
  return (
    <div className={`flex min-w-0 flex-col gap-2 ${className}`}>
      <p id={id} className="text-xs text-ink-55">
        {templateBlurb(template, mediaPage, look)}
        {more}
      </p>
      {cards.length > 0 && (
        <ul aria-label="The cards it makes" className="grid grid-cols-[repeat(24,minmax(0,1fr))] gap-1">
          {cards.map((c, i) => (
            <li key={i} style={{ gridColumn: `span ${c.span}` }} className={`flex h-7 min-w-0 items-center rounded-md border px-1.5 text-xs text-ink-70 ${c.waits ? "border-dashed border-fg/25" : "border-fg/10 bg-fg/[0.04]"}`}>
              <span className="truncate" title={c.name}>
                {c.name}
              </span>
            </li>
          ))}
        </ul>
      )}
      {waiting.length > 0 && <p className="text-xs text-ink-55">Dashed, and not on the page until there&apos;s something on it: {waiting.join(", ")}.</p>}
      {template === "family" && look && <p className="text-xs text-ink-55">Favorites is there for whoever has pinned an app.</p>}
    </div>
  );
}
