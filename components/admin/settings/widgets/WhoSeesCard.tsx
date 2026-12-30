"use client";

// Who sees a card (#1235): everyone who can open a board with it, unless it's
// kept to those signed in or to admins. For the kinds that start as everyone's;
// the others ask it in their own settings, which say what of it people get. In
// the panel beside a board (WidgetPanel) and on Admin → Boards & widgets.
import { CARD_AUDIENCES, type CardAudience, type WidgetInstance } from "@/lib/schema";
import { isMediaCard } from "@/lib/media-access";
import { adminsFirst } from "@/lib/visibility";
import { Hint, SelectField } from "../../ui";
import { onEachBoard } from "./index";

export const AUDIENCE_LABELS: Record<CardAudience, string> = { admin: "Admins only", members: "Members", public: "Everyone" };

// Where else what's on a card is shown, which goes with it.
const ELSEWHERE: Partial<Record<WidgetInstance["type"], string>> = {
  calendar: ", nor of its events on the calendar page",
  countdown: ", nor of its dates on the calendar page",
  feed: ", nor of its stories on the Reading page",
};
// And what's on one but has a Who sees it of its own.
const THEIRS: Partial<Record<WidgetInstance["type"], string>> = {
  apps: " Its apps go by their own Who sees it: whoever they're for still finds them in search.",
  bookmarks: " Its bookmarks go by their own Who sees it: whoever they're for still finds them in search.",
  status: " Its apps go by their own Who sees it, on the status page too.",
};

export function whoSeesWords({ type, visibility = "public" }: Pick<WidgetInstance, "type" | "visibility">): string {
  if (visibility === "public") return isMediaCard(type) ? "Whoever the Media page is for gets this card, on a board they can open." : "Whoever can open a board with it gets this card.";
  const told = `told it's there${ELSEWHERE[type] ?? ""}.${THEIRS[type] ?? ""}`;
  if (visibility === "admin") return `Only admins get this card. Nobody else is ${told}`;
  return `${isMediaCard(type) ? "Only those signed in whom the Media page is for get" : "Anyone signed in who can open a board with it gets"} this card. A visitor or a wall screen isn't ${told}`;
}

export default function WhoSeesCard({ w, boards, onChange }: { w: WidgetInstance; boards?: string[]; onChange: (visibility: CardAudience) => void }) {
  if (adminsFirst(w.type)) return null;
  return (
    <div className="flex flex-col gap-2">
      <SelectField
        label="Who sees it"
        value={w.visibility ?? "public"}
        onChange={(e) => onChange(e.target.value as CardAudience)}
      >
        {CARD_AUDIENCES.map((v) => (
          <option key={v} value={v}>
            {AUDIENCE_LABELS[v]}
          </option>
        ))}
      </SelectField>
      <Hint>
        {whoSeesWords(w)}
        {onEachBoard(boards)}
      </Hint>
    </div>
  );
}
