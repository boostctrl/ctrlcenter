import Icon from "./Icon";
import IconTile from "./IconTile";
import { useInSection } from "./SectionTitle";
import { useAppLink } from "./useAppLink";
import type { GroupColor } from "@/lib/schema";
import type { PublicBookmark } from "@/lib/widgets/public";

// `topId` marks the search's top match (the link Enter opens), #274.
export default function BookmarkGroup({
  name,
  icon,
  color,
  items,
  topId = null,
}: {
  // The group's name (#299), and its own icon and color (#316).
  name: string;
  icon?: string;
  color?: GroupColor;
  items: PublicBookmark[];
  topId?: string | null;
}) {
  // A level under the card's own heading, which a section (#829) takes down one.
  const Heading = useInSection() ? "h4" : "h3";
  const link = useAppLink();
  return (
    <div className="glass-card px-5 py-4">
      <Heading
        className={`mb-3 flex items-center gap-2 text-xs font-semibold tracking-[0.18em] section-label ${
          color ? `group-color-${color}` : ""
        }`}
      >
        {icon && <Icon icon={icon} name={name} size={16} className="icon-toned" />}
        {/* The accent gradient unless the group has its own color. */}
        <span className={`min-w-0 truncate ${color ? "" : "accent-label"}`}>{name}</span>
      </Heading>
      <ul className="space-y-1" data-rows>
        {items.map((b) => (
          <li key={b.id}>
            <a
              data-bookmark
              href={b.url}
              {...link}
              // A finger's 44px on a phone (#819: 32px), and on a tablet.
              className={`flex items-center gap-3 rounded-lg px-2 py-1.5 text-sm on-phone:min-h-11 pointer-coarse:min-h-11 text-ink-70 transition-colors hover:bg-fg/5 hover:text-fg ${
                b.id === topId
                  ? "bg-fg/5 outline-2 outline-[color:var(--scene-from)]"
                  : ""
              }`}
            >
              <IconTile bare icon={b.icon} name={b.name} className="[--glyph:18px] [--tile:1.625rem]" />
              <span className="truncate">{b.name}</span>
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}
